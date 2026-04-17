import fs from "fs";
import path from "path";

import { Injectable } from "@nestjs/common";

import { BrowserService } from "./browser.service";
import { MailProviderService } from "./mail-provider.service";
import { IdentityService } from "./identity.service";
import { completeAboutYou, runOAuthFlow } from "./oauth-flow";
import {
  isSignupOAuthContinuationUrl,
  isStartupNavigationReplayableError,
  normalizeStartupNavigationReplayError,
  runSignupFlow,
} from "./signup-flow";
import {
  buildBrowserSessionPaths,
  createManagedPage,
  isRetryableBrowserLaunchError,
  recordPageSnapshot,
  releaseDebugPort,
  setPageFlowDelay,
} from "./browser.utils";
import type {
  AutomationConfig,
  AutomationIdentity,
  AutomationRunResult,
  BrowserInfo,
  LoggerEntry,
  LoggerObserverPayload,
  RunLogger,
  TokenSnapshot,
  AccountSnapshot,
} from "./automation.types";
import { mergeErrorInfoIntoResult } from "../common/automation-error-info";
import { nowIso } from "../common/datetime";
import { AppLoggerService } from "../common/logger.service";

type ActiveRunEntry = {
  runId: string;
  browserContext: any;
  page: any;
  logger: RunLogger;
  stopState: { stopped: boolean; reason: string };
  browserInfo: BrowserInfo;
  livePreviewTimer: NodeJS.Timeout | null;
  liveRecordTimer: NodeJS.Timeout | null;
};

type PageObserverState = {
  observedPages: WeakSet<object>;
};

@Injectable()
export class AutomationService {
  private activeRuns = new Map<
    string,
    ActiveRunEntry
  >();

  constructor(
    private readonly browserService: BrowserService,
    private readonly mailProviderService: MailProviderService,
    private readonly identityService: IdentityService,
    private readonly loggerService: AppLoggerService,
  ) {}

