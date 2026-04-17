import { MailPoolProvider } from "../src/automation/mail/mailpool.provider";

const buildConfig = (mailPoolEmail: string) => ({
  mailPoolEmail,
  apiBase: "https://cfworker.test",
  adminEmail: "admin@example.com",
  adminPassword: "secret",
  adminToken: "",
  domain: "example.com",
  subdomain: "",
  otpTimeoutMs: 1000,
  pollIntervalMs: 500,
});

describe("MailPoolProvider", () => {
  afterEach(() => {
    MailPoolProvider.resetSharedStateForTests();
  });

  it("reserves pool emails across provider instances", async () => {
    const providerA = new MailPoolProvider(buildConfig("alpha@example.com\nbeta@example.com"));
    const providerB = new MailPoolProvider(buildConfig("alpha@example.com\nbeta@example.com"));
    const sharedReader = {
      ensureConfigured: jest.fn(),
      getCurrentIds: jest.fn().mockResolvedValue([]),
      getVerificationCode: jest.fn(),
    };
    (providerA as any).mailReader = sharedReader;
    (providerB as any).mailReader = sharedReader;

    const [accountA, accountB] = await Promise.all([
      providerA.createInbox(),
      providerB.createInbox(),
    ]);

    expect(new Set([accountA.email, accountB.email])).toEqual(new Set(["alpha@example.com", "beta@example.com"]));
  });

  it("releases a pool email after the run finishes", async () => {
    const providerA = new MailPoolProvider(buildConfig("alpha@example.com"));
    const providerB = new MailPoolProvider(buildConfig("alpha@example.com"));
    const sharedReader = {
      ensureConfigured: jest.fn(),
      getCurrentIds: jest.fn().mockResolvedValue([]),
      getVerificationCode: jest.fn(),
    };
    (providerA as any).mailReader = sharedReader;
    (providerB as any).mailReader = sharedReader;

    const accountA = await providerA.createInbox();
    await providerA.releaseInbox(accountA);
    const accountB = await providerB.createInbox();

    expect(accountA.email).toBe("alpha@example.com");
    expect(accountB.email).toBe("alpha@example.com");
  });

  it("delegates verification code lookup to the self-built inbox", async () => {
    const provider = new MailPoolProvider(buildConfig("alpha@example.com"));
    const sharedReader = {
      ensureConfigured: jest.fn(),
      getCurrentIds: jest.fn().mockResolvedValue([]),
      getVerificationCode: jest.fn().mockResolvedValue("123456"),
    };
    (provider as any).mailReader = sharedReader;

    const account = await provider.createInbox();
    const code = await provider.getVerificationCode({
      account,
      timeoutMs: 1000,
    });

    expect(code).toBe("123456");
    expect(sharedReader.getVerificationCode).toHaveBeenCalledWith(expect.objectContaining({
      account: expect.objectContaining({ email: "" }),
      emailHint: "alpha@example.com",
    }));
  });

  it("uses the shared inbox context when reserving a pool email", async () => {
    const provider = new MailPoolProvider(buildConfig("alpha@example.com"));
    const sharedReader = {
      ensureConfigured: jest.fn(),
      getCurrentIds: jest.fn().mockResolvedValue(["msg-1"]),
      getVerificationCode: jest.fn(),
    };
    (provider as any).mailReader = sharedReader;

    const account = await provider.createInbox();

    expect(sharedReader.getCurrentIds).toHaveBeenCalledWith("");
    expect(account).toEqual(expect.objectContaining({
      email: "alpha@example.com",
      accountId: "alpha@example.com",
      beforeIds: ["msg-1"],
      forwardAccount: expect.objectContaining({
        email: "",
        accountId: "shared-admin-inbox",
        beforeIds: ["msg-1"],
      }),
    }));
  });
});
