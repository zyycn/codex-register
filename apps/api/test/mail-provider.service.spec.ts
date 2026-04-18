import { MailProviderService } from "../src/automation/mail-provider.service";
import { MailboxTerminalError } from "../src/automation/mail/utils";

describe("MailProviderService", () => {
  const config = {
    mail: {
      provider: "mailpool",
    },
  } as any;

  it("maps terminal mailbox errors to cooldown handling via generic disposition policy", async () => {
    const resources = {
      applyMailInventory: jest.fn(),
      markMailboxPoolEntryUsedByEmail: jest.fn(),
      markMailboxPoolEntryCooldownByEmail: jest.fn().mockResolvedValue(undefined),
    } as any;
    const service = new MailProviderService(resources);
    const logger = {
      warn: jest.fn(),
    } as any;
    const error = new MailboxTerminalError("provider_policy_block", {
      subject: "Several accounts created for OpenAI",
      from: "noreply@simplelogin.io",
      to: "alias@example.com",
    });

    await expect(service.markMailboxCooldownOnTerminalError(config, { email: "alias@example.com" }, error, logger))
      .resolves.toBe(true);
    expect(resources.markMailboxPoolEntryCooldownByEmail).toHaveBeenCalledWith("alias@example.com", {
      cooldownMs: 30 * 60 * 1000,
      reason: "provider_policy_block",
    });
    expect(logger.warn).toHaveBeenCalledWith("邮箱命中风控告警，已进入 30 分钟冷却", expect.objectContaining({
      email: "alias@example.com",
      reason: "provider_policy_block",
      cooldownMinutes: 30,
    }));
  });

  it("skips cooldown for non-terminal errors or unsupported providers", async () => {
    const resources = {
      applyMailInventory: jest.fn(),
      markMailboxPoolEntryUsedByEmail: jest.fn(),
      markMailboxPoolEntryCooldownByEmail: jest.fn(),
    } as any;
    const service = new MailProviderService(resources);

    await expect(service.markMailboxCooldownOnTerminalError(config, { email: "alias@example.com" }, new Error("x")))
      .resolves.toBe(false);
    await expect(service.markMailboxCooldownOnTerminalError({
      mail: { provider: "cfworker" },
    } as any, { email: "alias@example.com" }, new MailboxTerminalError("provider_policy_block", {})))
      .resolves.toBe(false);

    expect(resources.markMailboxPoolEntryCooldownByEmail).not.toHaveBeenCalled();
  });

  it("disables a mailpool mailbox on add-phone failures", async () => {
    const resources = {
      applyMailInventory: jest.fn(),
      markMailboxPoolEntryUsedByEmail: jest.fn(),
      markMailboxPoolEntryCooldownByEmail: jest.fn(),
      markMailboxPoolEntryDisabledByEmail: jest.fn().mockResolvedValue(undefined),
    } as any;
    const service = new MailProviderService(resources);
    const logger = {
      warn: jest.fn(),
    } as any;

    await expect(service.markMailboxDisabledOnPhoneRequired(
      config,
      { email: "alias@example.com" },
      new Error("OAuth 流程进入 add-phone（电话号码必填），当前实现未接入手机号验证"),
      logger,
    )).resolves.toBe(true);

    expect(resources.markMailboxPoolEntryDisabledByEmail).toHaveBeenCalledWith("alias@example.com", {
      reason: "phone_required",
    });
    expect(logger.warn).toHaveBeenCalledWith("邮箱命中 add-phone，已停用邮箱池条目", expect.objectContaining({
      email: "alias@example.com",
      reason: "phone_required",
    }));
  });
});
