import path from "path";

import { nowIso } from "../../../common/datetime";
import type {
  AccountSnapshot,
  AutomationIdentity,
} from "../../automation.types";
import type { GrokFlowResult } from "./types";

export function buildGrokAccountSnapshot(params: {
  runId: string;
  identity: AutomationIdentity;
  flow: GrokFlowResult;
  artifactsDir: string;
}): AccountSnapshot {
  return {
    id: params.runId,
    createdAt: nowIso(),
    source: "grok",
    credentialType: "grok_sso_cookie",
    input: {
      email: params.flow.email || params.identity.email,
      password: params.flow.password || params.identity.password,
      name: `${params.flow.firstName || params.identity.firstName} ${params.flow.lastName || params.identity.lastName}`.trim(),
      birthdate: params.identity.birthdate,
    },
    result: {
      finalUrl: params.flow.finalUrl,
      refreshTokenPresent: false,
      credentialPresent: Boolean(params.flow.ssoCookie),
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
