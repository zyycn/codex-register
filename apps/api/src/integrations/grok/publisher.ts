import type { AutomationConfig } from "../../registration/automation/automation.types";
import { uploadGrokSsoToWebchat2Api } from "./webchat2api.service";

export type GrokCredentialPublishStatus = "uploaded" | "failed" | "skipped";

export type GrokCredentialPublishResult = {
  target: string;
  status: GrokCredentialPublishStatus;
  message: string;
  endpointUrl?: string;
  raw?: unknown;
};

export type GrokCredentialPublishInput = {
  config: AutomationConfig;
  email: string;
  ssoCookie: string;
};

export interface GrokCredentialPublisher {
  readonly id: string;
  publish(input: GrokCredentialPublishInput): Promise<GrokCredentialPublishResult>;
}

const webchat2ApiPublisher: GrokCredentialPublisher = {
  id: "webchat2api",

  async publish(input: GrokCredentialPublishInput): Promise<GrokCredentialPublishResult> {
    const result = await uploadGrokSsoToWebchat2Api({
      baseUrl: input.config.grokWebchat2ApiUrl,
      adminKey: input.config.grokWebchat2ApiAdminKey,
      ssoCookie: input.ssoCookie,
    });
    return {
      target: "webchat2api",
      status: "uploaded",
      endpointUrl: result.endpointUrl,
      message: result.message,
      raw: result.raw,
    };
  },
};

export function resolveGrokCredentialPublisher(_config: AutomationConfig): GrokCredentialPublisher {
  return webchat2ApiPublisher;
}
