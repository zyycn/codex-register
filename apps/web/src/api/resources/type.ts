export interface MailboxEntryRecord {
  id: string;
  email: string;
  status: "active" | "disabled" | "used";
  note?: string | null;
  cooldownUntil?: string | null;
  lastUsedAt?: string;
}

export interface MailboxImportInput {
  email: string;
}
