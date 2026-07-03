import { randomUUID } from "crypto";

import { completeAboutYou } from "../../oauth-flow";
import { runAutomationStep } from "../../run/step-runner";
import { isSignupOAuthContinuationUrl, runSignupFlow } from "../../signup-flow";
import { waitForPageSettled } from "../../browser.utils";
import type {
  AccountSnapshot,
  AutomationPage,
  JsonObject,
  RunLogger,
  TokenSnapshot,
} from "../../automation.types";
import type { AutomationSourceDriverContext } from "../types";
import {
  buildOpenAiChatgptAccountSnapshot,
  buildOpenAiChatgptTokenSnapshot,
} from "./snapshot";

const SESSION_FETCH_TIMEOUT_MS = 60_000;
const SESSION_FETCH_RETRY_DELAY_MS = 2000;
const SESSION_FETCH_RETURN_URL = "https://chatgpt.com/";
const WORKSPACE_SWITCH_TIMEOUT_MS = 20_000;
const WORKSPACE_SWITCH_POST_CLICK_DELAY_MS = 2000;
const WORKSPACE_ACCOUNT_SWITCH_URL = "https://chatgpt.com/";
const WORKSPACE_ACCOUNT_SWITCH_DELAY_MS = 2000;
const WORKSPACE_JOIN_INTERVAL_MS = 1500;
const WORKSPACE_JOIN_MAX_RETRIES = 3;
const WORKSPACE_JOIN_RETRY_DELAY_MS = 5000;
const OPENAI_CHATGPT_SESSION_COOKIE_NAMES = [
  "__Secure-next-auth.session-token",
  "next-auth.session-token",
  "__Secure-authjs.session-token",
  "authjs.session-token",
];

type OpenAiChatgptSession = {
  accessToken: string;
  sessionToken: string;
  email: string;
  accountId: string;
  expiresIn: number;
};

type WorkspaceJoinResult = {
  workspaceId: string;
  action: "request" | "accept";
  ok: boolean;
  status: number;
  message: string;
};

export type OpenAiChatgptFlowResult = {
  finalUrl: string;
  stepResults: Array<{ name: string; skipped: boolean }>;
  aboutYou: Record<string, unknown> | null;
  session: OpenAiChatgptSession;
  workspaceResults: WorkspaceJoinResult[];
  tokenSnapshot: TokenSnapshot;
  accountSnapshot: AccountSnapshot;
};

