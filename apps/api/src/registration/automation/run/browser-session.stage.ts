import {
  attachNetworkObservers,
  createAutomationStopError,
  errorMessage,
  isStartupNavigationReplayableError,
  normalizeStartupNavigationReplayError,
  resolveRunWatchdogTimeoutMs,
  resolveStartUrl,
  safeCurrentUrl,
  writeRunRecord,
} from "./run-helpers";
import {
  buildBrowserSessionPaths,
  createManagedPage,
  isRetryableBrowserLaunchError,
  launchBrowser,
  recordPageSnapshot,
  releaseDebugPort,
  saveActiveHtmlSnapshot,
  saveActiveScreenshot,
  saveScreenshot,
  setPageFlowDelay,
} from "../browser.utils";
import type {
  AutomationConfig,
  AutomationPage,
  AutomationRunResult,
  TokenSnapshot,
  RunLogger,
} from "../automation.types";
import type {
  AutomationSourceDriver,
  AutomationSourceDriverContext,
  AutomationSourceMode,
  AutomationSourceReplayMode,
  AutomationSourceRunPlan,
} from "../sources/types";
import { hasRunStage } from "../sources/types";
import { mergeErrorInfoIntoResult } from "../../../platform/logging/automation-error-info";
import { nowIso } from "../../../platform/time/datetime";
import type { MailProviderService } from "../mail-provider.service";
import type { ActiveRunRegistry } from "./active-run-registry";
import {
  markMailboxFailureStage,
  markMailboxCommittedStage,
  markMailboxSuccessStage,
} from "./resource-stages";
import type { AutomationRunOptions } from "./run.types";

export type BrowserSessionStageResult = {
  result: AutomationRunResult;
  runCompletedSuccessfully: boolean;
};

