import {
  completeAboutYou,
  runOAuthFlow,
  type OAuthLoginPreference,
} from "../shared/oauth-flow";
import {
  isSignupOAuthContinuationUrl,
  runSignupFlow,
} from "../shared/signup-flow";
import type {
  AccountSnapshot,
  AutomationConfig,
  AutomationIdentity,
  AutomationPage,
  TokenSnapshot,
  SourceCredentialSnapshot,
} from "../../../../registration/automation/automation.types";
import type { AutomationSourceDriverContext } from "../../../../registration/automation/sources/types";
import {
  buildOpenAiAccountSnapshot,
  buildOpenAiTokenSnapshot,
} from "./snapshot";
import {
  fetchOpenAiChatGptSession,
  registerOpenAiAgentIdentity,
} from "../agent-identity";
import { buildOpenAiAgentIdentityCredentialSnapshot } from "../credential-snapshot";

export type OpenAiCodexFlowResult = {
  finalUrl: string;
  stepResults: Array<{ name: string; skipped: boolean }>;
  accountCompletion: OpenAiAccountCompletion | null;
  tokenSnapshot: TokenSnapshot | null;
  sourceCredentialSnapshot: SourceCredentialSnapshot | null;
  accountSnapshot: AccountSnapshot | null;
};

export type OpenAiAccountCompletion = {
  aboutYou: Awaited<ReturnType<typeof completeAboutYou>> | null;
  credentialMode: "oauth" | "agent-identity";
  oauth: Awaited<ReturnType<typeof runOAuthFlow>> | null;
  agentIdentity: {
    agentRuntimeId: string;
    taskId: string;
    accountId: string;
    planType: string;
  } | null;
};

export async function runOpenAiCodexFlow(context: AutomationSourceDriverContext): Promise<OpenAiCodexFlowResult> {
  const { config, identity, logger, page } = context;
  let flowResult: {
    finalUrl: string;
    stepResults: Array<{ name: string; skipped: boolean }>;
  } = {
    finalUrl: page.url(),
    stepResults: [],
  };
  let accountCompletion: OpenAiAccountCompletion | null = null;
  let tokenSnapshot: TokenSnapshot | null = null;
  let sourceCredentialSnapshot: SourceCredentialSnapshot | null = null;
  let accountSnapshot: AccountSnapshot | null = null;

  if (context.mode === "oauth-only" || context.replayMode === "oauth-restart") {
    if (!identity.email) {
      throw new Error("OAuth-only 模式需要可用的 email");
    }
    const loginPreference = resolveOAuthLoginPreference(context);
    logger.info(
      context.replayMode === "oauth-restart" && loginPreference === "phone-password"
        ? "OAuth 会话恢复：使用注册手机号和密码重新登录，再继续授权"
        : context.replayMode === "oauth-restart"
          ? "OAuth 会话恢复：跳过注册 flow，重新开始授权链路"
          : "OAuth-only 模式：跳过注册 flow，直接开始授权链路",
      {
        email: identity.email,
        loginPreference,
      },
    );
    identity.oauthRestartReplayEligible = true;
    const oauth = await runOAuthFlow({
      page,
      context: identity,
      oauth: config.oauth,
      flowDelayMs: config.package.flowDelayMs,
      artifactsDir: context.artifactsDir,
      timeoutMs: context.timeoutMs,
      logger,
      onPreviewPage: context.setPreviewPage,
      loginPreference,
    });
    accountCompletion = {
      aboutYou: null,
      credentialMode: "oauth",
      oauth,
      agentIdentity: null,
    };
    flowResult.finalUrl = oauth.callbackUrl;
    tokenSnapshot = buildOpenAiTokenSnapshot(context.runId, identity, oauth.tokens);
    accountSnapshot = buildOpenAiAccountSnapshot({
      runId: context.runId,
      identity,
      finalUrl: oauth.callbackUrl,
      artifactsDir: context.artifactsDir,
    });
  } else {
    flowResult = await runSignupFlow({
      page,
      config,
      context: identity,
      artifactsDir: context.artifactsDir,
      timeoutMs: context.timeoutMs,
      logger,
    });

    if (shouldFinalizeOpenAiAccount(flowResult)) {
      identity.oauthRestartReplayEligible = true;
      logger.info("注册页面阶段结束，准备处理 AboutYou", {
        finalUrl: flowResult.finalUrl,
        credentialMode: config.agentIdentityEnabled ? "agent-identity" : "oauth",
      });
      if (config.agentIdentityEnabled) {
        const result = await finalizeOpenAiAgentIdentityRegistration({
          page,
          context: identity,
          artifactsDir: context.artifactsDir,
          timeoutMs: context.timeoutMs,
          logger,
          runId: context.runId,
        });
        accountCompletion = result.accountCompletion;
        sourceCredentialSnapshot = result.sourceCredentialSnapshot;
        accountSnapshot = result.accountSnapshot;
        flowResult.finalUrl = result.finalUrl;
      } else {
        accountCompletion = await finalizeOpenAiAccountRegistration({
          page,
          context: identity,
          oauthConfig: config.oauth,
          flowDelayMs: config.package.flowDelayMs,
          artifactsDir: context.artifactsDir,
          timeoutMs: context.timeoutMs,
          logger,
          onPreviewPage: context.setPreviewPage,
        });
        const oauth = accountCompletion.oauth;
        if (!oauth) {
          throw new Error("OpenAI OAuth 完成结果缺失");
        }
        tokenSnapshot = buildOpenAiTokenSnapshot(context.runId, identity, oauth.tokens);
        accountSnapshot = buildOpenAiAccountSnapshot({
          runId: context.runId,
          identity,
          finalUrl: oauth.callbackUrl,
          artifactsDir: context.artifactsDir,
        });
      }
    }
  }

  return {
    finalUrl: accountCompletion?.oauth?.callbackUrl || flowResult.finalUrl,
    stepResults: flowResult.stepResults,
    accountCompletion,
    tokenSnapshot,
    sourceCredentialSnapshot,
    accountSnapshot,
  };
}

