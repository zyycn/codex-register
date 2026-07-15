import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import request from "supertest";

import { AppModule } from "../../src/app/app.module";
import { configureApp } from "../../src/app/http/app.setup";

describe("Health (e2e)", () => {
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

  it("GET /health", async () => {
    await request(app.getHttpServer())
      .get("/health")
      .expect(200)
      .expect({ ok: true });
  });

  it("GET /api/meta", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/meta")
      .expect(200);

    expect(response.body).toEqual({
      dockerBuildTime: expect.any(String),
    });
  });
});
