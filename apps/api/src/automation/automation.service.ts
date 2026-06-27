import fs from "fs";
import path from "path";

import { Injectable } from "@nestjs/common";

import { MailProviderService } from "./mail-provider.service";
import { SmsProviderService } from "./sms-provider.service";
import { IdentityService } from "./identity.service";
import {
  completeAboutYou,
  isOAuthPhoneMaxUsageExceededError,
  isOAuthPhoneNumberInUseAfterBindingError,
  runOAuthFlow,
} from "./oauth-flow";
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
  launchBrowser,
  recordPageSnapshot,
  releaseDebugPort,
  saveActiveScreenshot,
  saveScreenshot,
  setPageFlowDelay,
  waitForPageSettled,
} from "./browser.utils";
import type {
  AutomationConfig,
  AutomationBrowserContext,
  AutomationIdentity,
  AutomationPage,
  AutomationRequest,
  AutomationResponse,
  AutomationRunResult,
  AutomationNodeProxySelection,
  BrowserInfo,
  LoggerEntry,
  LoggerObserverPayload,
  OAuthTokenPayload,
  RunLogger,
  TokenSnapshot,
  AccountSnapshot,
} from "./automation.types";
import { mergeErrorInfoIntoResult } from "../common/automation-error-info";
import { nowIso } from "../common/datetime";
import { AppLoggerService } from "../common/logger.service";

