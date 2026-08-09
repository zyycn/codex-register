import { MailProviderService } from "../../../src/registration/automation/mail-provider.service";
import { MailboxTerminalError } from "../../../src/registration/automation/mail/utils";

describe("MailProviderService", () => {
  const config = {
    providerId: "openai",
    mail: {
      provider: "mailpool",
    },
  } as any;

  it("maps terminal mailbox errors to cooldown handling via generic disposition policy", async () => {
    const resources = {
      applyMailInventory: jest.fn(),
      markMailboxPoolEntryUsedByEmail: jest.fn(),
      markMailboxPoolEntryCooldownByEmail: jest.fn().mockResolvedValue(undefined),
      markMailboxPoolDomainCooldownByEmail: jest.fn().mockResolvedValue(2),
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
    expect(resources.markMailboxPoolDomainCooldownByEmail).toHaveBeenCalledWith("alias@example.com", {
      cooldownMs: 30 * 60 * 1000,
      reason: "provider_policy_block",
    }, "openai");
    expect(resources.markMailboxPoolEntryCooldownByEmail).not.toHaveBeenCalled();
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
      markMailboxPoolEntryDisabledByEmail: jest.fn(),
    } as any;
    const service = new MailProviderService(resources);

    await expect(service.markMailboxCooldownOnTerminalError(config, { email: "alias@example.com" }, new Error("x")))
      .resolves.toBe(false);
    await expect(service.markMailboxCooldownOnTerminalError({
      mail: { provider: "cfworker" },
    } as any, { email: "alias@example.com" }, new MailboxTerminalError("provider_policy_block", {})))
      .resolves.toBe(false);
    await expect(service.markMailboxDisabledOnVerificationTimeout({
      mail: { provider: "cfworker" },
    } as any, { email: "alias@example.com" }, new Error("等待邮箱验证码超时: alias@example.com")))
      .resolves.toBe(false);

    expect(resources.markMailboxPoolEntryCooldownByEmail).not.toHaveBeenCalled();
    expect(resources.markMailboxPoolEntryDisabledByEmail).not.toHaveBeenCalled();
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
    }, "openai");
    expect(logger.warn).toHaveBeenCalledWith("邮箱命中 add-phone，已停用邮箱池条目", expect.objectContaining({
      email: "alias@example.com",
      reason: "phone_required",
    }));
  });

  it("updates OAuth mailbox pool entries by id instead of email", async () => {
    const resources = {
      applyMailInventory: jest.fn(),
      markOAuthMailboxPoolEntryUsedById: jest.fn().mockResolvedValue(undefined),
      markOAuthMailboxPoolEntryDisabledById: jest.fn().mockResolvedValue(undefined),
    } as any;
    const service = new MailProviderService(resources);

    await service.markMailboxUsed({
      providerId: "openai",
      mail: { provider: "oauth-mailpool" },
    } as any, { email: "same@example.com", poolEntryId: "entry-a" });

    await expect(service.markMailboxDisabledOnPhoneRequired(
      { providerId: "openai", mail: { provider: "oauth-mailpool" } } as any,
      { email: "same@example.com", poolEntryId: "entry-a" },
      new Error("OAuth 流程进入 add-phone（电话号码必填），当前实现未接入手机号验证"),
    )).resolves.toBe(true);

    expect(resources.markOAuthMailboxPoolEntryUsedById).toHaveBeenCalledWith("entry-a", "openai");
    expect(resources.markOAuthMailboxPoolEntryDisabledById).toHaveBeenCalledWith("entry-a", {
      reason: "phone_required",
    }, "openai");
  });

  it("disables the selected OAuth mailbox when the one-time-code entry is unavailable", async () => {
    const resources = {
      applyMailInventory: jest.fn(),
      markOAuthMailboxPoolEntryDisabledById: jest.fn().mockResolvedValue(undefined),
    } as any;
    const service = new MailProviderService(resources);

    await expect(service.markMailboxDisabledOnOAuthEmailOtpEntryUnavailable(
      { providerId: "openai", mail: { provider: "oauth-mailpool" } } as any,
      { email: "stuck@example.com", poolEntryId: "entry-stuck" },
      new Error("OAuth 验证码登录入口未稳定出现"),
    )).resolves.toBe(true);

    expect(resources.markOAuthMailboxPoolEntryDisabledById).toHaveBeenCalledWith("entry-stuck", {
      reason: "oauth_email_otp_entry_unavailable",
    }, "openai");
  });

  it("disables the selected OAuth mailbox when OpenAI reports account_deactivated", async () => {
    const resources = {
      applyMailInventory: jest.fn(),
      markOAuthMailboxPoolEntryDisabledById: jest.fn().mockResolvedValue(null),
      ensureOAuthMailboxPoolEntryDisabled: jest.fn().mockResolvedValue(undefined),
    } as any;
    const service = new MailProviderService(resources);

    await expect(service.markMailboxDisabledOnOpenAiAccountDeactivated(
      { providerId: "openai", mail: { provider: "oauth-mailpool" } } as any,
      { email: "deactivated@example.com", poolEntryId: "entry-deactivated" },
      new Error("OpenAI 账号已被停用（account_deactivated）"),
    )).resolves.toBe(true);

    expect(resources.markOAuthMailboxPoolEntryDisabledById).toHaveBeenCalledWith("entry-deactivated", {
      reason: "openai_account_deactivated",
    }, "openai");
    expect(resources.ensureOAuthMailboxPoolEntryDisabled).toHaveBeenCalledWith({
      id: "entry-deactivated",
      email: "deactivated@example.com",
      reason: "openai_account_deactivated",
      providerId: "openai",
    });
  });

  it("disables the selected OAuth mailbox when OpenAI reports email_already_in_use", async () => {
    const resources = {
      applyMailInventory: jest.fn(),
      markOAuthMailboxPoolEntryDisabledById: jest.fn().mockResolvedValue(undefined),
    } as any;
    const service = new MailProviderService(resources);

    await expect(service.markMailboxDisabledOnOpenAiEmailAlreadyInUse(
      { providerId: "openai", mail: { provider: "oauth-mailpool" } } as any,
      { email: "used@example.com", poolEntryId: "entry-used" },
      new Error("OpenAI 邮箱已被使用（email_already_in_use）"),
    )).resolves.toBe(true);

    expect(resources.markOAuthMailboxPoolEntryDisabledById).toHaveBeenCalledWith("entry-used", {
      reason: "openai_email_already_in_use",
    }, "openai");
  });

  it("disables a mailpool mailbox when verification code times out", async () => {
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

    await expect(service.markMailboxDisabledOnVerificationTimeout(
      config,
      { email: "alias@example.com" },
      new Error("等待邮箱验证码超时: alias@example.com"),
      logger,
    )).resolves.toBe(true);

    expect(resources.markMailboxPoolEntryDisabledByEmail).toHaveBeenCalledWith("alias@example.com", {
      reason: "mailbox_code_timeout",
    }, "openai");
    expect(logger.warn).toHaveBeenCalledWith("邮箱验证码持续未到，已停用邮箱池条目", expect.objectContaining({
      email: "alias@example.com",
      reason: "mailbox_code_timeout",
    }));
  });
});
