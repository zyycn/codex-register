#!/usr/bin/env node
import crypto from "node:crypto";
import { createRequire } from "node:module";
import net from "node:net";
import process from "node:process";
import tls from "node:tls";

const requireFromApi = createRequire(new URL("../apps/api/package.json", import.meta.url));
const Database = requireFromApi("better-sqlite3");

const DEFAULT_DB_PATH = "runtime/data/data.db";
const DEFAULT_SMTP_HOST = "smtp-relay.brevo.com";
const DEFAULT_SMTP_PORT = 587;
const DEFAULT_SMTP_COMMAND_TIMEOUT = 30;

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const smtpConfig = readSmtpConfig(args);
  const db = new Database(args.db);
  const mailConfig = readRuntimeMailConfig(db);
  const targets = readTargets(
    db,
    args.limit,
    args.status,
    args.order,
    args.includeTestedDisabled,
    args.emailDomain,
    args.email,
    args.excludeNoteContains,
  );

  if (targets.length === 0) {
    console.log("没有需要检测的 OAuth 邮箱。");
    return 0;
  }

  const campaign = `${formatUtcCompact(new Date())}-${randomToken(6)}`;
  const prepared = targets.map((row) => ({
    id: row.id,
    email: row.email,
    originalStatus: row.status,
    status: row.status,
    token: `codex-mail-test:${campaign}:${row.id}:${randomToken(10)}`,
  }));

  console.log(`OAuth 邮箱投递检测开始: campaign=${campaign}, count=${prepared.length}`);
  console.log(`SMTP: ${smtpConfig.host}:${smtpConfig.port} user=${mask(smtpConfig.user)} from=${smtpConfig.from}`);
  console.log(`CFWorker: ${mailConfig.apiBase}`);
  if (args.noDisable) {
    console.log("当前是只检测模式：失败邮箱不会被停用，disabled 命中也不会恢复。");
  }

  const delivered = [];
  const timedOut = [];
  const refused = [];
  const sendFailed = [];
  const batchSize = Math.max(1, Number(args.batchSize || prepared.length) || prepared.length);

  for (let index = 0; index < prepared.length; index += batchSize) {
    const batch = prepared.slice(index, index + batchSize);
    const batchIndex = Math.floor(index / batchSize) + 1;
    const batchCount = Math.ceil(prepared.length / batchSize);
    console.log(`批次 ${batchIndex}/${batchCount}: size=${batch.length}`);

    let sendResults;
    try {
      sendResults = await sendTestMessages(batch, smtpConfig, args.sendDelay, args.stopAfterSendFailures);
    } catch (error) {
      console.error(`SMTP 连接或认证失败，未改动数据库: ${error.message}`);
      return 2;
    }

    const batchRefused = sendResults.filter((item) => item.status === "recipient_refused");
    if (batchRefused.length > 0) {
      disableEntries(db, batchRefused, campaign, "smtp_recipient_refused", args.noDisable);
      refused.push(...batchRefused);
    }

    const pending = sendResults.filter((item) => item.status === "sent");
    const batchDelivered = await waitForDelivery(pending, mailConfig, args.timeout, args.pollInterval, args.mailLimit);
    const deliveredIds = new Set(batchDelivered.map((item) => item.id));

    if (batchDelivered.length > 0) {
      markDeliveredEntries(db, batchDelivered, campaign, args.noDisable);
      delivered.push(...batchDelivered);
    }

    const batchTimedOut = pending.filter((item) => !deliveredIds.has(item.id));
    if (batchTimedOut.length > 0) {
      disableEntries(db, batchTimedOut, campaign, "delivery_timeout", args.noDisable);
      timedOut.push(...batchTimedOut);
    }

    sendFailed.push(...sendResults.filter((item) => item.status === "send_failed"));
  }

  printSummary(delivered, timedOut, refused, sendFailed);
  return timedOut.length > 0 || refused.length > 0 || sendFailed.length > 0 ? 1 : 0;
}

