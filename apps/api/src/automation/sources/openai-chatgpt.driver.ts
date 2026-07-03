import type { AutomationConfig } from "../automation.types";
import type {
  AutomationRunStage,
  AutomationSourceDriver,
  AutomationSourceDriverContext,
  AutomationSourceRunOutcome,
} from "./types";
import { runOpenAiChatgptFlow } from "./openai-chatgpt/flow";

export const openAiChatgptDriver: AutomationSourceDriver = {
  id: "openai-chatgpt",
  defaultStartUrl: "https://chatgpt.com",

  buildRunPlan(config: AutomationConfig, mode: "run" | "oauth-only") {
    if (mode !== "run") {
      return {
        stages: [
          "identity",
          "resource-release",
        ],
      };
    }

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

  supportsJobPayload(payload: { mailboxSource?: string }, mode: "run" | "oauth-only"): boolean {
    return mode === "run" && !payload.mailboxSource;
  },

  async run(context: AutomationSourceDriverContext): Promise<AutomationSourceRunOutcome> {
    const flow = await runOpenAiChatgptFlow(context);

    return {
      finalUrl: flow.finalUrl,
      steps: flow.stepResults,
      result: {
        finalUrl: flow.finalUrl,
        steps: flow.stepResults,
        openaiChatgpt: {
          session: {
            email: flow.session.email,
            accountId: flow.session.accountId,
            expiresIn: flow.session.expiresIn,
          },
          workspace: {
            action: context.config.openaiChatgptWorkspaceAction,
            count: flow.workspaceResults.length,
            results: flow.workspaceResults,
          },
        },
      },
      tokenSnapshot: flow.tokenSnapshot,
      accountSnapshot: flow.accountSnapshot,
      smsBindingAttempted: Boolean(context.identity.smsActivationBroker && !context.identity.reservedSmsActivation),
      mailAccountUsed: true,
    };
  },
};
