export interface MailboxEntryRecord {
  id: string;
  email: string;
  status: "active" | "disabled" | "used";
  note?: string | null;
  cooldownUntil?: string | null;
  lastUsedAt?: string;
  createdAt: string;
}

export interface Sub2ApiErrorMailboxRecord {
  id: number;
  email: string;
  platform: string;
  type: string;
  status: string;
  errorMessage: string;
  updatedAt: string;
  disabled: boolean;
  disabledReason?: string | null;
  disabledAt?: string | null;
}

export interface MailboxImportInput {
  email: string;
}

export interface PrivacyPortalMailboxGenerateInput {
  authorization: string;
  refreshToken?: string;
  count: number;
}

export interface PrivacyPortalMailboxGenerateResult {
  items?: MailboxImportInput[];
}