function parseArgs(argv) {
  const args = {
    db: DEFAULT_DB_PATH,
    limit: 0,
    status: [],
    order: "oldest",
    timeout: 180,
    pollInterval: 5,
    mailLimit: 200,
    sendDelay: 0.2,
    batchSize: 0,
    emailDomain: "",
    email: [],
    excludeNoteContains: "",
    smtpCommandTimeout: DEFAULT_SMTP_COMMAND_TIMEOUT,
    stopAfterSendFailures: 3,
    noDisable: false,
    includeTestedDisabled: false,
    smtpHost: process.env.MAIL_TEST_SMTP_HOST || DEFAULT_SMTP_HOST,
    smtpPort: Number(process.env.MAIL_TEST_SMTP_PORT || DEFAULT_SMTP_PORT),
    smtpUser: process.env.MAIL_TEST_SMTP_USER || "",
    smtpPass: process.env.MAIL_TEST_SMTP_PASS || "",
    smtpFrom: process.env.MAIL_TEST_FROM || "",
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = () => {
      index += 1;
      if (index >= argv.length) {
        throw new Error(`参数 ${arg} 缺少值`);
      }
      return argv[index];
    };

    switch (arg) {
      case "--db":
        args.db = next();
        break;
      case "--limit":
        args.limit = Number(next());
        break;
      case "--status":
        args.status.push(next());
        break;
      case "--order":
        args.order = next();
        break;
      case "--timeout":
        args.timeout = Number(next());
        break;
      case "--poll-interval":
        args.pollInterval = Number(next());
        break;
      case "--mail-limit":
        args.mailLimit = Number(next());
        break;
      case "--send-delay":
        args.sendDelay = Number(next());
        break;
      case "--batch-size":
        args.batchSize = Number(next());
        break;
      case "--email-domain":
        args.emailDomain = next();
        break;
      case "--email":
        args.email.push(next());
        break;
      case "--exclude-note-contains":
        args.excludeNoteContains = next();
        break;
      case "--smtp-command-timeout":
        args.smtpCommandTimeout = Number(next());
        break;
      case "--stop-after-send-failures":
        args.stopAfterSendFailures = Number(next());
        break;
      case "--no-disable":
        args.noDisable = true;
        break;
      case "--include-tested-disabled":
        args.includeTestedDisabled = true;
        break;
      case "--smtp-host":
        args.smtpHost = next();
        break;
      case "--smtp-port":
        args.smtpPort = Number(next());
        break;
      case "--smtp-user":
        args.smtpUser = next();
        break;
      case "--smtp-pass":
        args.smtpPass = next();
        break;
      case "--smtp-from":
        args.smtpFrom = next();
        break;
      case "-h":
      case "--help":
        printHelp();
        process.exit(0);
      default:
        throw new Error(`未知参数: ${arg}`);
    }
  }

  const statuses = args.status.length > 0 ? args.status : ["active", "used"];
  for (const status of statuses) {
    if (!["active", "used", "disabled"].includes(status)) {
      throw new Error(`不支持的 status: ${status}`);
    }
  }
  if (!["oldest", "newest"].includes(args.order)) {
    throw new Error(`不支持的 order: ${args.order}`);
  }
  args.status = statuses;
  return args;
}

function printHelp() {
  console.log(`
批量测试 OAuth 邮箱池地址是否能转发到当前 CFWorker 收件箱。

用法:
  node scripts/test_oauth_mailboxes_delivery.mjs --status active --limit 10

参数:
  --status active|used|disabled  可重复传入；默认 active + used
  --limit 0                     检测数量；0 表示全部
  --order oldest|newest         检测顺序
  --timeout 180                 等待投递秒数
  --poll-interval 5             轮询 CFWorker 秒数
  --send-delay 0.2              发信间隔秒数
  --batch-size 0                每批发信数量；0 表示一次处理全部
  --email-domain passinbox.com  只检测指定邮箱域名
  --email user@example.com      只检测指定邮箱；可重复传入
  --exclude-note-contains text  排除 note 已包含指定文本的地址，便于中断后续跑
  --smtp-command-timeout 30     SMTP 连接和命令超时秒数
  --stop-after-send-failures 3  连续发信失败后停止当前批次
  --no-disable                  只检测，不写库
  --include-tested-disabled     disabled 复测时包含已经复测过的地址
`);
}

