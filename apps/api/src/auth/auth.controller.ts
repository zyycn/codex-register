import { Controller, Get, Query, Res } from "@nestjs/common";
import type { Response } from "express";

import type { JsonObject, OAuthConfig, OAuthTokenPayload } from "../automation/automation.types";
import {
  getOAuthPkceSession,
  setOAuthPkceSessionTokenError,
  setOAuthPkceSessionTokens,
} from "../common/oauth-pkce-store";

@Controller("auth")
export class AuthController {
  @Get("verify")
  verify(): { ok: true } {
    return { ok: true };
  }

  @Get("callback")
  async handleCallback(
    @Query("code") code?: string,
    @Query("state") state?: string,
    @Query("error") error?: string,
    @Query("error_description") errorDescription?: string,
    @Res() res?: Response,
  ): Promise<void> {
    const tokenResult = await exchangeCallbackToken({
      code: String(code || ""),
      state: String(state || ""),
      error: String(error || ""),
    });
    const body = renderCallbackHtml({
      code: String(code || ""),
      state: String(state || ""),
      error: String(error || ""),
      errorDescription: String(errorDescription || ""),
      refreshToken: tokenResult.refreshToken,
      tokenExchangeError: tokenResult.error,
    });

    res?.status(200).type("html").send(body);
  }
}

async function exchangeCallbackToken(params: {
  code: string;
  state: string;
  error: string;
}): Promise<{ refreshToken: string; error: string }> {
  if (params.error || !params.code || !params.state) {
    return { refreshToken: "", error: "" };
  }

  const session = getOAuthPkceSession(params.state);
  if (!session) {
    return { refreshToken: "", error: "未找到当前 state 对应的 PKCE 会话，无法交换 refresh_token" };
  }
  if (session.tokens) {
    return { refreshToken: session.tokens.refreshToken, error: session.tokenError || "" };
  }

  try {
    const tokens = await exchangeCodeForTokens({
      code: params.code,
      codeVerifier: session.codeVerifier,
      oauth: session.oauth,
    });
    setOAuthPkceSessionTokens(params.state, tokens);
    return { refreshToken: tokens.refreshToken, error: "" };
  } catch (error) {
    const message = errorMessage(error);
    setOAuthPkceSessionTokenError(params.state, message);
    return { refreshToken: "", error: message };
  }
}

async function exchangeCodeForTokens(params: {
  code: string;
  codeVerifier: string;
  oauth: OAuthConfig;
}): Promise<OAuthTokenPayload> {
  const payload = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: params.oauth.clientId,
    code: params.code,
    redirect_uri: params.oauth.redirectUri,
    code_verifier: params.codeVerifier,
  });

  const response = await fetch(`${params.oauth.issuer}/oauth/token`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
      Origin: params.oauth.issuer,
      Referer: `${params.oauth.issuer}${params.oauth.consentPathFragment}`,
    },
    body: payload.toString(),
  });

  const text = await response.text();
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${text.slice(0, 300)}`);
  }

  return normalizeTokenPayload(asObject(JSON.parse(text)));
}

function normalizeTokenPayload(payload: JsonObject): OAuthTokenPayload {
  const idToken = String(payload.id_token || "").trim();
  const claims = parseJwtPayload(idToken);
  const authClaims = asObject(claims["https://api.openai.com/auth"]);

  return {
    accessToken: String(payload.access_token || "").trim(),
    refreshToken: String(payload.refresh_token || "").trim(),
    idToken,
    expiresIn: Number(payload.expires_in || 0) || 0,
    email: String(claims.email || "").trim(),
    accountId: String(authClaims.chatgpt_account_id || "").trim(),
    raw: payload,
  };
}

function parseJwtPayload(token: string): JsonObject {
  const parts = String(token || "").split(".");
  if (parts.length < 2) {
    return {};
  }

  try {
    return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch (error) {
    return {};
  }
}

function asObject(value: unknown): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as JsonObject
    : {};
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? String(error.message || "")
    : String(error || "");
}

function renderCallbackHtml(params: {
  code: string;
  state: string;
  error: string;
  errorDescription: string;
  refreshToken: string;
  tokenExchangeError: string;
}): string {
  const hasError = Boolean(params.error);
  const title = hasError ? "回调失败" : "回调成功";
  const rows = hasError
    ? [
        renderRow("error", params.error),
        renderRow("error_description", params.errorDescription),
      ]
    : [
        renderRow("code", params.code),
        renderRow("state", params.state),
        renderRow("refresh_token", params.refreshToken),
        renderRow("token_exchange_error", params.tokenExchangeError),
      ].filter(Boolean);

  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
    <style>
      :root {
        color-scheme: light;
        --bg: #f4f7fb;
        --surface: #ffffff;
        --text: #162033;
        --muted: #5d6b82;
        --border: #d8e0eb;
        --ok: #138a5d;
        --warn: #b45309;
      }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        min-height: 100vh;
        display: grid;
        place-items: center;
        padding: 24px;
        background: radial-gradient(circle at top, #ffffff 0%, var(--bg) 60%);
        color: var(--text);
        font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }
      main {
        width: min(760px, 100%);
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: 20px;
        padding: 24px;
        box-shadow: 0 18px 50px rgba(25, 40, 66, 0.08);
      }
      h1 {
        margin: 0 0 8px;
        font-size: 22px;
      }
      p {
        margin: 0 0 18px;
        color: var(--muted);
      }
      .badge {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 6px 10px;
        border-radius: 999px;
        margin-bottom: 14px;
        background: ${hasError ? "#fff7ed" : "#ecfdf5"};
        color: ${hasError ? "var(--warn)" : "var(--ok)"};
        font-weight: 600;
      }
      dl {
        display: grid;
        grid-template-columns: 140px 1fr;
        gap: 10px 16px;
        margin: 0;
      }
      dt {
        color: var(--muted);
      }
      dd {
        margin: 0;
        word-break: break-all;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      }
      .empty {
        color: #98a3b7;
      }
    </style>
  </head>
  <body>
    <main>
      <div class="badge">${hasError ? "回调异常" : "回调成功"}</div>
      <h1>${escapeHtml(title)}</h1>
      <p>${hasError ? "授权回调返回了错误参数。" : "授权回调已经到达。"} </p>
      <dl>${rows.join("")}</dl>
    </main>
  </body>
</html>`;
}

function renderRow(label: string, value: string): string {
  if (!value) {
    return "";
  }
  return `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`;
}

function escapeHtml(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
