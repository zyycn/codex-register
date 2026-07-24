import { Module } from "@nestjs/common";

import { CprImportService } from "./cpr-import.service";

@Module({
  providers: [CprImportService],
  exports: [CprImportService],
})
export class CprImportModule {}