function readSmtpConfig(args) {
  const config = {
    host: String(args.smtpHost || "").trim(),
    port: Number(args.smtpPort || 0),
    user: String(args.smtpUser || "").trim(),
    pass: String(args.smtpPass || "").trim(),
    from: String(args.smtpFrom || "").trim(),
    commandTimeoutMs: Math.max(1, Number(args.smtpCommandTimeout || DEFAULT_SMTP_COMMAND_TIMEOUT)) * 1000,
  };
  const missing = Object.entries(config)
    .filter(([, value]) => !value)
    .map(([key]) => key);
  if (missing.length > 0) {
    throw new Error(`SMTP 配置不完整，缺少: ${missing.join(", ")}`);
  }
  return config;
}

function readRuntimeMailConfig(db) {
  const row = db.prepare("select value_json from app_settings where key = ?").get("runtime_mail_config");
  if (!row) {
    throw new Error("数据库缺少 runtime_mail_config");
  }
  const config = JSON.parse(row.value_json);
  const apiBase = String(config.apiBase || "").replace(/\/+$/, "");
  const adminPassword = String(config.adminPassword || "").trim();
  const adminToken = String(config.adminToken || "").trim();
  if (!apiBase || (!adminPassword && !adminToken)) {
    throw new Error("CFWorker 配置不完整，需要 apiBase 和 adminPassword/adminToken");
  }
  return { apiBase, adminPassword, adminToken };
}

function readTargets(db, limit, statuses, order, includeTestedDisabled, emailDomain, exactEmails, excludeNoteContains) {
  const placeholders = statuses.map(() => "?").join(",");
  const orderSql = order === "newest"
    ? "updated_at desc, created_at desc, id desc"
    : "created_at asc, id asc";
  const domain = String(emailDomain || "").trim().toLowerCase().replace(/^@/, "");
  const emails = exactEmails.map((email) => String(email || "").trim().toLowerCase()).filter(Boolean);
  const emailSql = emails.length > 0
    ? `and lower(email) in (${emails.map(() => "?").join(",")})`
    : "";
  const excludedNote = String(excludeNoteContains || "").trim();
  let sql = `
    select id, email, status, note
    from oauth_mailbox_pool_entries
    where status in (${placeholders})
      and (status != 'active' or note is null or note not like '%delivery-test verified%')
      and (? = 1 or status != 'disabled' or note is null or note not like '%delivery-test retested%')
      and (? = '' or lower(email) like ?)
      and (? = '' or note is null or note not like ?)
      ${emailSql}
    order by ${orderSql}
  `;
  const params = [
    ...statuses,
    includeTestedDisabled ? 1 : 0,
    domain,
    `%@${domain}`,
    excludedNote,
    `%${excludedNote}%`,
    ...emails,
  ];
  if (limit > 0) {
    sql += " limit ?";
    params.push(limit);
  }
  return db.prepare(sql).all(...params);
}

async function sendTestMessages(targets, smtpConfig, sendDelay, stopAfterSendFailures) {
  const results = [];
  let consecutiveSendFailures = 0;
  const smtp = new SmtpClient(smtpConfig);
  await smtp.connect();
  try {
    for (const [offset, item] of targets.entries()) {
      const index = offset + 1;
      const rawMessage = buildMessage(smtpConfig.from, item.email, item.token);
      try {
        await smtp.send(smtpConfig.from, item.email, rawMessage);
        item.status = "sent";
        consecutiveSendFailures = 0;
        console.log(`[${index}/${targets.length}] sent ${item.email} token=${item.token}`);
      } catch (error) {
        item.status = error.recipientRefused ? "recipient_refused" : "send_failed";
        item.error = error.message;
        consecutiveSendFailures = item.status === "send_failed" ? consecutiveSendFailures + 1 : 0;
        console.log(`[${index}/${targets.length}] ${item.status === "recipient_refused" ? "recipient refused" : "send failed"} ${item.email} ${error.message}`);
      }
      results.push(item);
      if (stopAfterSendFailures > 0 && consecutiveSendFailures >= stopAfterSendFailures) {
        console.log(`连续发信失败 ${consecutiveSendFailures} 次，停止当前批次；这些邮箱未停用。`);
        break;
      }
      if (sendDelay > 0) {
        await sleep(sendDelay * 1000);
      }
    }
  } finally {
    await smtp.close();
  }
  return results;
}

