import { IsBoolean, IsIn, IsOptional, IsString, Matches } from "class-validator";

export class CreateJobDto {
  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9][a-z0-9-]*$/)
  providerId?: string;

  @IsOptional()
  @IsString()
  providerFlow?: string;

  @IsOptional()
  @IsBoolean()
  oauthOnly?: boolean;

  @IsOptional()
  @IsString()
  startUrl?: string;

  @IsOptional()
  @IsString()
  note?: string;

  @IsOptional()
  @IsString()
  sourceAccountId?: string;

  @IsOptional()
  @IsIn(["vault-only", "sub2api", "cpr"])
  deliveryPolicy?: "vault-only" | "sub2api" | "cpr";
}
