import type { AutomationSourceDriverContext } from "../src/automation/sources/types";
import { grokDriver, runGrokFlow } from "../src/automation/sources/grok.driver";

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

  it("fills profile fields by visible input order without reusing the first text field", async () => {
    let state: "email" | "verification" | "profile" | "signed_in" = "email";
    let emailValue = "";
    const profileValues = ["", "", ""];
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
      },
      focus: jest.fn(async () => undefined),
      $: jest.fn(async () => ({
        isVisible: async () => true,
        click: async () => {
          if (state === "email") {
            state = "verification";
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
          if (state === "profile") {
            state = "signed_in";
            return true;
          }
          return true;
        }
        if (text.includes("targetInputs")) {
          state = "profile";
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
          return "no_challenge";
        }
        if (text.includes("document.body?.innerText")) {
          return "";
        }
        if (text.includes("fillProfileInputAtIndex")) {
          const payload = arg as { index: number; value: string };
          profileValues[payload.index] = payload.value;
          return true;
        }
        if (text.includes("collectVisibleProfileInputs")) {
          return profileValues.length;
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
});
