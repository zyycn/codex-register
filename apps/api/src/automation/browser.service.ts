import { Injectable } from "@nestjs/common";

import type { AutomationConfig } from "./automation.types";
import {
  launchBrowser,
  saveActiveScreenshot,
  saveScreenshot,
  typeLikeHuman,
  waitForPageSettled,
} from "./browser.utils";

@Injectable()
export class BrowserService {
  launch(
    config: AutomationConfig & { fingerprintSeedUsed?: string | number },
    sessionOptions?: { runId?: string; artifactsDir?: string; userDataDir?: string; launchAttempt?: number },
  ): Promise<any> {
    return launchBrowser(config, sessionOptions);
  }

  saveScreenshot(page: any, artifactsDir: string, name: string): Promise<string | null> {
    return saveScreenshot(page, artifactsDir, name);
  }

  saveActiveScreenshot(
    browserContext: any,
    fallbackPage: any,
    artifactsDir: string,
    name: string,
  ): Promise<string | null> {
    return saveActiveScreenshot(browserContext, fallbackPage, artifactsDir, name);
  }

  typeLikeHuman(page: any, selector: string, value: string, timeoutMs: number, options?: any): Promise<void> {
    return typeLikeHuman(page, selector, value, timeoutMs, options);
  }

  waitForPageSettled(page: any, timeoutMs: number, options?: { timeoutMs?: number; postIdleDelayMs?: number }): Promise<void> {
    return waitForPageSettled(page, timeoutMs, options);
  }
}
