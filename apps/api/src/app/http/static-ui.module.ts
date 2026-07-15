import { Module } from "@nestjs/common";
import path from "path";
import type { Response } from "express";

export const webDistRoot = path.resolve(__dirname, "..", "..", "..", "..", "web", "dist");
export const webIndexPath = path.join(webDistRoot, "index.html");
const STATIC_ASSET_CACHE_CONTROL = "public, max-age=31536000, immutable";
export const HTML_CACHE_CONTROL = "no-cache";

export function setUiCacheHeaders(res: Response, filePath: string): void {
  const relativePath = path.relative(webDistRoot, filePath).split(path.sep).join("/");
  if (relativePath === "index.html" || relativePath.endsWith(".html")) {
    res.setHeader("Cache-Control", HTML_CACHE_CONTROL);
    return;
  }

  if (relativePath.startsWith("assets/")) {
    res.setHeader("Cache-Control", STATIC_ASSET_CACHE_CONTROL);
  }
}

@Module({
  imports: [],
})
export class StaticUiModule {}
