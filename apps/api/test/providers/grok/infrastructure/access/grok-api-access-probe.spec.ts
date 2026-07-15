import { Response } from "undici";

import { probeGrokApiAccess } from "../../../../../src/providers/grok/infrastructure/access/grok-api-access-probe.service";

describe("probeGrokApiAccess", () => {
  it("uses the Sub2API Grok Responses probe contract and accepts a completed stream", async () => {
    const fetchImpl = jest.fn(async () => new Response([
      "data: {\"type\":\"response.output_text.delta\",\"delta\":\"ok\"}",
      "",
      "data: {\"type\":\"response.completed\"}",
      "",
    ].join("\n"), { status: 200 }));

    await expect(probeGrokApiAccess({
      accessToken: "access-secret",
      baseUrl: "https://cli-chat-proxy.grok.com/v1",
    }, { fetchImpl })).resolves.toEqual({
      status: "normal",
      message: "Grok Responses API 测试通过",
    });

    expect(fetchImpl).toHaveBeenCalledWith(
      "https://cli-chat-proxy.grok.com/v1/responses",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer access-secret",
          "User-Agent": "sub2api-grok/1.0",
          "X-Grok-Client-Version": "0.2.93",
        }),
        body: JSON.stringify({ model: "grok-4.5", input: "hi", stream: true }),
      }),
    );
  });

  it("marks the exact Grok permission-denied 403 as no permission", async () => {
    const fetchImpl = jest.fn(async () => new Response(JSON.stringify({
      code: "permission-denied",
      error: "Access to the chat endpoint is denied.",
    }), { status: 403 }));

    const result = await probeGrokApiAccess({
      accessToken: "access-secret",
      baseUrl: "https://cli-chat-proxy.grok.com/v1",
    }, { fetchImpl });

    expect(result.status).toBe("no-permission");
    expect(result.message).toContain("Grok Responses API returned 403");
    expect(result.message).toContain("permission-denied");
  });

  it.each([
    [403, "{\"code\":\"account-disabled\"}"],
    [429, "{\"error\":\"rate limited\"}"],
    [500, "upstream unavailable"],
  ])("keeps HTTP %s failures distinct from permission denial", async (status, body) => {
    const fetchImpl = jest.fn(async () => new Response(body, { status }));

    await expect(probeGrokApiAccess({
      accessToken: "access-secret",
      baseUrl: "https://cli-chat-proxy.grok.com/v1",
    }, { fetchImpl })).resolves.toEqual(expect.objectContaining({
      status: "test-failed",
    }));
  });

  it("recognizes permission denial from a Sub2API-style SSE error event", async () => {
    const fetchImpl = jest.fn(async () => new Response(
      "data: {\"type\":\"error\",\"error\":\"Grok Responses API returned 403: {\\\"code\\\":\\\"permission-denied\\\",\\\"error\\\":\\\"Access to the chat endpoint is denied.\\\"}\"}\n\n",
      { status: 200 },
    ));

    await expect(probeGrokApiAccess({
      accessToken: "access-secret",
      baseUrl: "https://cli-chat-proxy.grok.com/v1",
    }, { fetchImpl })).resolves.toEqual(expect.objectContaining({
      status: "no-permission",
    }));
  });

  it("does not report normal when the stream ends without completion", async () => {
    const fetchImpl = jest.fn(async () => new Response(
      "data: {\"type\":\"response.output_text.delta\",\"delta\":\"partial\"}\n\n",
      { status: 200 },
    ));

    await expect(probeGrokApiAccess({
      accessToken: "access-secret",
      baseUrl: "https://cli-chat-proxy.grok.com/v1",
    }, { fetchImpl })).resolves.toEqual({
      status: "test-failed",
      message: "Grok Responses API 流未返回 response.completed",
    });
  });
});
