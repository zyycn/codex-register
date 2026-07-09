import { IsOptional, IsString } from "class-validator";

export class UpdateConfigDto {
  @IsOptional()
  @IsString()
  automationSource?: string;

  @IsOptional()
  @IsString()
  signupScenario?: string;

  @IsOptional()
  @IsString()
  mailProvider?: string;

  @IsOptional()
  @IsString()
  mailApiBase?: string;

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
  @IsString()
  cprImportApiUrl?: string;

  @IsOptional()
  @IsString()
  cprImportAdminKey?: string;

  @IsOptional()
  @IsString()
  openaiChatgptWorkspaceIds?: string;

  @IsOptional()
  @IsString()
  openaiChatgptWorkspaceAction?: string;

  @IsOptional()
  @IsString()
  grokWebchat2ApiUrl?: string;

  @IsOptional()
  @IsString()
  grokWebchat2ApiAdminKey?: string;
}
