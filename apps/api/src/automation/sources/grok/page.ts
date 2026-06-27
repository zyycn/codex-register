import {
  recordPageSnapshot,
  resolveFlowDelayMs,
  typeLikeHuman,
} from "../../browser.utils";
import type { CDPSession } from "playwright-core";
import type {
  AutomationIdentity,
  AutomationPage,
} from "../../automation.types";

export async function openGrokEmailSignupEntry(page: AutomationPage, timeoutMs: number): Promise<void> {
  const state = await getGrokPageState(page);
  if (state === "email_entry") {
    return;
  }
  const clicked = await clickGrokButtonByText(page, /使用邮箱注册|sign\s*up\s*with\s*email|continue\s*with\s*email|email/i, timeoutMs)
    .catch(() => false);
  if (!clicked && await getGrokPageState(page) !== "email_entry") {
    throw new Error("未找到 x.ai 邮箱注册入口");
  }
}

export async function waitForGrokPageState(
  page: AutomationPage,
  expectedStates: string[],
  timeoutMs: number,
  message: string,
): Promise<string> {
  const deadline = Date.now() + Math.max(1000, timeoutMs);
  let lastState = "";
  while (Date.now() <= deadline) {
    await page.__assertNotStopped?.();
    lastState = await getGrokPageState(page);
    if (expectedStates.includes(lastState)) {
      return lastState;
    }
    const pageError = await readGrokInlineError(page).catch(() => "");
    if (pageError) {
      throw new Error(pageError);
    }
    await delay(Math.min(resolveFlowDelayMs(page), Math.max(0, deadline - Date.now())));
  }
  await recordPageSnapshot(page, {
    label: "grok-state-timeout",
    level: "warn",
    emoji: "⏳",
    message,
    meta: {
      expectedStates,
      lastState,
      url: safePageUrl(page),
    },
  }).catch(() => undefined);
  throw new Error(`${message}，当前状态：${lastState || "unknown"}`);
}

export async function getGrokPageState(page: AutomationPage): Promise<string> {
  return String(await page.evaluate(() => {
    const isVisible = (element: Element | null) => {
      if (!element) {
        return false;
      }
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== "none"
        && style.visibility !== "hidden"
        && Number(style.opacity) !== 0
        && rect.width > 0
        && rect.height > 0;
    };
    const queryVisible = (selector: string) => Array.from(document.querySelectorAll(selector)).find(isVisible);
    const text = String(document.body?.innerText || "");
    const hasOtp = Array.from(document.querySelectorAll([
      "input[autocomplete='one-time-code']",
      "input[inputmode='numeric']",
      "input[name*='otp' i]",
      "input[name*='code' i]",
      "input[aria-label*='code' i]",
      "input[placeholder*='code' i]",
    ].join(", "))).some(isVisible);
    const oneCharInputs = Array.from(document.querySelectorAll("input:not([type='hidden']):not([type='checkbox']):not([type='radio']):not([type='submit'])"))
      .filter((input) => isVisible(input) && Number((input as HTMLInputElement).maxLength || 0) === 1);
    if (/(^|;\s*)sso=/.test(document.cookie || "")) {
      return "signed_in";
    }
    if (
      queryVisible("input[type='password']")
      || queryVisible("input[name*='password' i]")
      || queryVisible("input[autocomplete='new-password']")
      || /given\s*name|family\s*name|first\s*name|last\s*name|password|名字|姓氏|密码/i.test(text)
    ) {
      return "profile_entry";
    }
    if (hasOtp || oneCharInputs.length >= 4) {
      return "verification_code_entry";
    }
    if (
      queryVisible("input[type='email']")
      || queryVisible("input[name*='email' i]")
      || queryVisible("input[autocomplete='email']")
      || queryVisible("input[placeholder*='email' i]")
    ) {
      return "email_entry";
    }
    return "unknown";
  }).catch(() => "unknown"));
}

