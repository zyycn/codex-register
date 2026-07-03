import { openAiChatgptDriver } from "../src/automation/sources/openai-chatgpt.driver";
import { __test__ } from "../src/automation/sources/openai-chatgpt/flow";

describe("OpenAI ChatGPT source driver", () => {
  it("declares the reusable run plan with optional SMS preacquisition", () => {
    expect(openAiChatgptDriver.buildRunPlan({
      sms: { provider: "none" },
    } as any, "run")).toEqual({
      stages: [
        "identity",
        "mailbox",
        "browser-session",
        "source-flow",
        "mailbox-success",
        "resource-release",
      ],
    });

    expect(openAiChatgptDriver.buildRunPlan({
      sms: { provider: "sms-pool" },
    } as any, "run")).toEqual({
      stages: [
        "identity",
        "sms-preflight",
        "mailbox",
        "browser-session",
        "source-flow",
        "mailbox-success",
        "resource-release",
      ],
    });
  });

  it("marks oauth-only as unsupported so the pipeline can fail fast", () => {
    expect(openAiChatgptDriver.buildRunPlan({} as any, "oauth-only")).toEqual({
      stages: [
        "identity",
        "resource-release",
      ],
    });
  });

  it("parses ChatGPT session payloads from access token claims", () => {
    const payload = __test__.parseOpenAiChatgptSessionPayload({
      accessToken: buildJwt({
        exp: Math.floor(Date.now() / 1000) + 3600,
        email: "claim@example.com",
        "https://api.openai.com/auth": {
          chatgpt_account_id: "chatgpt-account-1",
        },
        "https://api.openai.com/profile": {
          email: "profile@example.com",
        },
      }),
      user: {
        email: "user@example.com",
      },
    });

    expect(payload.email).toBe("user@example.com");
    expect(payload.accountId).toBe("chatgpt-account-1");
    expect(payload.expiresIn).toBeGreaterThan(0);
  });

  it("normalizes workspace ids from lines and commas", () => {
    expect(__test__.parseWorkspaceIds(" ws-1,\nws-2\nws-1 ,, ws-3 ")).toEqual([
      "ws-1",
      "ws-2",
      "ws-3",
    ]);
  });
});

function buildJwt(payload: Record<string, unknown>): string {
  return [
    encodeBase64Url({ alg: "none", typ: "JWT" }),
    encodeBase64Url(payload),
    "",
  ].join(".");
}

function encodeBase64Url(value: Record<string, unknown>): string {
  return Buffer
    .from(JSON.stringify(value), "utf8")
    .toString("base64url");
}
