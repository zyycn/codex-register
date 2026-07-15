import type {
  AutomationConfig,
  AutomationNodeProxySelection,
  BrowserInfo,
  LoggerEntry,
  LoggerObserverPayload,
} from "../automation.types";

export type AutomationRunOptions = {
  config: AutomationConfig;
  oauthOnly?: boolean;
  sub2apiAccountId?: number;
  sourceAccountId?: string;
  smsActivationReservationId?: string;
  runId?: string;
  artifactsDir?: string;
  onStart?: (meta: {
    runId: string;
    artifactsDir: string;
    email: string;
    browser: BrowserInfo;
    startedAt: string;
    finalUrl: string;
    mode: "run" | "oauth-only";
    logs: LoggerEntry[];
  }) => Promise<void> | void;
  onBrowserStateChange?: (meta: {
    runId: string;
    browser: BrowserInfo;
    changedAt: string;
    reason?: string;
  }) => Promise<void> | void;
  onLog?: (payload: LoggerObserverPayload) => Promise<void> | void;
  onEvent?: (event: {
    runId: string;
    eventType: string;
    timestamp: string;
    level: string;
    emoji: string;
    message: string;
    meta: Record<string, unknown>;
  }) => Promise<void> | void;
  onSmsActivationReady?: (activation: {
    provider: string;
    activationId: string;
    phoneNumber: string;
    isNewActivation: boolean;
    requestedAnotherSms: boolean;
    round: number;
    existingNodeProxy: string | null;
    setNodeProxy(nodeProxy: string): Promise<void>;
  }) => Promise<AutomationNodeProxySelection | null> | AutomationNodeProxySelection | null;
};
