import { Controller, Get } from "@nestjs/common";

@Controller("auth")
export class AdminAuthController {
  @Get("verify")
  verify(): { ok: true } {
    return { ok: true };
  }
}
