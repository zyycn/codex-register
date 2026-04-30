#!/usr/bin/env node

import { spawn } from "node:child_process";

const rawArgs = process.argv.slice(2);
const useArmCompose = rawArgs.includes("--arm");
const passthroughArgs = rawArgs.filter(arg => arg !== "--arm");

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
