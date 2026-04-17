import { ValidationPipe, RequestMethod, type INestApplication } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import fs from "fs";
import type { Request, Response } from "express";

import {
  HTML_CACHE_CONTROL,
  setUiCacheHeaders,
  webDistRoot,
  webIndexPath,
} from "./ui/ui.module";

export const spaFallbackPattern = /^(?!\/(?:api|health|auth\/callback)(?:\/|$))(?!.*\.[a-zA-Z0-9]+$).*/;

export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix("api", {
    exclude: [
      { path: "health", method: RequestMethod.GET },
      { path: "auth/callback", method: RequestMethod.GET },
    ],
  });
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
  app.enableShutdownHooks();

  (app as NestExpressApplication).useStaticAssets(webDistRoot, {
    index: false,
    setHeaders: setUiCacheHeaders,
  });

  const expressApp = app.getHttpAdapter().getInstance();
  expressApp.get(spaFallbackPattern, (_req: Request, res: Response) => {
    if (!fs.existsSync(webIndexPath)) {
      res.status(404).send("UI build not found");
      return;
    }
    res.setHeader("Cache-Control", HTML_CACHE_CONTROL);
    res.sendFile(webIndexPath);
  });
}
