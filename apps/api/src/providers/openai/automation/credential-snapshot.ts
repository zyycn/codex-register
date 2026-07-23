import type {
  AccountSnapshot,
  AutomationIdentity,
  SourceCredentialSnapshot,
  TokenSnapshot,
} from "../../../registration/automation/automation.types";
import { nowIso } from "../../../platform/time/datetime";
import type { OpenAiAgentIdentity } from "./agent-identity";

export function buildOpenAiCredentialSnapshot(params: {
  flowId: string;
  token: TokenSnapshot;
  account: AccountSnapshot;
}): SourceCredentialSnapshot {
  return {
    source: "openai",
    kind: "oauth",
    flowId: params.flowId,
    sourceAccountId: params.token.accountId || params.account.id,
    runId: params.token.id,
    email: params.token.email,
    payload: {
      createdAt: params.token.createdAt,
      accessToken: params.token.accessToken,
      refreshToken: params.token.refreshToken,
      idToken: params.token.idToken,
      expiresIn: params.token.expiresIn,
      accountId: params.token.accountId,
    },
  };
}

export function buildOpenAiAgentIdentityCredentialSnapshot(params: {
  runId: string;
  flowId: string;
  identity: AutomationIdentity;
  agentIdentity: OpenAiAgentIdentity;
}): SourceCredentialSnapshot {
  return {
    source: "openai",
    kind: "agent-identity",
    flowId: params.flowId,
    sourceAccountId: params.agentIdentity.accountId,
    runId: params.runId,
    email: params.agentIdentity.email || params.identity.email,
    payload: {
      createdAt: nowIso(),
      accountId: params.agentIdentity.accountId,
      chatgptUserId: params.agentIdentity.chatgptUserId,
      email: params.agentIdentity.email || params.identity.email,
      planType: params.agentIdentity.planType,
      chatgptAccountIsFedramp: params.agentIdentity.chatgptAccountIsFedramp,
      agentRuntimeId: params.agentIdentity.agentRuntimeId,
      agentPrivateKey: params.agentIdentity.agentPrivateKey,
      taskId: params.agentIdentity.taskId,
      sessionExpiresAt: params.agentIdentity.sessionExpiresAt,
    },
  };
}