export async function clickGrokSubmitButton(page: AutomationPage, timeoutMs: number): Promise<void> {
  const clicked = await clickGrokButtonByText(page, /continue|next|sign\s*up|submit|verify|继续|下一步|注册|提交|验证/i, timeoutMs)
    .catch(() => false);
  if (clicked) {
    await delay(resolveFlowDelayMs(page));
    return;
  }
  const selectors = [
    "button[type='submit']",
    "input[type='submit']",
    "button:not([disabled])",
    "[role='button']",
  ];
  for (const selector of selectors) {
    const handle = await page.$(selector).catch(() => null);
    if (!handle) {
      continue;
    }
    try {
      await handle.click?.({ timeout: Math.min(timeoutMs, 5000) }).catch(async () => {
        await page.click(selector, { timeout: Math.min(timeoutMs, 5000) });
      });
      await delay(resolveFlowDelayMs(page));
      return;
    } finally {
      await handle.dispose?.().catch(() => undefined);
    }
  }
  throw new Error("未找到 x.ai 提交按钮");
}

export async function fillGrokOtp(page: AutomationPage, code: string, timeoutMs: number): Promise<void> {
  const normalizedCode = normalizeGrokCode(code);
  const target = await page.evaluate(() => {
    const isVisible = (element: Element) => {
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== "none"
        && style.visibility !== "hidden"
        && Number(style.opacity) !== 0
        && rect.width > 0
        && rect.height > 0;
    };
    const inputs = Array.from(document.querySelectorAll<HTMLInputElement>([
      "input[autocomplete='one-time-code']",
      "input[inputmode='numeric']",
      "input[name*='otp' i]",
      "input[name*='code' i]",
      "input[aria-label*='code' i]",
      "input[placeholder*='code' i]",
    ].join(", "))).filter(isVisible);
    const targetInputs = inputs.length
      ? inputs
      : Array.from(document.querySelectorAll<HTMLInputElement>("input:not([type='hidden']):not([type='checkbox']):not([type='radio']):not([type='submit'])"))
        .filter((input) => isVisible(input) && Number(input.maxLength || 0) === 1);
    if (!targetInputs.length) {
      return {
        found: false,
        selector: "",
        count: 0,
      };
    }
    targetInputs.forEach((input) => input.removeAttribute("data-codex-grok-otp-target"));
    const first = targetInputs[0];
    first.setAttribute("data-codex-grok-otp-target", "true");
    return {
      found: true,
      selector: "input[data-codex-grok-otp-target='true']",
      count: targetInputs.length,
    };
  }).catch(() => ({ found: false, selector: "", count: 0 }));

  if (target.found && target.selector) {
    await page.focus(target.selector, { timeout: Math.min(timeoutMs, 5000) });
    await page.keyboard.press("Control+A").catch(() => undefined);
    await page.keyboard.type(normalizedCode, {
      delay: Math.max(20, Math.min(80, Math.round(resolveFlowDelayMs(page) / 3))),
    });
    await delay(resolveFlowDelayMs(page));
  }

  const filled = await page.evaluate((value) => {
    const isVisible = (element: Element) => {
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== "none"
        && style.visibility !== "hidden"
        && Number(style.opacity) !== 0
        && rect.width > 0
        && rect.height > 0;
    };
    const collectTargets = () => {
      const inputs = Array.from(document.querySelectorAll<HTMLInputElement>([
        "input[autocomplete='one-time-code']",
        "input[inputmode='numeric']",
        "input[name*='otp' i]",
        "input[name*='code' i]",
        "input[aria-label*='code' i]",
        "input[placeholder*='code' i]",
      ].join(", "))).filter(isVisible);
      if (inputs.length) {
        return inputs;
      }
      return Array.from(document.querySelectorAll<HTMLInputElement>("input:not([type='hidden']):not([type='checkbox']):not([type='radio']):not([type='submit'])"))
        .filter((input) => isVisible(input) && Number(input.maxLength || 0) === 1);
    };
    const targetInputs = collectTargets();
    const readGrokOtpFillState = () => {
      if (!targetInputs.length) {
        return {
          filled: false,
          joined: "",
        };
      }
      const joined = targetInputs.length === 1
        ? String(targetInputs[0].value || "")
        : targetInputs.map((input) => String(input.value || "")).join("");
      return {
        filled: joined.replace(/[^A-Za-z0-9]/g, "") === value,
        joined,
      };
    };
    if (readGrokOtpFillState().filled) {
      return true;
    }
    const setValue = (input: HTMLInputElement, nextValue: string) => {
      input.focus();
      const nativeValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
      nativeValueSetter?.call(input, nextValue);
      input.dispatchEvent(new InputEvent("input", {
        bubbles: true,
        cancelable: true,
        inputType: "insertText",
        data: nextValue,
      }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: nextValue.slice(-1) || "" }));
    };
    if (targetInputs.length === 1) {
      setValue(targetInputs[0], value);
    } else {
      value.split("").forEach((char, index) => {
        if (targetInputs[index]) {
          setValue(targetInputs[index], char);
        }
      });
    }
    return readGrokOtpFillState().filled;
  }, normalizedCode).catch(() => false);
  if (!filled) {
    await typeLikeHuman(page, [
      "input[autocomplete='one-time-code']",
      "input[inputmode='numeric']",
      "input[name*='otp' i]",
      "input[name*='code' i]",
    ], normalizedCode, timeoutMs);
  }
  await delay(resolveFlowDelayMs(page));
}

