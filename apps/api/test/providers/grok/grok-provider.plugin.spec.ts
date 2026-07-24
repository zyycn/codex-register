import { GrokProviderPlugin } from "../../../src/providers/grok/grok-provider.plugin";

describe("GrokProviderPlugin credential completion", () => {
  it("persists the OAuth credential without automatically probing API access", async () => {
    const accounts = {
      saveOAuthCredential: jest.fn(async () => "account-1"),
    };
    const plugin = new GrokProviderPlugin(accounts as any, {} as any);

    await expect(plugin.save({
      source: "grok",
      kind: "oauth",
      flowId: "oauth-only",
      sourceAccountId: "account-1",
      runId: "run-1",
      email: "grok@example.com",
      runStatus: "completed",
      startedAt: "2026-07-14T00:00:00Z",
      finishedAt: "2026-07-14T00:01:00Z",
      errorText: null,
      payload: {
        password: "password-secret",
        ssoCookie: "sso-secret",
        accessToken: "access-secret",
        refreshToken: "refresh-secret",
        idToken: "id-secret",
        tokenType: "Bearer",
        expiresIn: 21600,
        expiresAt: "2026-07-15T00:00:00Z",
        clientId: "client-id",
        scope: "scope",
        baseUrl: "https://cli-chat-proxy.grok.com/v1",
        headers: {},
      },
    })).resolves.toEqual({ sourceAccountId: "account-1" });

    expect(accounts.saveOAuthCredential).toHaveBeenCalledWith(expect.objectContaining({
      accessToken: "access-secret",
      baseUrl: "https://cli-chat-proxy.grok.com/v1",
    }));
  });

  it("routes saved Grok OAuth credentials to the selected delivery target", async () => {
    const deliveries = {
      uploadSub2Api: jest.fn().mockResolvedValue({ ok: true, count: 1, message: "sub2api" }),
      uploadCpr: jest.fn().mockResolvedValue({ ok: true, count: 1, message: "cpr" }),
    };
    const plugin = new GrokProviderPlugin({} as any, deliveries as any);
    const snapshot = {
      source: "grok" as const,
      kind: "oauth" as const,
      flowId: "oauth-only",
      sourceAccountId: "account-1",
      runId: "run-1",
      email: "grok@example.com",
      payload: {},
    };

    await expect(plugin.deliver({
      snapshot,
      sourceAccountId: "account-1",
      target: "cpr",
    })).resolves.toEqual({ ok: true, count: 1, message: "cpr" });

    expect(deliveries.uploadCpr).toHaveBeenCalledWith({ accountIds: ["account-1"] });
    expect(deliveries.uploadSub2Api).not.toHaveBeenCalled();
  });
});
