import type {
  Browser,
  BrowserContext,
  Frame,
  Page,
  Request,
  Response,
} from "playwright-core";

import type { SmsActivationBroker } from "./sms/provider";
import type { ActivationLease } from "./sms/provider";

export type AutomationNodeProxySelection = {
  selector: string;
  selectors: string[];
  node: string;
  delayMs: number;
  testedNodes: number;
  availableNodes: number;
  mode?: "new" | "reuse";
};

export type BrowserProfile = "default" | "fingerprint-chromium";
export type SignupScenario = "chatgpt" | "chatgpt-phone-first";
export type HumanPreset = "default" | "careful";
export type AutomationSource = string;
export type AutomationCredentialType = "oauth_refresh_token" | "agent_identity" | "grok_oauth" | "grok_sso_cookie";
export type ProviderFlowId = string;

export type JsonObject = Record<string, unknown>;

interface CloakBrowserConfig {
  geoip: boolean;
  humanize: boolean;
  humanPreset: HumanPreset;
  stealthArgs: boolean;
}

export interface FingerprintChromiumConfig {
  brand: string;
  platform: string;
  extraArgs: string[];
}

interface BrowserConfig {
  profile: BrowserProfile;
  path: string;
  locale: string;
  acceptLanguage: string;
  fingerprintSeed: string;
  fingerprintRandom: boolean;
  fingerprintChromium: FingerprintChromiumConfig;
}

interface PackageConfig {
  slowMo: number;
  debugPort?: number;
  debugKeepBrowserOpen: boolean;
  browserVisible: boolean;
  navigationTimeoutMs: number;
  flowDelayMs: number;
  artifactsDir: string;
  userDataDirBase: string;
  databasePath?: string;
  cloakbrowser: CloakBrowserConfig;
}

export interface MailConfig {
  provider: string;
  apiBase: string;
  catchmailApiBase?: string;
  catchmailDomains?: string[];
  adminEmail: string;
  adminPassword: string;
  adminToken: string;
  domain: string;
  subdomain: string;
  mailPoolEmail: string;
  otpTimeoutMs: number;
  pollIntervalMs: number;
  email: string;
  codes: string[];
}

export interface SmsConfig {
  provider: string;
  smsMaxSuccessfulTokenBindings: number;
  smsCodeGgApiKey: string;
  smsCodeGgBaseUrl: string;
  smsCodeGgCountryId: number;
  smsCodeGgPlatformId: number;
  smsCodeGgProductId: number;
  smsCodeGgCatalogProductId: number;
  smsCodeGgOperatorId: number;
  smsCodeGgMinPrice: string;
  smsCodeGgMaxPrice: string;
  smsCodeGgPreferProvider: string;
  smsCodeGgPolicy: "cheapest" | "best_success";
  smsCodeGgPollAttempts: number;
  smsCodeGgPollIntervalMs: number;
  heroSmsApiKey: string;
  heroSmsBaseUrl: string;
  heroSmsService: string;
  heroSmsCountry: number;
  heroSmsOperator: string;
  heroSmsMinPrice: number;
  heroSmsMaxPrice: number;
  heroSmsPollAttempts: number;
  heroSmsPollIntervalMs: number;
  smsPoolApiKey: string;
  smsPoolBaseUrl: string;
  smsPoolService: string;
  smsPoolCountry: number;
  smsPoolPool: string;
  smsPoolPreferredPhoneNumber: string;
  smsPoolMaxPrice: number;
  smsPoolPricingOption: number;
  smsPoolPollAttempts: number;
  smsPoolPollIntervalMs: number;
  smsBowerApiKey: string;
  smsBowerBaseUrl: string;
  smsBowerService: string;
  smsBowerCountry: number;
  smsBowerPreferredPhoneNumber: string;
  smsBowerMinPrice: number;
  smsBowerMaxPrice: number;
  smsBowerPollAttempts: number;
  smsBowerPollIntervalMs: number;
  grizzlySmsApiKey: string;
  grizzlySmsBaseUrl: string;
  grizzlySmsService: string;
  grizzlySmsCountry: number;
  grizzlySmsPreferredPhoneNumber: string;
  grizzlySmsMinPrice: number;
  grizzlySmsMaxPrice: number;
  grizzlySmsPollAttempts: number;
  grizzlySmsPollIntervalMs: number;
}

