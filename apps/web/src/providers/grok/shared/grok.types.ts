export type GrokFlow = "oauth-only" | "full";
export type GrokDeliveryPolicy = "vault-only" | "sub2api" | "cpr";
export type GrokAccountAvailability = "available" | "claimed" | "disabled";
export type GrokApiAccessStatus = "unchecked" | "normal" | "no-permission" | "test-failed";
export type GrokCredentialState =
  | "login-only"
  | "sso-ready"
  | "oauth-valid"
  | "oauth-expiring"
  | "oauth-expired";

export interface GrokReadinessCheck {
  id: "accounts" | "browser" | "mail" | "proxy" | "sub2api" | "cpr";
  label: string;
  ready: boolean;
  blocking: boolean;
  detail: string;
}

export interface GrokReadinessSnapshot {
  flow: GrokFlow;
  ready: boolean;
  checks: readonly GrokReadinessCheck[];
  blockers: readonly string[];
}

export interface GrokAccount {
  id: string;
  email: string;
  availability: GrokAccountAvailability;
  apiAccessStatus: GrokApiAccessStatus;
  apiAccessMessage: string | null;
  apiAccessTestedAt: string | null;
  credentialState: GrokCredentialState;
  origin: string;
  note: string | null;
  passwordPresent: boolean;
  ssoPresent: boolean;
  oauthPresent: boolean;
  oauthExpiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GrokAccountPage {
  items: GrokAccount[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface GrokAccountQuery {
  page?: number;
  pageSize?: number;
  search?: string;
  availability?: GrokAccountAvailability | "all";
}

export interface GrokImportResult {
  imported: number;
  updated: number;
  skipped: number;
  total: number;
}

export interface GrokDeliveryUploadResult {
  ok: boolean;
  count: number;
  message: string;
}

export interface GrokSub2ApiPayload {
  type: "sub2api-data";
  version: number;
  exported_at: string;
  proxies: unknown[];
  accounts: unknown[];
}

export interface GrokCprPayload {
  type: "external-account-bundle";
  version: number;
  exported_at: string;
  proxies: unknown[];
  accounts: unknown[];
}
