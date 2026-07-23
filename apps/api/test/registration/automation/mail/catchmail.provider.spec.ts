import { CatchMailProvider } from "../../../../src/registration/automation/mail/catchmail.provider";

describe("CatchMailProvider", () => {
  beforeEach(() => {
    CatchMailProvider.resetSharedStateForTests();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    CatchMailProvider.resetSharedStateForTests();
  });

  it("rotates catch-all domains when creating inboxes", async () => {
    const provider = createProvider();

    const first = await provider.createInbox();
    const second = await provider.createInbox();
    const third = await provider.createInbox();

    expect(first.email).toMatch(/^[a-z]{4,12}-[a-z]{4,12}-[a-z]{4,12}@yahoomailx\.eu\.cc$/);
    expect(second.email).toMatch(/^[a-z]{4,12}-[a-z]{4,12}-[a-z]{4,12}@protonmailz\.eu\.cc$/);
    expect(third.email).toMatch(/^[a-z]{4,12}-[a-z]{4,12}-[a-z]{4,12}@yahoomailx\.eu\.cc$/);
  });

  it("lists mailbox messages with the documented query", async () => {
    const provider = createProvider();
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({
      address: "test@yahoomailx.eu.cc",
      messages: [{ id: "message-1", subject: "Welcome" }],
    }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }) as any);

    await expect(provider.listMessages("test@yahoomailx.eu.cc")).resolves.toEqual([
      { id: "message-1", subject: "Welcome" },
    ]);
    const requestedUrl = new URL(String(fetchMock.mock.calls[0][0]));
    expect(requestedUrl.pathname).toBe("/api/v1/mailbox");
    expect(requestedUrl.searchParams.get("address")).toBe("test@yahoomailx.eu.cc");
    expect(requestedUrl.searchParams.get("page_size")).toBe("50");
  });

  it("reads message details using the mailbox address", async () => {
    const provider = createProvider();
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({
      id: "message/1",
      body: { text: "Your code is 123456" },
    }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }) as any);

    await expect(provider.getMessageDetail("test@yahoomailx.eu.cc", "message/1")).resolves.toEqual({
      id: "message/1",
      body: { text: "Your code is 123456" },
    });
    const requestedUrl = new URL(String(fetchMock.mock.calls[0][0]));
    expect(requestedUrl.pathname).toBe("/api/v1/message/message%2F1");
    expect(requestedUrl.searchParams.get("mailbox")).toBe("test@yahoomailx.eu.cc");
  });

  it("extracts a verification code from the message detail body", async () => {
    const provider = createProvider();
    jest.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({
        messages: [{
          id: "message-1",
          mailbox: "test@yahoomailx.eu.cc",
          from: "noreply@openai.com",
          subject: "OpenAI verification code",
          date: new Date().toISOString(),
        }],
      }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }) as any)
      .mockResolvedValueOnce(new Response(JSON.stringify({
        id: "message-1",
        mailbox: "test@yahoomailx.eu.cc",
        from: "noreply@openai.com",
        subject: "OpenAI verification code",
        date: new Date().toISOString(),
        body: {
          text: "Your verification code is 123456",
          html: "<p>Your verification code is <strong>123456</strong></p>",
        },
      }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }) as any);

    await expect(provider.getVerificationCode({
      account: { email: "test@yahoomailx.eu.cc", beforeIds: [] },
      timeoutMs: 5000,
      senderHint: "openai",
    })).resolves.toBe("123456");
  });

  it("requires at least one configured custom domain", async () => {
    const provider = new CatchMailProvider({
      catchmailApiBase: "https://api.catchmail.io",
      catchmailDomains: [],
      otpTimeoutMs: 1000,
      pollIntervalMs: 1000,
    });

    await expect(provider.createInbox()).rejects.toThrow("至少一个自定义域名");
  });
});

function createProvider(): CatchMailProvider {
  return new CatchMailProvider({
    catchmailApiBase: "https://api.catchmail.io",
    catchmailDomains: ["yahoomailx.eu.cc", "protonmailz.eu.cc"],
    otpTimeoutMs: 5000,
    pollIntervalMs: 1000,
  });
}