export async function fillGrokProfile(page: AutomationPage, identity: AutomationIdentity, timeoutMs: number): Promise<void> {
  if (await fillGrokProfileByVisibleInputOrder(page, identity, timeoutMs).catch(() => false)) {
    await delay(resolveFlowDelayMs(page));
    return;
  }

  await fillFirstVisible(page, [
    "input[name='givenName' i]",
    "input[name='firstName' i]",
    "input[id='givenName' i]",
    "input[id='firstName' i]",
    "input[autocomplete='given-name']",
    "input[placeholder*='first' i]",
    "input[aria-label*='first' i]",
  ], identity.firstName, timeoutMs);
  await fillFirstVisible(page, [
    "input[name='familyName' i]",
    "input[name='lastName' i]",
    "input[id='familyName' i]",
    "input[id='lastName' i]",
    "input[autocomplete='family-name']",
    "input[placeholder*='last' i]",
    "input[aria-label*='last' i]",
  ], identity.lastName, timeoutMs);
  const passwordSelectors = [
    "input[type='password']",
    "input[name*='password' i]",
    "input[autocomplete='new-password']",
    "input[placeholder*='password' i]",
    "input[aria-label*='password' i]",
  ];
  await fillAllVisible(page, passwordSelectors, identity.password, timeoutMs);
}

