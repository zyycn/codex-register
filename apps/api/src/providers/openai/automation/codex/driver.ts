import {
  isOAuthPhoneMaxUsageExceededError,
  isOAuthPhoneNumberInUseAfterBindingError,
} from "../shared/oauth-flow";
import type { AutomationConfig } from "../../../../registration/automation/automation.types";
import type {
  AutomationRunStage,
  AutomationSourceDriver,
  AutomationSourceDriverContext,
  AutomationSourceRunOutcome,
} from "../../../../registration/automation/sources/types";
import { runOpenAiCodexFlow } from "./flow";
import { buildOpenAiCredentialSnapshot } from "../credential-snapshot";

export const openAiCodexDriver: AutomationSourceDriver = {
  id: "codex-oauth",
  providerId: "openai",
  defaultStartUrl: "https://chatgpt.com",

  buildRunPlan(config: AutomationConfig) {
    const stages: AutomationRunStage[] = [
      "identity",
      ...(config.sms.provider !== "none" ? ["sms-preflight" as AutomationRunStage] : []),
      "mailbox",
      "browser-session",
      "source-flow",
      "mailbox-success",
      "resource-release",
    ];

    return {
      stages,
    };
  },

  supportsJobPayload(): boolean {
    return true;
  },

  resolveJobMode(payload, config, jobMode) {
    if (
      jobMode === "oauth-only"
      || payload.oauthOnly
      || config.mail.provider === "oauth-mailpool"
    ) {
      return "oauth-only";
    }
    return "run";
  },

  classifyError(error: Error) {
    if (isOAuthPhoneMaxUsageExceededError(error) || isOAuthPhoneNumberInUseAfterBindingError(error)) {
      return {
        status: "warning",
        message: error.message,
        accountSnapshot: null,
      };
    }
    return null;
  },

  canReplay(error, context) {
    if (context.identity.oauthRestartReplayEligible && context.identity.phoneSignupCredential?.phoneNumber) {
      return isOAuthBrowserRestartReplayableError(error) ? "oauth-restart" : null;
    }
    if (isPhoneReplacementBrowserRestartError(error)) {
      return "phone-replacement-restart";
    }
    return isOpenAiBrowserRestartReplayableError(error) ? "browser-restart" : null;
  },

  async run(context: AutomationSourceDriverContext): Promise<AutomationSourceRunOutcome> {
    const flow = await runOpenAiCodexFlow(context);
    if (!flow.accountSnapshot || (!flow.tokenSnapshot && !flow.sourceCredentialSnapshot)) {
      throw new Error(`OpenAI 凭据流程未完成: ${flow.finalUrl}`);
    }

    return {
      finalUrl: flow.finalUrl,
      steps: flow.stepResults,
      result: {
        finalUrl: flow.finalUrl,
        steps: flow.stepResults,
        accountCompletion: flow.accountCompletion
          ? {
            aboutYou: flow.accountCompletion.aboutYou,
            credentialMode: flow.accountCompletion.credentialMode,
            oauth: flow.accountCompletion.oauth,
            agentIdentity: flow.accountCompletion.agentIdentity,
          }
          : null,
        tokenFilePath: "",
        accountFilePath: "",
      },
      tokenSnapshot: flow.tokenSnapshot,
      sourceCredentialSnapshot: flow.sourceCredentialSnapshot ?? buildOpenAiCredentialSnapshot({
        flowId: "codex-oauth",
        token: flow.tokenSnapshot as NonNullable<typeof flow.tokenSnapshot>,
        account: flow.accountSnapshot,
      }),
      accountSnapshot: flow.accountSnapshot,
      smsBindingAttempted: Boolean(context.identity.smsActivationBroker && !context.identity.reservedSmsActivation),
      mailAccountUsed: true,
    };
  },
};

function isOAuthBrowserRestartReplayableError(error: Error): boolean {
  const message = String(error?.message || "").trim();
  if (!message) {
    return false;
  }

  const normalized = message.toLowerCase();
  const terminalMarkers = [
    "account_deactivated",
    "账号已被停用",
    "账户已被删除或停用",
    "phone_max_usage_exceeded",
    "phone_number_in_use",
    "unsupported_country",
    "不支持的国家",
    "任务已停止",
    "任务运行超过最大时长",
  ];
  return !terminalMarkers.some(marker => normalized.includes(marker.toLowerCase()));
}

function isOpenAiBrowserRestartReplayableError(error: Error): boolean {
  const message = String(error?.message || "").trim().toLowerCase();
  if (!message) {
    return false;
  }

  const code = String((error as Error & { code?: unknown })?.code || "").trim().toLowerCase();
  if (code === "phone_signup_browser_restart") {
    return true;
  }

  return [
    "手机号优先注册入口不可达",
    "cloudflare 人机验证未在",
    "route error",
    "invalid content type",
    "oops, an error occurred",
    "openai 页面异常",
    "oauth 登录页未找到使用电话号码继续入口",
    "oauth 点击使用电话号码继续后未出现手机号输入框",
    "oauth 手机号提交后未进入密码页",
  ].some(marker => message.includes(marker.toLowerCase()));
}

function isPhoneReplacementBrowserRestartError(error: Error): boolean {
  return String((error as Error & { code?: unknown })?.code || "").trim().toLowerCase()
    === "phone_signup_phone_replacement_restart";
}
