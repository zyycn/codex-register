export interface RunRecord {
  id: string;
  status: string;
  email?: string;
  createdAt?: string;
  startedAt?: string;
  finishedAt?: string;
  finalUrl?: string;
  errorCode?: string;
  errorCategory?: string;
  errorText?: string;
  retryable?: boolean;
  startUrl?: string;
  resultJson?: string | null;
  providerId?: "openai" | "grok";
  providerFlow?: string;
}

export interface RunLogEntry {
  timestamp: string;
  level?: string;
  emoji?: string;
  message: string;
  displayEmoji?: string;
  displayMessage?: string;
  displayLevel?: string;
  displayDetail?: string;
  meta?: Record<string, unknown>;
}

export interface RunEvent {
  id: string;
  runId: string;
  eventType: "log" | "browser" | "status" | "step" | "artifact" | "page" | "integration" | "network";
  sequence: number;
  timestamp: string;
  level: string;
  emoji: string;
  message: string;
  meta: Record<string, unknown>;
}

export interface RuntimeErrorLike {
  errorText?: string;
  errorDetail?: string;
  errorCode?: string;
  errorCategory?: string;
  retryable?: boolean;
  status?: string;
  finalUrl?: string;
}
