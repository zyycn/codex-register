import {
  buildGrokSsoInjectPayload,
  buildWebchat2ApiInjectUrl,
  uploadGrokSsoToWebchat2Api,
} from "../../../src/integrations/grok/webchat2api.service";

describe("Grok webchat2api publisher", () => {
  it("builds the FlowPilot-compatible SSO inject payload", () => {
    expect(buildGrokSsoInjectPayload("sso-cookie-value")).toEqual({
      accounts: [{
        token: "sso-cookie-value",
        provider: "grok",
        type: "sso",
      }],
      strategy: "merge",
      source_id: "flowpilot-grok-sso",
      source_name: "FlowPilot Grok SSO",
      provider: "grok",
    });
  });

  it("normalizes the target URL to the remote account inject endpoint", () => {
    expect(buildWebchat2ApiInjectUrl("webchat.example.com/admin")).toBe(
      "https://webchat.example.com/api/remote-account/inject",
    );
    expect(buildWebchat2ApiInjectUrl("https://webchat.example.com/base/path")).toBe(
      "https://webchat.example.com/api/remote-account/inject",
    );
    expect(buildWebchat2ApiInjectUrl("http://localhost:3000/admin")).toBe(
      "http://localhost:3000/api/remote-account/inject",
    );
    expect(() => buildWebchat2ApiInjectUrl("http://webchat.example.com/admin")).toThrow(
      "webchat2api HTTP 地址仅允许 localhost",
    );
  });

  it("posts Grok SSO with the bearer admin key", async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: "OK",
      text: jest.fn().mockResolvedValue(JSON.stringify({ code: 0, message: "ok" })),
    });

    const result = await uploadGrokSsoToWebchat2Api({
      baseUrl: "https://webchat.example.com/admin",
      adminKey: "admin-key",
      ssoCookie: "sso-cookie-value",
      fetchImpl,
    });

    expect(fetchImpl).toHaveBeenCalledWith(
      "https://webchat.example.com/api/remote-account/inject",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: "Bearer admin-key",
        }),
        body: JSON.stringify(buildGrokSsoInjectPayload("sso-cookie-value")),
      }),
    );
    expect(result).toEqual(expect.objectContaining({
      endpointUrl: "https://webchat.example.com/api/remote-account/inject",
      message: "ok",
    }));
  });

  it("rejects missing config and webchat2api error envelopes", async () => {
    await expect(uploadGrokSsoToWebchat2Api({
      baseUrl: "",
      adminKey: "admin-key",
      ssoCookie: "sso",
      fetchImpl: jest.fn(),
    })).rejects.toThrow("缺少 webchat2api 地址");

    await expect(uploadGrokSsoToWebchat2Api({
      baseUrl: "https://webchat.example.com",
      adminKey: "",
      ssoCookie: "sso",
      fetchImpl: jest.fn(),
    })).rejects.toThrow("缺少 webchat2api 管理密钥");

    await expect(uploadGrokSsoToWebchat2Api({
      baseUrl: "https://webchat.example.com",
      adminKey: "admin-key",
      ssoCookie: "",
      fetchImpl: jest.fn(),
    })).rejects.toThrow("缺少 Grok SSO Cookie");

    await expect(uploadGrokSsoToWebchat2Api({
      baseUrl: "https://webchat.example.com",
      adminKey: "admin-key",
      ssoCookie: "sso",
      fetchImpl: jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        statusText: "OK",
        text: jest.fn().mockResolvedValue(JSON.stringify({ code: 401, message: "bad token" })),
      }),
    })).rejects.toThrow("webchat2api SSO 上传失败：bad token");
  });
});