  async runOnce(options: {
    config: AutomationConfig;
    oauthOnly?: boolean;
    keepBrowserOpenForDebug?: boolean;
    waitForDebugOnError?: boolean;
    onStart?: (meta: {
      runId: string;
      artifactsDir: string;
      email: string;
      browser: BrowserInfo;
      startedAt: string;
      finalUrl: string;
      mode: "run" | "oauth-only";
      logs: LoggerEntry[];
    }) => Promise<void> | void;
    onBrowserStateChange?: (meta: {
      runId: string;
      browser: BrowserInfo;
      changedAt: string;
      reason?: string;
    }) => Promise<void> | void;
    onLog?: (payload: LoggerObserverPayload) => Promise<void> | void;
    onEvent?: (event: {
      runId: string;
      eventType: string;
      timestamp: string;
      level: string;
      emoji: string;
      message: string;
      meta: Record<string, unknown>;
    }) => Promise<void> | void;
  }): Promise<AutomationRunResult> {
    const {
      config,
      oauthOnly = false,
      keepBrowserOpenForDebug: keepBrowserOpenRequested = false,
      waitForDebugOnError = false,
    } = options;
    const keepBrowserOpenFromConfig = Boolean(config.package.debugKeepBrowserOpen);
    const waitForDebugOnErrorEnabled = Boolean(waitForDebugOnError || keepBrowserOpenFromConfig);
    const logger = this.loggerService.createLogger({
      onEntry: options.onLog,
    });
    const identity = await this.identityService.generate();
    const mailProvider = await this.mailProviderService.create(config, logger);
    const stopState = { stopped: false, reason: "" };

    const ensureNotStopped = async (): Promise<void> => {
      if (stopState.stopped) {
        logger.warn("任务已停止，终止当前流程", {
          reason: stopState.reason || "manual",
        });
        throw new Error("任务已停止");
      }
    };
    identity.assertNotStopped = ensureNotStopped;

    if (mailProvider) {
      if (config.mail.provider !== "mailpool") {
        logger.mail("开始创建临时邮箱", {
          provider: config.mail.provider,
        });
      }
      identity.mailboxAccount = await mailProvider.createInbox();
      identity.mailProvider = mailProvider;
      identity.mailOtpTimeoutMs = config.mail.otpTimeoutMs;
      identity.email = identity.mailboxAccount.email;
    }

    const { runId, artifactsDir } = buildBrowserSessionPaths(config);
    const startedAt = nowIso();
    let keepBrowserOpenForDebug = Boolean(keepBrowserOpenRequested || keepBrowserOpenFromConfig);
    const artifactState: Record<string, unknown> = {
      runId,
      startUrl: resolveStartUrl(config),
      email: identity.email,
      browser: null,
      signupScenario: config.signupScenario,
      mode: oauthOnly ? "oauth-only" : "run",
      status: "started",
      startedAt,
    };
    let tokenSnapshot: TokenSnapshot | null = null;
    let accountSnapshot: AccountSnapshot | null = null;
    let finalUrl = resolveStartUrl(config);
    let browserLaunchAttempt = 0;
    let browserLaunchRetryCount = 0;
    let browserRestartReplayCount = 0;
    let onStartNotified = false;
    const maxBrowserLaunchRetries = 1;
    const maxBrowserRestartReplays = oauthOnly ? 0 : 1;

    try {
      while (true) {
        browserLaunchAttempt += 1;
        logger.info("准备启动浏览器", {
          startUrl: resolveStartUrl(config),
          headless: false,
          email: identity.email,
          signupScenario: config.signupScenario,
          launchAttempt: browserLaunchAttempt,
        });

        let browserSession: any;
        try {
          browserSession = await this.browserService.launch(
            {
              ...config,
            },
            buildBrowserSessionPaths(config, {
              runId,
              artifactsDir,
              launchAttempt: browserLaunchAttempt,
            }),
          );
        } catch (error: any) {
          if (isRetryableBrowserLaunchError(error) && browserLaunchRetryCount < maxBrowserLaunchRetries) {
            browserLaunchRetryCount += 1;
            artifactState.browserLaunchRetryCount = browserLaunchRetryCount;
            artifactState.logs = logger.entries;
            logger.warn("浏览器启动失败，准备重试启动", {
              launchAttempt: browserLaunchAttempt,
              retryCount: browserLaunchRetryCount,
              message: error?.message || String(error),
            });
            continue;
          }
          throw error;
        }

        const { browser, browserContext, page: launchedPage, browserInfo } = browserSession;
        let previewPage: any = launchedPage;
        const pageObserverState: PageObserverState = {
          observedPages: new WeakSet<object>(),
        };
        const setPreviewPage = (nextPage?: any) => {
          if (nextPage) {
            previewPage = nextPage;
            attachNetworkObservers(nextPage, pageObserverState);
          }
        };
        const page = createManagedPage(launchedPage, {
          onReplace: (nextPage) => {
            setPreviewPage(nextPage);
          },
        });
        setPageFlowDelay(page, config.package.flowDelayMs);
        page.__recordRunEvent = (event: {
          eventType: string;
          timestamp?: string;
          level?: string;
          emoji?: string;
          message: string;
          meta?: Record<string, unknown>;
        }) => Promise.resolve(options.onEvent?.({
          runId,
          eventType: String(event.eventType || ""),
          timestamp: String(event.timestamp || nowIso()),
          level: String(event.level || "info"),
          emoji: String(event.emoji || ""),
          message: String(event.message || ""),
          meta: event.meta ?? {},
        })).catch(() => {});
        attachNetworkObservers(launchedPage, pageObserverState);
        artifactState.browser = browserInfo;
        finalUrl = safeCurrentUrl(page);

        let runSettled = false;
        let browserClosedNotified = false;
        let livePreviewTimer: NodeJS.Timeout | null = null;
        let liveRecordTimer: NodeJS.Timeout | null = null;
        let replayStartupFlow = false;

        this.activeRuns.set(runId, {
          runId,
          browserContext,
          page,
          logger,
          stopState,
          browserInfo: browserInfo as BrowserInfo,
          livePreviewTimer,
          liveRecordTimer,
        });

        const notifyBrowserClosed = (reason: string) => {
          if (browserClosedNotified) {
            return;
          }
          browserClosedNotified = true;
          const changedAt = nowIso();
          browserInfo.lifecycleState = "closed";
          browserInfo.closedAt = changedAt;
          browserInfo.closeReason = reason;
          const sync = options.onBrowserStateChange?.({
            runId,
            browser: { ...(browserInfo as BrowserInfo) },
            changedAt,
            reason,
          });
          Promise.resolve(sync).catch(() => {});
          if (!runSettled) {
            return;
          }
          const activeEntry = this.activeRuns.get(runId);
          if (activeEntry) {
            this.clearRunTimers(activeEntry);
            this.activeRuns.delete(runId);
          }
          releaseDebugPort(browserInfo.debugPort);
        };

        if (browserContext && typeof browserContext.once === "function") {
          browserContext.once("close", () => {
            notifyBrowserClosed("browser-context-closed");
          });
        }
        if (browser && typeof browser.once === "function") {
          browser.once("disconnected", () => {
            notifyBrowserClosed("browser-disconnected");
          });
        }

        if (browserLaunchAttempt > 1) {
          const changedAt = nowIso();
          const sync = options.onBrowserStateChange?.({
            runId,
            browser: { ...(browserInfo as BrowserInfo) },
            changedAt,
            reason: "startup-navigation-replay",
          });
          Promise.resolve(sync).catch(() => {});
        }

        try {
          logger.success("浏览器已启动", {
            runId,
            email: identity.email,
            browserVersion: browserInfo.browserVersion,
            browserPath: browserInfo.actualExecutablePath,
            headless: browserInfo.headless,
            fingerprintSeed: browserInfo.fingerprintSeedUsed || "",
            debugPort: browserInfo.debugPort,
            launchAttempt: browserLaunchAttempt,
          });
          if (!onStartNotified && options.onStart) {
            try {
              await options.onStart({
                runId,
                artifactsDir,
                email: identity.email,
                browser: browserInfo as BrowserInfo,
                startedAt,
                finalUrl: page.url(),
                mode: oauthOnly ? "oauth-only" : "run",
                logs: [...logger.entries],
              });
              onStartNotified = true;
            } catch (error: any) {
              logger.warn("运行记录写入失败", {
                message: error?.message ?? String(error),
              });
            }
          }

          artifactState.status = "running";
          artifactState.logs = logger.entries;
          writeRunRecord(artifactsDir, { ...artifactState, logs: logger.entries });
          livePreviewTimer = setInterval(() => {
            this.browserService
              .saveActiveScreenshot(browserContext, previewPage, artifactsDir, "live")
              .catch(() => {});
          }, 1500);
          liveRecordTimer = setInterval(() => {
            writeRunRecord(artifactsDir, { ...artifactState, logs: logger.entries });
          }, 1500);

          const runningEntry = this.activeRuns.get(runId);
          if (runningEntry) {
            runningEntry.livePreviewTimer = livePreviewTimer;
            runningEntry.liveRecordTimer = liveRecordTimer;
          }

          let flowResult: {
            finalUrl: string;
            stepResults: Array<{ name: string; skipped: boolean }>;
          } = {
            finalUrl: page.url(),
            stepResults: [],
          };
          let accountCompletion: any = null;
          if (oauthOnly) {
            if (!identity.email) {
              throw new Error("OAuth-only 模式需要可用的 email");
            }
            logger.info("OAuth-only 模式：跳过注册 flow，直接开始授权链路", {
              email: identity.email,
            });
            const oauth = await runOAuthFlow({
              page,
              context: identity,
              oauth: config.oauth,
              flowDelayMs: config.package.flowDelayMs,
              artifactsDir,
              timeoutMs: config.package.navigationTimeoutMs,
              logger,
              onPreviewPage: setPreviewPage,
            });
            accountCompletion = {
              aboutYou: null,
              oauth,
            };
            flowResult.finalUrl = oauth.callbackUrl;
            tokenSnapshot = buildTokenSnapshot(runId, identity, oauth.tokens);
            accountSnapshot = buildAccountSnapshot({
              runId,
              identity,
              finalUrl: oauth.callbackUrl,
              artifactsDir,
            });
          } else {
            flowResult = await runSignupFlow({
              page,
              config,
              context: identity,
              artifactsDir,
              timeoutMs: config.package.navigationTimeoutMs,
              logger,
            });

            if (shouldFinalizeWithOAuth(flowResult)) {
              logger.info("注册页面阶段结束，转入 OAuth 授权链路", {
                finalUrl: flowResult.finalUrl,
              });
              accountCompletion = await finalizeAccountRegistration({
                page,
                context: identity,
                oauthConfig: config.oauth,
                flowDelayMs: config.package.flowDelayMs,
                artifactsDir,
                timeoutMs: config.package.navigationTimeoutMs,
                logger,
                onPreviewPage: setPreviewPage,
              });
              tokenSnapshot = buildTokenSnapshot(runId, identity, accountCompletion.oauth.tokens);
              accountSnapshot = buildAccountSnapshot({
                runId,
                identity,
                finalUrl: accountCompletion.oauth.callbackUrl,
                artifactsDir,
              });
            }
          }

          finalUrl = accountCompletion?.oauth?.callbackUrl || flowResult.finalUrl;
          if (!tokenSnapshot || !accountSnapshot) {
            throw new Error(`OAuth 未完成，未拿到回调或令牌: ${finalUrl}`);
          }

          artifactState.status = "completed";
          artifactState.finishedAt = nowIso();
          artifactState.result = {
            finalUrl,
            steps: flowResult.stepResults,
            accountCompletion: accountCompletion ? summarizeAccountCompletion(accountCompletion) : null,
            tokenFilePath: "",
            accountFilePath: "",
          };
          artifactState.logs = logger.entries;
          writeRunRecord(artifactsDir, artifactState);
          logger.success("流程执行完成", {
            finalUrl,
            tokenStored: Boolean(tokenSnapshot),
          });
          if (identity.mailboxAccount) {
            try {
              await this.mailProviderService.markMailboxUsed?.(config, identity.mailboxAccount);
            } catch (error: any) {
              logger.warn("邮箱池成功标记失败", {
                email: identity.mailboxAccount?.email || "",
                message: error?.message ?? String(error),
              });
            }
          }

          return {
            runId,
            status: "completed",
            startedAt,
            finishedAt: nowIso(),
            artifactsDir,
            finalUrl,
            email: identity.email,
            browser: browserInfo as BrowserInfo,
            logs: logger.entries,
            result: artifactState.result as Record<string, unknown>,
            tokenSnapshot,
            accountSnapshot,
          };
        } catch (rawError: any) {
          let error = rawError;
          if (stopState.stopped) {
            error = new Error("任务已停止");
          }
          if (identity.mailboxAccount) {
            try {
              await this.mailProviderService.markMailboxCooldownOnTerminalError?.(
                config,
                identity.mailboxAccount,
                error,
                logger,
              );
            } catch (cooldownError: any) {
              logger.warn("邮箱冷却标记失败", {
                email: identity.mailboxAccount?.email || "",
                message: cooldownError?.message ?? String(cooldownError),
              });
            }
          }

          if (isStartupNavigationReplayableError(error) && browserRestartReplayCount < maxBrowserRestartReplays) {
            browserRestartReplayCount += 1;
            replayStartupFlow = true;
            keepBrowserOpenForDebug = false;
            artifactState.browserRestartReplayCount = browserRestartReplayCount;
            artifactState.logs = logger.entries;
            logger.warn("起始页面打开失败，准备重启浏览器后整段重放", {
              startUrl: resolveStartUrl(config),
              launchAttempt: browserLaunchAttempt,
              replayCount: browserRestartReplayCount,
              message: error.message,
            });
            await recordPageSnapshot(page, {
              label: "startup-replay-before-restart",
              level: "warn",
              emoji: "♻️",
              message: "起始页面恢复失败，准备重启浏览器整段重放",
              meta: {
                error: error.message,
                launchAttempt: browserLaunchAttempt,
                replayCount: browserRestartReplayCount,
              },
            }).catch(() => {});
            writeRunRecord(artifactsDir, { ...artifactState, logs: logger.entries });
          } else {
            if (isStartupNavigationReplayableError(error)) {
              error = normalizeStartupNavigationReplayError(error);
            }
            keepBrowserOpenForDebug = keepBrowserOpenRequested
              || keepBrowserOpenFromConfig
              || (waitForDebugOnErrorEnabled ? true : shouldKeepBrowserOpenOnError(error));
            artifactState.status = "failed";
            artifactState.finishedAt = nowIso();
            artifactState.error = error.message;
            artifactState.result = mergeErrorInfoIntoResult(artifactState.result, error.message);
            artifactState.logs = logger.entries;
            writeRunRecord(artifactsDir, artifactState);
            await recordPageSnapshot(page, {
              label: "run-failed",
              level: "error",
              emoji: "💥",
              message: "运行失败时页面快照",
              meta: {
                error: error.message,
              },
            }).catch(() => {});
            await this.browserService.saveScreenshot(page, artifactsDir, "99-error");
            logger.error("流程执行失败", {
              message: error.message,
            });

            if (!accountSnapshot && shouldPersistFailedAccountSnapshot({
              oauthOnly,
              finalUrl: safeCurrentUrl(page),
              logs: logger.entries,
            })) {
              accountSnapshot = buildAccountSnapshot({
                runId,
                identity,
                finalUrl: safeCurrentUrl(page),
                artifactsDir,
                refreshTokenPresent: false,
                error: error.message,
              });
            }

            return {
              runId,
              status: "failed",
              startedAt,
              finishedAt: nowIso(),
              artifactsDir,
              finalUrl: safeCurrentUrl(page),
              email: identity.email,
              browser: browserInfo as BrowserInfo,
              logs: logger.entries,
              result: (artifactState.result ?? undefined) as Record<string, unknown> | undefined,
              error: error.message,
              tokenSnapshot,
              accountSnapshot,
            };
          }
        } finally {
          runSettled = !replayStartupFlow;
          const activeRun = this.activeRuns.get(runId);
          if (activeRun) {
            activeRun.livePreviewTimer = livePreviewTimer;
            activeRun.liveRecordTimer = liveRecordTimer;
          }

          if (replayStartupFlow) {
            this.activeRuns.delete(runId);
            await this.closeRunResources({
              browserContext,
              page,
              livePreviewTimer,
              liveRecordTimer,
            });
            releaseDebugPort(browserInfo.debugPort);
          } else if (keepBrowserOpenForDebug) {
            if (!browserClosedNotified) {
              logger.warn("保留浏览器用于 MCP 调试", {
                runId,
                url: safeCurrentUrl(page),
              });
            }
          } else {
            this.activeRuns.delete(runId);
            await this.closeRunResources({
              browserContext,
              page,
              livePreviewTimer,
              liveRecordTimer,
            });
            releaseDebugPort(browserInfo.debugPort);
          }
        }
      }
    } finally {
      if (mailProvider && identity.mailboxAccount) {
        await mailProvider.releaseInbox?.(identity.mailboxAccount).catch(() => {});
      }
    }
  }

