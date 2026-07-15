import { CFWorkerProvider } from "../../../../src/registration/automation/mail/cfworker.provider";
import { generateReadableLocalPart } from "../../../../src/registration/automation/mail/utils";

describe("CFWorkerProvider", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("does not repeat readable local parts within the running process", async () => {
    const values = new Set<string>();

    for (let index = 0; index < 200; index += 1) {
      const value = await generateReadableLocalPart();
      expect(value).toMatch(/^[a-z]{4,12}-[a-z]{4,12}-[a-z]{4,12}$/);
      expect(values.has(value)).toBe(false);
      values.add(value);
    }
  });

  it("uses readable word slugs when creating self-built inboxes", async () => {
    const provider = new CFWorkerProvider({
      apiBase: "https://cfworker.test",
      adminPassword: "secret",
      domain: "example.com",
      otpTimeoutMs: 1000,
      pollIntervalMs: 100,
    });

    const fetchMock = jest
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.includes("/admin/new_address")) {
          const body = JSON.parse(String(init?.body || "{}"));
          expect(body.name).toMatch(/^[a-z]{4,12}-[a-z]{4,12}-[a-z]{4,12}$/);
          expect(body.name).not.toMatch(/^[a-z0-9]{10}$/);
          return new Response(JSON.stringify({ address: `${body.name}@example.com` }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }) as any;
        }

        if (url.includes("/admin/mails")) {
          return new Response(JSON.stringify({ results: [] }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }) as any;
        }

        throw new Error(`unexpected fetch ${url}`);
      });

    const account = await provider.createInbox();

    expect(account.email).toMatch(/^[a-z]{4,12}-[a-z]{4,12}-[a-z]{4,12}@example\.com$/);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://cfworker.test/admin/new_address",
      expect.objectContaining({
        body: expect.stringContaining("\"enablePrefix\":false"),
      }),
    );
  });

  it("retries with a new readable slug when the self-built inbox already exists", async () => {
    const provider = new CFWorkerProvider({
      apiBase: "https://cfworker.test",
      adminPassword: "secret",
      domain: "example.com",
      otpTimeoutMs: 1000,
      pollIntervalMs: 100,
    });
    const attemptedNames: string[] = [];

    jest
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.includes("/admin/new_address")) {
          const body = JSON.parse(String(init?.body || "{}"));
          attemptedNames.push(body.name);
          if (attemptedNames.length === 1) {
            return new Response(JSON.stringify({ error: "address already exists" }), {
              status: 409,
              headers: { "content-type": "application/json" },
            }) as any;
          }
          return new Response(JSON.stringify({ address: `${body.name}@example.com` }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }) as any;
        }

        if (url.includes("/admin/mails")) {
          return new Response(JSON.stringify({ results: [] }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }) as any;
        }

        throw new Error(`unexpected fetch ${url}`);
      });

    const account = await provider.createInbox();

    expect(attemptedNames).toHaveLength(2);
    expect(attemptedNames[0]).not.toBe(attemptedNames[1]);
    expect(account.email).toBe(`${attemptedNames[1]}@example.com`);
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