export async function runOpenAiChatgptFlow(context: AutomationSourceDriverContext): Promise<OpenAiChatgptFlowResult> {
  const { config, identity, logger, page } = context;
  const flowResult = await runSignupFlow({
    page,
    config,
    context: identity,
    artifactsDir: context.artifactsDir,
    timeoutMs: context.timeoutMs,
    logger,
  });
  const stepResults = [...flowResult.stepResults];
  let aboutYou: Record<string, unknown> | null = null;

  if (shouldFinalizeOpenAiChatgpt(flowResult)) {
    logger.info("注册页面阶段结束，检查 AboutYou 与登录态", {
      finalUrl: flowResult.finalUrl,
    });
    aboutYou = await runAutomationStep(stepResults, "complete-about-you", async () => completeAboutYou({
      page,
      context: identity,
      artifactsDir: context.artifactsDir,
      timeoutMs: context.timeoutMs,
      logger,
    }));
  }

  const workspaceIds = parseWorkspaceIds(config.openaiChatgptWorkspaceIds);
  const bootstrapSession = workspaceIds.length
    ? await runAutomationStep(stepResults, "fetch-session-token-bootstrap", async () => fetchOpenAiChatgptSession({
      page,
      timeoutMs: context.timeoutMs,
    }))
    : null;
  const workspaceAccessToken = bootstrapSession?.accessToken || "";
  const workspaceResults = workspaceIds.length
    ? await runAutomationStep(stepResults, `workspace-${config.openaiChatgptWorkspaceAction}`, async () => runWorkspaceJoins({
      page,
      accessToken: workspaceAccessToken,
      workspaceIds,
      action: config.openaiChatgptWorkspaceAction,
    }))
    : [];
  const hasSuccessfulWorkspaceResult = workspaceResults.some((item) => item.ok);
  const preferredWorkspaceId = workspaceResults.find((item) => item.ok)?.workspaceId || workspaceIds[0] || "";
  const shouldSwitchWorkspaceContext = hasSuccessfulWorkspaceResult
    && (!preferredWorkspaceId || bootstrapSession?.accountId !== preferredWorkspaceId);

  let session: OpenAiChatgptSession | null = null;
  if (shouldSwitchWorkspaceContext) {
    session = await runAutomationStep(stepResults, "workspace-switch-context", async () => switchWorkspaceContext({
      page,
      timeoutMs: context.timeoutMs,
      logger,
      workspaceId: preferredWorkspaceId,
      sessionToken: bootstrapSession?.sessionToken || "",
    }));
  }

  if (!session) {
    session = await runAutomationStep(stepResults, "fetch-session-token", async () => fetchOpenAiChatgptSession({
      page,
      timeoutMs: context.timeoutMs,
    }));
  }

  const resolvedEmail = session.email || bootstrapSession?.email || identity.email;
  if (resolvedEmail) {
    identity.email = resolvedEmail;
  }

  if (workspaceResults.length) {
    const failed = workspaceResults.filter((item) => !item.ok);
    if (failed.length) {
      logger.warn("Workspace 处理存在失败项，账号仍已保存本地凭据", {
        action: config.openaiChatgptWorkspaceAction,
        failed: failed.map((item) => ({
          workspaceId: item.workspaceId,
          status: item.status,
          message: item.message,
        })),
      });
    } else {
      logger.success("Workspace 处理完成", {
        action: config.openaiChatgptWorkspaceAction,
        count: workspaceResults.length,
      });
    }
    if (preferredWorkspaceId && bootstrapSession?.accountId === preferredWorkspaceId) {
      logger.info("Bootstrap session 已在目标 workspace，跳过二次选择页切换", {
        workspaceId: preferredWorkspaceId,
      });
    }
    if (preferredWorkspaceId && session.accountId && session.accountId !== preferredWorkspaceId) {
      logger.warn("Workspace 已处理，但重新获取的 session 仍未切到目标 workspace", {
        expectedWorkspaceId: preferredWorkspaceId,
        sessionAccountId: session.accountId,
      });
    }
  }

  const finalUrl = page.url();
  const sessionToken = await readOpenAiChatgptSessionCookie(context.browserContext).catch(() => "");
  const tokenSnapshot = buildOpenAiChatgptTokenSnapshot({
    runId: context.runId,
    email: resolvedEmail,
    accessToken: session.accessToken,
    accountId: session.accountId,
    expiresIn: session.expiresIn,
    sessionToken,
  });
  const accountSnapshot = buildOpenAiChatgptAccountSnapshot({
    runId: context.runId,
    identity,
    email: resolvedEmail,
    finalUrl,
    artifactsDir: context.artifactsDir,
  });

  return {
    finalUrl,
    stepResults,
    aboutYou,
    session,
    workspaceResults,
    tokenSnapshot,
    accountSnapshot,
  };
}

function shouldFinalizeOpenAiChatgpt(flowResult: {
  finalUrl: string;
  stepResults?: Array<{ name: string; skipped: boolean }>;
}): boolean {
  const url = String(flowResult.finalUrl || "");
  if (isSignupOAuthContinuationUrl(url)) {
    return true;
  }

  if (url.includes("chatgpt.com")) {
    const completed = new Set(
      (flowResult.stepResults ?? [])
        .filter((step) => !step.skipped)
        .map((step) => step.name),
    );
    return completed.has("submit-verification-code") || completed.has("submit-password-step");
  }

  return false;
}

async function fetchOpenAiChatgptSession(params: {
  page: AutomationPage;
  timeoutMs: number;
}): Promise<OpenAiChatgptSession> {
  const deadline = Date.now() + Math.max(Math.round(Number(params.timeoutMs) || 0), SESSION_FETCH_TIMEOUT_MS);
  let lastError: Error | null = null;

  while (Date.now() < deadline) {
    try {
      await ensureOpenAiChatgptSessionContext(params.page, params.timeoutMs);
      const payload = await params.page.evaluate(async () => {
        const response = await fetch("/api/auth/session", {
          headers: { accept: "*/*" },
          credentials: "include",
        });
        const text = await response.text();
        let json: unknown = null;
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }
        return {
          ok: response.ok,
          status: response.status,
          text: text.slice(0, 400),
          json,
        };
      });

      if (!payload?.ok) {
        throw new Error(`session HTTP ${payload?.status ?? 0}: ${String(payload?.text || "").trim()} @ ${params.page.url()}`);
      }

      return parseOpenAiChatgptSessionPayload(payload.json);
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error || "session fetch failed"));
      await sleep(SESSION_FETCH_RETRY_DELAY_MS);
    }
  }

  throw lastError ?? new Error("未能从 ChatGPT 登录态获取 session access token");
}

