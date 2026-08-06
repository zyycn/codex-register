import { IsArray, IsBoolean, IsOptional, IsString } from "class-validator";

export class UpdateConfigDto {
  @IsOptional()
  @IsString()
  providerId?: string;

  @IsOptional()
  @IsString()
  providerFlow?: string;

  @IsOptional()
  @IsString()
  signupScenario?: string;

  @IsOptional()
  @IsBoolean()
  agentIdentityEnabled?: boolean;

  @IsOptional()
  @IsString()
  mailProvider?: string;

  @IsOptional()
  @IsString()
  mailApiBase?: string;

  @IsOptional()
  @IsString()
  mailCatchmailApiBase?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  mailCatchmailDomains?: string[];

  @IsOptional()
  @IsString()
  mailAdminEmail?: string;

  @IsOptional()
  @IsString()
  mailAdminPassword?: string;

  @IsOptional()
  @IsString()
  mailDomain?: string;

  @IsOptional()
  @IsString()
  smsProvider?: string;

  @IsOptional()
  smsMaxSuccessfulTokenBindings?: number | string;

  @IsOptional()
  @IsString()
  smsCodeGgApiKey?: string;

  @IsOptional()
  @IsString()
  smsCodeGgBaseUrl?: string;

  @IsOptional()
  smsCodeGgCountryId?: number | string;

  @IsOptional()
  smsCodeGgPlatformId?: number | string;

  @IsOptional()
  smsCodeGgProductId?: number | string;

  @IsOptional()
  smsCodeGgCatalogProductId?: number | string;

  @IsOptional()
  smsCodeGgOperatorId?: number | string;

  @IsOptional()
  @IsString()
  smsCodeGgMinPrice?: string;

  @IsOptional()
  @IsString()
  smsCodeGgMaxPrice?: string;

  @IsOptional()
  @IsString()
  smsCodeGgPreferProvider?: string;

  @IsOptional()
  @IsString()
  smsCodeGgPolicy?: string;

  @IsOptional()
  smsCodeGgPollAttempts?: number | string;

  @IsOptional()
  smsCodeGgPollIntervalMs?: number | string;

  @IsOptional()
  @IsString()
  heroSmsApiKey?: string;

  @IsOptional()
  @IsString()
  heroSmsBaseUrl?: string;

  @IsOptional()
  @IsString()
  heroSmsService?: string;

  @IsOptional()
  heroSmsCountry?: number | string;

  @IsOptional()
  @IsString()
  heroSmsOperator?: string;

  @IsOptional()
  heroSmsMinPrice?: number | string;

  @IsOptional()
  heroSmsMaxPrice?: number | string;

  @IsOptional()
  heroSmsPollAttempts?: number | string;

  @IsOptional()
  heroSmsPollIntervalMs?: number | string;

  @IsOptional()
  @IsString()
  smsPoolApiKey?: string;

  @IsOptional()
  @IsString()
  smsPoolBaseUrl?: string;

  @IsOptional()
  @IsString()
  smsPoolService?: string;

  @IsOptional()
  smsPoolCountry?: number | string;

  @IsOptional()
  @IsString()
  smsPoolPool?: string;

  @IsOptional()
  @IsString()
  smsPoolPreferredPhoneNumber?: string;

  @IsOptional()
  smsPoolMaxPrice?: number | string;

  @IsOptional()
  smsPoolPricingOption?: number | string;

  @IsOptional()
  smsPoolPollAttempts?: number | string;

  @IsOptional()
  smsPoolPollIntervalMs?: number | string;

  @IsOptional()
  @IsString()
  smsBowerApiKey?: string;

  @IsOptional()
  @IsString()
  smsBowerBaseUrl?: string;

  @IsOptional()
  @IsString()
  smsBowerService?: string;

  @IsOptional()
  smsBowerCountry?: number | string;

  @IsOptional()
  @IsString()
  smsBowerPreferredPhoneNumber?: string;

  @IsOptional()
  smsBowerMinPrice?: number | string;

  @IsOptional()
  smsBowerMaxPrice?: number | string;

  @IsOptional()
  smsBowerPollAttempts?: number | string;

  @IsOptional()
  smsBowerPollIntervalMs?: number | string;

  @IsOptional()
  @IsString()
  grizzlySmsApiKey?: string;

  @IsOptional()
  @IsString()
  grizzlySmsBaseUrl?: string;

  @IsOptional()
  @IsString()
  grizzlySmsService?: string;

  @IsOptional()
  grizzlySmsCountry?: number | string;

  @IsOptional()
  @IsString()
  grizzlySmsPreferredPhoneNumber?: string;

  @IsOptional()
  grizzlySmsMinPrice?: number | string;

  @IsOptional()
  grizzlySmsMaxPrice?: number | string;

  @IsOptional()
  grizzlySmsPollAttempts?: number | string;

  @IsOptional()
  grizzlySmsPollIntervalMs?: number | string;

  @IsOptional()
  @IsBoolean()
  sub2apiEnabled?: boolean;

  @IsOptional()
  @IsString()
  sub2apiApiUrl?: string;

  @IsOptional()
  @IsString()
  sub2apiApiKey?: string;

  @IsOptional()
  @IsString()
  sub2apiGroupIds?: string;

  @IsOptional()
  sub2apiAccountPriority?: number | string;

  @IsOptional()
  @IsBoolean()
  cprImportEnabled?: boolean;

  @IsOptional()
  @IsString()
  cprImportApiUrl?: string;

  @IsOptional()
  @IsString()
  cprImportAdminKey?: string;

}
