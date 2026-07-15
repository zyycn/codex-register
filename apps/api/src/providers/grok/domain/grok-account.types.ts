export const GROK_ACCOUNT_AVAILABILITIES = ["available", "claimed", "disabled"] as const;

export type GrokAccountAvailability = (typeof GROK_ACCOUNT_AVAILABILITIES)[number];

export const GROK_API_ACCESS_STATUSES = [
  "unchecked",
  "normal",
  "no-permission",
  "test-failed",
] as const;

export type GrokApiAccessStatus = (typeof GROK_API_ACCESS_STATUSES)[number];

export type GrokApiAccessResult = {
  status: GrokApiAccessStatus;
  message: string;
};

export type GrokCredentialState =
  | "login-only"
  | "sso-ready"
  | "oauth-valid"
  | "oauth-expiring"
  | "oauth-expired";

export type GrokAccountImportInput = {
  email: string;
  password: string;
  ssoCookie?: string;
  note?: string;
};

export type GrokClaimedAccount = {
  id: string;
  email: string;
  password: string;
  ssoCookie: string;
};

export type GrokOAuthCredentialSnapshot = {
  accountId: string;
  runId: string;
  flowId: string;
  runStatus: "completed" | "warning" | "failed";
  startedAt: string;
  finishedAt: string | null;
  errorText: string | null;
  email: string;
  password: string;
  ssoCookie: string;
  accessToken: string;
  refreshToken: string;
  idToken: string;
  tokenType: string;
  expiresIn: number;
  expiresAt: string;
  clientId: string;
  scope: string;
  baseUrl: string;
  headers: Record<string, string>;
};

export type GrokAccountListItem = {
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
};

export type GrokAccountListPage = {
  items: GrokAccountListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type GrokImportResult = {
  imported: number;
  updated: number;
  skipped: number;
  total: number;
};
