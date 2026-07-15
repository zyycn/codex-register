import { Body, Controller, Post, Res } from "@nestjs/common";
import type { Response } from "express";

import { GrokDeliveryService } from "../../application/grok-delivery.service";
import { GrokDeliverySelectionDto } from "./dto/grok-delivery.dto";

@Controller("providers/grok/deliveries/sub2api")
export class GrokDeliveryController {
  constructor(private readonly deliveries: GrokDeliveryService) {}

  @Post("export")
  async export(
    @Body() body: GrokDeliverySelectionDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const payload = await this.deliveries.exportSub2Api({ accountIds: body.accountIds });
    response.setHeader("Content-Type", "application/json; charset=utf-8");
    response.setHeader("Content-Disposition", `attachment; filename="grok-sub2api-${Date.now()}.json"`);
    response.setHeader("Cache-Control", "no-store");
    return payload;
  }

  @Post("upload")
  upload(@Body() body: GrokDeliverySelectionDto) {
    return this.deliveries.uploadSub2Api({ accountIds: body.accountIds });
  }
}
