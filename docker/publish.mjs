#!/usr/bin/env node

import { execFileSync, spawnSync } from "node:child_process";

const rawArgs = process.argv.slice(2);

if (rawArgs.includes("--help") || rawArgs.includes("-h")) {
  process.stdout.write([
    "Usage: pnpm docker:publish",
    "",
    "Environment variables:",
    "  DOCKER_IMAGE   Remote image name, default: zyyzzz/codex-register",
    "  DOCKER_TAG     Extra explicit tag. If unset, also uses current git short SHA.",
    "  DOCKER_NODE_IMAGE  Optional Dockerfile base image override.",
    "",
    "Behavior:",
    "  1. docker build -f docker/Dockerfile -t codex-register:latest .",
    "  2. tag to <image>:latest and <image>:<git-sha-or-DOCKER_TAG>",
    "  3. push both tags",
    "",
  ].join("\n"));
  process.exit(0);
}

const remoteImage = String(process.env.DOCKER_IMAGE || "zyyzzz/codex-register").trim();
if (!remoteImage) {
  process.stderr.write("DOCKER_IMAGE cannot be empty.\n");
  process.exit(1);
}

const explicitTag = String(process.env.DOCKER_TAG || "").trim();
const gitTag = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
  cwd: process.cwd(),
  encoding: "utf8",
}).trim();
const versionTag = explicitTag || gitTag;
const buildTime = new Date().toISOString();
const localImage = "codex-register:latest";
const remoteLatest = `${remoteImage}:latest`;
const remoteVersion = `${remoteImage}:${versionTag}`;
const nodeImage = String(process.env.DOCKER_NODE_IMAGE || "").trim();

run("docker", [
  "build",
  "-f",
  "docker/Dockerfile",
  "-t",
  localImage,
  ...(nodeImage ? ["--build-arg", `NODE_IMAGE=${nodeImage}`] : []),
  "--build-arg",
  `APP_BUILD_TIME=${buildTime}`,
  ".",
]);

run("docker", ["tag", localImage, remoteLatest]);
run("docker", ["tag", localImage, remoteVersion]);
run("docker", ["push", remoteLatest]);
run("docker", ["push", remoteVersion]);

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    stdio: "inherit",
    env: process.env,
  });

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}
