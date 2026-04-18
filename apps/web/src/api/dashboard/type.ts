import type { RunLogEntry } from "../runs/type";

export interface JobRecord {
  id: string;
  status: string;
  runId: string | null;
  createdAt: string;
}

export interface DashboardRunRecord {
  id: string;
  status: string;
  email: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  finalUrl: string | null;
  errorText: string | null;
  errorCategory: string | null;
  retryable: boolean | null;
  startUrl: string | null;
}

export interface WorkerSettings {
  concurrency: number;
  intervalMs: number;
}

export interface RuntimeStatsResponse {
  total: number;
  completed: number;
  failed: number;
  running: number;
}

export interface RuntimeStartInput {
  count: number;
  concurrency: number;
  intervalMs: number;
}

export interface RuntimeCommandResponse {
  reachedActive?: boolean;
  reachedIdle?: boolean;
  worker?: WorkerSettings;
}

export interface TakeoverStartResponse {
  status: "running" | "started";
}

export interface DashboardSnapshot {
  worker: WorkerSettings;
  jobs: JobRecord[];
  runs: DashboardRunRecord[];
  stats: RuntimeStatsResponse;
  logs: RunLogEntry[];
}
