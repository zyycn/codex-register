import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Min } from "class-validator";

export class UpdateScheduleDto {
  @IsBoolean()
  enabled!: boolean;

  @IsOptional()
  @IsBoolean()
  smsInventoryMonitorEnabled?: boolean;

  @IsOptional()
  @IsInt()
  @Min(2)
  smsInventoryMonitorIntervalSeconds?: number;

  @IsOptional()
  @IsIn(["grok", "openai"])
  providerId?: "grok" | "openai";

  @IsOptional()
  @IsIn(["oauth-only", "full", "codex-oauth"])
  providerFlow?: "oauth-only" | "full" | "codex-oauth";

  @IsIn(["minutes", "hours"])
  unit!: "minutes" | "hours";

  @IsInt()
  @Min(1)
  every!: number;

  @IsInt()
  @Min(1)
  count!: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  sequentialTaskIntervalMinutes?: number;

  @IsOptional()
  @IsIn(["random", "sequential", "continuous"])
  mode?: "random" | "sequential" | "continuous";

  @IsOptional()
  @IsString()
  @Matches(/^$|^(?:[01]\d|2[0-3]):[0-5]\d$/)
  windowStart?: string;

  @IsOptional()
  @IsString()
  @Matches(/^$|^(?:[01]\d|2[0-3]):[0-5]\d$/)
  windowEnd?: string;
}
