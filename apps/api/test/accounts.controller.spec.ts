import { BadRequestException, ValidationPipe } from "@nestjs/common";

import { AccountsController } from "../src/accounts/accounts.controller";

describe("AccountsController request DTOs", () => {
  const pipe = new ValidationPipe({ transform: true, whitelist: true });

  async function transformBody(methodName: keyof AccountsController, value: Record<string, unknown>) {
    const paramTypes = Reflect.getMetadata(
      "design:paramtypes",
      AccountsController.prototype,
      methodName,
    ) as unknown[];
    const bodyParamIndex = methodName === "uploadSub2Api" ? 1 : 0;

    return pipe.transform(value, {
      type: "body",
      metatype: paramTypes[bodyParamIndex] as never,
    });
  }

  it("uses a permissive DTO for Sub2API export bodies", async () => {
    const transformed = await transformBody("exportSub2Api", {
      accountIds: [1, "account-2", null],
      ignored: true,
    });

    expect(transformed.constructor.name).toBe("ExportSub2ApiDto");
    expect(transformed).toHaveProperty("accountIds", [1, "account-2", null]);
    expect(transformed).not.toHaveProperty("ignored");
  });

  it("uses a permissive DTO for manual Sub2API upload bodies", async () => {
    const transformed = await transformBody("uploadSub2Api", {
      apiUrl: " https://sub2api.example.com ",
      apiKey: " secret ",
      groupIds: "1,2",
      accountPriority: "7",
      ignored: true,
    });

    expect(transformed.constructor.name).toBe("UploadSub2ApiDto");
    expect(transformed).toMatchObject({
      apiUrl: " https://sub2api.example.com ",
      apiKey: " secret ",
      groupIds: "1,2",
      accountPriority: "7",
    });
    expect(transformed).not.toHaveProperty("ignored");
  });
});

describe("AccountsController.uploadSub2Api", () => {
  it("rejects Grok SSO accounts before reading tokens or calling Sub2API", async () => {
    const accounts = {
      findById: jest.fn().mockResolvedValue({
        id: "account-grok",
        runId: "run-grok",
        source: "grok",
        credentialType: "grok_sso_cookie",
      }),
      findTokenByRunId: jest.fn(),
    };
    const sub2api = {
      resolveConfig: jest.fn(),
      uploadAccount: jest.fn(),
    };
    const settings = {
      ensureRuntimeOverrides: jest.fn(),
    };
    const controller = new AccountsController(accounts as any, sub2api as any, settings as any);

    await expect(controller.uploadSub2Api("account-grok", {})).rejects.toBeInstanceOf(BadRequestException);
    expect(accounts.findTokenByRunId).not.toHaveBeenCalled();
    expect(sub2api.uploadAccount).not.toHaveBeenCalled();
  });
});

describe("AccountsController.importCpr", () => {
  it("rejects Grok SSO accounts before reading tokens or calling CPR", async () => {
    const accounts = {
      findById: jest.fn().mockResolvedValue({
        id: "account-grok",
        runId: "run-grok",
        source: "grok",
        credentialType: "grok_sso_cookie",
      }),
      findTokenByRunId: jest.fn(),
    };
    const sub2api = {
      resolveConfig: jest.fn(),
      importCprAccount: jest.fn(),
    };
    const settings = {
      ensureRuntimeOverrides: jest.fn(),
    };
    const controller = new AccountsController(accounts as any, sub2api as any, settings as any);

    await expect(controller.importCpr("account-grok")).rejects.toBeInstanceOf(BadRequestException);
    expect(accounts.findTokenByRunId).not.toHaveBeenCalled();
    expect(sub2api.importCprAccount).not.toHaveBeenCalled();
  });

  it("imports OpenAI accounts into CPR with the configured CPR endpoint", async () => {
    const accounts = {
      findById: jest.fn().mockResolvedValue({
        id: "account-openai",
        runId: "run-openai",
        source: "openai-codex",
        credentialType: "oauth_refresh_token",
      }),
      findTokenByRunId: jest.fn().mockResolvedValue({
        accessToken: "access-token",
        refreshToken: "refresh-token",
        idToken: "id-token",
        accountId: "remote-account",
        email: "user@example.com",
      }),
      updateSub2ApiStatus: jest.fn().mockResolvedValue(undefined),
    };
    const sub2api = {
      resolveConfig: jest.fn().mockReturnValue({
        enabled: false,
        apiUrl: "https://sub2api.example.com",
        apiKey: "sub2api-key",
        groupIds: "1,2",
        accountPriority: 1,
      }),
      importCprAccount: jest.fn().mockResolvedValue({
        attempted: true,
        ok: true,
        message: "已导入 1 个账号",
        syncStatus: "uploaded",
      }),
    };
    const settings = {
      ensureRuntimeOverrides: jest.fn().mockResolvedValue({
        cprImportEnabled: true,
        cprImportApiUrl: "https://cpr.example.com/api/admin/accounts/import",
        cprImportAdminKey: "cpr-secret",
      }),
    };
    const controller = new AccountsController(accounts as any, sub2api as any, settings as any);

    await expect(controller.importCpr("account-openai")).resolves.toEqual({
      ok: true,
      message: "已导入 1 个账号",
    });
    expect(sub2api.importCprAccount).toHaveBeenCalledWith({
      token: {
        accessToken: "access-token",
        refreshToken: "refresh-token",
        idToken: "id-token",
        accountId: "remote-account",
        email: "user@example.com",
      },
      config: expect.objectContaining({
        enabled: true,
        apiUrl: "https://cpr.example.com/api/admin/accounts/import",
        apiKey: "cpr-secret",
        groupIds: "1,2",
        accountPriority: 1,
      }),
      force: true,
    });
    expect(accounts.updateSub2ApiStatus).toHaveBeenCalledWith("account-openai", {
      status: "uploaded",
      message: "已导入 1 个账号",
    });
  });
});
