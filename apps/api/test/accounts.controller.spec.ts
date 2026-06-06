import { ValidationPipe } from "@nestjs/common";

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
