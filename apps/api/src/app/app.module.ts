import { Module } from "@nestjs/common";
import { ScheduleModule } from "@nestjs/schedule";

import { AdministrationModule } from "../administration/administration.module";
import { DatabaseModule } from "../platform/persistence/sqlite/database.module";
import { LoggingModule } from "../platform/logging/logging.module";
import { RegistrationModule } from "../registration/registration.module";
import { ProvidersModule } from "../providers/providers.module";
import { StaticUiModule } from "./http/static-ui.module";

@Module({
  imports: [
    ScheduleModule.forRoot(),
    DatabaseModule,
    LoggingModule,
    ProvidersModule,
    StaticUiModule,
    RegistrationModule,
    AdministrationModule,
  ],
})
export class AppModule {}
