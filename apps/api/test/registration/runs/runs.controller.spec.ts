import fs from "fs";

import { RunsController } from "../../../src/registration/runs/runs.controller";

function createResponse() {
  let closeHandler: (() => void) | null = null;
  return {
    writeHead: jest.fn(),
    write: jest.fn(),
    end: jest.fn(),
    on: jest.fn((event: string, handler: () => void) => {
      if (event === "close") {
        closeHandler = handler;
      }
    }),
    emitClose: () => closeHandler?.(),
  };
}

describe("RunsController.stream", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("keeps waiting while the run is still active and live.png is not ready yet", async () => {
    const runs = {
      getPreviewState: jest
        .fn()
        .mockResolvedValue({ id: "run-1", status: "running", artifactsDir: "/tmp/run-1" }),
      getPreviewPath: jest.fn().mockResolvedValue(null),
    };
    const controller = new RunsController(runs as any);
    const res = createResponse();

    const existsSpy = jest.spyOn(fs, "existsSync").mockReturnValue(false);
    jest.spyOn(fs, "statSync").mockReturnValue({
      isFile: () => true,
      mtimeMs: 1,
      size: 10,
    } as fs.Stats);

    await controller.stream("run-1", res as any);

    await jest.advanceTimersByTimeAsync(1000);
    expect(res.end).not.toHaveBeenCalled();
    expect(res.write).not.toHaveBeenCalled();

    runs.getPreviewPath.mockResolvedValueOnce("/tmp/run-1/live.png");
    existsSpy.mockReturnValue(true);
    jest.spyOn(fs, "readFileSync").mockReturnValue(Buffer.from("fake-image"));

    await jest.advanceTimersByTimeAsync(1000);

    expect(res.write).toHaveBeenCalledWith(
      expect.stringContaining("Content-Type: image/png"),
    );
    expect(res.write).toHaveBeenCalledWith(Buffer.from("fake-image"));
    expect(res.end).not.toHaveBeenCalled();

    runs.getPreviewState.mockResolvedValueOnce({ id: "run-1", status: "completed", artifactsDir: "/tmp/run-1" });
    await jest.advanceTimersByTimeAsync(1000);

    expect(res.end).toHaveBeenCalled();
    res.emitClose();
  });

  it("sends a preview frame only when live.png changes", async () => {
    const run = { id: "run-1", status: "running", artifactsDir: "/tmp/run-1" };
    const runs = {
      getPreviewState: jest.fn().mockImplementation(() => Promise.resolve(run)),
      getPreviewPath: jest.fn().mockResolvedValue("/tmp/run-1/live.png"),
    };
    const controller = new RunsController(runs as any);
    const res = createResponse();
    jest.spyOn(fs, "existsSync").mockReturnValue(true);
    jest.spyOn(fs, "readFileSync").mockReturnValue(Buffer.from("fake-image"));
    const statSpy = jest.spyOn(fs, "statSync").mockReturnValue({
      isFile: () => true,
      mtimeMs: 1,
      size: 10,
    } as fs.Stats);

    await controller.stream("run-1", res as any);
    await jest.advanceTimersByTimeAsync(1000);
    expect(res.write.mock.calls.filter(([value]) => Buffer.isBuffer(value))).toHaveLength(1);

    await jest.advanceTimersByTimeAsync(1000);
    expect(res.write.mock.calls.filter(([value]) => Buffer.isBuffer(value))).toHaveLength(1);

    statSpy.mockReturnValue({
      isFile: () => true,
      mtimeMs: 2,
      size: 10,
    } as fs.Stats);
    await jest.advanceTimersByTimeAsync(1000);
    expect(res.write.mock.calls.filter(([value]) => Buffer.isBuffer(value))).toHaveLength(2);

    run.status = "completed";
    await jest.advanceTimersByTimeAsync(1000);
    expect(res.end).toHaveBeenCalledTimes(1);
    res.emitClose();
  });
});

describe("RunsController.preview", () => {
  it("serves static previews without browser caching", async () => {
    const runs = {
      getPreviewPath: jest.fn().mockResolvedValue("/tmp/run-1/live.png"),
    };
    const controller = new RunsController(runs as any);
    const res = {
      set: jest.fn(),
      sendFile: jest.fn(),
      status: jest.fn().mockReturnThis(),
      end: jest.fn(),
    };

    await controller.preview("run-1", res as any);

    expect(res.set).toHaveBeenCalledWith({
      "Cache-Control": "no-cache, no-store, must-revalidate",
      Pragma: "no-cache",
      Expires: "0",
    });
    expect(res.sendFile).toHaveBeenCalledWith("/tmp/run-1/live.png");
  });
});
