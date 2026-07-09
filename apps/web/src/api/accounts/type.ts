export interface AccountRecord {
  id: string;
  email: string;
  password: string;
  status: string;
  source: "openai-codex" | "openai-chatgpt" | "grok" | string;
  credentialType: "oauth_refresh_token" | "session_access_token" | "grok_sso_cookie" | string;
  credentialPresent: boolean;
  phoneNumber?: string | null;
  accessToken?: string | null;
  refreshToken?: string | null;
  updatedAt?: string;
  sub2apiStatus?: string;
  sub2apiMessage?: string;
  sub2apiUpdatedAt?: string | null;
}

export interface AccountExportPayload {
  exported_at?: string;
  proxies?: unknown[];
  accounts: unknown[];
  sourceFormat?: "sub2api";
}
