import { ValidationPipe, RequestMethod, type INestApplication } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import fs from "fs";
import httpProxy from "http-proxy";
import type { IncomingMessage, ServerResponse } from "http";
import type { Socket } from "net";
import type { Request, Response } from "express";

import {
  HTML_CACHE_CONTROL,
  setUiCacheHeaders,
  webDistRoot,
  webIndexPath,
} from "./ui/ui.module";

export const spaFallbackPattern = /^(?!\/(?:api|health|auth\/callback|takeover)(?:\/|$))(?!.*\.[a-zA-Z0-9]+$).*/;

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

export function configureTakeoverProxy(app: INestApplication): void {
  const expressApp = app.getHttpAdapter().getInstance();
  const proxy = httpProxy.createProxyServer({
    changeOrigin: false,
    target: "http://127.0.0.1:6080",
    ws: true,
  });

  proxy.on("error", (_error, _req, resOrSocket) => {
    if (!resOrSocket) {
      return;
    }
    if ("writeHead" in resOrSocket) {
      const res = resOrSocket as ServerResponse;
      if (!res.headersSent) {
        res.writeHead(502, { "Content-Type": "text/plain; charset=utf-8" });
      }
      res.end("takeover proxy unavailable");
      return;
    }
    if ("destroy" in resOrSocket) {
      resOrSocket.destroy();
    }
  });

  expressApp.use("/takeover", (req: Request, res: Response) => {
    req.url = stripTakeoverPrefix(req.url);
    proxy.web(req, res);
  });

  app.getHttpServer().on("upgrade", (req: IncomingMessage, socket: Socket, head: Buffer) => {
    if (!String(req.url || "").startsWith("/takeover/")) {
      return;
    }
    req.url = stripTakeoverPrefix(req.url || "");
    proxy.ws(req, socket, head);
  });
}

function stripTakeoverPrefix(url: string): string {
  const next = String(url || "").replace(/^\/takeover(?=\/|$)/, "");
  return next || "/";
}
