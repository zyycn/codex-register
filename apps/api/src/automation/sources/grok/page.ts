import {
  recordPageSnapshot,
  resolveFlowDelayMs,
  typeLikeHuman,
} from "../../browser.utils";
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
      return false;
    }
    const setValue = (input: HTMLInputElement, nextValue: string) => {
      input.focus();
      input.value = nextValue;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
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
    return true;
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
  if (await fillGrokProfileByVisibleInputOrder(page, identity).catch(() => false)) {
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
  while (Date.now() <= deadline) {
    await page.__assertNotStopped?.();
    const result = await page.evaluate(() => {
      const token = String((document.querySelector("input[name='cf-turnstile-response'], textarea[name='cf-turnstile-response']") as HTMLInputElement | HTMLTextAreaElement | null)?.value || "").trim();
      if (token) {
        return "turnstile_response";
      }
      const text = String(document.body?.innerText || "");
      if (/成功|success|verified|verification\s*(?:complete|successful)|challenge\s*(?:complete|passed)/i.test(text)) {
        return "success_text";
      }
      const hasChallenge = Boolean(document.querySelector([
        ".cf-turnstile",
        "[class*='turnstile' i]",
        "[id*='turnstile' i]",
        "[data-sitekey]",
        "iframe[src*='challenges.cloudflare.com']",
        "iframe[src*='turnstile']",
      ].join(", ")));
      return hasChallenge ? "" : "no_challenge";
    }).catch(() => "");
    if (result) {
      return;
    }
    await delay(Math.min(500, Math.max(0, deadline - Date.now())));
  }
  throw new Error("x.ai 人机验证未显示成功，暂不点击完成注册。");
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

async function fillGrokProfileByVisibleInputOrder(page: AutomationPage, identity: AutomationIdentity): Promise<boolean> {
  const inputCount = await page.evaluate(() => {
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
    return collectVisibleProfileInputs().length;
  }).catch(() => 0);

  if (inputCount < 3) {
    return false;
  }

  const values = [identity.firstName, identity.lastName, identity.password];
  for (let index = 0; index < values.length; index += 1) {
    const filled = await page.evaluate(({ targetIndex, value }) => {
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
        return Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>([
          "input:not([type='hidden']):not([type='checkbox']):not([type='radio']):not([type='submit'])",
          "textarea",
        ].join(", ")))
          .filter((input) => isVisible(input))
          .filter((input) => {
            const descriptor = [
              "type" in input ? input.type : "",
              input.name,
              input.id,
              "autocomplete" in input ? input.autocomplete : "",
              input.placeholder,
              input.getAttribute("aria-label") || "",
            ].join(" ").toLowerCase();
            return !/email|otp|code|verification|captcha|turnstile|search/.test(descriptor);
          });
      };
      const fillProfileInputAtIndex = (target: HTMLInputElement | HTMLTextAreaElement, nextValue: string) => {
        target.focus();
        target.value = nextValue;
        target.dispatchEvent(new Event("input", { bubbles: true }));
        target.dispatchEvent(new Event("change", { bubbles: true }));
      };
      const input = collectVisibleProfileInputs()[targetIndex];
      if (!input) {
        return false;
      }
      fillProfileInputAtIndex(input, value);
      return true;
    }, {
      targetIndex: index,
      index,
      value: values[index],
    }).catch(() => false);
    if (!filled) {
      return false;
    }
  }
  return true;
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
