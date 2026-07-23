import fs from "fs";
import path from "path";

import { loadConfigFromEnv } from "../config/automation-config";

export function resolveRuntimeArtifactDirectory(
  storedDirectory: string | null | undefined,
  localRoot = loadConfigFromEnv().package.artifactsDir,
): string | null {
  const stored = String(storedDirectory || "").trim();
  if (!stored) {
    return null;
  }
  if (fs.existsSync(stored)) {
    return stored;
  }

  const runDirectory = path.basename(path.normalize(stored));
  if (!runDirectory || runDirectory === "." || runDirectory === path.sep) {
    return stored;
  }

  const localDirectory = path.join(localRoot, runDirectory);
  return fs.existsSync(localDirectory) ? localDirectory : stored;
}
