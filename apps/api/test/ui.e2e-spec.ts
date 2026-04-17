import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import fs from "fs";
import path from "path";
import request from "supertest";

import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import {
  HTML_CACHE_CONTROL,
  STATIC_ASSET_CACHE_CONTROL,
  webIndexPath,
} from "../src/ui/ui.module";

describe("UI routes (e2e)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  for (const route of ["/", "/login", "/settings", "/resources", "/accounts", "/runs"]) {
    it(`GET ${route} returns the web app entry`, async () => {
      const response = await request(app.getHttpServer()).get(route).expect(200);

      expect(response.text).toContain("<!doctype html>");
      expect(response.text).toContain("<div id=\"app\"></div>");
      expect(response.headers["cache-control"]).toBe(HTML_CACHE_CONTROL);
    });
  }

  it("serves hashed assets with long-lived cache headers", async () => {
    const indexHtml = fs.readFileSync(webIndexPath, "utf8");
    const assetMatch = indexHtml.match(/\/assets\/[^"' )]+/);
    expect(assetMatch?.[0]).toBeTruthy();

    const response = await request(app.getHttpServer())
      .get(String(assetMatch?.[0]))
      .expect(200);

    expect(response.headers["cache-control"]).toBe(STATIC_ASSET_CACHE_CONTROL);
  });
});
