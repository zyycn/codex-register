import type {
  AccountSnapshot,
  SourceCredentialSnapshot,
  TokenSnapshot,
} from "../../../registration/automation/automation.types";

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