export async function waitForGrokHumanVerification(page: AutomationPage, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + Math.max(1000, timeoutMs);
  let cloudflareDetectedLogged = false;
  while (Date.now() <= deadline) {
    await page.__assertNotStopped?.();
    const result = await page.evaluate(() => {
      const getElementText = (element: Element | null) => String(
        (element as HTMLElement | null)?.innerText
        || element?.textContent
        || element?.getAttribute("aria-label")
        || element?.getAttribute("title")
        || "",
      ).replace(/\s+/g, " ").trim();
      const token = String((document.querySelector("input[name='cf-turnstile-response'], textarea[name='cf-turnstile-response']") as HTMLInputElement | HTMLTextAreaElement | null)?.value || "").trim();
      if (token) {
        return {
          status: "success",
          reason: "turnstile_response",
        };
      }
      const isVisible = (element: Element | null) => {
        if (!element) {
          return false;
        }
        const style = window.getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return style.display !== "none"
          && style.visibility !== "hidden"
          && Number(style.opacity) !== 0
          && rect.width > 0
          && rect.height > 0;
      };
      const challengeSelectors = [
        ".cf-turnstile",
        "[class*='turnstile' i]",
        "[id*='turnstile' i]",
        "[data-sitekey]",
        "iframe[src*='challenges.cloudflare.com']",
        "iframe[src*='turnstile']",
        "iframe[title*='cloudflare' i]",
        "iframe[title*='challenge' i]",
        "iframe[src*='feedback-reports']",
        "iframe[title*='feedback' i]",
      ].join(", ");
      const failurePattern = /验证失败|verification\s*failed|challenge\s*failed|turnstile\s*failed/i;
      const failureFrame = Array.from(document.querySelectorAll<HTMLIFrameElement>("iframe"))
        .find((iframe) => {
          const descriptor = [
            iframe.src,
            iframe.title,
            iframe.id,
          ].join(" ");
          return /feedback-reports/i.test(descriptor) && /failure|failed|验证失败/i.test(descriptor);
        });
      if (failureFrame) {
        return {
          status: "failure",
          reason: "turnstile_feedback_failure",
        };
      }
      const successPattern = /成功|success|verified|verification\s*(?:complete|successful)|challenge\s*(?:complete|passed)/i;
      const containers = new Set<Element>();
      let hasVisibleChallenge = false;
      for (const element of Array.from(document.querySelectorAll(challengeSelectors))) {
        if (isVisible(element)) {
          hasVisibleChallenge = true;
        }
        let current: Element | null = element;
        for (let depth = 0; current && depth < 5; depth += 1) {
          containers.add(current);
          current = current.parentElement;
        }
      }
      for (const container of Array.from(containers)) {
        const text = getElementText(container);
        if (text && failurePattern.test(text)) {
          return {
            status: "failure",
            reason: "turnstile_failure_text",
            text: text.slice(0, 200),
          };
        }
        if (text && successPattern.test(text)) {
          return {
            status: "success",
            reason: "visible_success_text",
          };
        }
      }
      return hasVisibleChallenge
        ? {
          status: "pending",
          reason: "challenge_visible",
        }
        : {
          status: "no_challenge",
          reason: "no_visible_challenge",
        };
    }).catch(() => "");
    const status = typeof result === "string" ? result : String((result as { status?: unknown })?.status || "");
    const reason = typeof result === "string" ? result : String((result as { reason?: unknown })?.reason || "");
    if (status === "success" || result === "turnstile_response" || result === "visible_success_text") {
      return;
    }
    if (status === "no_challenge" || result === "no_challenge") {
      if (await hasGrokCloudflareChallengeTarget(page)) {
        if (!cloudflareDetectedLogged) {
          cloudflareDetectedLogged = true;
          await recordGrokRunEvent(page, {
            level: "warn",
            emoji: "⚠️",
            message: "Grok 检测到 Cloudflare 人机验证，等待通过",
            meta: {
              reason: "challenge_cdp_target",
              url: safePageUrl(page),
            },
          });
        }
        await delay(Math.min(500, Math.max(0, deadline - Date.now())));
        continue;
      }
      return;
    }
    if (status === "failure" || result === "turnstile_failure") {
      await recordGrokRunEvent(page, {
        level: "warn",
        emoji: "⚠️",
        message: "Grok Cloudflare 人机验证失败",
        meta: {
          reason,
          url: safePageUrl(page),
        },
      });
      await recordPageSnapshot(page, {
        label: "grok-turnstile-failure",
        level: "warn",
        emoji: "⚠️",
        message: "Grok Cloudflare 人机验证失败，已保存页面证据",
        meta: {
          reason,
          url: safePageUrl(page),
        },
      }).catch(() => undefined);
      throw new Error("x.ai 人机验证失败: Cloudflare Turnstile 返回失败状态，暂不点击完成注册。");
    }
    if (!cloudflareDetectedLogged) {
      cloudflareDetectedLogged = true;
      await recordGrokRunEvent(page, {
        level: "warn",
        emoji: "⚠️",
        message: "Grok 检测到 Cloudflare 人机验证，等待通过",
        meta: {
          reason,
          url: safePageUrl(page),
        },
      });
    }
    await delay(Math.min(500, Math.max(0, deadline - Date.now())));
  }
  throw new Error("x.ai 人机验证未显示成功，暂不点击完成注册。");
}

async function hasGrokCloudflareChallengeTarget(page: AutomationPage): Promise<boolean> {
  let session: CDPSession | null = null;
  try {
    const context = typeof page.context === "function" ? page.context() : null;
    const browser = context && typeof context.browser === "function" ? context.browser() : null;
    if (!browser || typeof browser.newBrowserCDPSession !== "function") {
      return false;
    }
    session = await browser.newBrowserCDPSession();
    if (!session || typeof session.send !== "function") {
      return false;
    }
    const result = await session.send("Target.getTargets") as { targetInfos?: Array<{ type?: string; url?: string; title?: string }> };
    return Array.isArray(result?.targetInfos)
      && result.targetInfos.some((target) => {
        const descriptor = [
          target.type,
          target.url,
          target.title,
        ].join(" ");
        return /challenges\.cloudflare\.com/i.test(descriptor)
          && /turnstile|challenge-platform|\/cdn-cgi\/challenge/i.test(descriptor);
      });
  } catch {
    return false;
  } finally {
    await session?.detach?.().catch(() => undefined);
  }
}

async function recordGrokRunEvent(
  page: AutomationPage,
  event: { level: string; emoji: string; message: string; meta?: Record<string, unknown> },
): Promise<void> {
  await Promise.resolve(page.__recordRunEvent?.({
    eventType: "automation",
    level: event.level,
    emoji: event.emoji,
    message: event.message,
    meta: event.meta || {},
  })).catch(() => undefined);
}

