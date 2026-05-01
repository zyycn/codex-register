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
  heroSmsMinPrice: number;
  heroSmsMaxPrice: number;
  heroSmsPollAttempts: number;
  heroSmsPollIntervalMs: number;
  sub2apiApiUrl: string;
  sub2apiApiKey: string;
  sub2apiGroupIds: string;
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