function resolveOAuthLoginPreference(context: AutomationSourceDriverContext): OAuthLoginPreference {
  if (context.replayMode !== "oauth-restart" || context.config.signupScenario !== "chatgpt-phone-first") {
    return "email-otp";
  }
  if (!context.identity.phoneSignupCredential?.phoneNumber) {
    throw new Error("OAuth 会话恢复缺少手机号注册凭据，无法按手机号重新登录");
  }
  return "phone-password";
}

function shouldFinalizeOpenAiAccount(flowResult: { finalUrl: string; stepResults?: Array<{ name: string; skipped: boolean }> }): boolean {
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

async function finalizeOpenAiAccountRegistration(
  params: {
    page: AutomationPage;
    context: AutomationIdentity;
    oauthConfig: AutomationConfig["oauth"];
    flowDelayMs: number;
    artifactsDir: string;
    timeoutMs: number;
    logger: AutomationSourceDriverContext["logger"];
    onPreviewPage?: (page: AutomationPage) => void;
  },
): Promise<OpenAiAccountCompletion> {
  const aboutYou = await completeAboutYou({
    page: params.page,
    context: params.context,
    artifactsDir: params.artifactsDir,
    timeoutMs: params.timeoutMs,
    logger: params.logger,
  });

  params.logger.info("AboutYou 阶段结束，准备打开 OAuth 授权链接", {
    url: params.page.url(),
  });

  const oauth = await runOAuthFlow({
    page: params.page,
    context: params.context,
    oauth: params.oauthConfig,
    flowDelayMs: params.flowDelayMs,
    artifactsDir: params.artifactsDir,
    timeoutMs: params.timeoutMs,
    logger: params.logger,
    onPreviewPage: params.onPreviewPage,
  });

  return {
    aboutYou,
    credentialMode: "oauth",
    oauth,
    agentIdentity: null,
  };
}

async function finalizeOpenAiAgentIdentityRegistration(params: {
  page: AutomationPage;
  context: AutomationIdentity;
  artifactsDir: string;
  timeoutMs: number;
  logger: AutomationSourceDriverContext["logger"];
  runId: string;
}): Promise<{
  finalUrl: string;
  accountCompletion: OpenAiAccountCompletion;
  sourceCredentialSnapshot: SourceCredentialSnapshot;
  accountSnapshot: AccountSnapshot;
}> {
  const aboutYou = await completeAboutYou({
    page: params.page,
    context: params.context,
    artifactsDir: params.artifactsDir,
    timeoutMs: params.timeoutMs,
    logger: params.logger,
  });

  const session = await fetchOpenAiChatGptSession({
    page: params.page,
    timeoutMs: Math.max(params.timeoutMs, 60000),
    logger: params.logger,
  });
  params.logger.action("开始注册 OpenAI Agent Identity");
  const agentIdentity = await registerOpenAiAgentIdentity({ session });
  params.logger.success("OpenAI Agent Identity 注册完成", {
    accountId: agentIdentity.accountId,
    agentRuntimeId: agentIdentity.agentRuntimeId,
    taskId: agentIdentity.taskId || null,
    planType: agentIdentity.planType,
  });

  const sourceCredentialSnapshot = buildOpenAiAgentIdentityCredentialSnapshot({
    runId: params.runId,
    flowId: "codex-oauth",
    identity: params.context,
    agentIdentity,
  });
  const finalUrl = params.page.url();
  const accountSnapshot = buildOpenAiAccountSnapshot({
    runId: params.runId,
    identity: params.context,
    finalUrl,
    artifactsDir: params.artifactsDir,
    refreshTokenPresent: false,
    credentialType: "agent_identity",
    credentialPresent: true,
    sourceAccountId: agentIdentity.accountId,
  });

  return {
    finalUrl,
    sourceCredentialSnapshot,
    accountSnapshot,
    accountCompletion: {
      aboutYou,
      credentialMode: "agent-identity",
      oauth: null,
      agentIdentity: {
        agentRuntimeId: agentIdentity.agentRuntimeId,
        taskId: agentIdentity.taskId,
        accountId: agentIdentity.accountId,
        planType: agentIdentity.planType,
      },
    },
  };
}
