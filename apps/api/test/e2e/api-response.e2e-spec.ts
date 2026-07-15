import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";

import { AppModule } from "../../src/app/app.module";
import { configureApp } from "../../src/app/http/app.setup";

describe("API response shape (e2e)", () => {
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

  it("returns successful API responses as plain JSON payloads", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/dashboard/snapshot")
      .expect(200);

    expect(response.body).toEqual({
      worker: {
        intervalMs: expect.any(Number),
      },
      jobs: expect.any(Array),
      runs: expect.any(Array),
      stats: {
        total: expect.any(Number),
        completed: expect.any(Number),
        failed: expect.any(Number),
        running: expect.any(Number),
      },
      logs: expect.any(Array),
    });
  });

  it("returns API errors with statusCode and message", async () => {
    const response = await request(app.getHttpServer())
      .delete("/api/providers/grok/accounts/missing")
      .expect(404);

    expect(response.body).toEqual({
      statusCode: 404,
      message: "Grok account not found",
      error: "Not Found",
    });
  });
});
