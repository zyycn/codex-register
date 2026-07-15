import type { CDPSession, Frame, Locator } from "playwright-core";

import type { AutomationPage } from "../../../registration/automation/automation.types";

const TURNSTILE_FRAME_PATTERN = /challenges\.cloudflare\.com|turnstile|challenge-platform/i;
const TURNSTILE_RETRY_FRAME_PATTERN = /\/(?:crashed|failure)_retry\//i;
const CHECKBOX_SELECTORS = [
  "input[type='checkbox']",
  "[role='checkbox']",
  ".ctp-checkbox-label",
  "label[for*='checkbox']",
] as const;

const TURNSTILE_VERIFYING_PATTERN = /正在验证|verifying|正在检查|taking longer than expected|確認中|検証中|확인 중|검증 중/i;
const TURNSTILE_FAILURE_PATTERN = /验证失败|verification failed|challenge failed|turnstile failed|確認に失敗|検証に失敗|확인 실패|검증 실패/i;

export type GrokTurnstileFrameState = "absent" | "ready" | "verifying" | "retry";

/**
 * Performs a trusted Playwright click inside the real Cloudflare frame.
 * It never injects a token or dispatches a synthetic DOM event.
 */
export async function clickGrokTurnstile(
  page: AutomationPage,
  timeoutMs = 5000,
): Promise<boolean> {
  const frames = typeof page.frames === "function" ? page.frames() : [];
  for (const frame of frames) {
    const frameUrl = safeFrameUrl(frame);
    if (
      frame === page.mainFrame?.()
      || !TURNSTILE_FRAME_PATTERN.test(frameUrl)
      || TURNSTILE_RETRY_FRAME_PATTERN.test(frameUrl)
    ) {
      continue;
    }
    if (await inspectTurnstileFrame(frame, timeoutMs) !== "ready") {
      continue;
    }
    if (await clickFrameCheckbox(frame, timeoutMs)) {
      return true;
    }
  }
  return clickTurnstileHost(page, timeoutMs);
}

/**
 * Reads the real cross-origin Cloudflare child frames through Playwright.
 * Top-level page text is deliberately not trusted because Turnstile normally
 * renders its status inside an OOPIF/shadow tree.
 */
export async function inspectGrokTurnstileFrameState(
  page: AutomationPage,
  timeoutMs = 750,
): Promise<GrokTurnstileFrameState> {
  const frames = typeof page.frames === "function" ? page.frames() : [];
  let sawRetry = false;
  let sawVerifying = false;
  let sawReady = false;

  for (const frame of frames) {
    const frameUrl = safeFrameUrl(frame);
    if (frame === page.mainFrame?.()) {
      continue;
    }
    if (TURNSTILE_RETRY_FRAME_PATTERN.test(frameUrl)) {
      sawRetry = true;
      continue;
    }
    if (!TURNSTILE_FRAME_PATTERN.test(frameUrl)) {
      continue;
    }

    const state = await inspectTurnstileFrame(frame, timeoutMs);
    if (state === "ready") {
      sawReady = true;
    } else if (state === "verifying") {
      sawVerifying = true;
    } else if (state === "retry") {
      sawRetry = true;
    }
  }

  // A freshly rendered checkbox is the strongest signal. Cloudflare may keep
  // the failed OOPIF target around briefly while mounting the second round.
  if (sawReady) {
    return "ready";
  }
  if (sawVerifying) {
    return "verifying";
  }
  if (sawRetry) {
    return "retry";
  }
  return "absent";
}

export function hasGrokTurnstileRetryFrame(page: AutomationPage): boolean {
  const frames = typeof page.frames === "function" ? page.frames() : [];
  return frames.some((frame) => TURNSTILE_RETRY_FRAME_PATTERN.test(safeFrameUrl(frame)));
}

async function clickFrameCheckbox(frame: Frame, timeoutMs: number): Promise<boolean> {
  const timeout = Math.max(250, Math.min(timeoutMs, 5000));
  for (const selector of CHECKBOX_SELECTORS) {
    const locator = frame.locator(selector).first();
    if (await clickVisible(locator, timeout)) {
      return true;
    }
  }

  return false;
}