function buildMessage(from, to, token) {
  const subject = `codex mail delivery test ${token}`;
  const body = [
    "codex-register OAuth mailbox delivery test",
    `target=${to}`,
    `token=${token}`,
  ].join("\r\n");
  return [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${subject}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: 8bit",
    "",
    body,
    "",
  ].join("\r\n");
}

class SmtpClient {
  constructor(config) {
    this.config = config;
    this.socket = null;
    this.buffer = "";
    this.pending = [];
  }

  async connect() {
    this.socket = this.config.port === 465
      ? tls.connect({ host: this.config.host, port: this.config.port, servername: this.config.host })
      : net.connect({ host: this.config.host, port: this.config.port });
    this.socket.setEncoding("utf8");
    this.socket.setTimeout(this.config.commandTimeoutMs);
    this.socket.on("data", (chunk) => this.handleData(chunk));
    this.socket.on("error", (error) => {
      for (const pending of this.pending.splice(0)) {
        pending.reject(error);
      }
    });
    this.socket.on("timeout", () => {
      const error = new Error(`SMTP timeout after ${this.config.commandTimeoutMs / 1000}s`);
      for (const pending of this.pending.splice(0)) {
        pending.reject(error);
      }
      this.socket.destroy(error);
    });

    await onceConnect(this.socket);
    await this.expect([220]);
    await this.command(`EHLO ${smtpLocalName()}`, [250]);
    if (this.config.port !== 465) {
      await this.command("STARTTLS", [220]);
      this.socket = await upgradeToTls(this.socket, this.config.host);
      this.buffer = "";
      this.pending = [];
      this.socket.setEncoding("utf8");
      this.socket.setTimeout(this.config.commandTimeoutMs);
      this.socket.on("data", (chunk) => this.handleData(chunk));
      this.socket.on("timeout", () => {
        const error = new Error(`SMTP timeout after ${this.config.commandTimeoutMs / 1000}s`);
        for (const pending of this.pending.splice(0)) {
          pending.reject(error);
        }
        this.socket.destroy(error);
      });
      await this.command(`EHLO ${smtpLocalName()}`, [250]);
    }
    await this.command("AUTH LOGIN", [334]);
    await this.command(Buffer.from(this.config.user).toString("base64"), [334]);
    await this.command(Buffer.from(this.config.pass).toString("base64"), [235]);
  }

  async send(from, to, rawMessage) {
    await this.command(`MAIL FROM:<${from}>`, [250]);
    try {
      await this.command(`RCPT TO:<${to}>`, [250, 251]);
    } catch (error) {
      error.recipientRefused = true;
      await this.command("RSET", [250]).catch(() => {});
      throw error;
    }
    await this.command("DATA", [354]);
    await this.command(`${escapeSmtpData(rawMessage)}\r\n.`, [250]);
  }

  async close() {
    if (!this.socket || this.socket.destroyed) {
      return;
    }
    await this.command("QUIT", [221]).catch(() => {});
    this.socket.end();
  }

  command(line, expectedCodes) {
    this.socket.write(`${line}\r\n`);
    return this.expect(expectedCodes);
  }

  expect(expectedCodes) {
    return new Promise((resolve, reject) => {
      this.pending.push({ expectedCodes, resolve, reject });
      this.flushResponses();
    });
  }

  handleData(chunk) {
    this.buffer += chunk;
    this.flushResponses();
  }

  flushResponses() {
    while (this.pending.length > 0) {
      const response = readSmtpResponse(this.buffer);
      if (!response) {
        return;
      }
      this.buffer = this.buffer.slice(response.length);
      const pending = this.pending.shift();
      const code = Number(response.text.slice(0, 3));
      if (pending.expectedCodes.includes(code)) {
        pending.resolve(response.text);
      } else {
        const error = new Error(response.text.replace(/\r?\n/g, " | "));
        error.smtpCode = code;
        pending.reject(error);
      }
    }
  }
}

