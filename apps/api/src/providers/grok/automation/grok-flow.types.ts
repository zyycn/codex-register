import type { GrokCredentialPublishResult } from "../../../integrations/grok/publisher";
import type { AutomationStepResult } from "../../../registration/automation/run/step-runner";

export const GROK_SIGNUP_URL = "https://accounts.x.ai/sign-up?redirect=grok-com";

export type GrokFlowResult = {
  finalUrl: string;
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  ssoCookie: string;
  publish: GrokCredentialPublishResult;
  stepResults: AutomationStepResult[];
};