function parseOpenAiChatgptSessionPayload(payload: unknown): OpenAiChatgptSession {
  const source = readObject(payload);
  if (!source) {
    throw new Error("ChatGPT session 返回格式异常");
  }

  const accessToken = String(source.accessToken ?? "").trim();
  if (!accessToken) {
    throw new Error("ChatGPT session 未返回 accessToken，请确认当前页面已登录");
  }
  const sessionToken = String(source.sessionToken ?? "").trim();

  const claims = decodeJwtPayload(accessToken);
  const auth = readObject(claims["https://api.openai.com/auth"]);
  const profile = readObject(claims["https://api.openai.com/profile"]);
  const user = readObject(source.user);
  const email = String(user?.email ?? profile?.email ?? claims.email ?? "").trim();
  const accountId = String(auth?.chatgpt_account_id ?? "").trim();
  const exp = Number(claims.exp);

  return {
    accessToken,
    sessionToken,
    email,
    accountId,
    expiresIn: Number.isFinite(exp) ? Math.max(0, exp - Math.floor(Date.now() / 1000)) : 0,
  };
}

async function runWorkspaceJoins(params: {
  page: AutomationPage;
  accessToken: string;
  workspaceIds: string[];
  action: "request" | "accept";
}): Promise<WorkspaceJoinResult[]> {
  const results: WorkspaceJoinResult[] = [];
  let currentAccessToken = params.accessToken;
  const language = await params.page.evaluate(() => navigator.language || "en-US").catch(() => "en-US");
  const deviceId = randomUUID();

  for (const workspaceId of params.workspaceIds) {
    const result = await sendWorkspaceJoin({
      page: params.page,
      workspaceId,
      action: params.action,
      accessToken: currentAccessToken,
      deviceId,
      language,
    });
    results.push(result.result);
    currentAccessToken = result.accessToken;
    if (params.workspaceIds.length > 1) {
      await sleep(WORKSPACE_JOIN_INTERVAL_MS);
    }
  }

  return results;
}

async function switchWorkspaceContext(params: {
  page: AutomationPage;
  timeoutMs: number;
  logger: RunLogger;
  workspaceId: string;
  sessionToken: string;
}): Promise<OpenAiChatgptSession> {
  params.logger.info("准备切换到 Workspace 上下文", {
    workspaceId: params.workspaceId,
  });

  const sessionToken = String(params.sessionToken || "").trim();
  if (!sessionToken) {
    throw new Error("Workspace session 切换缺少 ChatGPT sessionToken");
  }

  await params.page.goto(WORKSPACE_ACCOUNT_SWITCH_URL, {
    waitUntil: "domcontentloaded",
    timeout: Math.min(Math.max(params.timeoutMs, 0), WORKSPACE_SWITCH_TIMEOUT_MS),
  });
  await waitForPageSettled(params.page, params.timeoutMs, {
    timeoutMs: 5000,
    postIdleDelayMs: 500,
  });

  const result = await params.page.evaluate(async (input) => {
    const response = await fetch("/account-switch/switch", {
      method: "POST",
      credentials: "include",
      headers: {
        "content-type": "application/json",
        "OAI-Account-Switch-Session-Token": input.sessionToken,
      },
      body: JSON.stringify({
        workspaceAccountId: input.workspaceId,
      }),
    });
    const text = await response.text();
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return {
      ok: response.ok,
      status: response.status,
      text: text.slice(0, 400),
      json,
    };
  }, {
    workspaceId: params.workspaceId,
    sessionToken,
  });

  if (!result.ok) {
    throw new Error(`Workspace session 切换失败: HTTP ${result.status} ${String(result.text || "").trim()}`.trim());
  }

  await sleep(WORKSPACE_ACCOUNT_SWITCH_DELAY_MS);
  const session = await fetchOpenAiChatgptSession({
    page: params.page,
    timeoutMs: params.timeoutMs,
  });

  if (session.accountId !== params.workspaceId) {
    throw new Error(`Workspace session 切换后仍未命中目标 workspace: expected ${params.workspaceId}, got ${session.accountId || "empty"}`);
  }

  params.logger.success("Workspace session 已切换到目标上下文", {
    workspaceId: params.workspaceId,
  });

  return session;
}

