import path from "path";

import { nowIso } from "../../../../platform/time/datetime";
import type {
  AccountSnapshot,
  AutomationIdentity,
  OAuthTokenPayload,
  TokenSnapshot,
} from "../../../../registration/automation/automation.types";

export function buildOpenAiTokenSnapshot(
  runId: string,
  identity: AutomationIdentity,
  tokens: OAuthTokenPayload,
): TokenSnapshot {
  return {
    id: runId,
    createdAt: nowIso(),
    email: identity.email,
    accessToken: String(tokens.accessToken || ""),
    refreshToken: String(tokens.refreshToken || ""),
    idToken: String(tokens.idToken || ""),
    expiresIn: Number(tokens.expiresIn || 0),
    accountId: String(tokens.accountId || ""),
  };
}

export function buildOpenAiAccountSnapshot(params: {
  runId: string;
  identity: AutomationIdentity;
  finalUrl: string;
  artifactsDir: string;
  refreshTokenPresent?: boolean;
  error?: string;
}): AccountSnapshot {
  const refreshTokenPresent = Boolean(params.refreshTokenPresent ?? true);
  return {
    id: params.runId,
    createdAt: nowIso(),
    source: "openai",
    credentialType: "oauth_refresh_token",
    input: {
      email: params.identity.email,
      password: params.identity.password,
      name: params.identity.name,
      birthdate: params.identity.birthdate,
    },
    result: {
      finalUrl: params.finalUrl,
      refreshTokenPresent,
      credentialPresent: refreshTokenPresent,
    },
    error: String(params.error || ""),
    artifacts: {
      runJson: path.join(params.artifactsDir, "run.json"),
      directory: params.artifactsDir,
    },
  };
}
