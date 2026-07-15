import path from "path";

import { nowIso } from "../../../platform/time/datetime";
import type {
  AccountSnapshot,
  AutomationIdentity,
} from "../../../registration/automation/automation.types";
import type { GrokFlowResult } from "./grok-flow.types";

export function buildGrokAccountSnapshot(params: {
  runId: string;
  identity: AutomationIdentity;
  flow: GrokFlowResult;
  sourceAccountId: string;
  finalUrl: string;
  oauthCredentialPresent: boolean;
  artifactsDir: string;
}): AccountSnapshot {
  return {
    id: params.runId,
    createdAt: nowIso(),
    source: "grok",
    credentialType: "grok_oauth",
    sourceAccountId: params.sourceAccountId,
    input: {
      email: params.flow.email || params.identity.email,
      password: params.flow.password || params.identity.password,
      name: `${params.flow.firstName || params.identity.firstName} ${params.flow.lastName || params.identity.lastName}`.trim(),
      birthdate: params.identity.birthdate,
    },
    result: {
      finalUrl: params.finalUrl,
      refreshTokenPresent: params.oauthCredentialPresent,
      credentialPresent: params.oauthCredentialPresent,
      externalSyncStatus: params.flow.publish.status,
      externalSyncMessage: params.flow.publish.message,
    },
    error: "",
    artifacts: {
      runJson: path.join(params.artifactsDir, "run.json"),
      directory: params.artifactsDir,
    },
  };
}
