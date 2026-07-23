#!/usr/bin/env node

import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";

const rawArgs = process.argv.slice(2);
const useArmCompose = rawArgs.includes("--arm");
const passthroughArgs = rawArgs.filter(arg => arg !== "--arm");
const root = process.cwd();
const envFile = path.join(root, "apps/api/.env");

if (!existsSync(envFile)) {
  process.stderr.write("Missing apps/api/.env. Run: cp apps/api/.env.example apps/api/.env\n");
  process.exit(1);
}

for (const directory of ["browser", "data", "artifacts", "profiles"]) {
  mkdirSync(path.join(root, "runtime", directory), { recursive: true });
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
  },
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});
