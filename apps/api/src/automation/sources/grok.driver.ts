import type {
  AutomationSourceDriver,
  AutomationSourceDriverContext,
  AutomationSourceRunOutcome,
} from "./types";
import { runGrokFlow } from "./grok/flow";
import { buildGrokAccountSnapshot } from "./grok/snapshot";
import { GROK_SIGNUP_URL } from "./grok/types";

export {
  resolveGrokHumanVerificationTimeoutMs,
  resolveGrokSsoCookieTimeoutMs,
  runGrokFlow,
} from "./grok/flow";
export type { GrokFlowResult } from "./grok/types";

export const grokDriver: AutomationSourceDriver = {
  id: "grok",
  defaultStartUrl: GROK_SIGNUP_URL,

  buildRunPlan(_config, mode) {
    if (mode !== "run") {
      return {
        stages: [
          "identity",
          "resource-release",
        ],
      };
    }

    return {
      stages: [
        "identity",
        "mailbox",
        "browser-session",
        "source-flow",
        "mailbox-success",
        "resource-release",
      ],
    };
  },

  supportsJobPayload(payload, mode): boolean {
    return mode === "run" && !payload.mailboxSource;
  },

  async run(context: AutomationSourceDriverContext): Promise<AutomationSourceRunOutcome> {
    const result = await runGrokFlow(context);
    const accountSnapshot = buildGrokAccountSnapshot({
      runId: context.runId,
      identity: context.identity,
      flow: result,
      artifactsDir: context.artifactsDir,
    });

    return {
      finalUrl: result.finalUrl,
      steps: result.stepResults,
      result: {
        finalUrl: result.finalUrl,
        steps: result.stepResults,
        grok: {
          email: result.email,
          ssoCookiePresent: Boolean(result.ssoCookie),
          publisher: {
            target: result.publish.target,
            status: result.publish.status,
            endpointUrl: result.publish.endpointUrl,
            message: result.publish.message,
          },
        },
      },
      tokenSnapshot: null,
      accountSnapshot,
      smsBindingAttempted: false,
      mailAccountUsed: true,
    };
  },
};
