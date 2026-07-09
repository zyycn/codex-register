export type AutomationSource = "openai-codex" | "openai-chatgpt" | "grok";
export type OpenAiWorkspaceAction = "request" | "accept";
export type SignupScenario = "chatgpt" | "chatgpt-phone-first";

export interface IntegrationSettings {
  automationSource: AutomationSource;
  signupScenario: SignupScenario;
  mailProvider: string;
  mailApiBase: string;
  mailAdminEmail: string;
  mailAdminPassword: string;
  mailDomain: string;
  smsProvider: string;
  smsMaxSuccessfulTokenBindings: number;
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
  sub2apiEnabled: boolean;
  sub2apiApiUrl: string;
  sub2apiApiKey: string;
  sub2apiGroupIds: string;
  sub2apiAccountPriority: number;
  cprImportEnabled: boolean;
  cprImportApiUrl: string;
  cprImportAdminKey: string;
  openaiChatgptWorkspaceIds: string;
  openaiChatgptWorkspaceAction: OpenAiWorkspaceAction;
  grokWebchat2ApiUrl: string;
  grokWebchat2ApiAdminKey: string;
}

export interface Sub2ApiGroup {
  id: number;
  name: string;
  description: string;
  platform: string;
  status: string;
  accountCount: number;
  activeAccountCount: number;
  sortOrder: number;
}

export interface Sub2ApiGroupsResponse {
  groups: Sub2ApiGroup[];
}

export interface SmsCountry {
  id: number;
  rus: string;
  eng: string;
  chn: string;
  name?: string;
  shortName?: string;
  cc?: string;
  region?: string;
  visible: boolean;
  retry: boolean;
  disabled: boolean;
}

export interface SmsOperator {
  name: string;
  localName: string;
  availableCount: number;
  disabled: boolean;
}

export interface SmsCountriesResponse {
  countries: SmsCountry[];
}

export interface SmsOperatorsResponse {
  operators: SmsOperator[];
}

export interface SmsPoolService {
  id: number;
  name: string;
  favourite: boolean;
  disabled: boolean;
}

export interface SmsPoolPool {
  id: number;
  name: string;
  disabled: boolean;
}

export interface SmsPoolServicesResponse {
  services: SmsPoolService[];
}

export interface SmsPoolPoolsResponse {
  pools: SmsPoolPool[];
}

export interface ScheduleSettings {
  enabled: boolean;
  sub2apiErrorMonitorEnabled: boolean;
  sub2apiErrorMonitorEveryMinutes: number;
  smsInventoryMonitorEnabled: boolean;
  smsInventoryMonitorIntervalSeconds: number;
  unit: "minutes" | "hours";
  every: number;
  count: number;
  sequentialTaskIntervalMinutes: number;
  mode: "random" | "sequential" | "continuous";
  windowStart: string;
  windowEnd: string;
}

export interface NodeProxyItem {
  name: string;
  enabled: boolean;
}

export interface NodeProxySettings {
  enabled: boolean;
  controllerUrl: string;
  secret: string;
  selector: string;
  selectors: string[];
  nodes: NodeProxyItem[];
}

export interface NodeProxySelector {
  name: string;
  now: string;
  type: string;
}

export interface NodeProxySelectorsResponse {
  selectors: NodeProxySelector[];
}

export interface NodeProxyNodesResponse {
  nodes: NodeProxyItem[];
}

export interface NodeProxyDelayResponse {
  name: string;
  delayMs: number | null;
  ok: boolean;
}
