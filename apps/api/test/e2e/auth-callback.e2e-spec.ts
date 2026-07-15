import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import request from "supertest";

import { AppModule } from "../../src/app/app.module";
import { configureApp } from "../../src/app/http/app.setup";

describe("Auth callback (e2e)", () => {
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

  it("GET /auth/callback returns backend HTML instead of the SPA shell", async () => {
    const response = await request(app.getHttpServer())
      .get("/auth/callback?code=test-code&state=test-state")
      .expect(200);

    expect(response.text).toContain("回调成功");
    expect(response.text).toContain("test-code");
    expect(response.text).toContain("test-state");
    expect(response.text).toContain("token_exchange_error");
    expect(response.text).toContain("未找到当前 state 对应的 PKCE 会话");
    expect(response.text).not.toContain("<div id=\"app\"></div>");
  });
});
