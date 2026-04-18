import { IsBoolean, IsOptional, IsString } from "class-validator";

export class CreateJobDto {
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
  @IsBoolean()
  debug?: boolean;
}
