import fs from "fs";
import os from "os";
import path from "path";

import { resolveRuntimeArtifactDirectory } from "../../../src/platform/runtime/runtime-artifact-path";

describe("resolveRuntimeArtifactDirectory", () => {
  it("maps a foreign absolute runtime path to the local mounted artifact root", () => {
    const localRoot = fs.mkdtempSync(path.join(os.tmpdir(), "runtime-artifacts-"));
    const localRunDirectory = path.join(localRoot, "2026-07-23_11-08-55-4abdfe");
    fs.mkdirSync(localRunDirectory);

    expect(resolveRuntimeArtifactDirectory(
      "/foreign/workspace/runtime/artifacts/2026-07-23_11-08-55-4abdfe",
      localRoot,
    )).toBe(localRunDirectory);

    fs.rmSync(localRoot, { recursive: true, force: true });
  });

  it("keeps an existing absolute artifact directory unchanged", () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "runtime-artifacts-existing-"));

    expect(resolveRuntimeArtifactDirectory(directory, "/unused")).toBe(directory);

    fs.rmSync(directory, { recursive: true, force: true });
  });
});
