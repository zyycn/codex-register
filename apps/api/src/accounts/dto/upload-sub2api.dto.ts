import { Allow } from "class-validator";

export class UploadSub2ApiDto {
  @Allow()
  apiUrl?: string;

  @Allow()
  apiKey?: string;

  @Allow()
  groupIds?: string;

  @Allow()
  accountPriority?: number | string;
}
