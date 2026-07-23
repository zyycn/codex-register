import {
  createPrivateKey,
  generateKeyPairSync,
  sign,
} from "node:crypto";
import type { KeyObject } from "node:crypto";
import os from "node:os";

import type {
  AutomationPage,
  RunLogger,
} from "../../../registration/automation/automation.types";

const CHATGPT_SESSION_URL = "https://chatgpt.com/api/auth/session";
const DEFAULT_AUTH_API_BASE = "https://auth.openai.com/api/accounts";
const SESSION_WAIT_TIMEOUT_MS = 60000;
const SESSION_RETRY_INTERVAL_MS = 1500;

type FetchLike = typeof globalThis.fetch;

type JwtClaims = Record<string, unknown> & {
  "https://api.openai.com/auth"?: Record<string, unknown>;
  "https://api.openai.com/profile"?: Record<string, unknown>;
};

export type OpenAiChatGptSession = {
  accessToken: string;
  expiresAt: string;
};

export type OpenAiAgentIdentity = {
  agentRuntimeId: string;
  agentPrivateKey: string;
  accountId: string;
  chatgptUserId: string;
  email: string;
  planType: string;
  chatgptAccountIsFedramp: boolean;
  taskId: string;
  sessionExpiresAt: string;
};

export async function fetchOpenAiChatGptSession(params: {
  page: AutomationPage;
  timeoutMs?: number;
  logger?: RunLogger;
}): Promise<OpenAiChatGptSession> {
  const timeoutMs = Math.max(5000, params.timeoutMs ?? SESSION_WAIT_TIMEOUT_MS);
  const deadline = Date.now() + timeoutMs;
  let lastStatus = 0;
  let lastError = "";

  params.logger?.action("开始读取 ChatGPT session", {
    url: CHATGPT_SESSION_URL,
  });

  while (Date.now() < deadline) {
    await params.page.__assertNotStopped?.();
    try {
      const response = await params.page.context().request.get(CHATGPT_SESSION_URL, {
        headers: {
          accept: "application/json",
        },
        timeout: Math.min(timeoutMs, 30000),
      });
      lastStatus = Number(response.status() ?? 0);
      const payload = await response.json().catch(() => null) as Record<string, unknown> | null;
      const resolvedToken = resolveSessionAccessToken(payload);
      if (resolvedToken) {
        params.logger?.success("ChatGPT session 已获取", {
          status: lastStatus,
          tokenField: resolvedToken.field,
          expiresAt: String(payload?.expires || ""),
        });
        return {
          accessToken: resolvedToken.token,
          expiresAt: String(payload?.expires || "").trim(),
        };
      }
      lastError = "session response omitted a valid accessToken JWT";
    } catch (error) {
      lastError = errorMessage(error);
    }

    await delay(SESSION_RETRY_INTERVAL_MS);
  }

  throw new Error(`ChatGPT session 获取失败: status=${lastStatus || "unknown"}, ${lastError || "timeout"}`);
}

function resolveSessionAccessToken(payload: Record<string, unknown> | null): {
  field: "accessToken" | "sessionToken";
  token: string;
} | null {
  const candidates = [
    { field: "accessToken" as const, token: String(payload?.accessToken || "").trim() },
    { field: "sessionToken" as const, token: String(payload?.sessionToken || "").trim() },
  ];
  for (const candidate of candidates) {
    if (!candidate.token) {
      continue;
    }
    try {
      decodeJwtClaims(candidate.token);
      return candidate;
    } catch {
      continue;
    }
  }
  return null;
}