function readSmtpResponse(buffer) {
  const lines = buffer.split(/\r?\n/);
  let consumed = 0;
  for (const line of lines) {
    if (line === "" && consumed >= buffer.length) {
      return null;
    }
    consumed += line.length + (buffer.slice(consumed + line.length, consumed + line.length + 2) === "\r\n" ? 2 : 1);
    if (/^\d{3} /.test(line)) {
      return { text: buffer.slice(0, consumed).trimEnd(), length: consumed };
    }
  }
  return null;
}

function onceConnect(socket) {
  return new Promise((resolve, reject) => {
    socket.once("connect", resolve);
    socket.once("secureConnect", resolve);
    socket.once("error", reject);
  });
}

function upgradeToTls(socket, host) {
  return new Promise((resolve, reject) => {
    const secureSocket = tls.connect({ socket, servername: host }, () => resolve(secureSocket));
    secureSocket.once("error", reject);
  });
}

function smtpLocalName() {
  return "codex-register.local";
}

function escapeSmtpData(value) {
  return value.replace(/\r?\n\./g, "\r\n..");
}

async function waitForDelivery(targets, mailConfig, timeout, pollInterval, mailLimit) {
  if (targets.length === 0) {
    return [];
  }
  const remaining = new Map(targets.map((item) => [item.token, item]));
  const delivered = [];
  const deadline = Date.now() + Math.max(timeout, 1) * 1000;
  while (remaining.size > 0 && Date.now() < deadline) {
    try {
      const payload = await fetchCfMails(mailConfig, mailLimit);
      for (const token of [...remaining.keys()]) {
        if (!payloadContainsToken(payload, token)) {
          continue;
        }
        const item = remaining.get(token);
        remaining.delete(token);
        item.status = "delivered";
        delivered.push(item);
        console.log(`delivered ${item.email} token=${token}`);
      }
    } catch (error) {
      console.log(`CFWorker 轮询失败，继续等待: ${error.message}`);
    }
    if (remaining.size > 0) {
      console.log(`等待投递: delivered=${delivered.length}, remaining=${remaining.size}`);
      await sleep(Math.max(pollInterval, 1) * 1000);
    }
  }
  return delivered;
}

async function fetchCfMails(mailConfig, limit) {
  const requestedLimit = Math.max(limit, 1);
  const limits = [requestedLimit, 200, 100, 50, 20].filter((value, index, array) => value <= requestedLimit && array.indexOf(value) === index);
  let lastError;
  for (const currentLimit of limits) {
    const query = new URLSearchParams({ limit: String(currentLimit), offset: "0" });
    const response = await fetch(`${mailConfig.apiBase}/admin/mails?${query}`, {
      headers: {
        Accept: "application/json, text/plain, */*",
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36",
        ...authHeaders(mailConfig),
      },
    }).catch((error) => {
      lastError = error;
      return null;
    });
    if (!response) {
      continue;
    }
    if (response.ok) {
      return response.json();
    }
    lastError = new Error(`HTTP ${response.status}`);
    if (response.status !== 400) {
      throw lastError;
    }
  }
  throw lastError || new Error("CFWorker 邮件列表请求失败");
}

function payloadContainsToken(payload, token) {
  const needle = normalizeSearchText(token);
  for (const value of iterSearchValues(payload)) {
    for (const candidate of expandMailSearchValues(value)) {
      if (normalizeSearchText(candidate).includes(needle)) {
        return true;
      }
    }
  }
  return false;
}

function* iterSearchValues(value) {
  if (Array.isArray(value)) {
    for (const nested of value) {
      yield* iterSearchValues(nested);
    }
    return;
  }
  if (value && typeof value === "object") {
    for (const nested of Object.values(value)) {
      yield* iterSearchValues(nested);
    }
    return;
  }
  if (value !== null && value !== undefined) {
    yield String(value);
  }
}

