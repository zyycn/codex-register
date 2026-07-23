import type { SignupScenario } from "@/api/settings/type";

export interface OpenAiExecutionCommand {
  flow: "codex-oauth";
  count: number;
}

export interface OpenAiSettingsCommand {
  signupScenario: SignupScenario;
  agentIdentityEnabled: boolean;
}

export interface OpenAiSubmissionCommand extends OpenAiSettingsCommand {
  count: number;
}

export interface OpenAiExecutionReceipt {
  id: string;
  kind: "job" | "batch";
  status: string;
}
