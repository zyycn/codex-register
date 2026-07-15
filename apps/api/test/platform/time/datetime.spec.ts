import { createRuntimeTimestamp, formatAppTime, nowIso } from "../../../src/platform/time/datetime";

describe("common datetime helpers", () => {
  it("formats timestamps in the app timezone", () => {
    expect(formatAppTime("2026-04-17T00:18:52.000Z")).toBe("2026-04-17 08:18:52");
  });

  it("creates runtime timestamps in app timezone without UTC suffixes", () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-04-17T00:18:52.000Z"));

    expect(createRuntimeTimestamp()).toBe("2026-04-17_08-18-52");

    jest.useRealTimers();
  });

  it("keeps persisted ISO timestamps in UTC format", () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-04-17T00:18:52.000Z"));

    expect(nowIso()).toBe("2026-04-17T00:18:52.000Z");

    jest.useRealTimers();
  });
});
