import { Type } from "class-transformer";
import {
  IsArray,
  ArrayMinSize,
  IsIn,
  IsOptional,
  IsString,
  ValidateNested,
} from "class-validator";

export class GrokAccountImportItemDto {
  @IsString()
  email!: string;

  @IsString()
  password!: string;

  @IsOptional()
  @IsString()
  ssoCookie?: string;

  @IsOptional()
  @IsString()
  note?: string;
}

export class GrokAccountImportDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => GrokAccountImportItemDto)
  items!: GrokAccountImportItemDto[];
}

export class GrokAccountAvailabilityDto {
  @IsIn(["available", "disabled"])
  availability!: "available" | "disabled";
}

export class GrokAccountAccessTestDto {
  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  accountIds!: string[];
}
