import type {
  AccountSnapshot,
  AutomationBrowserContext,
  AutomationConfig,
  AutomationIdentity,
  JobPayload,
  AutomationPage,
  RunLogger,
  SourceCredentialSnapshot,
  TokenSnapshot,
} from "../automation.types";

export type AutomationSourceMode = "run" | "oauth-only";

export type AutomationSourceRunOutcome = {
  finalUrl: string;
  steps: Array<{ name: string; skipped: boolean }>;
  result?: Record<string, unknown>;
  tokenSnapshot: TokenSnapshot | null;
  sourceCredentialSnapshot?: SourceCredentialSnapshot | null;
  accountSnapshot: AccountSnapshot | null;
  smsBindingAttempted?: boolean;
  mailAccountUsed?: boolean;
};

export type AutomationSourceReplayMode = "browser-restart" | "oauth-restart" | "phone-replacement-restart";

export type AutomationSourceDriverContext = {
  config: AutomationConfig;
  mode: AutomationSourceMode;
  replayMode?: AutomationSourceReplayMode;
  page: AutomationPage;
  browserContext: AutomationBrowserContext;
  identity: AutomationIdentity;
  artifactsDir: string;
  runId: string;
  timeoutMs: number;
  logger: RunLogger;
  setPreviewPage(page: AutomationPage): void;
};

export type AutomationSourceIdentityContext = {
  config: AutomationConfig;
  mode: AutomationSourceMode;
  identity: AutomationIdentity;
};

export type AutomationSourceErrorClassification = {
  status: "warning";
  message: string;
  accountSnapshot?: AccountSnapshot | null;
};

export type AutomationRunStage =
  | "identity"
  | "sms-preflight"
  | "mailbox"
  | "source-account"
  | "browser-session"
  | "source-flow"
  | "mailbox-success"
  | "resource-release";

export type AutomationSourceRunPlan = {
  stages: AutomationRunStage[];
};

export function hasRunStage(plan: AutomationSourceRunPlan, stage: AutomationRunStage): boolean {
  return plan.stages.includes(stage);
}

export interface AutomationSourceDriver {
  readonly id: string;
  readonly providerId: AutomationConfig["providerId"];
  readonly defaultStartUrl: string;
  buildRunPlan(config: AutomationConfig, mode: AutomationSourceMode): AutomationSourceRunPlan;
  resolveJobMode?(payload: JobPayload, config: AutomationConfig, jobMode: AutomationSourceMode): AutomationSourceMode;
  supportsJobPayload?(payload: JobPayload, mode: AutomationSourceMode): boolean;
  configureIdentity?(context: AutomationSourceIdentityContext): void;
  classifyError?(error: Error, context: AutomationSourceDriverContext): AutomationSourceErrorClassification | null;
  canReplay?(error: Error, context: AutomationSourceDriverContext): AutomationSourceReplayMode | null;
  run(context: AutomationSourceDriverContext): Promise<AutomationSourceRunOutcome>;
}
