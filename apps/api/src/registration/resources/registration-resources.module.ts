import { Module } from "@nestjs/common";

import { Sub2ApiModule } from "../../integrations/sub2api/sub2api.module";
import { RegistrationResourcesService } from "./registration-resources.service";

@Module({
  imports: [Sub2ApiModule],
  providers: [RegistrationResourcesService],
  exports: [RegistrationResourcesService],
})
export class RegistrationResourcesModule {}
