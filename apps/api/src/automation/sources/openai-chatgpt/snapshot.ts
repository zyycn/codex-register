import path from "path";

import { nowIso } from "../../../common/datetime";
import type {
  AccountSnapshot,
  AutomationIdentity,
  TokenSnapshot,
} from "../../automation.types";

export function buildOpenAiChatgptTokenSnapshot(params: {
  runId: string;
  email: string;
  accessToken: string;
  accountId: string;
  expiresIn: number;
  sessionToken?: string;
}): TokenSnapshot {
  const accessPayload = decodeJwtPayload(params.accessToken);
  const auth = readObject(accessPayload["https://api.openai.com/auth"]) ?? {};
  const profile = readObject(accessPayload["https://api.openai.com/profile"]) ?? {};
  const email = String(profile?.email ?? accessPayload.email ?? params.email ?? "").trim() || params.email;
  const userId = String(auth?.chatgpt_user_id ?? auth?.user_id ?? "").trim();
  const planType = String(auth?.chatgpt_plan_type ?? "free").trim() || "free";
  const idToken = buildCompatIdToken({
    clientId: "app_EMoamEEZ73f0CkXaXp7hrann",
    email,
    accountId: String(params.accountId || auth?.chatgpt_account_id || "").trim(),
    userId,
    planType,
    exp: normalizeUnixSeconds(accessPayload.exp),
    iat: normalizeUnixSeconds(accessPayload.iat),
  });

  return {
    id: params.runId,
    createdAt: nowIso(),
    email,
    accessToken: String(params.accessToken || ""),
    refreshToken: String(params.sessionToken || ""),
    idToken,
    expiresIn: Math.max(0, Math.round(Number(params.expiresIn) || 0)),
    accountId: String(params.accountId || ""),
  };
}

export function buildOpenAiChatgptAccountSnapshot(params: {
  runId: string;
  identity: AutomationIdentity;
  email: string;
  finalUrl: string;
  artifactsDir: string;
  error?: string;
}): AccountSnapshot {
  return {
    id: params.runId,
    createdAt: nowIso(),
    source: "openai-chatgpt",
    credentialType: "session_access_token",
    input: {
      email: params.email,
      password: params.identity.password,
      name: params.identity.name,
      birthdate: params.identity.birthdate,
    },
    result: {
      finalUrl: params.finalUrl,
      refreshTokenPresent: false,
      credentialPresent: true,
    },
    error: String(params.error || ""),
    artifacts: {
      runJson: path.join(params.artifactsDir, "run.json"),
      directory: params.artifactsDir,
    },
  };
}

function decodeJwtPayload(token: string): Record<string, unknown> {
  const parts = String(token || "").split(".");
  if (parts.length < 2) {
    return {};
  }
  try {
    const normalized = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = Buffer.from(normalized, "base64").toString("utf8");
    const payload = JSON.parse(json);
    return readObject(payload) ?? {};
  } catch {
    return {};
  }
}

function readObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function normalizeUnixSeconds(value: unknown): number {
  const parsed = Math.round(Number(value || 0));
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}

function buildCompatIdToken(params: {
  clientId: string;
  email: string;
  accountId: string;
  userId: string;
  planType: string;
  exp: number;
  iat: number;
}): string {
  return [
    base64UrlEncodeJson({ alg: "RS256", typ: "JWT", kid: "compat" }),
    base64UrlEncodeJson({
      aud: [params.clientId],
      email: params.email,
      exp: params.exp,
      iat: params.iat,
      iss: "https://auth.openai.com",
      "https://api.openai.com/auth": {
        account_id: params.accountId,
        chatgpt_account_id: params.accountId,
        chatgpt_user_id: params.userId,
        user_id: params.userId,
        organization_id: "",
        project_id: "",
        chatgpt_plan_type: params.planType,
      },
      sub: params.userId,
    }),
    base64UrlEncodeString("local_compat_signature"),
  ].join(".");
}

function base64UrlEncodeJson(value: unknown): string {
  return base64UrlEncodeString(JSON.stringify(value));
}

function base64UrlEncodeString(value: string): string {
  return Buffer
    .from(String(value || ""), "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}
