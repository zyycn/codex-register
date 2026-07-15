#!/usr/bin/env node

import { existsSync, readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";

const mode = process.argv[2] === "dev" ? "dev" : "start";
const packageRoot = process.cwd();
const envFile = resolveEnvFile(packageRoot);
const envFromFile = envFile ? parseEnvFile(readFileSync(envFile, "utf8")) : {};
const childEnv = {
  ...envFromFile,
  ...process.env,
};

const browserVisible = parseBoolean(childEnv.DEBUG_BROWSER_VISIBLE, false);
const xvfbWidth = parseDimension(childEnv.XVFB_WIDTH, 1600);
const xvfbHeight = parseDimension(childEnv.XVFB_HEIGHT, 900);
const command = mode === "dev"
  ? ["nest", "start", "--watch"]
  : ["node", "dist/app/main.js"];
const finalCommand = browserVisible
  ? command
  : ["xvfb-run", "-a", `--server-args=-screen 0 ${xvfbWidth}x${xvfbHeight}x24`, ...command];

console.log(`[api] DEBUG_BROWSER_VISIBLE=${browserVisible ? "true" : "false"}; running: ${finalCommand.join(" ")}`);

const child = spawn(finalCommand[0], finalCommand.slice(1), {
  cwd: packageRoot,
  env: childEnv,
  stdio: "inherit",
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exitCode = code ?? 0;
});

child.on("error", (error) => {
  console.error(`[api] failed to start ${finalCommand[0]}: ${error.message}`);
  process.exitCode = 1;
});

function resolveEnvFile(root) {
  const explicitArg = process.argv.find(arg => arg.startsWith("--env-file="));
  if (explicitArg) {
    return path.resolve(root, explicitArg.slice("--env-file=".length));
  }

  const explicitEnv = String(process.env.ENV_FILE || "").trim();
  if (explicitEnv) {
    return path.resolve(root, explicitEnv);
  }

  const localEnv = path.resolve(root, ".env");
  if (existsSync(localEnv)) {
    return localEnv;
  }

  const exampleEnv = path.resolve(root, ".env.example");
  return existsSync(exampleEnv) ? exampleEnv : "";
}

function parseEnvFile(raw) {
  const result = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    const normalized = trimmed.startsWith("export ") ? trimmed.slice("export ".length).trim() : trimmed;
    const match = normalized.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) {
      continue;
    }
    result[match[1]] = parseEnvValue(match[2]);
  }
  return result;
}

function parseEnvValue(raw) {
  const value = raw.trim();
  if (!value) {
    return "";
  }
  if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1);
  }
  const commentIndex = value.search(/\s+#/);
  return commentIndex >= 0 ? value.slice(0, commentIndex).trim() : value;
}

function parseBoolean(value, fallback) {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) {
    return true;
  }
  if (["0", "false", "no", "off"].includes(normalized)) {
    return false;
  }
  return fallback;
}

function parseDimension(value, fallback) {
  const parsed = Number.parseInt(String(value ?? "").trim(), 10);
  return Number.isFinite(parsed) && parsed >= 320 ? parsed : fallback;
}
