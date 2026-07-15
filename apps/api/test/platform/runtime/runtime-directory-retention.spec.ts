import fs from "fs";
import os from "os";
import path from "path";

import {
  ensureRetainedRuntimeDirectory,
  pruneRuntimeDirectory,
} from "../../../src/platform/runtime/runtime-directory-retention";

describe("runtime directory retention", () => {
  let temporaryRoot = "";

  beforeEach(() => {
    temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "runtime-retention-"));
  });

  afterEach(() => {
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  });

  it("keeps only the newest entries while protecting the active directory", () => {
    const active = path.join(temporaryRoot, "active");
    for (let index = 0; index < 52; index += 1) {
      const directory = path.join(temporaryRoot, `run-${String(index).padStart(2, "0")}`);
      fs.mkdirSync(directory);
      const timestamp = new Date(1_700_000_000_000 + index * 1000);
      fs.utimesSync(directory, timestamp, timestamp);
    }
    fs.mkdirSync(active);
    const oldestTimestamp = new Date(1_600_000_000_000);
    fs.utimesSync(active, oldestTimestamp, oldestTimestamp);

    const removed = pruneRuntimeDirectory(temporaryRoot, {
      limit: 50,
      protectedPaths: [active],
    });

    expect(fs.readdirSync(temporaryRoot)).toHaveLength(50);
    expect(fs.existsSync(active)).toBe(true);
    expect(removed).toHaveLength(3);
    expect(fs.existsSync(path.join(temporaryRoot, "run-00"))).toBe(false);
    expect(fs.existsSync(path.join(temporaryRoot, "run-51"))).toBe(true);
  });

  it("creates a new runtime directory before pruning to the default limit", () => {
    for (let index = 0; index < 50; index += 1) {
      const directory = path.join(temporaryRoot, `profile-${String(index).padStart(2, "0")}`);
      fs.mkdirSync(directory);
      const timestamp = new Date(1_700_000_000_000 + index * 1000);
      fs.utimesSync(directory, timestamp, timestamp);
    }
    const next = path.join(temporaryRoot, "profile-next");

    ensureRetainedRuntimeDirectory(temporaryRoot, next);

    expect(fs.readdirSync(temporaryRoot)).toHaveLength(50);
    expect(fs.existsSync(next)).toBe(true);
    expect(fs.existsSync(path.join(temporaryRoot, "profile-00"))).toBe(false);
  });

  it("does nothing when the runtime root does not exist", () => {
    expect(pruneRuntimeDirectory(path.join(temporaryRoot, "missing"))).toEqual([]);
  });

  it("does not abort a run when retention cleanup cannot read the root", () => {
    const next = path.join(temporaryRoot, "profile-next");
    const readDirectory = jest.spyOn(fs, "readdirSync").mockImplementation(() => {
      throw new Error("directory is temporarily locked");
    });

    expect(() => ensureRetainedRuntimeDirectory(temporaryRoot, next)).not.toThrow();

    readDirectory.mockRestore();
    expect(fs.existsSync(next)).toBe(true);
  });
});
