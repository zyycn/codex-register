import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Min } from "class-validator";
import { Type } from "class-transformer";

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
}
