import { IsInt, IsOptional, Min } from "class-validator";

export class StartRuntimeDto {
  @IsInt()
  @Min(1)
  count!: number;

  @IsInt()
  @Min(1)
  concurrency!: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  intervalMs?: number;
}
