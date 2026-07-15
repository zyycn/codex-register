import type { AutomationSourceDriverContext } from "../../../../src/registration/automation/sources/types";
import { grokDriver, resolveGrokHumanVerificationTimeoutMs, runGrokFlow } from "../../../../src/providers/grok/automation/grok.driver";
import {
  clickGrokSubmitButton,
  fillGrokOtp,
  fillGrokProfile,
  openGrokEmailSignupEntry,
  waitForGrokHumanVerification,
  waitForGrokPageState,
} from "../../../../src/providers/grok/automation/signup-page.flow";
import { MailboxTerminalError } from "../../../../src/registration/automation/mail/utils";

describe("Grok source driver", () => {
  it("declares the reusable run plan without SMS preacquisition", () => {
    expect(grokDriver.buildRunPlan({} as any, "run")).toEqual({
      stages: [
        "identity",
        "mailbox",
        "browser-session",
        "source-flow",
        "mailbox-success",
        "resource-release",
      ],
    });
  });

  it("keeps a 120 second lower bound for Grok Turnstile verification", () => {
    expect(resolveGrokHumanVerificationTimeoutMs(1000)).toBe(120000);
    expect(resolveGrokHumanVerificationTimeoutMs(150000)).toBe(150000);
  });

  it("recognizes Japanese and Korean signup actions selected by proxy locale", async () => {
    const patterns: string[] = [];
    const page = {
      __flowDelayMs: 1,
      evaluate: jest.fn(async (_fn: unknown, patternSource?: string) => {
        if (patternSource) {
          patterns.push(patternSource);
          return true;
        }
        return "unknown";
      }),
    };

    await openGrokEmailSignupEntry(page as any, 1000);
    await clickGrokSubmitButton(page as any, 1000);

    expect(patterns[0]).toContain("メールで登録");
    expect(patterns[0]).toContain("이메일로");
    expect(patterns[1]).toContain("続行");
    expect(patterns[1]).toContain("계속");
  });

  it("classifies xAI validation-code throttling as mailbox risk control", async () => {
    const page = {
      __flowDelayMs: 1,
      evaluate: jest.fn(async (fn: unknown) => {
        const text = String(fn);
        if (text.includes("const patterns")) {
          return "Too many validation codes sent to this email. Retry in one minute.";
        }
        return "unknown";
      }),
    };

    const result = waitForGrokPageState(
      page as any,
      ["verification_code_entry"],
      1000,
      "Grok 邮箱提交后尚未进入验证码页面",
    );

    await expect(result).rejects.toBeInstanceOf(MailboxTerminalError);
    await expect(result).rejects.toMatchObject({ reason: "signup_risk_control" });
  });

  it("classifies xAI mailbox-domain rejection as provider policy block", async () => {
    const page = {
      __flowDelayMs: 1,
      evaluate: jest.fn(async (fn: unknown) => {
        const text = String(fn);
        if (text.includes("const patterns")) {
          return "Your email domain duck.com has been rejected. Please use a different email address.";
        }
        return "unknown";
      }),
    };

    const result = waitForGrokPageState(
      page as any,
      ["verification_code_entry"],
      1000,
      "Grok 邮箱提交后尚未进入验证码页面",
    );

    await expect(result).rejects.toMatchObject({
      reason: "provider_policy_block",
    });
  });

  it("fills profile fields by visible input order without reusing the first text field", async () => {
    let state: "email" | "verification" | "profile" | "signed_in" = "email";
    let emailValue = "";
    const profileValues = ["", "", ""];
    let focusedProfileIndex: number | null = null;
    const page = {
      __flowDelayMs: 1,
      url: () => state === "signed_in" ? "https://grok.com/" : "https://accounts.x.ai/sign-up?redirect=grok-com",
      goto: jest.fn(async () => {
        state = "email";
      }),
      waitForSelector: jest.fn(async () => undefined),
      type: jest.fn(async () => undefined),
      click: jest.fn(async () => undefined),
      $eval: jest.fn(async (_selector: string, fn: (element: { value: string; isContentEditable?: boolean; getAttribute: (name: string) => string | null; focus?: () => void; select?: () => void }) => unknown) => (
        fn({
          value: emailValue,
          isContentEditable: false,
          getAttribute: () => null,
          focus: () => undefined,
          select: () => undefined,
        })
      )),
      keyboard: {
        press: jest.fn(async () => undefined),
        type: jest.fn(async (value: string) => {
          if (focusedProfileIndex !== null) {
            profileValues[focusedProfileIndex] = value;
          }
        }),
      },
      focus: jest.fn(async (selector: string) => {
        const match = selector.match(/data-codex-grok-profile-index='(\d+)'/);
        focusedProfileIndex = match ? Number(match[1]) : null;
      }),
      $: jest.fn(async () => ({
        isVisible: async () => true,
        click: async () => {
          if (state === "email") {
            state = "verification";
            return;
          }
          if (state === "verification") {
            state = "profile";
            return;
          }
          if (state === "profile") {
            state = "signed_in";
          }
        },
        dispose: async () => undefined,
      })),
      evaluate: jest.fn(async (fn: unknown, arg?: unknown) => {
        const text = String(fn);
        if (text.includes("queryVisible") || text.includes("getGrokPageState")) {
          if (state === "email") {
            return "email_entry";
          }
          if (state === "verification") {
            return "verification_code_entry";
          }
          if (state === "profile") {
            return "profile_entry";
          }
          return "signed_in";
        }
        if (text.includes("target.click")) {
          if (state === "email") {
            state = "verification";
            return true;
          }
          if (state === "verification") {
            state = "profile";
            return true;
          }
          if (state === "profile") {
            state = "signed_in";
            return true;
          }
          return true;
        }
        if (text.includes("data-codex-grok-otp-target")) {
          return {
            found: true,
            selector: "input[data-codex-grok-otp-target='true']",
            count: 6,
          };
        }
        if (text.includes("readGrokOtpFillState")) {
          return {
            filled: false,
            joined: "",
          };
        }
        if (text.includes("nativeValueSetter")) {
          return true;
        }
        if (text.includes("data-codex-grok-profile-index")) {
          return {
            found: true,
            selectors: [
              "input[data-codex-grok-profile-index='0']",
              "input[data-codex-grok-profile-index='1']",
              "input[data-codex-grok-profile-index='2']",
            ],
          };
        }
        if (text.includes("readGrokProfileValue")) {
          return true;
        }
        if (text.includes("targetSelector") && text.includes("nextValue")) {
          emailValue = String((arg as { value?: string })?.value || "");
          return true;
        }
        if (text.includes("document.cookie")) {
          return state === "signed_in" ? "sso-cookie-value" : "";
        }
        if (text.includes("cf-turnstile-response")) {
          return {
            status: "success",
            reason: "turnstile_response",
          };
        }
        if (text.includes("document.body?.innerText")) {
          return "";
        }
        return "";
      }),
    };
    const context = {
      config: {
        startUrl: "https://accounts.x.ai/sign-up?redirect=grok-com",
        mail: {
          otpTimeoutMs: 1000,
        },
        grokWebchat2ApiUrl: "https://webchat.example.com",
        grokWebchat2ApiAdminKey: "admin-key",
      },
      identity: {
        email: "",
        password: "Passw0rd!",
        firstName: "Ada",
        lastName: "Lovelace",
        name: "Ada Lovelace",
        birthdate: "1990-01-01",
        age: "35",
        mailboxAccount: { email: "ada@example.com" },
        mailProvider: {
          getVerificationCode: jest.fn().mockResolvedValue("123456"),
        },
      },
      page,
      browserContext: {
        cookies: jest.fn(async () => [{ name: "sso", value: "sso-cookie-value" }]),
      },
      logger: {
        action: jest.fn(),
        wait: jest.fn(),
        mail: jest.fn(),
        success: jest.fn(),
        warn: jest.fn(),
      },
      timeoutMs: 1000,
      artifactsDir: "/tmp/grok-driver-test",
      runId: "run-grok-driver",
    } as unknown as AutomationSourceDriverContext;
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      statusText: "OK",
      text: jest.fn().mockResolvedValue(JSON.stringify({ code: 0, message: "ok" })),
    } as any);

    await runGrokFlow(context);

    expect(profileValues).toEqual(["Ada", "Lovelace", "Passw0rd!"]);
    fetchMock.mockRestore();
  });

  it("types one-time code through the focused Grok OTP input", async () => {
    const page = {
      __flowDelayMs: 1,
      evaluate: jest.fn(async () => ({
        found: true,
        selector: "input[data-index='0']",
        count: 6,
      })),
      focus: jest.fn(async () => undefined),
      keyboard: {
        press: jest.fn(async () => undefined),
        type: jest.fn(async () => undefined),
      },
    };

    await fillGrokOtp(page as any, "123-456", 1000);

    expect(page.evaluate).toHaveBeenCalledWith(expect.any(Function));
    expect(page.focus).toHaveBeenCalledWith("input[data-index='0']", { timeout: 1000 });
    expect(page.keyboard.press).toHaveBeenCalledWith("Control+A");
    expect(page.keyboard.type).toHaveBeenCalledWith("123456", { delay: expect.any(Number) });
  });

  it("types Grok profile values through focused visible inputs", async () => {
    const page = {
      __flowDelayMs: 1,
      evaluate: jest.fn(async (fn: unknown) => {
        const text = String(fn);
        if (text.includes("data-codex-grok-profile-index")) {
          return { found: true, selectors: [
            "input[data-codex-grok-profile-index='0']",
            "input[data-codex-grok-profile-index='1']",
            "input[data-codex-grok-profile-index='2']",
          ] };
        }
        if (text.includes("readGrokProfileValue")) {
          return true;
        }
        return 3;
      }),
      focus: jest.fn(async () => undefined),
      keyboard: {
        press: jest.fn(async () => undefined),
        type: jest.fn(async () => undefined),
      },
    };

    await fillGrokProfile(page as any, {
      firstName: "Ada",
      lastName: "Lovelace",
      password: "Passw0rd!",
    } as any, 1000);

    expect(page.focus).toHaveBeenNthCalledWith(1, "input[data-codex-grok-profile-index='0']", { timeout: 1000 });
    expect(page.focus).toHaveBeenNthCalledWith(2, "input[data-codex-grok-profile-index='1']", { timeout: 1000 });
    expect(page.focus).toHaveBeenNthCalledWith(3, "input[data-codex-grok-profile-index='2']", { timeout: 1000 });
    expect(page.keyboard.type).toHaveBeenNthCalledWith(1, "Ada", { delay: expect.any(Number) });
    expect(page.keyboard.type).toHaveBeenNthCalledWith(2, "Lovelace", { delay: expect.any(Number) });
    expect(page.keyboard.type).toHaveBeenNthCalledWith(3, "Passw0rd!", { delay: expect.any(Number) });
  });

  it("continues when no visible Grok human verification challenge exists", async () => {
    const page = {
      __flowDelayMs: 1,
      __assertNotStopped: jest.fn(async () => undefined),
      __recordRunEvent: jest.fn(async () => undefined),
      url: () => "https://accounts.x.ai/sign-up?redirect=grok-com",
      evaluate: jest.fn(async (fn: unknown) => {
        const text = String(fn);
        if (text.includes("cf-turnstile-response") || text.includes("challengeSelectors")) {
          return {
            status: "no_challenge",
            reason: "no_visible_challenge",
          };
        }
        return "";
      }),
    };

    await expect(waitForGrokHumanVerification(page as any, 1000)).resolves.toBeUndefined();
    expect(page.__recordRunEvent).not.toHaveBeenCalled();
    expect(page.evaluate).toHaveBeenCalledWith(expect.any(Function), 80);
  });

  it("keeps waiting when a visible Grok human verification challenge exists", async () => {
    const page = {
      __flowDelayMs: 1,
      __assertNotStopped: jest.fn(async () => undefined),
      evaluate: jest.fn(async (fn: unknown) => {
        const text = String(fn);
        if (text.includes("cf-turnstile-response") || text.includes("challengeSelectors")) {
          return {
            status: "pending",
            reason: "challenge_visible",
          };
        }
        return "";
      }),
    };

    await expect(waitForGrokHumanVerification(page as any, 1)).rejects.toThrow("x.ai 人机验证未显示成功");
    expect(page.evaluate).toHaveBeenCalled();
  });

  it("keeps waiting when Cloudflare challenge only appears as a CDP OOPIF target", async () => {
    const runEvents: Array<{ message: string; meta?: Record<string, unknown> }> = [];
    const cdpSession = {
      send: jest.fn(async (method: string) => {
        if (method === "Target.getTargets") {
          return {
            targetInfos: [
              {
                type: "iframe",
                url: "https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/g/turnstile/f/test/new/flexible?lang=auto",
              },
            ],
          };
        }
        return {};
      }),
      detach: jest.fn(async () => undefined),
    };
    const page = {
      __flowDelayMs: 1,
      __assertNotStopped: jest.fn(async () => undefined),
      __recordRunEvent: jest.fn(async (event: { message: string; meta?: Record<string, unknown> }) => {
        runEvents.push(event);
      }),
      url: () => "https://accounts.x.ai/sign-up?redirect=grok-com",
      context: () => ({
        browser: () => ({
          newBrowserCDPSession: jest.fn(async () => cdpSession),
        }),
      }),
      evaluate: jest.fn(async (fn: unknown) => {
        const text = String(fn);
        if (text.includes("cf-turnstile-response") || text.includes("challengeSelectors")) {
          return {
            status: "no_challenge",
            reason: "no_visible_challenge",
          };
        }
        return "";
      }),
    };

    await expect(waitForGrokHumanVerification(page as any, 1)).rejects.toThrow("x.ai 人机验证未显示成功");
    expect(cdpSession.send).toHaveBeenCalledWith("Target.getTargets");
    expect(runEvents.some((event) => event.meta?.reason === "challenge_cdp_target")).toBe(true);
  });

  it("waits for the Grok Turnstile token without clicking Cloudflare controls", async () => {
    let pollCount = 0;
    const runEvents: Array<{ message: string; meta?: Record<string, unknown> }> = [];
    const page = {
      __flowDelayMs: 1,
      __assertNotStopped: jest.fn(async () => undefined),
      __recordRunEvent: jest.fn(async (event: { message: string; meta?: Record<string, unknown> }) => {
        runEvents.push(event);
      }),
      url: () => "https://accounts.x.ai/sign-up?redirect=grok-com",
      evaluate: jest.fn(async (fn: unknown) => {
        const text = String(fn);
        if (text.includes("cf-turnstile-response") || text.includes("challengeSelectors")) {
          pollCount += 1;
          return pollCount > 1
            ? {
              status: "success",
              reason: "turnstile_response",
            }
            : {
              status: "pending",
              reason: "challenge_visible",
            };
        }
        return "";
      }),
      frames: () => [],
      mouse: {
        click: jest.fn(async () => undefined),
      },
    };

    await expect(waitForGrokHumanVerification(page as any, 1000)).resolves.toBeUndefined();
    expect(page.mouse.click).not.toHaveBeenCalled();
    expect(runEvents.some((event) => event.message.includes("Cloudflare"))).toBe(true);
  });

  it("clicks a visible Grok Turnstile response host without treating the click as success", async () => {
    const mouseClicks: Array<{ x: number; y: number }> = [];
    const page = {
      __flowDelayMs: 1,
      __assertNotStopped: jest.fn(async () => undefined),
      __recordRunEvent: jest.fn(async () => undefined),
      url: () => "https://accounts.x.ai/sign-up?redirect=grok-com",
      evaluate: jest.fn(async (fn: unknown) => {
        const text = String(fn);
        if (text.includes("getElementText")) {
          return {
            status: "pending",
            reason: "turnstile_response_host",
          };
        }
        if (text.includes("response.parentElement")) {
          return { x: 228, y: 468 };
        }
        return "";
      }),
      frames: () => [],
      $$: jest.fn(async () => []),
      mouse: {
        click: async (x: number, y: number) => {
          mouseClicks.push({ x, y });
        },
      },
    };

    await expect(waitForGrokHumanVerification(page as any, 1)).rejects.toThrow("x.ai 人机验证未显示成功");
    expect(mouseClicks).toEqual([{ x: 228, y: 468 }]);
  });

  it("waits for Cloudflare to refresh a second challenge after the first failure", async () => {
    const runEvents: Array<{ message: string; meta?: Record<string, unknown> }> = [];
    let challengePoll = 0;
    const page = {
      __flowDelayMs: 1,
      __assertNotStopped: jest.fn(async () => undefined),
      __recordRunEvent: jest.fn(async (event: { message: string; meta?: Record<string, unknown> }) => {
        runEvents.push(event);
      }),
      url: () => "https://accounts.x.ai/sign-up?redirect=grok-com",
      title: jest.fn(async () => "创建您的 Grok 账户 | Grok"),
      evaluate: jest.fn(async (fn: unknown) => {
        const text = String(fn);
        if (text.includes("feedback-reports") || text.includes("failurePattern")) {
          challengePoll += 1;
          if (challengePoll === 1) {
            return {
              status: "failure",
              reason: "turnstile_feedback_failure",
            };
          }
          return {
            status: "success",
            reason: "turnstile_response",
          };
        }
        if (text.includes("document.body?.innerText")) {
          return "完成注册";
        }
        return "";
      }),
    };

    await expect(waitForGrokHumanVerification(page as any, 1000)).resolves.toBeUndefined();
    expect(runEvents.some((event) => event.message.includes("等待自动刷新第二轮"))).toBe(true);
  });
});
