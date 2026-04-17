import type { RunLogEntry, RunRecord } from "../runs/type";

export interface JobRecord {
  id: string;
  status: string;
  mode?: string;
  runId?: string;
  createdAt?: string;
  errorCode?: string;
  errorCategory?: string;
  errorText?: string;
  retryable?: boolean;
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

export interface DashboardSnapshot {
  worker: WorkerSettings;
  jobs: JobRecord[];
  runs: RunRecord[];
  stats: RuntimeStatsResponse;
  logs: RunLogEntry[];
}
