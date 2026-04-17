import { IsIn, IsInt, IsObject, IsOptional, IsString, Min } from "class-validator";

export class CreateBatchDto {
  @IsString()
  name!: string;

  @IsIn(["sequential", "parallel"])
  mode!: "sequential" | "parallel";

  @IsInt()
  @Min(1)
  count!: number;

  @IsOptional()
  @IsObject()
  payload?: Record<string, unknown>;
}
