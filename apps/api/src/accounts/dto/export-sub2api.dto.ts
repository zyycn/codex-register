import { Allow } from "class-validator";

export class ExportSub2ApiDto {
  @Allow()
  accountIds?: unknown;
}