export async function readGrokInlineError(page: AutomationPage): Promise<string> {
  return String(await page.evaluate(() => {
    const text = String(document.body?.innerText || "").trim();
    const patterns = [
      /Your email domain[^\n]+has been rejected[^\n]*/i,
      /Please use a different email address[^\n]*/i,
      /(?:verification|confirmation)?\s*code\s*(?:is\s*)?(?:invalid|incorrect|expired)[^\n]*/i,
      /invalid\s*(?:verification|confirmation)?\s*code[^\n]*/i,
      /邮箱域名[^\n]*(?:被拒绝|不可用|不支持)[^\n]*/i,
      /请使用其他邮箱[^\n]*/i,
      /验证码[^\n]*(?:错误|无效|过期)[^\n]*/i,
      /代码[^\n]*(?:错误|无效|过期)[^\n]*/i,
      /您必须提供密码[^\n]*/i,
      /必须提供密码[^\n]*/i,
      /(?:password|密码)[^\n]*(?:required|missing|must|required|必须|需要|提供)[^\n]*/i,
      /(?:required|missing|must|required)[^\n]*(?:password)[^\n]*/i,
    ];
    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (match?.[0]) {
        return match[0].trim();
      }
    }
    return "";
  }).catch(() => ""));
}

export function normalizeGrokCode(value: string): string {
  return String(value || "").replace(/[^A-Za-z0-9]/g, "").trim();
}

export function safePageUrl(page: AutomationPage): string {
  try {
    return String(page.url() || "");
  } catch {
    return "";
  }
}

export function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, Math.max(0, ms)));
}

async function clickGrokButtonByText(page: AutomationPage, pattern: RegExp, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + Math.max(1000, timeoutMs);
  while (Date.now() <= deadline) {
    const clicked = await page.evaluate((patternSource) => {
      const matcher = new RegExp(patternSource, "i");
      const isVisible = (element: Element) => {
        const style = window.getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return style.display !== "none"
          && style.visibility !== "hidden"
          && Number(style.opacity) !== 0
          && rect.width > 0
          && rect.height > 0;
      };
      const candidates = Array.from(document.querySelectorAll("button, a, [role='button'], input[type='button'], input[type='submit']"));
      const target = candidates.find((element) => {
        if (!isVisible(element)) {
          return false;
        }
        const text = element instanceof HTMLInputElement
          ? element.value
          : String((element as HTMLElement).innerText || element.textContent || element.getAttribute("aria-label") || "");
        return matcher.test(text);
      }) as HTMLElement | null;
      if (!target) {
        return false;
      }
      target.click();
      return true;
    }, pattern.source).catch(() => false);
    if (clicked) {
      await delay(resolveFlowDelayMs(page));
      return true;
    }
    await delay(Math.min(resolveFlowDelayMs(page), Math.max(0, deadline - Date.now())));
  }
  return false;
}

