import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";

import { AuthTokenGuard } from "./auth.token.guard";
import { AuthController } from "./auth.controller";

@Module({
  controllers: [AuthController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: AuthTokenGuard,
    },
  ],
})
export class AuthModule {}
