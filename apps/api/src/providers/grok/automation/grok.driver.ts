import type {
  AutomationSourceDriver,
  AutomationSourceDriverContext,
  AutomationSourceRunOutcome,
} from "../../../registration/automation/sources/types";
import { runGrokFlow } from "./signup.flow";
import { buildGrokAccountSnapshot } from "./account-snapshot.mapper";
import { GROK_SIGNUP_URL, type GrokFlowResult } from "./grok-flow.types";
import { runGrokPkceOAuthFlow } from "./pkce-oauth.flow";

export {
  resolveGrokHumanVerificationTimeoutMs,
  resolveGrokSsoCookieTimeoutMs,
  runGrokFlow,
} from "./signup.flow";
export type { GrokFlowResult } from "./grok-flow.types";

export const grokDriver: AutomationSourceDriver = {
  id: "grok-browser",
  providerId: "grok",
  defaultStartUrl: GROK_SIGNUP_URL,

  buildRunPlan(_config, mode) {
    if (mode === "oauth-only") {
      return {
        stages: [
          "identity",
          "source-account",
          "browser-session",
          "source-flow",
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

  resolveJobMode(payload, config, jobMode) {
    if (jobMode === "oauth-only" || payload.oauthOnly || config.providerFlow === "oauth-only") {
      return "oauth-only";
    }
    return "run";
  },

  supportsJobPayload(payload, mode): boolean {
    return (mode === "run" || mode === "oauth-only") && !payload.mailboxSource;
  },

  async run(context: AutomationSourceDriverContext): Promise<AutomationSourceRunOutcome> {
    const registration = context.mode === "run"
      ? await runGrokFlow(context)
      : null;
    const oauth = await runGrokPkceOAuthFlow(context);
    const sourceAccountId = context.identity.sourceAccount?.id || context.runId;
    const finalUrl = String(context.page.url?.() || registration?.finalUrl || "https://grok.com/");
    const registrationFlow: GrokFlowResult = registration ?? {
      finalUrl,
      email: context.identity.email,
      password: context.identity.password,
      firstName: context.identity.firstName,
      lastName: context.identity.lastName,
      ssoCookie: context.identity.sourceAccount?.secrets.ssoCookie || "",
      publish: {
        target: "webchat2api",
        status: "skipped" as const,
        message: "OAuth-only 未执行 SSO 发布",
      },
      stepResults: [],
    };
    const accountSnapshot = buildGrokAccountSnapshot({
      runId: context.runId,
      identity: context.identity,
      flow: registrationFlow,
      sourceAccountId,
      finalUrl,
      oauthCredentialPresent: Boolean(oauth.credentials.refresh_token),
      artifactsDir: context.artifactsDir,
    });
    const steps = [
      ...registrationFlow.stepResults,
      { name: "grok-sub2api-pkce-oauth", skipped: false },
    ];

    return {
      finalUrl,
      steps,
      result: {
        finalUrl,
        steps,
        grok: {
          mode: context.mode === "oauth-only" ? "oauth-only" : "full",
          email: registrationFlow.email,
          ssoCookiePresent: Boolean(registrationFlow.ssoCookie),
          oauth: {
            refreshTokenPresent: Boolean(oauth.credentials.refresh_token),
            expiresAt: oauth.credentials.expires_at,
            baseUrl: oauth.credentials.base_url,
          },
          publisher: {
            target: registrationFlow.publish.target,
            status: registrationFlow.publish.status,
            endpointUrl: registrationFlow.publish.endpointUrl,
            message: registrationFlow.publish.message,
          },
        },
      },
      tokenSnapshot: null,
      sourceCredentialSnapshot: {
        source: "grok",
        kind: "oauth",
        flowId: context.mode === "oauth-only" ? "oauth-only" : "full",
        sourceAccountId,
        runId: context.runId,
        email: registrationFlow.email,
        payload: {
          password: registrationFlow.password,
          ssoCookie: registrationFlow.ssoCookie,
          accessToken: oauth.token.accessToken,
          refreshToken: oauth.token.refreshToken,
          idToken: oauth.token.idToken || "",
          tokenType: oauth.token.tokenType,
          expiresIn: oauth.token.expiresIn,
          expiresAt: oauth.credentials.expires_at,
          clientId: oauth.credentials.client_id,
          scope: oauth.credentials.scope,
          baseUrl: oauth.credentials.base_url,
          headers: {},
        },
      },
      accountSnapshot,
      smsBindingAttempted: false,
      mailAccountUsed: context.mode === "run",
    };
  },
};
