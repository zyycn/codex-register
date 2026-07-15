import type {
  ActivationLease,
  SmsActivation,
  SmsActivationBroker,
  SmsProvider,
  SmsVerificationCode,
  SmsWaitForCodeOptions,
} from "./provider";

const DEFAULT_CANCEL_AND_WITHDRAW_MIN_AGE_MS = 0;
const DEFAULT_MAX_SUCCESSFUL_USES_PER_ACTIVATION = 3;
const MAX_PROVIDER_ACTIVATION_ACQUIRE_ATTEMPTS = 12;
export const SMS_ACTIVATION_BLOCKED_STATUS = "blocked";

export type SmsBindingDraft = {
  provider: string;
  activationId: string;
  phoneNumber: string;
  email: string;
  runId: string;
  round: number;
};

export type SmsBindingSuccess = {
  provider: string;
  activationId: string;
  phoneNumber: string;
  email: string;
  runId: string;
  accountId: string;
  tokenPresent: boolean;
  round: number;
};

export type SmsActivationBindingStore = {
  getUsage?(binding: {
    provider: string;
    activationId: string;
  }): Promise<{ successfulTokenBindings: number }>;
  getCooldownReadyActivation?(
    provider: string,
    ignoredActivationIds?: readonly string[],
  ): Promise<{ activationId: string; phoneNumber: string; round: number; nodeProxy?: string | null } | null>;
  getPreferredReusableActivation?(
    provider: string,
    preferredPhoneNumber: string,
    ignoredActivationIds?: readonly string[],
    maxSuccessfulTokenBindings?: number,
  ): Promise<{ activationId: string; phoneNumber: string; round: number; nodeProxy?: string | null } | null>;
  getActivationNodeProxy?(binding: {
    provider: string;
    activationId: string;
  }): Promise<string | null>;
  setActivationNodeProxy?(binding: {
    provider: string;
    activationId: string;
    phoneNumber: string;
    nodeProxy: string;
  }): Promise<void>;
  recordAttempt?(binding: SmsBindingDraft): Promise<void>;
  confirmSuccess?(binding: SmsBindingSuccess): Promise<{ successfulTokenBindings: number; confirmed: boolean }>;
  markActivationClosed?(binding: {
    provider: string;
    activationId: string;
    status: "archived" | "cancelled" | typeof SMS_ACTIVATION_BLOCKED_STATUS;
  }): Promise<void>;
  rememberClosedActivation?(binding: {
    provider: string;
    activationId: string;
    phoneNumber: string;
    status: "archived" | "cancelled" | typeof SMS_ACTIVATION_BLOCKED_STATUS;
  }): Promise<void>;
  markActivationCooldown?(binding: {
    provider: string;
    activationId: string;
    cooldownUntil: Date;
  }): Promise<void>;
};

type ActivationAttemptOutcome = "success" | "failed";

type ActivationUsage = {
  activationId: string;
  phoneNumber: string;
  activatedAt: Date;
  successCount: number;
  failureCount: number;
};

export type SmsActivationIdentity = {
  provider: string;
  activationId: string;
  phoneNumber: string;
};

type AttemptRecord = {
  activationId: string;
  phoneNumber: string;
  round: number;
};

export type ActivationBrokerOptions = {
  maxSuccessfulUsesPerActivation?: number;
  preferredPhoneNumber?: string | null;
};

function normalizeMaxSuccessfulUsesPerActivation(value: unknown): number {
  const parsed = Math.round(Number(value));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_MAX_SUCCESSFUL_USES_PER_ACTIVATION;
}

function normalizePhoneNumberDigits(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "");
}

function getExpiryTime(expiresAt?: Date): number | null {
  if (!expiresAt) {
    return null;
  }
  const timestamp = expiresAt.getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
}

function getActivationAgeMs(activatedAt?: Date): number | null {
  if (!activatedAt) {
    return null;
  }
  const timestamp = activatedAt.getTime();
  return Number.isFinite(timestamp) ? Date.now() - timestamp : null;
}

function getActivationStartedAt(activation: SmsActivation): Date {
  const timestamp = activation.activationTime?.getTime();
  return timestamp != null && Number.isFinite(timestamp) ? new Date(timestamp) : new Date();
}

export class ActivationBroker<
  Activation extends SmsActivation = SmsActivation,
  Verification extends SmsVerificationCode = SmsVerificationCode,
