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
  sub2apiApiUrl: string;
  sub2apiApiKey: string;
  sub2apiGroupIds: string;
}

export interface SmsCountry {
  id: number;
  rus: string;
  eng: string;
  chn: string;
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

export interface ScheduleSettings {
  enabled: boolean;
  unit: "minutes" | "hours";
  every: number;
  count: number;
  mode: "random" | "sequential" | "continuous";
  windowStart: string;
  windowEnd: string;
}
