export interface OpenAiDeliveryListItem {
  runId: string;
  accountId: string;
  email: string;
  credentialType: "oauth_refresh_token" | "agent_identity";
  status: string;
  sub2apiStatus: string | null;
  credentialPresent: boolean;
  taskIdPresent: boolean;
  sessionExpiresAt: string | null;
  createdAt: string;
}

export interface OpenAiDeliveryListPage {
  items: OpenAiDeliveryListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface OpenAiDeliveryDetail {
  runId: string;
  credentialType: "oauth_refresh_token" | "agent_identity";
  account: {
    id: string;
    email: string;
    password: string;
    name: string;
    birthdate: string;
    finalUrl: string;
    source: string;
    sourceAccountId: string | null;
    status: string;
    sub2apiStatus: string | null;
    sub2apiMessage: string | null;
    createdAt: string;
    updatedAt: string;
  };
  credential: Record<string, unknown>;
  rawJson: string;
}
