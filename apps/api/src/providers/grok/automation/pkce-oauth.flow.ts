import type { AutomationSourceDriverContext } from "../../../registration/automation/sources/types";
import {
  resolveFlowDelayMs,
  waitForPageSettled,
} from "../../../registration/automation/browser.utils";
import {
  authorizeGrokPkceInBrowser,
  GrokOAuthBrowserError,
} from "./pkce-authorization.flow";
import {
  XAI_CLI_BASE_URL,
  XAI_OAUTH_CLIENT_ID,
  XAI_OAUTH_SCOPE,
  createXaiPkceAuthorization,
} from "../infrastructure/oauth/xai-pkce-oauth";
import {
  XaiPkceOAuthClient,
  type XaiOAuthToken,
} from "../infrastructure/oauth/xai-pkce-oauth.client";

const GROK_BROWSER_OAUTH_MIN_TIMEOUT_MS = 240_000;

export type GrokSub2ApiOAuthCredentials = {
  access_token: string;
  refresh_token: string;
  token_type: string;
  client_id: string;
  scope: string;
  base_url: string;
  expires_at: string;
  email: string;
  id_token?: string;
};

export type GrokPkceOAuthFlowResult = {
  token: XaiOAuthToken;
  credentials: GrokSub2ApiOAuthCredentials;
};

export async function runGrokPkceOAuthFlow(
  context: AutomationSourceDriverContext,
): Promise<GrokPkceOAuthFlowResult> {
  const email = String(context.identity.email || "").trim();
  const password = String(context.identity.password || "");
  if (!email || !password) {
    throw new Error("Grok PKCE OAuth 需要邮箱和密码");
  }

  await context.identity.assertNotStopped?.();
  await waitForPageSettled(context.page, context.timeoutMs, {
    timeoutMs: 15_000,
    postIdleDelayMs: Math.max(500, resolveFlowDelayMs(context.page)),
  });
  context.logger.action("生成 Sub2API Grok PKCE 授权会话");
  const authorization = createXaiPkceAuthorization();
  context.logger.success("Sub2API Grok PKCE 授权会话已创建", {
    clientId: authorization.session.clientId,
    redirectUri: authorization.session.redirectUri,
    scope: authorization.session.scope,
  });

  let callback;
  try {
    callback = await authorizeGrokPkceInBrowser({
      page: context.page,
      authorizationUrl: authorization.authorizationUrl,
      redirectUri: authorization.session.redirectUri,
      expectedState: authorization.session.state,
      email,
      password,
      timeoutMs: Math.max(GROK_BROWSER_OAUTH_MIN_TIMEOUT_MS, context.timeoutMs),
      logger: context.logger,
      assertNotStopped: context.identity.assertNotStopped,
    });
  } catch (error) {
    if (error instanceof GrokOAuthBrowserError && error.code === "blocked") {
      context.identity.sourceAccount &&= {
        ...context.identity.sourceAccount,
        disableOnFailure: true,
      };
    }
    throw error;
  }

  await context.identity.assertNotStopped?.();
  context.logger.action("使用 PKCE authorization code 兑换 Grok token");
  const client = new XaiPkceOAuthClient({
    requestTimeoutMs: Math.max(60_000, context.timeoutMs),
  });
  const token = await client.exchangeAuthorizationCode({
    code: callback.code,
    codeVerifier: authorization.session.codeVerifier,
    redirectUri: authorization.session.redirectUri,
    clientId: authorization.session.clientId,
  });
  if (!token.refreshToken) {
    throw new Error("Grok PKCE token 响应缺少 refresh_token");
  }
  assertMatchingNonce(token.idToken, authorization.session.nonce);

  const credentials = buildGrokSub2ApiCredentials(token, email);
  context.logger.success("Sub2API Grok OAuth 凭据已获取", {
    accessToken: token.accessToken,
    refreshToken: token.refreshToken,
    idToken: token.idToken,
    expiresAt: credentials.expires_at,
  });
  return { token, credentials };
}

function buildGrokSub2ApiCredentials(
  token: XaiOAuthToken,
  email: string,
): GrokSub2ApiOAuthCredentials {
  const credentials: GrokSub2ApiOAuthCredentials = {
    access_token: token.accessToken,
    refresh_token: token.refreshToken,
    token_type: token.tokenType || "Bearer",
    client_id: XAI_OAUTH_CLIENT_ID,
    scope: token.scope || XAI_OAUTH_SCOPE,
    base_url: XAI_CLI_BASE_URL,
    expires_at: toRfc3339Seconds(token.expiresAt),
    email,
  };
  if (token.idToken) {
    credentials.id_token = token.idToken;
  }
  return credentials;
}

function assertMatchingNonce(idToken: string, expectedNonce: string): void {
  if (!idToken) {
    return;
  }
  const claims = decodeJwtPayload(idToken);
  const nonce = String(claims?.nonce || "").trim();
  if (nonce && nonce !== expectedNonce) {
    throw new Error("Grok OAuth ID token nonce 与当前 PKCE 会话不匹配");
  }
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const payload = String(token || "").split(".")[1];
  if (!payload) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

function toRfc3339Seconds(unixSeconds: number): string {
  return new Date(Math.max(0, Math.floor(unixSeconds)) * 1000)
    .toISOString()
    .replace(/\.000Z$/, "Z");
}