> implements SmsActivationBroker {
  private currentActivation: Activation | null = null;
  private needsAnotherSms = false;
  private attemptActive = false;
  private round = 0;
  private usage: ActivationUsage | null = null;
  private readonly attemptRecords = new Map<string, AttemptRecord>();
  private readonly ignoredRestoredActivationIds = new Set<string>();
  private acquisitionQueue = Promise.resolve();
  private attemptCompletionWaiters: Array<() => void> = [];
  private activationDisposal: Promise<void> | null = null;
  private activationDisposalError: unknown = null;
  private readonly maxSuccessfulUsesPerActivation: number;
  private readonly preferredPhoneNumber: string;

  constructor(
    private readonly provider: SmsProvider<Activation, Verification>,
    private readonly bindingStore: SmsActivationBindingStore | null = null,
    private readonly providerName = "sms",
    options: ActivationBrokerOptions = {},
  ) {
    this.maxSuccessfulUsesPerActivation = normalizeMaxSuccessfulUsesPerActivation(
      options.maxSuccessfulUsesPerActivation,
    );
    this.preferredPhoneNumber = normalizePhoneNumberDigits(options.preferredPhoneNumber);
  }

  async getActivation(): Promise<ActivationLease> {
    return this.withAcquisitionLock(async () => {
      if (this.activationDisposal) {
        await this.activationDisposal;
      }
      if (this.activationDisposalError) {
        const error = this.activationDisposalError;
        this.activationDisposalError = null;
        throw error;
      }
      await this.waitForAttemptSlot();

      if (!this.currentActivation || this.isExpired(this.currentActivation)) {
        const activation = await this.requestUsableActivation();
        await this.activate(activation);
        this.startAttempt();
        return this.buildLease(
          activation,
          !activation.reusedExisting,
          Boolean(activation.requiresAnotherSms),
        );
      }

      let requestedAnotherSms = false;
      if (this.needsAnotherSms) {
        if (this.isExpired(this.currentActivation)) {
          const activation = await this.requestUsableActivation();
          await this.activate(activation);
          this.startAttempt();
          return this.buildLease(activation, !activation.reusedExisting, false);
        }

        this.needsAnotherSms = false;
        this.round += 1;
        if (this.round > this.maxSuccessfulUsesPerActivation) {
          this.provider.ignoreActivation?.(this.currentActivation.activationId);
          const activation = await this.replaceCurrentActivation();
          this.startAttempt();
          return this.buildLease(
            activation,
            !activation.reusedExisting,
            Boolean(activation.requiresAnotherSms),
          );
        }
        requestedAnotherSms = true;
      }

      this.startAttempt();
      return this.buildLease(this.currentActivation, false, requestedAnotherSms);
    });
  }

  async markAsSucceed(context: {
    runId?: string;
    email?: string;
    accountId?: string;
    tokenPresent?: boolean;
  } = {}): Promise<void> {
    const activation = this.currentActivation;
    if (activation && context.runId && context.email) {
      this.rememberAttempt(context.runId, context.email, {
        activationId: activation.activationId,
        phoneNumber: activation.phoneNumber,
        round: this.round,
      });
      await this.recordAttempt({
        activationId: activation.activationId,
        phoneNumber: activation.phoneNumber,
        email: context.email,
        runId: context.runId,
        round: this.round,
      });
    }
    if (activation && context.runId && context.email && context.accountId) {
      await this.confirmAccountSuccess({
        runId: context.runId,
        email: context.email,
        accountId: context.accountId,
        tokenPresent: Boolean(context.tokenPresent),
      });
    }
    await this.finishAttempt("success");
  }

  async recordAttempt(context: {
    runId: string;
    email: string;
    activationId: string;
    phoneNumber: string;
    round: number;
  }): Promise<void> {
    this.rememberAttempt(context.runId, context.email, {
      activationId: context.activationId,
      phoneNumber: context.phoneNumber,
      round: context.round,
    });
    await this.bindingStore?.recordAttempt?.({
      provider: this.providerName,
      activationId: context.activationId,
      phoneNumber: context.phoneNumber,
      email: context.email,
      runId: context.runId,
      round: context.round,
    });
  }

  async markAsFailed(rotate = false): Promise<void> {
    if (!this.attemptActive) {
      return;
    }
    await this.finishAttempt("failed", rotate);
  }

  async releaseAttempt(): Promise<void> {
    if (!this.attemptActive) {
      return;
    }
    this.attemptActive = false;
    this.needsAnotherSms = true;
    this.notifyAttemptCompleted();
  }

  async releaseUnusedAttempt(): Promise<void> {
    if (!this.attemptActive) {
      return;
    }
    this.attemptActive = false;
    this.notifyAttemptCompleted();
  }

  async getCurrentUsage(): Promise<{ successfulTokenBindings: number }> {
    const activation = this.currentActivation;
    if (!activation) {
      return { successfulTokenBindings: 0 };
    }
    return {
      successfulTokenBindings: await this.getSuccessfulTokenBindings(activation),
    };
  }

  getCurrentActivationIdentity(): SmsActivationIdentity | null {
    const activation = this.currentActivation;
    if (!activation) {
      return null;
    }
    return {
      provider: this.providerName,
      activationId: activation.activationId,
      phoneNumber: activation.phoneNumber,
    };
  }

  async getCurrentActivationNodeProxy(): Promise<string | null> {
    const activation = this.currentActivation;
    if (!activation) {
      return null;
    }
    return this.bindingStore?.getActivationNodeProxy?.({
      provider: this.providerName,
      activationId: activation.activationId,
    }) ?? null;
  }

  async setCurrentActivationNodeProxy(nodeProxy: string): Promise<void> {
    const activation = this.currentActivation;
    if (!activation) {
      throw new Error("当前没有可绑定代理节点的 SMS activation");
    }
    await this.bindingStore?.setActivationNodeProxy?.({
      provider: this.providerName,
      activationId: activation.activationId,
      phoneNumber: activation.phoneNumber,
      nodeProxy,
    });
  }

  async discardCurrentActivationIfUnused(reason = "unused"): Promise<boolean> {
    const activation = this.currentActivation;
    if (!activation) {
      return false;
    }

    const usage = await this.getCurrentUsage();
    if (usage.successfulTokenBindings > 0) {
      return false;
    }

    await this.discardAndCancelCurrentActivation(reason);
    return true;
  }

  async discardCurrentActivationForReplacement(reason = "replace"): Promise<void> {
    await this.discardAndCancelCurrentActivation(reason);
  }

  async blockCurrentActivation(reason = SMS_ACTIVATION_BLOCKED_STATUS): Promise<void> {
    const activation = this.currentActivation;
    if (!activation) {
      this.reset();
      return;
    }

    const activationId = activation.activationId;
    this.provider.ignoreActivation?.(activationId);
    this.ignoredRestoredActivationIds.add(activationId);
    try {
      await this.cancelActivationAfterDelay(activation, 0, reason);
    } finally {
      await this.markActivationClosed(activationId, SMS_ACTIVATION_BLOCKED_STATUS);
      this.reset();
    }
  }

  async deferCurrentActivationUntil(cooldownUntil: Date, reason = "resend_cooldown"): Promise<void> {
    const activation = this.currentActivation;
    if (!activation) {
      this.reset();
      return;
    }

    await this.bindingStore?.markActivationCooldown?.({
      provider: this.providerName,
      activationId: activation.activationId,
      cooldownUntil,
    });
    this.provider.ignoreActivation?.(activation.activationId);
    this.provider.handleBackgroundCancelResult?.({
      activationId: activation.activationId,
      reason,
      result: `cooldown_until=${cooldownUntil.toISOString()}`,
    });
    this.reset();
    this.notifyAttemptCompleted();
  }

  async confirmAccountSuccess(context: {
    runId: string;
    email: string;
    accountId: string;
    tokenPresent: boolean;
  }): Promise<boolean> {
    const rememberedAttempt = this.getRememberedAttempt(context.runId, context.email);
    const activation = this.currentActivation;
    const activationId = rememberedAttempt?.activationId ?? activation?.activationId;
    const phoneNumber = rememberedAttempt?.phoneNumber ?? activation?.phoneNumber;
    const round = rememberedAttempt?.round ?? this.round;
    if (!activationId || !phoneNumber) {
      throw new Error("当前没有可确认的 SMS activation");
    }
    const confirmation = await this.bindingStore?.confirmSuccess?.({
      provider: this.providerName,
      activationId,
      phoneNumber,
      email: context.email,
      runId: context.runId,
      accountId: context.accountId,
      tokenPresent: context.tokenPresent,
      round,
    });
    if (
      context.tokenPresent
      && Boolean(confirmation?.confirmed)
      && (confirmation?.successfulTokenBindings ?? 0) >= this.maxSuccessfulUsesPerActivation
    ) {
      await this.completeActivation(activationId);
    }
    this.forgetAttempt(context.runId, context.email);
    return Boolean(confirmation?.confirmed);
  }

  async completeCurrentActivation(): Promise<string> {
    const activation = this.requireCurrentActivation();
    try {
      const result = await this.provider.completeActivation(activation.activationId);
      await this.markActivationClosed(activation.activationId, "archived");
      return result;
    } finally {
      this.reset();
    }
  }

  async cancelCurrentActivation(): Promise<string> {
    const activation = this.requireCurrentActivation();
    try {
      const result = await this.provider.cancelActivation(activation.activationId);
      await this.markActivationClosed(activation.activationId, "cancelled");
      return result;
    } finally {
      this.reset();
    }
  }

  async discardAndCancelCurrentActivation(reason = "discarded"): Promise<void> {
    const activation = this.currentActivation;
    const usage = this.usage;
    if (!activation || !usage) {
      this.reset();
      return;
    }

    const ageMs = Math.max(0, getActivationAgeMs(usage.activatedAt) ?? 0);
    const minAgeMs = Math.max(0, Math.floor(Number(
      this.provider.cancelAndWithdrawMinAgeMs ?? DEFAULT_CANCEL_AND_WITHDRAW_MIN_AGE_MS,
    ) || 0));
    const waitMs = Math.max(0, minAgeMs - ageMs);
    const activationId = activation.activationId;
    this.provider.ignoreActivation?.(activationId);
    this.ignoredRestoredActivationIds.add(activationId);
    const disposal = this.cancelActivationAfterDelay(activation, waitMs, reason);
    this.activationDisposalError = null;
    const disposalGate = disposal
      .catch((error) => {
        this.activationDisposalError = error;
      })
      .finally(() => {
        if (this.activationDisposal === disposalGate) {
          this.activationDisposal = null;
        }
      });
    this.activationDisposal = disposalGate;
    this.reset();
    await disposal;
  }

  discardCurrentActivation(): void {
    this.reset();
  }

  private async completeActivation(activationId: string): Promise<string> {
    try {
      const result = await this.provider.completeActivation(activationId);
      await this.markActivationClosed(activationId, "archived");
      return result;
    } finally {
      if (this.currentActivation?.activationId === activationId) {
        this.reset();
      }
    }
  }

  private async finishAttempt(outcome: ActivationAttemptOutcome, rotate = false): Promise<void> {
    const activation = this.currentActivation;
    const usage = this.usage;
    if (!activation || !usage) {
      throw new Error("当前没有可结束的 SMS activation");
    }
    if (!this.attemptActive) {
      throw new Error("当前没有进行中的 SMS attempt");
    }

    this.attemptActive = false;
    try {
      if (outcome === "success") {
        usage.successCount += 1;
      } else {
        usage.failureCount += 1;
      }

      if (
        rotate
        || this.isExpired(activation)
        || usage.successCount >= this.maxSuccessfulUsesPerActivation
      ) {
        await this.rotateActivation(outcome, usage);
        return;
      }

      this.needsAnotherSms = true;
    } finally {
      this.notifyAttemptCompleted();
    }
  }

  private async rotateActivation(outcome: ActivationAttemptOutcome, usage: ActivationUsage): Promise<void> {
    if (outcome === "success" && usage.successCount < this.maxSuccessfulUsesPerActivation) {
      this.needsAnotherSms = true;
      return;
    }
    if (outcome === "success") {
      this.needsAnotherSms = false;
      this.provider.ignoreActivation?.(usage.activationId);
      this.ignoredRestoredActivationIds.add(usage.activationId);
      await this.markActivationClosed(usage.activationId, "archived");
      this.reset();
      return;
    }

    const shouldCancelAndWithdraw = outcome === "failed"
      && usage.successCount === 0;

    if (shouldCancelAndWithdraw) {
      await this.cancelCurrentActivation();
      return;
    }

    this.provider.ignoreActivation?.(usage.activationId);
    this.ignoredRestoredActivationIds.add(usage.activationId);
    await this.markActivationClosed(usage.activationId, "cancelled");
    this.discardCurrentActivation();
  }

  private requireCurrentActivation(): Activation {
    if (!this.currentActivation) {
      throw new Error("当前没有可用 SMS activation");
    }
    return this.currentActivation;
  }

  private isExpired(activation: Activation): boolean {
    const expiresAtMs = getExpiryTime(activation.expiresAt);
    return expiresAtMs != null && Date.now() >= expiresAtMs;
  }

  private startAttempt(): void {
    if (this.attemptActive) {
      throw new Error("当前 SMS attempt 尚未结束，不能重复获取 activation");
    }
    this.attemptActive = true;
  }

  private async withAcquisitionLock<T>(execute: () => Promise<T>): Promise<T> {
    const previous = this.acquisitionQueue;
    let release!: () => void;
    this.acquisitionQueue = new Promise<void>((resolve) => {
      release = resolve;
    });

    await previous;
    try {
      return await execute();
    } finally {
      release();
    }
  }

  private async waitForAttemptSlot(): Promise<void> {
    while (this.attemptActive) {
      await new Promise<void>((resolve) => {
        this.attemptCompletionWaiters.push(resolve);
      });
    }
  }

  private notifyAttemptCompleted(): void {
    const waiters = this.attemptCompletionWaiters.splice(0);
    for (const resolve of waiters) {
      resolve();
    }
  }

  private async cancelActivationAfterDelay(activation: Activation, waitMs: number, reason: string): Promise<void> {
    if (waitMs > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, waitMs));
    }
    const activationId = activation.activationId;
    const result = await this.provider.cancelActivation(activationId);
    await this.markActivationClosed(activationId, "cancelled");
    await this.bindingStore?.rememberClosedActivation?.({
      provider: this.providerName,
      activationId,
      phoneNumber: activation.phoneNumber,
      status: "cancelled",
    });
    this.provider.handleBackgroundCancelResult?.({
      activationId,
      reason,
      result,
    });
  }

  private async markActivationClosed(
    activationId: string,
    status: "archived" | "cancelled" | typeof SMS_ACTIVATION_BLOCKED_STATUS,
  ): Promise<void> {
    await this.bindingStore?.markActivationClosed?.({
      provider: this.providerName,
      activationId,
      status,
    });
  }

  private async activate(activation: Activation): Promise<void> {
    const restoredSuccessCount = await this.getEffectiveSuccessfulTokenBindings(activation);
    this.currentActivation = activation;
    this.needsAnotherSms = false;
    this.attemptActive = false;
    this.round = Math.min(restoredSuccessCount + 1, this.maxSuccessfulUsesPerActivation);
    this.usage = {
      activationId: activation.activationId,
      phoneNumber: activation.phoneNumber,
      activatedAt: getActivationStartedAt(activation),
      successCount: restoredSuccessCount,
      failureCount: 0,
    };
  }

  private async replaceCurrentActivation(): Promise<Activation> {
    this.reset();
    const activation = await this.requestUsableActivation();
    await this.activate(activation);
    return activation;
  }

  private async requestUsableActivation(): Promise<Activation> {
    const restoredPreferredActivation = await this.restorePreferredReusableActivationFromStore();
    if (restoredPreferredActivation) {
      return restoredPreferredActivation;
    }

    const restoredCooldownActivation = await this.restoreCooldownReadyActivationFromStore();
    if (restoredCooldownActivation) {
      return restoredCooldownActivation;
    }

    for (let attempt = 0; attempt < MAX_PROVIDER_ACTIVATION_ACQUIRE_ATTEMPTS; attempt += 1) {
      const activation = await this.provider.requestActivation();
      const successfulTokenBindings = await this.getEffectiveSuccessfulTokenBindings(activation);
      if (successfulTokenBindings < this.maxSuccessfulUsesPerActivation) {
        return activation;
      }
      this.provider.ignoreActivation?.(activation.activationId);
      this.ignoredRestoredActivationIds.add(activation.activationId);
    }
    throw new Error(`SMS provider 连续返回已绑定满 ${this.maxSuccessfulUsesPerActivation} 个账号的号码`);
  }

  private async restorePreferredReusableActivationFromStore(): Promise<Activation | null> {
    if (!this.provider.restoreActivation || !this.preferredPhoneNumber) {
      return null;
    }

    while (true) {
      const candidate = await this.bindingStore?.getPreferredReusableActivation?.(
        this.providerName,
        this.preferredPhoneNumber,
        Array.from(this.ignoredRestoredActivationIds),
        this.maxSuccessfulUsesPerActivation,
      );
      if (!candidate) {
        return null;
      }

      const restoredActivation = await this.provider.restoreActivation({
        activationId: candidate.activationId,
        phoneNumber: candidate.phoneNumber,
      });
      if (restoredActivation) {
        return {
          ...restoredActivation,
          canRequestAnotherSms: restoredActivation.canRequestAnotherSms ?? true,
          reusedExisting: true,
          requiresAnotherSms: true,
        };
      }

      await this.markActivationClosed(candidate.activationId, "cancelled");
      this.ignoredRestoredActivationIds.add(candidate.activationId);
    }
  }

  private async restoreCooldownReadyActivationFromStore(): Promise<Activation | null> {
    if (!this.provider.restoreActivation) {
      return null;
    }

    while (true) {
      const candidate = await this.bindingStore?.getCooldownReadyActivation?.(
        this.providerName,
        Array.from(this.ignoredRestoredActivationIds),
      );
      if (!candidate) {
        return null;
      }

      const restoredActivation = await this.provider.restoreActivation({
        activationId: candidate.activationId,
        phoneNumber: candidate.phoneNumber,
      });
      if (restoredActivation) {
        return {
          ...restoredActivation,
          canRequestAnotherSms: restoredActivation.canRequestAnotherSms ?? true,
          reusedExisting: true,
          requiresAnotherSms: true,
        };
      }

      await this.markActivationClosed(candidate.activationId, "cancelled");
      this.ignoredRestoredActivationIds.add(candidate.activationId);
    }
  }

  private async getSuccessfulTokenBindings(activation: Activation): Promise<number> {
    const usage = await this.bindingStore?.getUsage?.({
      provider: this.providerName,
      activationId: activation.activationId,
    });
    return Math.max(0, Math.floor(Number(usage?.successfulTokenBindings || 0)));
  }

  private async getEffectiveSuccessfulTokenBindings(activation: Activation): Promise<number> {
    const successfulTokenBindings = await this.getSuccessfulTokenBindings(activation);
    return activation.bypassLocalUsageLimit ? 0 : successfulTokenBindings;
  }

  private rememberAttempt(runId: string, email: string, attempt: AttemptRecord): void {
    this.attemptRecords.set(this.attemptKey(runId, email), attempt);
  }

  private getRememberedAttempt(runId: string, email: string): AttemptRecord | null {
    return this.attemptRecords.get(this.attemptKey(runId, email)) ?? null;
  }

  private forgetAttempt(runId: string, email: string): void {
    this.attemptRecords.delete(this.attemptKey(runId, email));
  }

  private attemptKey(runId: string, email: string): string {
    return `${runId}\n${email}`;
  }

  private buildLease(
    activation: Activation,
    isNewActivation: boolean,
    requestedAnotherSms: boolean,
  ): ActivationLease {
    return {
      activationId: activation.activationId,
      phoneNumber: activation.phoneNumber,
      activationTime: activation.activationTime,
      expiresAt: activation.expiresAt,
      countryIso: activation.countryIso,
      countryDialCode: activation.countryDialCode,
      canRequestAnotherSms: activation.canRequestAnotherSms,
      reusedExisting: activation.reusedExisting,
      isNewActivation,
      requestedAnotherSms,
      round: this.round,
      waitForVerificationCode: async (options?: SmsWaitForCodeOptions) => {
        try {
          const verification = await this.provider.waitForVerificationCode(activation.activationId, options);
          return {
            code: verification.code,
            source: verification.source,
            text: verification.text,
            receivedAt: verification.receivedAt,
            rawStatus: verification.rawStatus,
          };
        } catch (error) {
          if (!options?.keepAttemptOpenOnFailure) {
            await this.markAsFailed().catch(() => undefined);
          }
          throw error;
        }
      },
    };
  }

  private reset(): void {
    this.currentActivation = null;
    this.needsAnotherSms = false;
    this.attemptActive = false;
    this.round = 0;
    this.usage = null;
  }
}
