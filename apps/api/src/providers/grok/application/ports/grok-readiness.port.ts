export const GROK_READINESS_PORT = Symbol("GROK_READINESS_PORT");

export type GrokReadinessFlow = "oauth-only" | "full";

export type GrokReadinessCheck = {
  id: "accounts" | "browser" | "mail" | "proxy" | "sub2api" | "cpr";
  label: string;
  ready: boolean;
  blocking: boolean;
  detail: string;
};

export type GrokReadinessSnapshot = {
  flow: GrokReadinessFlow;
  ready: boolean;
  checks: GrokReadinessCheck[];
  blockers: string[];
};

export interface GrokReadinessPort {
  inspect(flow: GrokReadinessFlow): Promise<GrokReadinessSnapshot>;
}
