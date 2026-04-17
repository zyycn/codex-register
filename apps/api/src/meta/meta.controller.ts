import { Controller, Get } from "@nestjs/common";

@Controller("meta")
export class MetaController {
  @Get()
  getMeta(): {
    dockerBuildTime: string;
  } {
    return {
      dockerBuildTime: String(process.env.APP_BUILD_TIME || "").trim(),
    };
  }
}