async function fillGrokProfileByVisibleInputOrder(page: AutomationPage, identity: AutomationIdentity, timeoutMs: number): Promise<boolean> {
  const target = await page.evaluate(() => {
    const collectVisibleProfileInputs = () => {
      const isVisible = (element: Element) => {
        const style = window.getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return style.display !== "none"
          && style.visibility !== "hidden"
          && Number(style.opacity) !== 0
          && rect.width > 0
          && rect.height > 0;
      };
      return Array.from(document.querySelectorAll<HTMLInputElement>([
        "input:not([type='hidden']):not([type='checkbox']):not([type='radio']):not([type='submit'])",
        "textarea",
      ].join(", ")))
        .filter((input) => isVisible(input))
        .filter((input) => {
          const descriptor = [
            input.type,
            input.name,
            input.id,
            input.autocomplete,
            input.placeholder,
            input.getAttribute("aria-label") || "",
          ].join(" ").toLowerCase();
          return !/email|otp|code|verification|captcha|turnstile|search/.test(descriptor);
        });
    };
    const inputs = collectVisibleProfileInputs();
    document.querySelectorAll("[data-codex-grok-profile-index]").forEach((element) => {
      element.removeAttribute("data-codex-grok-profile-index");
    });
    if (inputs.length < 3) {
      return {
        found: false,
        selectors: [],
      };
    }
    inputs.slice(0, 3).forEach((input, index) => {
      input.setAttribute("data-codex-grok-profile-index", String(index));
    });
    return {
      found: true,
      selectors: [0, 1, 2].map((index) => `input[data-codex-grok-profile-index='${index}'], textarea[data-codex-grok-profile-index='${index}']`),
    };
  }).catch(() => ({
    found: false,
    selectors: [],
  })) as { found: boolean; selectors: string[] };

  if (!target.found || target.selectors.length < 3) {
    return false;
  }

  const values = [identity.firstName, identity.lastName, identity.password];
  const typeDelayMs = Math.max(20, Math.min(80, Math.round(resolveFlowDelayMs(page) / 3)));
  for (const [index, value] of values.entries()) {
    const selector = target.selectors[index];
    await page.focus(selector, { timeout: Math.min(timeoutMs, 5000) });
    await page.keyboard.press("Control+A").catch(() => undefined);
    await page.keyboard.press("Backspace").catch(() => undefined);
    await page.keyboard.type(value, {
      delay: typeDelayMs,
    });
    await delay(Math.min(resolveFlowDelayMs(page), 500));
  }

  const expectedValues = target.selectors.map((selector, index) => ({
    selector,
    value: values[index],
  }));
  const typed = await page.evaluate((items: Array<{ selector: string; value: string }>) => {
    const readGrokProfileValue = (selector: string) => {
      const input = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
      return String(input?.value || "");
    };
    return items.every((item) => readGrokProfileValue(item.selector) === item.value);
  }, expectedValues).catch(() => false);
  if (typed) {
    return true;
  }

  return await page.evaluate((items: Array<{ selector: string; value: string }>) => {
    const setNativeProfileValue = (targetInput: HTMLInputElement | HTMLTextAreaElement, nextValue: string) => {
      targetInput.focus();
      const prototype = targetInput instanceof HTMLTextAreaElement
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
      const nativeValueSetter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
      nativeValueSetter?.call(targetInput, nextValue);
      targetInput.dispatchEvent(new InputEvent("input", {
        bubbles: true,
        cancelable: true,
        inputType: "insertText",
        data: nextValue,
      }));
      targetInput.dispatchEvent(new Event("change", { bubbles: true }));
      targetInput.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: nextValue.slice(-1) || "" }));
    };
    const readGrokProfileValue = (selector: string) => {
      const input = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
      return String(input?.value || "");
    };
    for (const item of items) {
      const input = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(item.selector);
      if (!input) {
        return false;
      }
      setNativeProfileValue(input, item.value);
    }
    return items.every((item) => readGrokProfileValue(item.selector) === item.value);
  }, expectedValues).catch(() => false);
}

async function fillFirstVisible(page: AutomationPage, selectors: string[], value: string, timeoutMs: number): Promise<void> {
  for (const selector of selectors) {
    const handle = await page.$(selector).catch(() => null);
    if (!handle) {
      continue;
    }
    try {
      const visible = await handle.isVisible?.().catch(() => true);
      if (!visible) {
        continue;
      }
      await typeLikeHuman(page, selector, value, timeoutMs);
      return;
    } finally {
      await handle.dispose?.().catch(() => undefined);
    }
  }
  throw new Error(`未找到 Grok 输入框: ${selectors[0]}`);
}

async function fillAllVisible(page: AutomationPage, selectors: string[], value: string, timeoutMs: number): Promise<void> {
  const joined = selectors.join(", ");
  const count = await page.evaluate((selector) => {
    const isVisible = (element: Element) => {
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== "none"
        && style.visibility !== "hidden"
        && Number(style.opacity) !== 0
        && rect.width > 0
        && rect.height > 0;
    };
    return Array.from(document.querySelectorAll(selector)).filter(isVisible).length;
  }, joined).catch(() => 0);
  if (count <= 0) {
    throw new Error(`未找到 Grok 输入框: ${selectors[0]}`);
  }
  for (let index = 0; index < count; index += 1) {
    await page.evaluate(({ selector, nextValue, targetIndex }) => {
      const isVisible = (element: Element) => {
        const style = window.getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return style.display !== "none"
          && style.visibility !== "hidden"
          && Number(style.opacity) !== 0
          && rect.width > 0
          && rect.height > 0;
      };
      const input = Array.from(document.querySelectorAll<HTMLInputElement>(selector)).filter(isVisible)[targetIndex];
      if (!input) {
        return false;
      }
      input.focus();
      input.value = nextValue;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }, { selector: joined, nextValue: value, targetIndex: index });
  }
  await delay(resolveFlowDelayMs(page));
}
