import { IsOptional, IsString } from "class-validator";

export class UpdateConfigDto {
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
  sub2apiApiUrl?: string;

  @IsOptional()
  @IsString()
  sub2apiApiKey?: string;

  @IsOptional()
  @IsString()
  sub2apiGroupIds?: string;
}
