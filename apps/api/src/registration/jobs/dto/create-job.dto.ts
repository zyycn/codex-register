import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Min } from "class-validator";
import { Type } from "class-transformer";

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
  @IsIn(["sub2api-error"])
  mailboxSource?: "sub2api-error";

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  sub2apiAccountId?: number;

  @IsOptional()
  @IsString()
  sub2apiAccountEmail?: string;

  @IsOptional()
  @IsString()
  sourceAccountId?: string;

  @IsOptional()
  @IsIn(["vault-only", "sub2api"])
  deliveryPolicy?: "vault-only" | "sub2api";
}
