import fs from "fs";

import { saveHtmlSnapshot, saveScreenshot } from "../../../src/registration/automation/browser.utils";

describe("saveScreenshot event emission", () => {
  it("emits an artifact event after saving a screenshot", async () => {
    const events: any[] = [];
    const page = {
      url: () => "https://chatgpt.com/",
      screenshot: jest.fn(async () => undefined),
      __recordRunEvent: async (event: any) => {
        events.push(event);
      },
    };

    const filePath = await saveScreenshot(page as any, "/tmp", "artifact-test");

    expect(filePath).toBe("/tmp/artifact-test.png");
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      eventType: "artifact",
      message: "截图已保存",
      meta: {
        kind: "screenshot",
        name: "artifact-test",
        filePath: "/tmp/artifact-test.png",
        url: "https://chatgpt.com/",
      },
    });
  });

  it("saves HTML snapshots and emits their artifact paths", async () => {
    const events: any[] = [];
    const mkdir = jest.spyOn(fs.promises, "mkdir").mockResolvedValue(undefined);
    const writeFile = jest.spyOn(fs.promises, "writeFile").mockResolvedValue(undefined);
    const page = {
      url: () => "https://auth.openai.com/api/accounts/authorize?__cf_chl_rt_tk=secret",
      evaluate: jest.fn(async () => "<!doctype html><html><body>sanitized</body></html>"),
      frames: () => [],
      __recordRunEvent: async (event: any) => {
        events.push(event);
      },
    };

    try {
      const artifacts = await saveHtmlSnapshot(page as any, "/tmp/run-artifacts", "cloudflare-missing-target");

      expect(mkdir).toHaveBeenCalledWith("/tmp/run-artifacts", { recursive: true });
      expect(writeFile).toHaveBeenCalledWith(
        "/tmp/run-artifacts/cloudflare-missing-target.html",
        "<!doctype html><html><body>sanitized</body></html>",
        "utf8",
      );
      expect(artifacts).toEqual([
        expect.objectContaining({
          scope: "page",
          filePath: "/tmp/run-artifacts/cloudflare-missing-target.html",
          truncated: false,
          url: expect.objectContaining({
            origin: "https://auth.openai.com",
            pathname: "/api/accounts/authorize",
            hasQuery: true,
          }),
        }),
      ]);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        eventType: "artifact",
        message: "HTML 快照已保存",
        meta: {
          kind: "html",
          name: "cloudflare-missing-target",
          url: "https://auth.openai.com/api/accounts/authorize",
        },
      });
    } finally {
      mkdir.mockRestore();
      writeFile.mockRestore();
    }
  });
});