  async stopAllActiveRuns(reason = "manual"): Promise<number> {
    const entries = Array.from(this.activeRuns.values());
    let stopped = 0;
    for (const entry of entries) {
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
      this.activeRuns.delete(entry.runId);
      releaseDebugPort(entry.browserInfo.debugPort);
    }
    return stopped;
  }

  private async closeRunResources(entry: {
    browserContext: any;
    page: any;
    livePreviewTimer?: NodeJS.Timeout | null;
    liveRecordTimer?: NodeJS.Timeout | null;
  }): Promise<void> {
    if (entry.livePreviewTimer) {
      clearInterval(entry.livePreviewTimer);
    }
    if (entry.liveRecordTimer) {
      clearInterval(entry.liveRecordTimer);
    }
    await this.browserService.waitForPageSettled(entry.page, 1000).catch(() => {});
    if (entry.browserContext && typeof entry.browserContext.close === "function") {
      await entry.browserContext.close().catch(() => {});
    }
    if (entry.page && typeof entry.page.close === "function") {
      await entry.page.close().catch(() => {});
    }
  }

  private clearRunTimers(entry: {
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

  getActiveRunIds(): string[] {
    return Array.from(this.activeRuns.keys());
  }
}

async function finalizeAccountRegistration(
  params: {
    page: any;
    context: AutomationIdentity;
    oauthConfig: AutomationConfig["oauth"];
    flowDelayMs: number;
    artifactsDir: string;
    timeoutMs: number;
    logger: RunLogger;
    onPreviewPage?: (page: any) => void;
  },
): Promise<any> {
  const aboutYou = await completeAboutYou({
    page: params.page,
    context: params.context,
    artifactsDir: params.artifactsDir,
    timeoutMs: params.timeoutMs,
    logger: params.logger,
  });

  const oauth = await runOAuthFlow({
    page: params.page,
    context: params.context,
    oauth: params.oauthConfig,
    flowDelayMs: params.flowDelayMs,
    artifactsDir: params.artifactsDir,
    timeoutMs: params.timeoutMs,
    logger: params.logger,
    onPreviewPage: params.onPreviewPage,
  });

  return {
    aboutYou,
    oauth,
  };
}

function resolveStartUrl(config: AutomationConfig): string {
  return config.startUrl || "https://chatgpt.com";
}

function shouldFinalizeWithOAuth(flowResult: { finalUrl: string; stepResults?: Array<{ name: string; skipped: boolean }> }): boolean {
  const url = String(flowResult.finalUrl || "");
  if (isSignupOAuthContinuationUrl(url)) {
    return true;
  }

  if (url.includes("chatgpt.com")) {
    const completed = new Set(
      (flowResult.stepResults ?? [])
        .filter((step) => !step.skipped)
        .map((step) => step.name),
    );
    return completed.has("submit-verification-code") || completed.has("submit-password-step");
  }

  return false;
}

function buildTokenSnapshot(runId: string, identity: AutomationIdentity, tokens: any): TokenSnapshot {
  return {
    id: runId,
    createdAt: nowIso(),
    email: identity.email,
    accessToken: String(tokens.accessToken || ""),
    refreshToken: String(tokens.refreshToken || ""),
    idToken: String(tokens.idToken || ""),
    expiresIn: Number(tokens.expiresIn || 0),
    accountId: String(tokens.accountId || ""),
  };
}

function buildAccountSnapshot(params: {
  runId: string;
  identity: AutomationIdentity;
  finalUrl: string;
  artifactsDir: string;
  refreshTokenPresent?: boolean;
  error?: string;
}): AccountSnapshot {
  return {
    id: params.runId,
    createdAt: nowIso(),
    input: {
      email: params.identity.email,
      password: params.identity.password,
      name: params.identity.name,
      birthdate: params.identity.birthdate,
    },
    result: {
      finalUrl: params.finalUrl,
      refreshTokenPresent: Boolean(params.refreshTokenPresent ?? true),
    },
    error: String(params.error || ""),
    artifacts: {
      runJson: path.join(params.artifactsDir, "run.json"),
      directory: params.artifactsDir,
    },
  };
}

function shouldPersistFailedAccountSnapshot(params: {
  oauthOnly: boolean;
  finalUrl: string;
  logs: LoggerEntry[];
}): boolean {
  if (params.oauthOnly) {
    return false;
  }

  const finalUrl = String(params.finalUrl || "");
  if (/(?:\/add-phone|\/about-you)(?:[/?#]|$)/.test(finalUrl)) {
    return true;
  }

  return params.logs.some((entry) => {
    const message = String(entry.message || "");
    return message === "步骤完成: submit-password-step";
  });
}

function writeRunRecord(artifactsDir: string, record: Record<string, unknown>): void {
  fs.mkdirSync(artifactsDir, { recursive: true });
  fs.writeFileSync(path.join(artifactsDir, "run.json"), `${JSON.stringify(record, null, 2)}\n`, "utf8");
}

function summarizeAccountCompletion(accountCompletion: any): Record<string, unknown> {
  return {
    aboutYou: accountCompletion?.aboutYou ?? null,
    oauth: accountCompletion?.oauth ?? null,
  };
}

function safeCurrentUrl(page: any): string {
  try {
    return String(page.url() || "");
  } catch (error) {
    return "";
  }
}

function shouldKeepBrowserOpenOnError(error: Error): boolean {
  const message = String(error.message || "");
  return message.includes("MCP") || message.includes("selector") || message.includes("cloudflare");
}

function attachNetworkObservers(page: any, state: PageObserverState): void {
  if (!page || typeof page !== "object" || typeof page.on !== "function" || state.observedPages.has(page)) {
    return;
  }
  state.observedPages.add(page);

  page.on("requestfailed", (request: any) => {
    const url = asString(request?.url?.());
    const method = asString(request?.method?.());
    const resourceType = asString(request?.resourceType?.());
    const errorText = asString(request?.failure?.()?.errorText);
    if (shouldIgnoreNetworkFailure({
      url,
      resourceType,
      errorText,
    })) {
      return;
    }
    void Promise.resolve(page?.__recordRunEvent?.({
      eventType: "network",
      timestamp: nowIso(),
      level: "warn",
      emoji: "🌐",
      message: "网络请求失败",
      meta: {
        url,
        method,
        resourceType,
        errorText,
      },
    })).catch(() => {});
  });

  page.on("response", (response: any) => {
    const status = Number(response?.status?.() ?? 0);
    if (status < 400) {
      return;
    }
    const request = response?.request?.();
    const resourceType = asString(request?.resourceType?.());
    if (resourceType && !["document", "xhr", "fetch"].includes(resourceType)) {
      return;
    }
    const url = asString(response?.url?.());
    if (shouldIgnoreNetworkResponse({
      url,
      resourceType,
      status,
    })) {
      return;
    }
    void Promise.resolve(page?.__recordRunEvent?.({
      eventType: "network",
      timestamp: nowIso(),
      level: status >= 500 ? "error" : "warn",
      emoji: status >= 500 ? "🚨" : "⚠️",
      message: "网络响应异常",
      meta: {
        url,
        method: asString(request?.method?.()),
        resourceType,
        status,
      },
    })).catch(() => {});
  });
}

function shouldIgnoreNetworkFailure(params: {
  url: string;
  resourceType: string;
  errorText: string;
}): boolean {
  const { url, resourceType, errorText } = params;
  const normalizedUrl = url.toLowerCase();
  const normalizedError = errorText.toLowerCase();

  if (normalizedError.includes("err_aborted")) {
    return true;
  }

  if (resourceType && !["document", "xhr", "fetch"].includes(resourceType)) {
    return true;
  }

  if (isCloudflareChallengeUrl(normalizedUrl)) {
    return true;
  }

  return false;
}

function shouldIgnoreNetworkResponse(params: {
  url: string;
  resourceType: string;
  status: number;
}): boolean {
  const { url, resourceType, status } = params;
  const normalizedUrl = url.toLowerCase();

  if (resourceType && !["document", "xhr", "fetch"].includes(resourceType)) {
    return true;
  }

  if (isCloudflareChallengeUrl(normalizedUrl) && status < 500) {
    return true;
  }

  return false;
}

function isCloudflareChallengeUrl(url: string): boolean {
  return url.includes("/cdn-cgi/challenge-platform/");
}

function asString(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }
  return String(value);
}
