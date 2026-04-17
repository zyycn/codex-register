import { Module } from "@nestjs/common";

import { Sub2ApiService } from "./sub2api.service";

@Module({
  providers: [Sub2ApiService],
  exports: [Sub2ApiService],
})
export class Sub2ApiModule {}