type ActiveRunEntry = {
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

const AUTOMATION_RUN_WATCHDOG_TIMEOUT_MS = 45 * 60 * 1000;
const AUTOMATION_RUN_WATCHDOG_REASON = "run_watchdog_timeout";

@Injectable()
export class AutomationService {
  private activeRuns = new Map<
    string,
    ActiveRunEntry
  >();

  constructor(
    private readonly mailProviderService: MailProviderService,
    private readonly smsProviderService: SmsProviderService,
    private readonly identityService: IdentityService,
    private readonly loggerService: AppLoggerService,
  ) {}

  async runOnce(options: {
    config: AutomationConfig;
    oauthOnly?: boolean;
    sub2apiAccountId?: number;
    runId?: string;
    artifactsDir?: string;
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
    onSmsActivationReady?: (activation: {
      provider: string;
      activationId: string;
      phoneNumber: string;
      isNewActivation: boolean;
      requestedAnotherSms: boolean;
      round: number;
      existingNodeProxy: string | null;
      setNodeProxy(nodeProxy: string): Promise<void>;
    }) => Promise<AutomationNodeProxySelection | null> | AutomationNodeProxySelection | null;
  }): Promise<AutomationRunResult> {
    const {
      config,
      oauthOnly = false,
    } = options;
    const keepBrowserOpenFromConfig = Boolean(config.package.debugKeepBrowserOpen);
    const browserVisibleFromConfig = Boolean(config.package.browserVisible);
    const logger = this.loggerService.createLogger({
      onEntry: options.onLog,
    });
    const identity = await this.identityService.generate();
    const mailProvider = await this.mailProviderService.create(config, logger, {
      sub2apiAccountId: options.sub2apiAccountId,
    });
    const smsActivationBroker = this.smsProviderService.create(config, logger);
    const stopState = { stopped: false, reason: "" };
    const runWatchdogTimeoutMs = resolveRunWatchdogTimeoutMs(config);
    let runWatchdogTriggered = false;

    const ensureNotStopped = async () => {
      if (!stopState.stopped && runWatchdogTriggered) {
        stopState.stopped = true;
        stopState.reason = AUTOMATION_RUN_WATCHDOG_REASON;
      }
      if (stopState.stopped) {
        logger.warn("任务已停止，终止当前流程", {
          reason: stopState.reason || "manual",
        });
        throw createAutomationStopError(stopState, runWatchdogTimeoutMs);
      }
    };
    identity.assertNotStopped = ensureNotStopped;
    identity.smsActivationBroker = smsActivationBroker;
    identity.failFastOnPhoneVerification = oauthOnly
      && config.mail.provider === "sub2api-error-mailpool"
      && config.sms.provider === "none";

    const { runId, artifactsDir } = buildBrowserSessionPaths(config, {
      runId: options.runId,
      artifactsDir: options.artifactsDir,
    });
    identity.runId = runId;
    const startedAt = nowIso();
    const shouldPreacquireSms = Boolean(smsActivationBroker)
      && shouldPreacquireSmsBeforeBrowser(config, oauthOnly);
    if (smsActivationBroker && !shouldPreacquireSms) {
      logger.info("SMS 已启用，手机号优先注册调试模式延迟到表单提交前申请手机号", {
        provider: config.sms.provider,
        ...buildSmsPreflightLogMeta(config),
      });
    }
    if (smsActivationBroker && shouldPreacquireSms) {
      try {
        logger.info("SMS 已启用，启动浏览器前预先申请手机号", {
          provider: config.sms.provider,
          ...buildSmsPreflightLogMeta(config),
        });
        identity.reservedSmsActivation = await smsActivationBroker.getActivation();
        logger.success("SMS 手机号预申请成功", {
          activationId: identity.reservedSmsActivation.activationId,
          phoneNumber: maskPhoneNumber(identity.reservedSmsActivation.phoneNumber),
          isNewActivation: identity.reservedSmsActivation.isNewActivation,
          requestedAnotherSms: identity.reservedSmsActivation.requestedAnotherSms,
          round: identity.reservedSmsActivation.round,
        });
        const activationIdentity = smsActivationBroker.getCurrentActivationIdentity?.();
        if (activationIdentity) {
          await options.onSmsActivationReady?.({
            provider: activationIdentity.provider,
            activationId: activationIdentity.activationId,
            phoneNumber: activationIdentity.phoneNumber,
            isNewActivation: identity.reservedSmsActivation.isNewActivation,
            requestedAnotherSms: identity.reservedSmsActivation.requestedAnotherSms,
            round: identity.reservedSmsActivation.round,
            existingNodeProxy: await smsActivationBroker.getCurrentActivationNodeProxy?.() ?? null,
            setNodeProxy: async (nodeProxy: string) => {
              await smsActivationBroker.setCurrentActivationNodeProxy?.(nodeProxy);
            },
          });
        }
      } catch (error) {
        const message = errorMessage(error);
        const preflightEmail = "";
        const finishedAt = nowIso();
        logger.error("SMS 手机号预申请失败，终止本轮流程", {
          message,
        });
        writeRunRecord(artifactsDir, {
          ...artifactStateForPreflight({
            runId,
            startedAt,
            startUrl: resolveStartUrl(config),
            email: preflightEmail,
            signupScenario: config.signupScenario,
            mode: oauthOnly ? "oauth-only" : "run",
          }),
          status: "failed",
          finishedAt,
          error: message,
          result: mergeErrorInfoIntoResult({}, message),
          logs: logger.entries,
        });
        return {
          runId,
          status: "failed",
          startedAt,
          finishedAt,
          artifactsDir,
          finalUrl: resolveStartUrl(config),
          email: preflightEmail,
          browser: buildPreflightBrowserInfo(config),
          logs: logger.entries,
          result: mergeErrorInfoIntoResult({}, message) ?? undefined,
          error: message,
          tokenSnapshot: null,
          accountSnapshot: null,
          identity,
        };
      }
    }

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
    let keepBrowserOpenForDebug = keepBrowserOpenFromConfig;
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
    let smsBindingAttempted = false;
    let runCompletedSuccessfully = false;
    let finalUrl = resolveStartUrl(config);
    let browserLaunchAttempt = 0;
    let browserLaunchRetryCount = 0;
    let browserRestartReplayCount = 0;
    let onStartNotified = false;
    const maxBrowserLaunchRetries = 1;
    const maxBrowserRestartReplays = oauthOnly ? 0 : 1;
    const runWatchdogTimer = setTimeout(() => {
      runWatchdogTriggered = true;
      stopState.stopped = true;
      stopState.reason = AUTOMATION_RUN_WATCHDOG_REASON;
      logger.error("任务运行超过最大时长，触发自动终止", {
        runId,
        timeoutMs: runWatchdogTimeoutMs,
      });
      const activeRun = this.activeRuns.get(runId);
      if (!activeRun) {
        return;
      }
      this.activeRuns.delete(runId);
      this.closeRunResources(activeRun)
        .catch(() => {})
        .finally(() => {
          if (activeRun.ownsDebugPort) {
            releaseDebugPort(activeRun.browserInfo.debugPort);
          }
        });
    }, runWatchdogTimeoutMs);
    runWatchdogTimer.unref?.();

    try {
      while (true) {
        browserLaunchAttempt += 1;
        logger.info("准备启动浏览器", {
          startUrl: resolveStartUrl(config),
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
        let resultData: Record<string, unknown> | undefined;

        this.activeRuns.set(runId, {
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
          const activeEntry = this.activeRuns.get(runId);
          if (activeEntry) {
            this.clearRunTimers(activeEntry);
            this.activeRuns.delete(runId);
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
                browser: browserInfo,
                startedAt,
                finalUrl: page.url(),
                mode: oauthOnly ? "oauth-only" : "run",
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
          let accountCompletion: Awaited<ReturnType<typeof finalizeAccountRegistration>> | null = null;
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
              logger.info("注册页面阶段结束，准备处理 AboutYou", {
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
          resultData = {
            finalUrl,
            steps: flowResult.stepResults,
            accountCompletion: accountCompletion ? summarizeAccountCompletion(accountCompletion) : null,
            tokenFilePath: "",
            accountFilePath: "",
          };
          artifactState.result = resultData;
          artifactState.logs = logger.entries;
          writeRunRecord(artifactsDir, artifactState);
          logger.success("流程执行完成", {
            finalUrl,
            tokenStored: Boolean(tokenSnapshot),
          });
          smsBindingAttempted = Boolean(identity.smsActivationBroker && !identity.reservedSmsActivation);
          if (smsBindingAttempted) {
            await confirmSmsActivationSuccess({
              identity,
              tokenSnapshot,
              logger,
            });
          }
          runCompletedSuccessfully = true;
          if (identity.mailboxAccount) {
            try {
              await this.mailProviderService.markMailboxUsed(config, identity.mailboxAccount);
            } catch (error) {
              logger.warn("邮箱池成功标记失败", {
                email: identity.mailboxAccount?.email || "",
                message: errorMessage(error),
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
            browser: browserInfo,
            logs: logger.entries,
            result: resultData,
            tokenSnapshot,
            accountSnapshot,
            smsBindingAttempted,
            identity,
          };
        } catch (rawError) {
          let error = rawError instanceof Error ? rawError : new Error(String(rawError || "automation failed"));
          if (stopState.stopped) {
            error = createAutomationStopError(stopState, runWatchdogTimeoutMs);
          }
          if (isOAuthPhoneMaxUsageExceededError(error) || isOAuthPhoneNumberInUseAfterBindingError(error)) {
            const message = error.message;
            artifactState.status = "warning";
            artifactState.finishedAt = nowIso();
            artifactState.error = message;
            artifactState.result = mergeErrorInfoIntoResult(artifactState.result, message);
            artifactState.logs = logger.entries;
            writeRunRecord(artifactsDir, artifactState);
            logger.warn("复用手机号不可继续使用，本轮安全结束", {
              message,
            });

            return {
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
              accountSnapshot: null,
              smsBindingAttempted,
            };
          }
          if (identity.mailboxAccount) {
            try {
              await this.mailProviderService.markMailboxCooldownOnTerminalError(
                config,
                identity.mailboxAccount,
                error,
                logger,
              );
            } catch (cooldownError) {
              logger.warn("邮箱冷却标记失败", {
                email: identity.mailboxAccount?.email || "",
                message: errorMessage(cooldownError),
              });
            }
            try {
              await this.mailProviderService.markMailboxDisabledOnPhoneRequired(
                config,
                identity.mailboxAccount,
                error,
                logger,
              );
            } catch (disableError) {
              logger.warn("邮箱停用标记失败", {
                email: identity.mailboxAccount?.email || "",
                message: errorMessage(disableError),
              });
            }
            try {
              await this.mailProviderService.markMailboxDisabledOnVerificationTimeout(
                config,
                identity.mailboxAccount,
                error,
                logger,
              );
            } catch (disableTimeoutError) {
              logger.warn("邮箱验证码超时停用标记失败", {
                email: identity.mailboxAccount?.email || "",
                message: errorMessage(disableTimeoutError),
              });
            }
          }

          const shouldReplayStartupFlow = isStartupNavigationReplayableError(error)
            && browserRestartReplayCount < maxBrowserRestartReplays
            && !keepBrowserOpenFromConfig;

          if (shouldReplayStartupFlow) {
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
            await saveScreenshot(page, artifactsDir, "99-error");
            logger.error("流程执行失败", {
              message: error.message,
            });

            return {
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
              this.activeRuns.delete(runId);
              await this.closeRunResources({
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
            this.activeRuns.delete(runId);
            await this.closeRunResources({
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
    } finally {
      clearTimeout(runWatchdogTimer);
      if (identity.reservedSmsActivation) {
        const reason = runCompletedSuccessfully
          ? "preacquired_run_completed_without_phone"
          : "preacquired_run_failed_before_phone";
        const discardedUnusedActivation = await identity.smsActivationBroker
          ?.discardCurrentActivationIfUnused(reason)
          .catch(() => false);
        if (!discardedUnusedActivation) {
          await identity.smsActivationBroker?.releaseUnusedAttempt().catch(() => undefined);
        }
        identity.reservedSmsActivation = null;
      }
      if (mailProvider && identity.mailboxAccount) {
        await mailProvider.releaseInbox(identity.mailboxAccount).catch(() => {});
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
      if (entry.ownsDebugPort) {
        releaseDebugPort(entry.browserInfo.debugPort);
      }
    }
    return stopped;
  }

  private async closeRunResources(entry: {
    browserContext: AutomationBrowserContext;
    page: AutomationPage;
    ownsBrowserContext?: boolean;
    ownsPage?: boolean;
    livePreviewTimer?: NodeJS.Timeout | null;
    liveRecordTimer?: NodeJS.Timeout | null;
  }): Promise<void> {
    if (entry.livePreviewTimer) {
      clearInterval(entry.livePreviewTimer);
    }
    if (entry.liveRecordTimer) {
      clearInterval(entry.liveRecordTimer);
    }
    await waitForPageSettled(entry.page, 1000).catch(() => {});
    if (entry.ownsPage !== false && entry.page && typeof entry.page.close === "function") {
      await entry.page.close().catch(() => {});
    }
    if (entry.ownsBrowserContext && entry.browserContext && typeof entry.browserContext.close === "function") {
      await entry.browserContext.close().catch(() => {});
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
    page: AutomationPage;
    context: AutomationIdentity;
    oauthConfig: AutomationConfig["oauth"];
    flowDelayMs: number;
    artifactsDir: string;
    timeoutMs: number;
    logger: RunLogger;
    onPreviewPage?: (page: AutomationPage) => void;
  },
): Promise<{
  aboutYou: Awaited<ReturnType<typeof completeAboutYou>> | null;
  oauth: Awaited<ReturnType<typeof runOAuthFlow>>;
}> {
  const aboutYou = await completeAboutYou({
    page: params.page,
    context: params.context,
    artifactsDir: params.artifactsDir,
    timeoutMs: params.timeoutMs,
    logger: params.logger,
  });

  params.logger.info("AboutYou 阶段结束，准备打开 OAuth 授权链接", {
    url: params.page.url(),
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

function buildSmsPreflightLogMeta(config: AutomationConfig): Record<string, unknown> {
  if (config.sms.provider === "sms-pool") {
    return {
      service: config.sms.smsPoolService,
      country: config.sms.smsPoolCountry,
      pool: config.sms.smsPoolPool || null,
      preferredPhoneNumber: config.sms.smsPoolPreferredPhoneNumber || null,
      maxPrice: config.sms.smsPoolMaxPrice,
    };
  }

  return {
    service: config.sms.heroSmsService,
    country: config.sms.heroSmsCountry,
    operator: config.sms.heroSmsOperator || null,
    minPrice: config.sms.heroSmsMinPrice,
    maxPrice: config.sms.heroSmsMaxPrice,
  };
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
    return completed.has("submit-verification-code")
      || completed.has("submit-phone-code")
      || completed.has("submit-password-step");
  }

  return false;
}

async function confirmSmsActivationSuccess(params: {
  identity: AutomationIdentity;
  tokenSnapshot: TokenSnapshot;
  logger: RunLogger;
}): Promise<void> {
  const { identity, tokenSnapshot, logger } = params;
  const broker = identity.smsActivationBroker;
  if (!broker || !identity.runId || !identity.email || !tokenSnapshot.accountId) {
    return;
  }
  try {
    const confirmed = await broker.confirmAccountSuccess({
      runId: identity.runId,
      email: identity.email,
      accountId: tokenSnapshot.accountId,
      tokenPresent: Boolean(tokenSnapshot.accessToken || tokenSnapshot.refreshToken),
    });
    logger.info("SMS activation 账号成功状态已确认", {
      confirmed,
      accountId: tokenSnapshot.accountId,
    });
  } catch (error) {
    logger.warn("SMS activation 账号成功状态确认失败", {
      accountId: tokenSnapshot.accountId,
      message: errorMessage(error),
    });
  }
}

function buildTokenSnapshot(runId: string, identity: AutomationIdentity, tokens: OAuthTokenPayload): TokenSnapshot {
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

function artifactStateForPreflight(params: {
  runId: string;
  startedAt: string;
  startUrl: string;
  email: string;
  signupScenario: string;
  mode: "run" | "oauth-only";
}): Record<string, unknown> {
  return {
    runId: params.runId,
    startUrl: params.startUrl,
    email: params.email,
    browser: null,
    signupScenario: params.signupScenario,
    mode: params.mode,
    status: "started",
    startedAt: params.startedAt,
  };
}

function buildPreflightBrowserInfo(config: AutomationConfig): BrowserInfo {
  return {
    provider: "cloakbrowser",
    profile: config.browser.profile,
    requestedExecutablePath: config.browser.path,
    actualExecutablePath: config.browser.path,
    browserVersion: "",
    headless: false,
    fingerprintSeedUsed: config.browser.fingerprintSeed,
    lifecycleState: "closed",
  };
}

function resolveRunWatchdogTimeoutMs(config: AutomationConfig): number {
  const navigationTimeoutMs = Number(config.package.navigationTimeoutMs);
  const derivedTimeoutMs = Number.isFinite(navigationTimeoutMs) && navigationTimeoutMs > 0
    ? navigationTimeoutMs * 90
    : 0;
  return Math.max(AUTOMATION_RUN_WATCHDOG_TIMEOUT_MS, derivedTimeoutMs);
}

function createAutomationStopError(
  stopState: { reason: string },
  watchdogTimeoutMs: number,
): Error {
  if (stopState.reason === AUTOMATION_RUN_WATCHDOG_REASON) {
    const timeoutMinutes = Math.round(watchdogTimeoutMs / 60000);
    return new Error(`任务运行超过最大时长: ${timeoutMinutes} 分钟`);
  }
  return new Error("任务已停止");
}

function writeRunRecord(artifactsDir: string, record: Record<string, unknown>): void {
  fs.mkdirSync(artifactsDir, { recursive: true });
  fs.writeFileSync(path.join(artifactsDir, "run.json"), `${JSON.stringify(record, null, 2)}\n`, "utf8");
}

function summarizeAccountCompletion(
  accountCompletion: Awaited<ReturnType<typeof finalizeAccountRegistration>> | null,
): Record<string, unknown> {
  return {
    aboutYou: accountCompletion?.aboutYou ?? null,
    oauth: accountCompletion?.oauth ?? null,
  };
}

function safeCurrentUrl(page: AutomationPage): string {
  try {
    return String(page.url() || "");
  } catch (error) {
    return "";
  }
}

function attachNetworkObservers(page: AutomationPage, state: { observedPages: WeakSet<object> }): void {
  if (!page || typeof page !== "object" || typeof page.on !== "function" || state.observedPages.has(page)) {
    return;
  }
  state.observedPages.add(page);

  page.on("requestfailed", (request: AutomationRequest) => {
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

  page.on("response", (response: AutomationResponse) => {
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

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? String(error.message || "")
    : String(error || "");
}

function shouldPreacquireSmsBeforeBrowser(config: AutomationConfig, oauthOnly: boolean): boolean {
  return oauthOnly
    || config.signupScenario !== "chatgpt-phone-first"
    || !config.package.debugKeepBrowserOpen;
}

function maskPhoneNumber(value: string): string {
  const text = String(value || "").trim();
  if (!text) {
    return "";
  }

  const digits = text.replace(/\D/g, "");
  if (digits.length <= 4) {
    return `${text.slice(0, 1)}***`;
  }

  const prefix = text.startsWith("+") ? "+" : "";
  return `${prefix}${digits.slice(0, 2)}****${digits.slice(-2)}`;
}
