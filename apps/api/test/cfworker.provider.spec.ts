import { CFWorkerProvider } from "../src/automation/mail/cfworker.provider";

describe("CFWorkerProvider", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("retries empty JSON responses before returning payload", async () => {
    const provider = new CFWorkerProvider({
      apiBase: "https://cfworker.test",
      adminPassword: "secret",
      domain: "example.com",
      otpTimeoutMs: 1000,
      pollIntervalMs: 100,
    });

    const fetchMock = jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("", {
        status: 200,
        headers: { "content-type": "text/plain" },
      }) as any)
      .mockResolvedValueOnce(new Response(JSON.stringify({ results: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }) as any);

    const payload = await (provider as any).requestJson("/admin/mails?limit=20&offset=0", {
      method: "GET",
    });

    expect(payload).toEqual({ results: [] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("fails fast when the inbox receives a terminal policy warning", async () => {
    const provider = new CFWorkerProvider({
      apiBase: "https://cfworker.test",
      adminPassword: "secret",
      domain: "example.com",
      otpTimeoutMs: 1000,
      pollIntervalMs: 100,
    });

    const listMails = jest.spyOn(provider, "listMails").mockResolvedValue([
      {
        id: 429,
        sendEmail: "noreply@simplelogin.io",
        toEmail: "alias@example.com",
        subject: "Several accounts created for OpenAI",
        text: [
          "You have tried to register multiple times to OpenAI, and this is against the terms of service of SimpleLogin.",
          "If you continue registering multiple accounts to a single service we will have to disable your account.",
        ].join("\n"),
      },
    ]);

    await expect(
      provider.getVerificationCode({
        account: {
          email: "alias@example.com",
          beforeIds: [],
        },
        timeoutMs: 1000,
        senderHint: "openai",
        emailHint: "alias@example.com",
      }),
    ).rejects.toThrow("邮箱出现终态邮件");

    expect(listMails).toHaveBeenCalledTimes(1);
  });
});
