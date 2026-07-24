#!/usr/bin/env node

import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";

const rawArgs = process.argv.slice(2);
const useArmCompose = rawArgs.includes("--arm");
const passthroughArgs = rawArgs.filter(arg => arg !== "--arm");
const root = process.cwd();
const envFile = path.join(root, "apps/api/.env");
const runtimeCaDirectory = path.join(root, "runtime", "ca-certificates");
const stagedCaPath = path.join(runtimeCaDirectory, "host-extra-ca.crt");

if (!existsSync(envFile)) {
  process.stderr.write("Missing apps/api/.env. Run: cp apps/api/.env.example apps/api/.env\n");
  process.exit(1);
}

for (const directory of ["browser", "data", "artifacts", "profiles", "ca-certificates"]) {
  mkdirSync(path.join(root, "runtime", directory), { recursive: true });
}

const extraCaPath = resolveExtraCaPath();
if (extraCaPath) {
  copyFileSync(extraCaPath, stagedCaPath);
} else {
  rmSync(stagedCaPath, { force: true });
}

const args = [
  "compose",
  "-f",
  "docker-compose.yml",
  ...(useArmCompose ? ["-f", "docker-compose.arm.yml"] : []),
  "up",
  "-d",
  "--build",
  ...passthroughArgs,
];

const child = spawn("docker", args, {
  cwd: root,
  stdio: "inherit",
  env: {
    ...process.env,
    APP_BUILD_TIME: new Date().toISOString(),
    DOCKER_NODE_EXTRA_CA_CERTS: extraCaPath ? "/app/runtime/ca-certificates/host-extra-ca.crt" : "",
  },
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});

function resolveExtraCaPath() {
  const configuredPath = process.env.DOCKER_EXTRA_CA_CERT_PATH;
  const candidate = configuredPath === undefined
    ? "/usr/local/share/ca-certificates/mitm-ca.crt"
    : configuredPath.trim();
  if (!candidate) {
    return null;
  }
  const absolutePath = path.resolve(root, candidate);
  if (existsSync(absolutePath)) {
    return absolutePath;
  }
  if (configuredPath !== undefined) {
    process.stderr.write(`Configured Docker CA certificate does not exist: ${absolutePath}\n`);
    process.exit(1);
  }
  return null;
}
