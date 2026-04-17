#!/usr/bin/env node

import { spawn } from "node:child_process";

const rawArgs = process.argv.slice(2);
const useDevCompose = rawArgs.includes("--dev");
const passthroughArgs = rawArgs.filter(arg => arg !== "--dev");

const args = [
  "compose",
  "-f",
  "docker-compose.yml",
  ...(useDevCompose ? ["-f", "docker-compose.dev.yml"] : []),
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