export async function registerOpenAiAgentIdentity(params: {
  session: OpenAiChatGptSession;
  authApiBase?: string;
  fetchImpl?: FetchLike;
  now?: () => Date;
}): Promise<OpenAiAgentIdentity> {
  const fetchImpl = params.fetchImpl ?? globalThis.fetch;
  const claims = decodeJwtClaims(params.session.accessToken);
  const openaiAuth = readObject(claims["https://api.openai.com/auth"]);
  const profile = readObject(claims["https://api.openai.com/profile"]);
  const accountId = String(openaiAuth.chatgpt_account_id || "").trim();
  const chatgptUserId = String(openaiAuth.chatgpt_user_id || openaiAuth.user_id || "").trim();
  const planType = String(openaiAuth.chatgpt_plan_type || "unknown").trim() || "unknown";
  const chatgptAccountIsFedramp = Boolean(openaiAuth.chatgpt_account_is_fedramp);
  if (!accountId || !chatgptUserId) {
    throw new Error("ChatGPT session JWT 缺少 chatgpt_account_id 或 chatgpt_user_id");
  }

  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const privateKeyDer = privateKey.export({ format: "der", type: "pkcs8" });
  const privateKeyBase64 = Buffer.from(privateKeyDer).toString("base64");
  const publicKeySsh = toSshEd25519PublicKey(publicKey);
  const authApiBase = String(
    params.authApiBase
      ?? process.env.OPENAI_AGENT_AUTH_API_BASE
      ?? DEFAULT_AUTH_API_BASE,
  ).replace(/\/$/, "");

  const agent = await postJson({
    fetchImpl,
    url: `${authApiBase}/v1/agent/register`,
    headers: {
      authorization: `Bearer ${params.session.accessToken}`,
      ...(chatgptAccountIsFedramp ? { "x-openai-fedramp": "true" } : {}),
    },
    body: {
      abom: {
        agent_version: "0.145.0",
        agent_harness_id: "codex-cli",
        running_location: `cli-${os.platform()}`,
      },
      agent_public_key: publicKeySsh,
      capabilities: ["responsesapi"],
      ttl: null,
    },
    timeoutMs: 15000,
  });
  const agentRuntimeId = String(agent.agent_runtime_id || "").trim();
  if (!agentRuntimeId) {
    throw new Error("Agent Identity 注册成功但响应缺少 agent_runtime_id");
  }

  const taskTimestamp = (params.now?.() ?? new Date()).toISOString().replace(/\.\d{3}Z$/, "Z");
  const signaturePayload = `${agentRuntimeId}:${taskTimestamp}`;
  const signature = sign(
    null,
    Buffer.from(signaturePayload),
    createPrivateKey(privateKey.export({ format: "pem", type: "pkcs8" })),
  ).toString("base64");
  const task = await postJson({
    fetchImpl,
    url: `${authApiBase}/v1/agent/${encodeURIComponent(agentRuntimeId)}/task/register`,
    headers: {},
    body: {
      timestamp: taskTimestamp,
      signature,
    },
    timeoutMs: 30000,
  });

  return {
    agentRuntimeId,
    agentPrivateKey: privateKeyBase64,
    accountId,
    chatgptUserId,
    email: String(profile.email || "").trim(),
    planType,
    chatgptAccountIsFedramp,
    taskId: String(task.task_id || task.taskId || "").trim(),
    sessionExpiresAt: params.session.expiresAt,
  };
}

function decodeJwtClaims(jwt: string): JwtClaims {
  const parts = String(jwt || "").split(".");
  if (parts.length !== 3) {
    throw new Error("ChatGPT sessionToken 不是有效的 JWT");
  }
  try {
    return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as JwtClaims;
  } catch {
    throw new Error("ChatGPT sessionToken JWT payload 解析失败");
  }
}

function toSshEd25519PublicKey(publicKey: KeyObject): string {
  const der = publicKey.export({ format: "der", type: "spki" });
  const raw = der.subarray(-32);
  const type = Buffer.from("ssh-ed25519");
  const blob = Buffer.concat([
    uint32(type.length),
    type,
    uint32(raw.length),
    raw,
  ]);
  return `ssh-ed25519 ${blob.toString("base64")}`;
}

function uint32(value: number): Buffer {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32BE(value);
  return buffer;
}

async function postJson(params: {
  fetchImpl: FetchLike;
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  timeoutMs: number;
}): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs);
  try {
    const response = await params.fetchImpl(params.url, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        ...params.headers,
      },
      body: JSON.stringify(params.body),
      signal: controller.signal,
    });
    const text = await response.text();
    if (!response.ok) {
      const clipped = text.length > 800 ? `${text.slice(0, 800)}...` : text;
      throw new Error(`Agent Identity API ${response.status} ${response.statusText}: ${clipped}`);
    }
    if (!text) {
      return {};
    }
    try {
      return JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new Error("Agent Identity API 返回了无效 JSON");
    }
  } finally {
    clearTimeout(timer);
  }
}

function readObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error || "");
}

function delay(timeoutMs: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, timeoutMs));
}