async function ensureOpenAiChatgptSessionContext(
  page: AutomationPage,
  timeoutMs: number,
): Promise<void> {
  const currentUrl = String(page.url() || "");
  if (isWorkspaceSelectionUrl(currentUrl)) {
    const result = await clickFirstWorkspaceCandidate(page);
    if (!result?.ok) {
      throw new Error(`Workspace 选择页未找到可点击项: ${String(result?.reason || "unknown")} ${String(result?.detail || "").trim()}`.trim());
    }
    await sleep(WORKSPACE_SWITCH_POST_CLICK_DELAY_MS);
    await waitForPageSettled(page, timeoutMs, {
      timeoutMs: 5000,
      postIdleDelayMs: 500,
    });
  }

  if (!isChatGptUrl(page.url())) {
    await page.goto(SESSION_FETCH_RETURN_URL, {
      waitUntil: "domcontentloaded",
      timeout: Math.min(Math.max(timeoutMs, 0), WORKSPACE_SWITCH_TIMEOUT_MS),
    });
    await waitForPageSettled(page, timeoutMs, {
      timeoutMs: 5000,
      postIdleDelayMs: 500,
    });
  }

  if (isWorkspaceSelectionUrl(page.url())) {
    const result = await clickFirstWorkspaceCandidate(page);
    if (!result?.ok) {
      throw new Error(`Workspace 选择页未找到可点击项: ${String(result?.reason || "unknown")} ${String(result?.detail || "").trim()}`.trim());
    }
    await sleep(WORKSPACE_SWITCH_POST_CLICK_DELAY_MS);
    await waitForPageSettled(page, timeoutMs, {
      timeoutMs: 5000,
      postIdleDelayMs: 500,
    });
    await page.goto(SESSION_FETCH_RETURN_URL, {
      waitUntil: "domcontentloaded",
      timeout: Math.min(Math.max(timeoutMs, 0), WORKSPACE_SWITCH_TIMEOUT_MS),
    });
    await waitForPageSettled(page, timeoutMs, {
      timeoutMs: 5000,
      postIdleDelayMs: 500,
    });
  }
}

async function clickFirstWorkspaceCandidate(page: AutomationPage): Promise<{
  ok: boolean;
  text?: string;
  href?: string;
  reason?: string;
  detail?: string;
}> {
  return page.evaluate(() => {
    const bodyText = String(document.body?.innerText || "").replace(/\s+/g, " ").trim();
    if (/workspace_missing_workspaces|workspaces not found in client auth session|你的会话已结束/i.test(bodyText)) {
      return {
        ok: false,
        reason: "missing_workspaces",
        detail: bodyText.slice(0, 300),
      };
    }

    const ignoredText = [
      "登录",
      "log in",
      "使用条款",
      "terms",
      "隐私政策",
      "privacy",
    ];
    const isVisible = (element: Element) => {
      const html = element as HTMLElement;
      const style = window.getComputedStyle(html);
      const rect = html.getBoundingClientRect();
      return style.visibility !== "hidden"
        && style.display !== "none"
        && rect.width > 0
        && rect.height > 0;
    };
    const candidates = Array
      .from(document.querySelectorAll("main button, main a[href], main [role='button'], main [role='link'], main [role='option'], main [role='radio'], button, a[href], [role='button'], [role='link'], [role='option'], [role='radio']"))
      .filter((element) => isVisible(element))
      .map((element) => {
        const html = element as HTMLElement;
        const rect = html.getBoundingClientRect();
        const text = String(html.innerText || html.textContent || "").replace(/\s+/g, " ").trim();
        return {
          element: html,
          text,
          href: html instanceof HTMLAnchorElement ? html.href : "",
          top: rect.top,
          left: rect.left,
        };
      })
      .filter((item) => item.text.length >= 2)
      .filter((item) => !ignoredText.some((keyword) => item.text.toLowerCase() === keyword || item.text.toLowerCase().includes(keyword)))
      .sort((left, right) => left.top - right.top || left.left - right.left);

    const first = candidates[0];
    if (!first) {
      return {
        ok: false,
        reason: "no_workspace_candidate",
        detail: bodyText.slice(0, 300),
      };
    }

    first.element.scrollIntoView({
      block: "center",
      inline: "center",
    });
    first.element.click();

    return {
      ok: true,
      text: first.text,
      href: first.href,
    };
  });
}

