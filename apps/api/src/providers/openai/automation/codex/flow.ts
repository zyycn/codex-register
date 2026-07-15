import {
  completeAboutYou,
  runOAuthFlow,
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
} from "../../../../registration/automation/automation.types";
import type { AutomationSourceDriverContext } from "../../../../registration/automation/sources/types";
import {
  buildOpenAiAccountSnapshot,
  buildOpenAiTokenSnapshot,
} from "./snapshot";

export type OpenAiCodexFlowResult = {
  finalUrl: string;
  stepResults: Array<{ name: string; skipped: boolean }>;
  accountCompletion: OpenAiAccountCompletion | null;
  tokenSnapshot: TokenSnapshot | null;
  accountSnapshot: AccountSnapshot | null;
};

export type OpenAiAccountCompletion = {
  aboutYou: Awaited<ReturnType<typeof completeAboutYou>> | null;
  oauth: Awaited<ReturnType<typeof runOAuthFlow>>;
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
  let accountSnapshot: AccountSnapshot | null = null;

  if (context.mode === "oauth-only" || context.replayMode === "oauth-restart") {
    if (!identity.email) {
      throw new Error("OAuth-only 模式需要可用的 email");
    }
    logger.info(
      context.replayMode === "oauth-restart"
        ? "OAuth 会话恢复：跳过注册 flow，重新开始授权链路"
        : "OAuth-only 模式：跳过注册 flow，直接开始授权链路",
      {
      email: identity.email,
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
    });
    accountCompletion = {
      aboutYou: null,
      oauth,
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

    if (shouldFinalizeOpenAiWithOAuth(flowResult)) {
      identity.oauthRestartReplayEligible = true;
      logger.info("注册页面阶段结束，准备处理 AboutYou", {
        finalUrl: flowResult.finalUrl,
      });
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
      tokenSnapshot = buildOpenAiTokenSnapshot(context.runId, identity, accountCompletion.oauth.tokens);
      accountSnapshot = buildOpenAiAccountSnapshot({
        runId: context.runId,
        identity,
        finalUrl: accountCompletion.oauth.callbackUrl,
        artifactsDir: context.artifactsDir,
      });
    }
  }

  return {
    finalUrl: accountCompletion?.oauth?.callbackUrl || flowResult.finalUrl,
    stepResults: flowResult.stepResults,
    accountCompletion,
    tokenSnapshot,
    accountSnapshot,
  };
}

function shouldFinalizeOpenAiWithOAuth(flowResult: { finalUrl: string; stepResults?: Array<{ name: string; skipped: boolean }> }): boolean {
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
    oauth,
  };
}
