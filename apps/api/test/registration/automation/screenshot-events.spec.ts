import { saveScreenshot } from "../../../src/registration/automation/browser.utils";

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
});
