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
    if (!context.identity.oauthRestartReplayEligible) {
      return null;
    }
    return isOAuthSessionRestartReplayableError(error) ? "oauth-restart" : null;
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

function isOAuthSessionRestartReplayableError(error: Error): boolean {
  const message = String(error?.message || "").trim();
  if (!message) {
    return false;
  }
  return message.includes("invalid_state")
    || message.includes("会话已失效")
    || message.includes("OAuth callback state 不匹配")
    || message.includes("OAuth callback 返回错误: invalid_state");
}
