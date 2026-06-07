import { waitForPageSettled } from "../browser.utils";
import type {
  AutomationBrowserContext,
  AutomationPage,
  BrowserInfo,
  RunLogger,
} from "../automation.types";

export type ActiveRunEntry = {
  runId: string;
  browserContext: AutomationBrowserContext;
  page: AutomationPage;
  logger: RunLogger;
  stopState: { stopped: boolean; reason: string };
  browserInfo: BrowserInfo;
  ownsBrowserContext: boolean;
  ownsPage: boolean;
  ownsDebugPort: boolean;
  livePreviewTimer: NodeJS.Timeout | null;
  liveRecordTimer: NodeJS.Timeout | null;
};

export type RunResourceEntry = {
  browserContext: AutomationBrowserContext;
  page: AutomationPage;
  ownsBrowserContext?: boolean;
  ownsPage?: boolean;
  livePreviewTimer?: NodeJS.Timeout | null;
  liveRecordTimer?: NodeJS.Timeout | null;
};

export class ActiveRunRegistry {
  private readonly entries = new Map<string, ActiveRunEntry>();

  constructor(private readonly releaseDebugPort: (debugPort: number | undefined) => void) {}

  set(runId: string, entry: ActiveRunEntry): void {
    this.entries.set(runId, entry);
  }

  get(runId: string): ActiveRunEntry | undefined {
    return this.entries.get(runId);
  }

  delete(runId: string): boolean {
    return this.entries.delete(runId);
  }

  values(): ActiveRunEntry[] {
    return Array.from(this.entries.values());
  }

  getActiveRunIds(): string[] {
    return Array.from(this.entries.keys());
  }

  async stopAll(reason = "manual"): Promise<number> {
    let stopped = 0;
    for (const entry of this.values()) {
      if (entry.stopState.stopped) {
        continue;
      }
      entry.stopState.stopped = true;
      entry.stopState.reason = reason;
      entry.logger.warn("任务已停止，强制关闭浏览器", {
        runId: entry.runId,
        reason,
      });
      stopped += 1;
      await this.closeRunResources(entry);
      this.delete(entry.runId);
      if (entry.ownsDebugPort) {
        this.releaseDebugPort(entry.browserInfo.debugPort);
      }
    }
    return stopped;
  }

  async closeRunResources(entry: RunResourceEntry): Promise<void> {
    this.clearRunTimers(entry);
    await waitForPageSettled(entry.page, 1000).catch(() => {});
    if (entry.ownsPage !== false && entry.page && typeof entry.page.close === "function") {
      await entry.page.close().catch(() => {});
    }
    if (entry.ownsBrowserContext && entry.browserContext && typeof entry.browserContext.close === "function") {
      await entry.browserContext.close().catch(() => {});
    }
  }

  clearRunTimers(entry: {
    livePreviewTimer?: NodeJS.Timeout | null;
    liveRecordTimer?: NodeJS.Timeout | null;
  }): void {
    if (entry.livePreviewTimer) {
      clearInterval(entry.livePreviewTimer);
    }
    if (entry.liveRecordTimer) {
      clearInterval(entry.liveRecordTimer);
    }
  }
}
