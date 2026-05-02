export interface IntegrationSettings {
  mailProvider: string;
  mailApiBase: string;
  mailAdminEmail: string;
  mailAdminPassword: string;
  mailDomain: string;
  smsProvider: string;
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
  smsPoolMaxPrice: number;
  smsPoolPricingOption: number;
  smsPoolPollAttempts: number;
  smsPoolPollIntervalMs: number;
  sub2apiApiUrl: string;
  sub2apiApiKey: string;
  sub2apiGroupIds: string;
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
  unit: "minutes" | "hours";
  every: number;
  count: number;
  mode: "random" | "sequential" | "continuous";
  windowStart: string;
  windowEnd: string;
}
