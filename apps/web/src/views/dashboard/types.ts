import type { JobRecord } from "@/api/dashboard/type";
import type { RuntimeStatsResponse } from "@/api/dashboard/type";
import type { DashboardRunRecord } from "@/api/dashboard/type";
import type { RunLogEntry } from "@/api/runs/type";

export type RuntimeNoticeVariant = "success" | "error" | "info" | "warning";
export type RuntimeLogFilter = "all" | "success" | "warn" | "error";

export interface RuntimeNotice {
  title: string;
  message: string;
  variant: RuntimeNoticeVariant;
}

export type RuntimeJob = JobRecord;
export type RuntimeStats = RuntimeStatsResponse;
export type RuntimeLogEntry = RunLogEntry;
export type RuntimeRun = DashboardRunRecord;