function expandMailSearchValues(value) {
  const candidates = [value];
  if (!looksLikeRawMail(value)) {
    return candidates;
  }
  candidates.push(decodeQuotedPrintable(value));
  const subjectMatch = value.match(/^Subject:\s*(.+)$/im);
  if (subjectMatch) {
    candidates.push(subjectMatch[1]);
  }
  return candidates;
}

function looksLikeRawMail(value) {
  const lowered = value.slice(0, 2048).toLowerCase();
  return lowered.includes("subject:") || lowered.includes("content-transfer-encoding:") || lowered.includes("\nfrom:");
}

function decodeQuotedPrintable(value) {
  const withoutSoftBreaks = value.replace(/=\r?\n/g, "");
  return withoutSoftBreaks.replace(/=([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)));
}

function normalizeSearchText(value) {
  return String(value)
    .replace(/=\r?\n/g, "")
    .replace(/\r/g, "\n")
    .split(/\s+/)
    .join("")
    .toLowerCase();
}

function authHeaders(mailConfig) {
  if (mailConfig.adminToken) {
    return { Authorization: mailConfig.adminToken };
  }
  return { "x-admin-auth": mailConfig.adminPassword };
}

function disableEntries(db, items, campaign, reason, noDisable) {
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    update oauth_mailbox_pool_entries
    set status = 'disabled',
        note = case
          when note is null or trim(note) = '' then @note
          else note || char(10) || @note
        end,
        cooldown_until = null,
        updated_at = @now
    where id = @id
  `);
  const tx = db.transaction((rows) => {
    for (const item of rows) {
      const note = item.originalStatus === "disabled"
        ? `delivery-test retested still-disabled reason=${reason} campaign=${campaign} at=${now}`
        : `delivery-test disabled reason=${reason} campaign=${campaign} at=${now}`;
      stmt.run({ note, now, id: item.id });
      console.log(`disabled ${item.email} reason=${reason}`);
    }
  });
  for (const item of items) {
    if (noDisable) {
      console.log(`would disable ${item.email} reason=${reason}`);
    }
  }
  if (!noDisable) {
    tx(items);
  }
}

function markDeliveredEntries(db, items, campaign, noDisable) {
  if (noDisable) {
    return;
  }
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    update oauth_mailbox_pool_entries
    set status = case when status = 'disabled' then 'active' else status end,
        note = case
          when note is null or trim(note) = '' then @note
          else note || char(10) || @note
        end,
        cooldown_until = null,
        updated_at = @now
    where id = @id
  `);
  const tx = db.transaction((rows) => {
    for (const item of rows) {
      const restored = item.originalStatus === "disabled" ? " restored" : "";
      const note = `delivery-test verified${restored} campaign=${campaign} at=${now}`;
      stmt.run({ note, now, id: item.id });
      if (item.originalStatus === "disabled") {
        console.log(`restored ${item.email} from disabled`);
      }
    }
  });
  tx(items);
}

function printSummary(delivered, timedOut, refused, sendFailed) {
  console.log("检测完成");
  console.log(`delivered=${delivered.length}`);
  console.log(`delivery_timeout_disabled=${timedOut.length}`);
  console.log(`recipient_refused_disabled=${refused.length}`);
  console.log(`send_failed_not_disabled=${sendFailed.length}`);
  for (const [label, items] of [
    ["timeout", timedOut],
    ["refused", refused],
    ["send_failed", sendFailed],
  ]) {
    if (items.length === 0) {
      continue;
    }
    console.log(`${label}:`);
    for (const item of items) {
      console.log(`  ${item.email} ${item.error || ""}`);
    }
  }
}

function randomToken(length) {
  return crypto.randomBytes(Math.ceil(length * 0.75)).toString("base64url").slice(0, length).toLowerCase();
}

function formatUtcCompact(date) {
  return date.toISOString().replace(/\D/g, "").slice(0, 14);
}

function mask(value) {
  if (value.length <= 4) {
    return "*".repeat(value.length);
  }
  return `${value.slice(0, 2)}***${value.slice(-2)}`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
