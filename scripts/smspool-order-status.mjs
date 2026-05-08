#!/usr/bin/env node
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";

const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const requireFromApi = createRequire(path.join(rootDir, "apps/api/package.json"));

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const env = {
    ...readDotEnv(path.join(rootDir, "apps/api/.env")),
    ...process.env,
  };
  const runtimeConfig = readRuntimeSmsConfig(args.db);
  const key = String(args.key || env.SMS_POOL_API_KEY || runtimeConfig?.smsPoolApiKey || "").trim();
  const orderid = String(args.orderid || args.order || env.ORDER_ID || "").trim();
  const baseUrl = String(args.baseUrl || env.SMS_POOL_BASE_URL || runtimeConfig?.smsPoolBaseUrl || "https://api.smspool.net").replace(/\/+$/, "");

  if (!key) {
    throw new Error("缺少 SMS_POOL_API_KEY；可传 --key=...、写入 apps/api/.env，或先保存运行时 SMSPool 配置");
  }
  if (!orderid) {
    throw new Error("缺少 orderid；用 --orderid=SMSPool订单ID");
  }

  const [active, check] = await Promise.all([
    post(baseUrl, "/request/active", { key }),
    post(baseUrl, "/sms/check", { key, orderid }),
  ]);
  const activeOrder = Array.isArray(active)
    ? active.find((order) => getOrderId(order) === orderid) ?? null
    : null;

  console.log(JSON.stringify({
    orderid,
    activeFound: Boolean(activeOrder),
    activeStatus: activeOrder?.status ?? null,
    activeCode: normalizeCode(activeOrder?.code ?? activeOrder?.full_code ?? activeOrder?.full_sms),
    activeTimeLeft: activeOrder?.time_left ?? null,
    checkStatus: check?.status ?? null,
    checkCode: normalizeCode(check?.sms ?? check?.code ?? check?.full_sms),
    active,
    check,
  }, null, 2));
}

function normalizeCode(value) {
  const normalized = String(value ?? "").trim();
  return normalized && normalized !== "0" ? normalized : null;
}

function readRuntimeSmsConfig(dbArg) {
  const dbPath = resolveDbPath(dbArg);
  if (!dbPath || !fs.existsSync(dbPath)) {
    return null;
  }
  let Database;
  try {
    Database = requireFromApi("better-sqlite3");
  } catch {
    return null;
  }

  let db;
  try {
    db = new Database(dbPath, { readonly: true, fileMustExist: true });
    const row = db
      .prepare("select value_json from app_settings where key = ?")
      .get("runtime_sms_config");
    if (!row?.value_json) {
      return null;
    }
    return JSON.parse(row.value_json);
  } catch {
    return null;
  } finally {
    try {
      db?.close();
    } catch {
      // ignore close failures in a diagnostic helper
    }
  }
}

function resolveDbPath(dbArg) {
  const explicit = String(dbArg || process.env.SMSPOOL_STATUS_DB || "").trim();
  if (explicit) {
    return path.isAbsolute(explicit) ? explicit : path.resolve(rootDir, explicit);
  }

  const env = {
    ...readDotEnv(path.join(rootDir, "apps/api/.env")),
    ...process.env,
  };
  const databaseUrl = String(env.DATABASE_URL || "").trim();
  if (databaseUrl.startsWith("file:")) {
    return path.resolve(rootDir, databaseUrl.slice("file:".length));
  }
  return path.join(rootDir, "runtime/data/data.db");
}

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith("--")) {
      continue;
    }
    const eqIndex = arg.indexOf("=");
    if (eqIndex > 0) {
      args[arg.slice(2, eqIndex)] = arg.slice(eqIndex + 1);
      continue;
    }
    args[arg.slice(2)] = argv[index + 1] ?? "";
    index += 1;
  }
  return args;
}

function readDotEnv(filePath) {
  if (!fs.existsSync(filePath)) {
    return {};
  }
  const result = {};
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) {
      continue;
    }
    result[match[1]] = match[2].trim().replace(/^['"]|['"]$/g, "");
  }
  return result;
}

function getOrderId(order) {
  if (!order || typeof order !== "object") {
    return "";
  }
  return String(order.order_code ?? order.order_id ?? order.orderid ?? "").trim();
}

async function post(baseUrl, endpoint, body) {
  const response = await fetch(`${baseUrl}${endpoint}`, {
    method: "POST",
    body: new URLSearchParams(body),
  });
  const text = await response.text();
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    payload = text;
  }
  if (!response.ok) {
    throw new Error(`${endpoint} HTTP ${response.status}: ${text}`);
  }
  return payload;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