function isWorkspaceSelectionUrl(url: string): boolean {
  return /^https:\/\/auth\.openai\.com\/workspace(?:[/?#]|$)/i.test(String(url || ""));
}

function isChatGptUrl(url: string): boolean {
  return /^https:\/\/chatgpt\.com(?:[/?#]|$)/i.test(String(url || ""));
}

async function readOpenAiChatgptSessionCookie(browserContext: AutomationSourceDriverContext["browserContext"]): Promise<string> {
  const cookies = await browserContext.cookies([
    "https://chatgpt.com/",
    "https://auth.openai.com/",
  ]);
  for (const name of OPENAI_CHATGPT_SESSION_COOKIE_NAMES) {
    const match = cookies.find((item) => String(item.name || "").trim() === name);
    const value = String(match?.value || "").trim();
    if (value) {
      return value;
    }
    const chunks = cookies
      .map((item) => ({
        name: String(item.name || "").trim(),
        value: String(item.value || ""),
      }))
      .map((item) => {
        const match = item.name.match(new RegExp(`^${escapeRegExp(name)}\\.(\\d+)$`));
        return match
          ? { index: Number(match[1]), value: item.value }
          : null;
      })
      .filter((item): item is { index: number; value: string } => item !== null)
      .sort((left, right) => left.index - right.index);
    const chunkedValue = chunks.map((item) => item.value).join("").trim();
    if (chunkedValue) {
      return chunkedValue;
    }
  }
  return "";
}

async function sendWorkspaceJoin(params: {
  page: AutomationPage;
  workspaceId: string;
  action: "request" | "accept";
  accessToken: string;
  deviceId: string;
  language: string;
}): Promise<{ result: WorkspaceJoinResult; accessToken: string }> {
  let currentAccessToken = params.accessToken;

  for (let attempt = 1; attempt <= WORKSPACE_JOIN_MAX_RETRIES; attempt += 1) {
    const payload = await params.page.evaluate(async (input) => {
      const response = await fetch(`https://chatgpt.com/backend-api/accounts/${input.workspaceId}/invites/${input.action}`, {
        method: "POST",
        headers: {
          accept: "*/*",
          authorization: `Bearer ${input.accessToken}`,
          "content-type": "application/json",
          "oai-device-id": input.deviceId,
          "oai-language": input.language,
        },
        body: "",
        credentials: "include",
      });
      const text = await response.text();
      return {
        ok: response.ok,
        status: response.status,
        text: text.slice(0, 400),
      };
    }, {
      workspaceId: params.workspaceId,
      action: params.action,
      accessToken: currentAccessToken,
      deviceId: params.deviceId,
      language: params.language,
    });

    if (payload.ok) {
      return {
        result: {
          workspaceId: params.workspaceId,
          action: params.action,
          ok: true,
          status: payload.status,
          message: String(payload.text || "").trim(),
        },
        accessToken: currentAccessToken,
      };
    }

    if ((payload.status === 401 || payload.status === 403) && attempt < WORKSPACE_JOIN_MAX_RETRIES) {
      currentAccessToken = (await fetchOpenAiChatgptSession({
        page: params.page,
        timeoutMs: SESSION_FETCH_TIMEOUT_MS,
      })).accessToken;
      await sleep(2000);
      continue;
    }

    if (attempt < WORKSPACE_JOIN_MAX_RETRIES) {
      await sleep(WORKSPACE_JOIN_RETRY_DELAY_MS * attempt);
      continue;
    }

    return {
      result: {
        workspaceId: params.workspaceId,
        action: params.action,
        ok: false,
        status: payload.status,
        message: String(payload.text || "").trim(),
      },
      accessToken: currentAccessToken,
    };
  }

  return {
    result: {
      workspaceId: params.workspaceId,
      action: params.action,
      ok: false,
      status: 0,
      message: "workspace 请求重试后仍失败",
    },
    accessToken: currentAccessToken,
  };
}

function parseWorkspaceIds(raw: string): string[] {
  const seen = new Set<string>();
  const values: string[] = [];
  for (const item of String(raw || "").split(/[\n,]+/)) {
    const value = item.trim();
    if (!value || seen.has(value)) {
      continue;
    }
    seen.add(value);
    values.push(value);
  }
  return values;
}

function decodeJwtPayload(token: string): JsonObject {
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

function readObject(value: unknown): JsonObject | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as JsonObject
    : null;
}

function escapeRegExp(value: string): string {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const __test__ = {
  parseOpenAiChatgptSessionPayload,
  parseWorkspaceIds,
  readOpenAiChatgptSessionCookie,
  shouldFinalizeOpenAiChatgpt,
};