export async function runBrowserSessionStage(params: {
  plan: AutomationSourceRunPlan;
  config: AutomationConfig;
  sourceDriver: AutomationSourceDriver;
  sourceMode: AutomationSourceMode;
  identity: AutomationRunResult["identity"];
  logger: RunLogger;
  options: AutomationRunOptions;
  runId: string;
  artifactsDir: string;
  startedAt: string;
  stopState: { stopped: boolean; reason: string };
  runWatchdogTimeoutMs: number;
  activeRuns: ActiveRunRegistry;
  mailProviderService: MailProviderService;
}): Promise<BrowserSessionStageResult> {
  const {
    plan,
    config,
    sourceDriver,
    sourceMode,
    identity,
    logger,
    options,
    runId,
    artifactsDir,
    startedAt,
    stopState,
    runWatchdogTimeoutMs,
    activeRuns,
    mailProviderService,
  } = params;

  if (!identity) {
    throw new Error("自动化运行缺少 identity stage 输出");
  }
  if (!hasRunStage(plan, "browser-session")) {
    throw new Error(`当前来源 ${sourceDriver.id} 不支持该任务类型: mode=${sourceMode}`);
  }
  if (!hasRunStage(plan, "source-flow")) {
    throw new Error(`当前来源 ${sourceDriver.id} 的运行计划缺少 source-flow stage`);
  }

  const keepBrowserOpenFromConfig = Boolean(config.package.debugKeepBrowserOpen);
  const browserVisibleFromConfig = Boolean(config.package.browserVisible);
  let keepBrowserOpenForDebug = keepBrowserOpenFromConfig;
  const artifactState: Record<string, unknown> = {
    runId,
    startUrl: resolveStartUrl(config, sourceDriver),
    email: identity.email,
    browser: null,
    signupScenario: config.signupScenario,
    mode: sourceMode,
    status: "started",
    startedAt,
  };
  let tokenSnapshot: TokenSnapshot | null = null;
  let sourceCredentialSnapshot: AutomationRunResult["sourceCredentialSnapshot"] = null;
  let accountSnapshot: AutomationRunResult["accountSnapshot"] = null;
  let smsBindingAttempted = false;
  let finalUrl = resolveStartUrl(config, sourceDriver);
  let browserLaunchAttempt = 0;
  let browserLaunchRetryCount = 0;
  let browserRestartReplayCount = 0;
  let phoneReplacementRestartReplayCount = 0;
  let oauthRestartReplayCount = 0;
  let sourceReplayMode: AutomationSourceReplayMode | undefined;
  let lastBrowserReplayReason = "";
  let onStartNotified = false;
  const maxBrowserLaunchRetries = 1;
  const maxBrowserRestartReplays = sourceMode === "oauth-only" ? 0 : 2;
  const maxPhoneReplacementRestartReplays = 2;
  const maxOAuthRestartReplays = 1;

  while (true) {
    browserLaunchAttempt += 1;
    logger.info("准备启动浏览器", {
      startUrl: resolveStartUrl(config, sourceDriver),
      headless: false,
      browserVisible: browserVisibleFromConfig,
      email: identity.email,
      signupScenario: config.signupScenario,
      launchAttempt: browserLaunchAttempt,
    });

    const browserSession = await launchBrowser(
      {
        ...config,
        package: {
          ...config.package,
          debugKeepBrowserOpen: keepBrowserOpenForDebug,
          browserVisible: browserVisibleFromConfig,
        },
      },
      buildBrowserSessionPaths(config, {
        runId,
        artifactsDir,
        launchAttempt: browserLaunchAttempt,
      }),
    ).catch((error) => {
      if (isRetryableBrowserLaunchError(error) && browserLaunchRetryCount < maxBrowserLaunchRetries) {
        browserLaunchRetryCount += 1;
        artifactState.browserLaunchRetryCount = browserLaunchRetryCount;
        artifactState.logs = logger.entries;
        logger.warn("浏览器启动失败，准备重试启动", {
          launchAttempt: browserLaunchAttempt,
          retryCount: browserLaunchRetryCount,
          message: errorMessage(error),
        });
        return null;
      }
      throw error;
    });
    if (!browserSession) {
      continue;
    }

    const {
      browser,
      browserContext,
      page: launchedPage,
      browserInfo,
      ownsBrowserContext,
      ownsPage,
      ownsDebugPort,
    } = browserSession;
    let previewPage = launchedPage;
    const pageObserverState = {
      observedPages: new WeakSet<object>(),
    };
    const setPreviewPage = (nextPage?: AutomationPage) => {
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
    page.__artifactsDir = artifactsDir;
    setPageFlowDelay(page, config.package.flowDelayMs);
    page.__recordRunEvent = (event) => Promise.resolve(options.onEvent?.({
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
    let replayOAuthFlow = false;
    let resultData: Record<string, unknown> | undefined;
    let sourceContext: AutomationSourceDriverContext | null = null;

    activeRuns.set(runId, {
      runId,
      browserContext,
      page,
      logger,
      stopState,
      browserInfo,
      ownsBrowserContext,
      ownsPage,
      ownsDebugPort,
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
        browser: { ...browserInfo },
        changedAt,
        reason,
      });
      Promise.resolve(sync).catch(() => {});
      if (!runSettled) {
        return;
      }
      const activeEntry = activeRuns.get(runId);
      if (activeEntry) {
        activeRuns.clearRunTimers(activeEntry);
        activeRuns.delete(runId);
      }
      if (ownsDebugPort) {
        releaseDebugPort(browserInfo.debugPort);
      }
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
        browser: { ...browserInfo },
        changedAt,
        reason: lastBrowserReplayReason || "browser-replay",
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
            browser: browserInfo,
            startedAt,
            finalUrl: page.url(),
            mode: sourceMode,
            logs: [...logger.entries],
          });
          onStartNotified = true;
        } catch (error) {
          logger.warn("运行记录写入失败", {
            message: errorMessage(error),
          });
        }
      }

      artifactState.status = "running";
      artifactState.logs = logger.entries;
      writeRunRecord(artifactsDir, { ...artifactState, logs: logger.entries });
      livePreviewTimer = setInterval(() => {
        saveActiveScreenshot(browserContext, previewPage, artifactsDir, "live").catch(() => {});
      }, 1500);
      liveRecordTimer = setInterval(() => {
        writeRunRecord(artifactsDir, { ...artifactState, logs: logger.entries });
      }, 1500);

      const runningEntry = activeRuns.get(runId);
      if (runningEntry) {
        runningEntry.livePreviewTimer = livePreviewTimer;
        runningEntry.liveRecordTimer = liveRecordTimer;
      }

      sourceContext = {
        config,
        mode: sourceMode,
        replayMode: sourceReplayMode,
        page,
        browserContext,
        identity,
        artifactsDir,
        runId,
        timeoutMs: config.package.navigationTimeoutMs,
        logger,
        setPreviewPage,
      };
      const sourceOutcome = await sourceDriver.run(sourceContext);
      finalUrl = sourceOutcome.finalUrl;
      tokenSnapshot = sourceOutcome.tokenSnapshot;
      const sourceFinishedAt = nowIso();
      sourceCredentialSnapshot = sourceOutcome.sourceCredentialSnapshot
        ? {
            ...sourceOutcome.sourceCredentialSnapshot,
            runStatus: "completed",
            startedAt,
            finishedAt: sourceFinishedAt,
            errorText: null,
          }
        : null;
      accountSnapshot = sourceOutcome.accountSnapshot;

      artifactState.status = "completed";
      artifactState.finishedAt = sourceFinishedAt;
      resultData = sourceOutcome.result ?? {
        finalUrl,
        steps: sourceOutcome.steps,
      };
      artifactState.result = resultData;
      artifactState.logs = logger.entries;
      writeRunRecord(artifactsDir, artifactState);
      logger.success("流程执行完成", {
        finalUrl,
        tokenStored: Boolean(tokenSnapshot),
      });
      smsBindingAttempted = Boolean(sourceOutcome.smsBindingAttempted);
      await markMailboxSuccessStage({
        plan,
        config,
        identity,
        mailProviderService,
        logger,
        mailAccountUsed: sourceOutcome.mailAccountUsed,
      });

      return {
        runCompletedSuccessfully: true,
        result: {
          runId,
          status: "completed",
          startedAt,
          finishedAt: sourceFinishedAt,
          artifactsDir,
          finalUrl,
          email: identity.email,
          browser: browserInfo,
          logs: logger.entries,
          result: resultData,
          tokenSnapshot,
          sourceCredentialSnapshot,
          accountSnapshot,
          smsBindingAttempted,
          identity,
        },
      };
    } catch (rawError) {
      let error = rawError instanceof Error ? rawError : new Error(String(rawError || "automation failed"));
      if (stopState.stopped) {
        error = createAutomationStopError(stopState, runWatchdogTimeoutMs);
      }
      const sourceError = sourceContext
        ? sourceDriver.classifyError?.(error, sourceContext) ?? null
        : null;
      await markMailboxCommittedStage({
        plan,
        config,
        identity,
        mailProviderService,
        logger,
      });
      if (sourceError?.status === "warning") {
        const message = sourceError.message;
        artifactState.status = "warning";
        artifactState.finishedAt = nowIso();
        artifactState.error = message;
        artifactState.result = mergeErrorInfoIntoResult(artifactState.result, message);
        artifactState.logs = logger.entries;
        writeRunRecord(artifactsDir, artifactState);
        logger.warn("来源流程返回警告，本轮安全结束", {
          message,
          providerId: sourceDriver.providerId,
          flowId: sourceDriver.id,
        });

        return {
          runCompletedSuccessfully: false,
          result: {
            runId,
            status: "warning",
            startedAt,
            finishedAt: nowIso(),
            artifactsDir,
            finalUrl: safeCurrentUrl(page),
            email: identity.email,
            browser: browserInfo,
            logs: logger.entries,
            result: artifactState.result as Record<string, unknown> | undefined,
            error: message,
            tokenSnapshot,
            sourceCredentialSnapshot,
            accountSnapshot: sourceError.accountSnapshot ?? null,
            smsBindingAttempted,
          },
        };
      }

      const shouldReplayStartupFlow = isStartupNavigationReplayableError(error)
        && browserRestartReplayCount < maxBrowserRestartReplays
        && !keepBrowserOpenFromConfig;
      const sourceReplay = !stopState.stopped && sourceContext
        ? sourceDriver.canReplay?.(error, sourceContext) ?? null
        : null;
      const shouldReplayOAuthFlow = sourceReplay === "oauth-restart"
        && oauthRestartReplayCount < maxOAuthRestartReplays
        && !keepBrowserOpenFromConfig;
      const shouldReplayPhoneReplacementFlow = sourceReplay === "phone-replacement-restart"
        && phoneReplacementRestartReplayCount < maxPhoneReplacementRestartReplays
        && !keepBrowserOpenFromConfig;
      const shouldReplaySourceFlow = sourceReplay === "browser-restart"
        && browserRestartReplayCount < maxBrowserRestartReplays
        && !keepBrowserOpenFromConfig;

      if (shouldReplayStartupFlow || shouldReplaySourceFlow || shouldReplayPhoneReplacementFlow) {
        const replayCount = shouldReplayPhoneReplacementFlow
          ? ++phoneReplacementRestartReplayCount
          : ++browserRestartReplayCount;
        if (shouldReplayPhoneReplacementFlow) {
          identity.phoneSignupReplacementReplayCount = phoneReplacementRestartReplayCount;
        }
        replayStartupFlow = true;
        sourceReplayMode = undefined;
        lastBrowserReplayReason = shouldReplayPhoneReplacementFlow
          ? "phone-replacement-replay"
          : shouldReplaySourceFlow
            ? "source-browser-restart-replay"
            : "startup-navigation-replay";
        keepBrowserOpenForDebug = false;
        if (shouldReplayPhoneReplacementFlow) {
          artifactState.phoneReplacementRestartReplayCount = phoneReplacementRestartReplayCount;
        } else {
          artifactState.browserRestartReplayCount = browserRestartReplayCount;
        }
        artifactState.logs = logger.entries;
        logger.warn(shouldReplayPhoneReplacementFlow
          ? "当前手机号不可用于注册，准备重启浏览器并换号重试"
          : shouldReplaySourceFlow
            ? "OpenAI 页面状态异常，准备重启浏览器后整段重放"
            : "起始页面打开失败，准备重启浏览器后整段重放", {
          startUrl: resolveStartUrl(config, sourceDriver),
          launchAttempt: browserLaunchAttempt,
          replayCount,
          message: error.message,
        });
        await recordPageSnapshot(page, {
          label: shouldReplayPhoneReplacementFlow
            ? "phone-replacement-before-restart"
            : shouldReplaySourceFlow
              ? "source-replay-before-restart"
              : "startup-replay-before-restart",
          level: "warn",
          emoji: "♻️",
          message: shouldReplayPhoneReplacementFlow
            ? "当前手机号不可用于注册，准备重启浏览器并换号"
            : shouldReplaySourceFlow
              ? "OpenAI 页面状态异常，准备重启浏览器整段重放"
              : "起始页面恢复失败，准备重启浏览器整段重放",
          meta: {
            error: error.message,
            launchAttempt: browserLaunchAttempt,
            replayCount,
          },
        }).catch(() => {});
        writeRunRecord(artifactsDir, { ...artifactState, logs: logger.entries });
      } else if (shouldReplayOAuthFlow) {
        oauthRestartReplayCount += 1;
        replayOAuthFlow = true;
        sourceReplayMode = sourceReplay;
        lastBrowserReplayReason = "oauth-session-restart-replay";
        keepBrowserOpenForDebug = false;
        artifactState.oauthSessionRestartReplayCount = oauthRestartReplayCount;
        artifactState.logs = logger.entries;
        logger.warn(error.message.includes("invalid_state") || error.message.includes("会话已失效")
          ? "OAuth 会话失效，准备重启浏览器后重走 OAuth"
          : "OAuth 绑定阶段可恢复错误，准备重启浏览器后用手机号密码重走 OAuth", {
          launchAttempt: browserLaunchAttempt,
          replayCount: oauthRestartReplayCount,
          message: error.message,
        });
        await recordPageSnapshot(page, {
          label: "oauth-session-replay-before-restart",
          level: "warn",
          emoji: "♻️",
          message: error.message.includes("invalid_state") || error.message.includes("会话已失效")
            ? "OAuth 会话失效，准备重启浏览器后重走 OAuth"
            : "OAuth 绑定阶段可恢复错误，准备重启浏览器后用手机号密码重走 OAuth",
          meta: {
            error: error.message,
            launchAttempt: browserLaunchAttempt,
            replayCount: oauthRestartReplayCount,
          },
        }).catch(() => {});
        writeRunRecord(artifactsDir, { ...artifactState, logs: logger.entries });
      } else {
        await markMailboxFailureStage({
          config,
          identity,
          mailProviderService,
          logger,
          error,
        });
        if (isStartupNavigationReplayableError(error)) {
          error = normalizeStartupNavigationReplayError(error);
        }
        keepBrowserOpenForDebug = !stopState.stopped
          && keepBrowserOpenFromConfig;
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
        await saveActiveHtmlSnapshot(browserContext, previewPage, artifactsDir, "99-error").catch(() => []);
        await saveScreenshot(page, artifactsDir, "99-error");
        logger.error("流程执行失败", {
          message: error.message,
        });

        return {
          runCompletedSuccessfully: false,
          result: {
            runId,
            status: "failed",
            startedAt,
            finishedAt: nowIso(),
            artifactsDir,
            finalUrl: safeCurrentUrl(page),
            email: identity.email,
            browser: browserInfo,
            logs: logger.entries,
            result: resultData,
            error: error.message,
            tokenSnapshot,
            accountSnapshot: null,
            smsBindingAttempted,
          },
        };
      }
    } finally {
      runSettled = !replayStartupFlow && !replayOAuthFlow;
      const activeRun = activeRuns.get(runId);
      if (activeRun) {
        activeRun.livePreviewTimer = livePreviewTimer;
        activeRun.liveRecordTimer = liveRecordTimer;
      }

      if (replayStartupFlow || replayOAuthFlow) {
        activeRuns.delete(runId);
        await activeRuns.closeRunResources({
          browserContext,
          page,
          ownsBrowserContext,
          ownsPage,
          livePreviewTimer,
          liveRecordTimer,
        });
        if (ownsDebugPort) {
          releaseDebugPort(browserInfo.debugPort);
        }
      } else if (stopState.stopped) {
        if (activeRun) {
          activeRuns.delete(runId);
          await activeRuns.closeRunResources({
            browserContext,
            page,
            ownsBrowserContext,
            ownsPage,
            livePreviewTimer,
            liveRecordTimer,
          });
          if (ownsDebugPort) {
            releaseDebugPort(browserInfo.debugPort);
          }
        }
      } else if (keepBrowserOpenForDebug) {
        if (!browserClosedNotified) {
          logger.warn("保留浏览器用于 CDP 调试", {
            runId,
            url: safeCurrentUrl(page),
          });
        }
      } else {
        activeRuns.delete(runId);
        await activeRuns.closeRunResources({
          browserContext,
          page,
          ownsBrowserContext,
          ownsPage,
          livePreviewTimer,
          liveRecordTimer,
        });
        if (ownsDebugPort) {
          releaseDebugPort(browserInfo.debugPort);
        }
      }
    }
  }
}