async function inspectTurnstileFrame(
  frame: Frame,
  timeoutMs: number,
): Promise<GrokTurnstileFrameState> {
  const timeout = Math.max(100, Math.min(timeoutMs, 1000));
  const body = frame.locator("body").first();
  const text = await body.innerText({ timeout }).catch(() => "");
  if (TURNSTILE_FAILURE_PATTERN.test(text)) {
    return "retry";
  }
  if (TURNSTILE_VERIFYING_PATTERN.test(text)) {
    return "verifying";
  }
  for (const selector of CHECKBOX_SELECTORS) {
    const visible = await frame.locator(selector).first()
      .isVisible({ timeout: Math.min(timeout, 400) })
      .catch(() => false);
    if (visible) {
      return "ready";
    }
  }
  return "absent";
}

async function clickVisible(locator: Locator, timeoutMs: number): Promise<boolean> {
  const visible = await locator.isVisible({ timeout: Math.min(timeoutMs, 750) }).catch(() => false);
  if (!visible) {
    return false;
  }
  try {
    await locator.click({ timeout: timeoutMs });
    return true;
  } catch {
    return false;
  }
}

async function clickTurnstileHost(
  page: AutomationPage,
  timeoutMs: number,
): Promise<boolean> {
  let point: { x: number; y: number } | null = null;
  try {
    point = await page.evaluate(() => {
      const response = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(
        "input[name='cf-turnstile-response'], textarea[name='cf-turnstile-response']",
      );
      if (!response || String(response.value || "").trim().length >= 80) {
        return null;
      }
      let current = response.parentElement;
      for (let depth = 0; current && depth < 5; depth += 1) {
        const rect = current.getBoundingClientRect();
        const isChallengeHost = rect.width >= 250
          && rect.width <= 500
          && rect.height >= 40
          && rect.height <= 100
          && rect.right > 0
          && rect.bottom > 0
          && rect.left < window.innerWidth
          && rect.top < window.innerHeight;
        if (isChallengeHost) {
          return {
            x: rect.left + Math.min(20, Math.max(14, rect.width * 0.05)),
            y: rect.top + rect.height / 2,
          };
        }
        current = current.parentElement;
      }
      return null;
    });
  } catch {
    return false;
  }
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    return false;
  }
  if (await dispatchTrustedCdpClicks(page, point)) {
    return true;
  }
  try {
    await page.mouse.click(point.x, point.y, {
      delay: Math.max(50, Math.min(timeoutMs, 100)),
    });
    return true;
  } catch {
    return false;
  }
}

async function dispatchTrustedCdpClicks(
  page: AutomationPage,
  point: { x: number; y: number },
): Promise<boolean> {
  const targetPage = typeof page.__getTargetPage === "function"
    ? page.__getTargetPage()
    : page;
  const context = typeof targetPage.context === "function" ? targetPage.context() : null;
  if (!context || typeof context.newCDPSession !== "function") {
    return false;
  }
  let session: CDPSession | null = null;
  try {
    session = await context.newCDPSession(targetPage);
    for (const offsetX of [0, -2, 2]) {
      const x = point.x + offsetX;
      await session.send("Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x,
        y: point.y,
        button: "none",
        buttons: 0,
        pointerType: "mouse",
      });
      await wait(250);
      await session.send("Input.dispatchMouseEvent", {
        type: "mousePressed",
        x,
        y: point.y,
        button: "left",
        buttons: 1,
        clickCount: 1,
        pointerType: "mouse",
      });
      await wait(150);
      await session.send("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x,
        y: point.y,
        button: "left",
        buttons: 0,
        clickCount: 1,
        pointerType: "mouse",
      });
      await wait(900);
    }
    return true;
  } catch {
    return false;
  } finally {
    await session?.detach().catch(() => undefined);
  }
}

function wait(timeoutMs: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, timeoutMs));
}

function safeFrameUrl(frame: Frame): string {
  try {
    return String(frame.url() || "");
  } catch {
    return "";
  }
}
