import { IsArray, IsOptional, IsString } from "class-validator";

export class GrokDeliverySelectionDto {
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  accountIds?: string[];
}
