import { Injectable } from "@nestjs/common";

import { MailProviderService } from "../mail-provider.service";
import { SmsProviderService } from "../sms-provider.service";
import { IdentityService } from "../identity.service";
import { releaseDebugPort } from "../browser.utils";
import type { AutomationRunResult } from "../automation.types";
import { hasRunStage } from "../sources/types";
import type { AutomationSourceMode } from "../sources/types";
import type { MailProvider } from "../automation.types";
import type { SmsActivationBroker } from "../sms/provider";
import { AppLoggerService } from "../../../platform/logging/logger.service";
import { nowIso } from "../../../platform/time/datetime";
import { ActiveRunRegistry } from "./active-run-registry";
import {
  AUTOMATION_RUN_WATCHDOG_REASON,
  createAutomationStopError,
  resolveRunWatchdogTimeoutMs,
} from "./run-helpers";
import {
  buildUnsupportedStageResult,
  runBrowserSessionStage,
} from "./browser-session.stage";
import {
  createMailboxStage,
  preacquireSmsStage,
  releasePreparedResourcesStage,
  useReservedSmsActivationStage,
} from "./resource-stages";
import type { AutomationRunOptions } from "./run.types";
import { buildBrowserSessionPaths } from "../browser.utils";
import { ProviderRegistryService } from "../../providers/provider-registry.service";
import {
  acquireSourceAccountStage,
  releaseSourceAccountStage,
} from "./source-account.stage";

@Injectable()
export class AutomationRunPipeline {
  private readonly activeRuns = new ActiveRunRegistry(releaseRunDebugPort);

  constructor(
    private readonly mailProviderService: MailProviderService,
    private readonly smsProviderService: SmsProviderService,
    private readonly identityService: IdentityService,
    private readonly loggerService: AppLoggerService,
    private readonly providers: ProviderRegistryService,
  ) {}

  async runOnce(options: AutomationRunOptions): Promise<AutomationRunResult> {
    const { config, oauthOnly = false } = options;
    const sourceDriver = this.providers.resolveDriver(config);
    const sourceMode: AutomationSourceMode = oauthOnly ? "oauth-only" : "run";
    const sourcePlan = sourceDriver.buildRunPlan(config, sourceMode);
    const logger = this.loggerService.createLogger({
      onEntry: options.onLog,
    });
    const identity = await this.identityService.generate();
    const smsActivationReservationId = String(options.smsActivationReservationId || "").trim();
    const consumedSmsReservation = smsActivationReservationId
      ? this.smsProviderService.consumeActivationReservation(smsActivationReservationId, config, logger)
      : null;
    const mailProvider: MailProvider | null = hasRunStage(sourcePlan, "mailbox")
      ? await this.mailProviderService.create(config, logger, {
        sub2apiAccountId: options.sub2apiAccountId,
      })
      : null;
    const smsActivationBroker: SmsActivationBroker | null = consumedSmsReservation?.broker ?? (!smsActivationReservationId && hasRunStage(sourcePlan, "sms-preflight")
      ? this.smsProviderService.create(config, logger)
      : null);
    const stopState = { stopped: false, reason: "" };
    const runWatchdogTimeoutMs = resolveRunWatchdogTimeoutMs(config);
    let runWatchdogTriggered = false;
    let runCompletedSuccessfully = false;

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
    if (consumedSmsReservation) {
      identity.reservedSmsActivation = consumedSmsReservation.lease;
    }
    sourceDriver.configureIdentity?.({
      config,
      mode: sourceMode,
      identity,
    });

    const { runId, artifactsDir } = buildBrowserSessionPaths(config, {
      runId: options.runId,
      artifactsDir: options.artifactsDir,
    });
    identity.runId = runId;
    const startedAt = nowIso();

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
      this.activeRuns.closeRunResources(activeRun)
        .catch(() => {})
        .finally(() => {
          if (activeRun.ownsDebugPort) {
            releaseRunDebugPort(activeRun.browserInfo.debugPort);
          }
        });
    }, runWatchdogTimeoutMs);
    runWatchdogTimer.unref?.();

    try {
      if (smsActivationReservationId && !consumedSmsReservation) {
        throw new Error(`短信预留号码不存在或已被消费: reservationId=${smsActivationReservationId}`);
      }
      if (consumedSmsReservation && !hasRunStage(sourcePlan, "sms-preflight")) {
        throw new Error("当前任务类型不支持短信预留号码");
      }
      if (consumedSmsReservation && smsActivationBroker) {
        await useReservedSmsActivationStage({
          identity,
          smsActivationBroker,
          logger,
          options,
        });
      } else {
        const preflightFailure = await preacquireSmsStage({
          plan: sourcePlan,
          config,
          sourceDriver,
          sourceMode,
          identity,
          smsActivationBroker,
          logger,
          options,
          runId,
          artifactsDir,
          startedAt,
        });
        if (preflightFailure) {
          return preflightFailure;
        }
      }

      await createMailboxStage({
        plan: sourcePlan,
        config,
        identity,
        mailProvider,
        logger,
      });
      await acquireSourceAccountStage({
        plan: sourcePlan,
        sourceDriver,
        providers: this.providers,
        identity,
        runId,
        requestedAccountId: options.sourceAccountId,
        logger,
      });
      logger.info("账号密码已生成", {
        runId,
        email: identity.email,
        passwordPresent: Boolean(identity.password),
        name: identity.name,
        birthdate: identity.birthdate,
      });

      const browserStageResult = hasRunStage(sourcePlan, "browser-session")
        ? await runBrowserSessionStage({
          plan: sourcePlan,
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
          activeRuns: this.activeRuns,
          mailProviderService: this.mailProviderService,
        })
        : buildUnsupportedStageResult({
          config,
          sourceDriver,
          sourceMode,
          runId,
          artifactsDir,
          startedAt,
          logger,
          identity,
        });

      runCompletedSuccessfully = browserStageResult.runCompletedSuccessfully;
      return browserStageResult.result;
    } finally {
      clearTimeout(runWatchdogTimer);
      await releasePreparedResourcesStage({
        plan: sourcePlan,
        identity,
        mailProvider,
        runCompletedSuccessfully,
      });
      await releaseSourceAccountStage({
        plan: sourcePlan,
        providers: this.providers,
        identity,
        runId,
        runCompletedSuccessfully,
      });
    }
  }

  async stopAllActiveRuns(reason = "manual"): Promise<number> {
    return this.activeRuns.stopAll(reason);
  }

  getActiveRunIds(): string[] {
    return this.activeRuns.getActiveRunIds();
  }
}

function releaseRunDebugPort(debugPort: number | undefined): void {
  releaseDebugPort(debugPort);
}
