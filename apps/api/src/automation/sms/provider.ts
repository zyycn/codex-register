export interface SmsActivation {
  activationId: string;
  phoneNumber: string;
  activationTime?: Date;
  expiresAt?: Date;
  countryIso?: string;
  countryDialCode?: string;
  canRequestAnotherSms?: boolean;
  reusedExisting?: boolean;
  requiresAnotherSms?: boolean;
}

export interface SmsVerificationCode {
  code: string;
  source: string;
  text?: string;
  receivedAt?: Date;
  rawStatus?: unknown;
}

export interface SmsWaitForCodeOptions {
  resendAction?: () => Promise<unknown>;
  waitTimeoutMs?: number;
  pollAttempts?: number;
  pollIntervalMs?: number;
  resendIntervalMs?: number;
  maxResendAttempts?: number;
  resendImmediately?: boolean;
  suppressImmediateResendAction?: boolean;
  keepAttemptOpenOnFailure?: boolean;
  assertNotStopped?: () => Promise<void>;
}

export interface SmsProvider<
  Activation extends SmsActivation = SmsActivation,
  Verification extends SmsVerificationCode = SmsVerificationCode,
> {
  readonly cancelAndWithdrawMinAgeMs?: number;
  requestActivation(): Promise<Activation>;
  restoreActivation?(activation: Pick<SmsActivation, "activationId" | "phoneNumber">): Promise<Activation | null>;
  requestAnotherSms(activationId: string): Promise<string>;
  waitForVerificationCode(activationId: string, options?: SmsWaitForCodeOptions): Promise<Verification>;
  completeActivation(activationId: string): Promise<string>;
  ignoreActivation?(activationId: string): void;
  handleBackgroundCancelResult?(event: {
    activationId: string;
    reason: string;
    result?: string;
    error?: unknown;
  }): void;
  cancelAndWithdraw(activationId: string): Promise<string>;
  cancelActivation(activationId: string): Promise<string>;
}

export interface ActivationLease extends SmsActivation {
  isNewActivation: boolean;
  requestedAnotherSms: boolean;
  reusedExisting?: boolean;
  round: number;
  waitForVerificationCode(options?: SmsWaitForCodeOptions): Promise<SmsVerificationCode>;
}

export interface SmsActivationBroker {
  getActivation(): Promise<ActivationLease>;
  recordAttempt(context: {
    runId: string;
    email: string;
    activationId: string;
    phoneNumber: string;
    round: number;
  }): Promise<void>;
  markAsSucceed(context?: { runId?: string; email?: string; accountId?: string; tokenPresent?: boolean }): Promise<void>;
  markAsFailed(rotate?: boolean): Promise<void>;
  releaseAttempt(): Promise<void>;
  releaseUnusedAttempt(): Promise<void>;
  getCurrentUsage(): Promise<{ successfulTokenBindings: number }>;
  discardCurrentActivationIfUnused(reason?: string): Promise<boolean>;
  discardCurrentActivationForReplacement(reason?: string): Promise<void>;
  confirmAccountSuccess(context: {
    runId: string;
    email: string;
    accountId: string;
    tokenPresent: boolean;
  }): Promise<boolean>;
  discardAndCancelCurrentActivation(reason?: string): Promise<void>;
  completeCurrentActivation(): Promise<string>;
  cancelCurrentActivation(): Promise<string>;
  discardCurrentActivation(): void;
}