export interface OAuthConfig {
  issuer: string;
  clientId: string;
  redirectUri: string;
  scope: string;
  consentPathFragment: string;
}

export interface AutomationConfig {
  providerId: AutomationSource;
  providerFlow: ProviderFlowId;
  browser: BrowserConfig;
  package: PackageConfig;
  signupScenario: SignupScenario;
  agentIdentityEnabled?: boolean;
  startUrl: string;
  mail: MailConfig;
  sms: SmsConfig;
  oauth: OAuthConfig;
  sub2apiEnabled: boolean;
  sub2apiApiUrl: string;
  sub2apiApiKey: string;
  sub2apiGroupIds: string;
  sub2apiAccountPriority: number;
  cprImportEnabled: boolean;
  cprImportApiUrl: string;
  cprImportAdminKey: string;
}

export interface LoggerEntry {
  timestamp: string;
  level: string;
  emoji: string;
  message: string;
  displayEmoji?: string;
  displayMessage?: string;
  displayLevel?: string;
  displayDetail?: string;
  meta: Record<string, unknown>;
}

export interface RunLogger {
  entries: LoggerEntry[];
  info(message: string, meta?: Record<string, unknown>): void;
  step(message: string, meta?: Record<string, unknown>): void;
  action(message: string, meta?: Record<string, unknown>): void;
  mail(message: string, meta?: Record<string, unknown>): void;
  wait(message: string, meta?: Record<string, unknown>): void;
  success(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

export interface LoggerObserverPayload {
  index: number;
  entry: LoggerEntry;
}

interface RunEventPayload {
  eventType: string;
  timestamp?: string;
  level?: string;
  emoji?: string;
  message: string;
  meta?: JsonObject;
}

export interface AutomationPage extends Page {
  __assertNotStopped?: () => Promise<void>;
  __artifactsDir?: string;
  __recordRunEvent?: (event: RunEventPayload) => Promise<void> | void;
  __replaceTargetPage?: (nextPage: AutomationPage) => Promise<AutomationPage>;
  __getTargetPage?: () => AutomationPage;
  __flowDelayMs?: number;
  flowDelayMs?: number;
}

export type AutomationPageScope = AutomationPage | Frame;
export type AutomationBrowser = Browser | null;
export type AutomationBrowserContext = BrowserContext;
export type AutomationRequest = Request;
export type AutomationResponse = Response;

export interface AutomationIdentity {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  name: string;
  birthdate: string;
  age: string;
  mailboxAccount?: MailboxAccount;
  mailProvider?: MailProvider | null;
  mailOtpTimeoutMs?: number;
  mailVerificationRequestedAtMs?: number;
  smsActivationBroker?: SmsActivationBroker | null;
  reservedSmsActivation?: ActivationLease | null;
  failFastOnPhoneVerification?: boolean;
  oauthRestartReplayEligible?: boolean;
  phoneSignupReplacementReplayCount?: number;
  mailboxBindingCommitted?: boolean;
  mailboxMarkedUsed?: boolean;
  phoneSignupCredential?: {
    phoneNumber: string;
    countryIso?: string;
    countryDialCode?: string;
  };
  runId?: string;
  verificationCode?: string;
  assertNotStopped?: () => Promise<void>;
  sourceAccount?: {
    id: string;
    source: AutomationSource;
    secrets: Record<string, string>;
    disableOnFailure?: boolean;
  };
}

export interface MailboxAccount {
  email: string;
  accountId?: string;
  poolEntryId?: string;
  poolKind?: "mailbox" | "oauth-mailbox";
  beforeIds?: string[];
  forwardAccount?: MailboxAccount;
}

export interface MailProvider {
  createInbox(): Promise<MailboxAccount>;
  getVerificationCode(options: {
    account: MailboxAccount;
    timeoutMs?: number;
    senderHint?: string;
    codePattern?: string;
    emailHint?: string;
    notBeforeMs?: number | (() => number);
    subjectAllowPatterns?: Array<string | RegExp>;
    subjectIgnorePatterns?: Array<string | RegExp>;
    assertNotStopped?: () => Promise<void>;
  }): Promise<string>;
  releaseInbox(account: MailboxAccount): Promise<void>;
}

export interface BrowserInfo {
  provider: string;
  profile?: string;
  requestedExecutablePath: string;
  actualExecutablePath: string;
  browserVersion: string;
  headless: boolean;
  fingerprintSeedUsed: string | number;
  debugPort?: number;
  lifecycleState?: "open" | "closed";
  openedAt?: string;
  closedAt?: string;
  closeReason?: string;
}

export interface BrowserLaunchResult {
  browser: AutomationBrowser;
  browserContext: AutomationBrowserContext;
  page: AutomationPage;
  artifactsDir: string;
  runId: string;
  userDataDir: string;
  browserInfo: BrowserInfo;
  ownsBrowserContext: boolean;
  ownsPage: boolean;
  ownsDebugPort: boolean;
}

export interface OAuthTokenPayload {
  accessToken: string;
  refreshToken: string;
  idToken: string;
  expiresIn: number;
  email: string;
  accountId: string;
  raw: JsonObject;
}

export interface TokenSnapshot {
  id: string;
  createdAt: string;
  email: string;
  accessToken: string;
  refreshToken: string;
  idToken: string;
  expiresIn: number;
  accountId: string;
}

export interface SourceCredentialSnapshot {
  source: AutomationSource;
  kind: string;
  flowId: string;
  sourceAccountId: string;
  runId: string;
  email: string;
  runStatus?: "completed" | "warning" | "failed";
  startedAt?: string;
  finishedAt?: string;
  errorText?: string | null;
  payload: JsonObject;
}

export interface AccountSnapshot {
  id: string;
  createdAt: string;
  source: AutomationSource;
  credentialType: AutomationCredentialType;
  sourceAccountId?: string;
  input: {
    email: string;
    password: string;
    name: string;
    birthdate: string;
  };
  result: {
    finalUrl: string;
    refreshTokenPresent: boolean;
    credentialPresent: boolean;
  };
  error: string;
  artifacts: {
    runJson: string;
    directory: string;
  };
}

export interface AutomationRunResult {
  runId: string;
  status: "completed" | "failed" | "warning";
  startedAt: string;
  finishedAt: string;
  artifactsDir: string;
  finalUrl: string;
  email: string;
  browser: BrowserInfo;
  logs: LoggerEntry[];
  result?: Record<string, unknown>;
  error?: string;
  tokenSnapshot?: TokenSnapshot | null;
  sourceCredentialSnapshot?: SourceCredentialSnapshot | null;
  accountSnapshot?: AccountSnapshot | null;
  smsBindingAttempted?: boolean;
  identity?: AutomationIdentity;
}

export interface JobPayload {
  providerId?: AutomationSource;
  providerFlow?: string;
  oauthOnly?: boolean;
  oauthMailboxOnly?: boolean;
  startUrl?: string;
  note?: string;
  sourceAccountId?: string;
  deliveryPolicy?: "vault-only" | "sub2api" | "cpr";
  smsActivationReservation?: {
    reservationId: string;
    provider: string;
    activationId: string;
    phoneNumber: string;
    isNewActivation?: boolean;
    requestedAnotherSms?: boolean;
    round?: number;
  };
}