export function buildUnsupportedStageResult(params: {
  config: AutomationConfig;
  sourceDriver: AutomationSourceDriver;
  sourceMode: AutomationSourceMode;
  runId: string;
  artifactsDir: string;
  startedAt: string;
  logger: RunLogger;
  identity: AutomationRunResult["identity"];
}): BrowserSessionStageResult {
  const message = `当前来源 ${params.sourceDriver.id} 不支持该任务类型: mode=${params.sourceMode}`;
  const finishedAt = nowIso();
  params.logger.error(message);
  writeRunRecord(params.artifactsDir, {
    runId: params.runId,
    startUrl: resolveStartUrl(params.config, params.sourceDriver),
    email: params.identity?.email || "",
    browser: null,
    signupScenario: params.config.signupScenario,
    mode: params.sourceMode,
    status: "failed",
    startedAt: params.startedAt,
    finishedAt,
    error: message,
    result: mergeErrorInfoIntoResult({}, message),
    logs: params.logger.entries,
  });

  return {
    runCompletedSuccessfully: false,
    result: {
      runId: params.runId,
      status: "failed",
      startedAt: params.startedAt,
      finishedAt,
      artifactsDir: params.artifactsDir,
      finalUrl: resolveStartUrl(params.config, params.sourceDriver),
      email: params.identity?.email || "",
      browser: {
        provider: "cloakbrowser",
        profile: params.config.browser.profile,
        requestedExecutablePath: params.config.browser.path,
        actualExecutablePath: params.config.browser.path,
        browserVersion: "",
        headless: false,
        fingerprintSeedUsed: params.config.browser.fingerprintSeed,
        lifecycleState: "closed",
      },
      logs: params.logger.entries,
      result: mergeErrorInfoIntoResult({}, message) ?? undefined,
      error: message,
      tokenSnapshot: null,
      accountSnapshot: null,
      identity: params.identity,
    },
  };
}

export function normalizeRunWatchdogTimeoutMs(config: AutomationConfig): number {
  return resolveRunWatchdogTimeoutMs(config);
}
