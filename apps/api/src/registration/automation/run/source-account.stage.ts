import type { AutomationIdentity, AutomationSource, RunLogger } from "../automation.types";
import type { AutomationSourceDriver, AutomationSourceRunPlan } from "../sources/types";
import { hasRunStage } from "../sources/types";
import type { ProviderRegistryService } from "../../providers/provider-registry.service";

export async function acquireSourceAccountStage(params: {
  plan: AutomationSourceRunPlan;
  sourceDriver: AutomationSourceDriver;
  providers: ProviderRegistryService;
  identity: AutomationIdentity;
  runId: string;
  requestedAccountId?: string;
  logger: RunLogger;
}): Promise<void> {
  if (!hasRunStage(params.plan, "source-account")) {
    return;
  }
  const account = await params.providers.claimAccount({
    providerId: params.sourceDriver.providerId,
    runId: params.runId,
    accountId: params.requestedAccountId,
  });
  if (!account) {
    throw new Error(
      params.requestedAccountId
        ? `指定 ${params.sourceDriver.providerId} 账号不可用`
        : `${params.sourceDriver.providerId} 账号池已耗尽`,
    );
  }
  params.identity.sourceAccount = {
    id: account.id,
    source: account.providerId as AutomationSource,
    secrets: account.secrets,
  };
  params.identity.email = account.email;
  params.identity.password = account.password;
  params.logger.info("Provider 账号已领取", {
    providerId: account.providerId,
    accountId: account.id,
    email: account.email,
    sessionCredentialPresent: Object.values(account.secrets).some(Boolean),
  });
}

export async function releaseSourceAccountStage(params: {
  plan: AutomationSourceRunPlan;
  providers: ProviderRegistryService;
  identity: AutomationIdentity;
  runId: string;
  runCompletedSuccessfully: boolean;
}): Promise<void> {
  if (
    !hasRunStage(params.plan, "source-account")
    || params.runCompletedSuccessfully
    || !params.identity.sourceAccount
  ) {
    return;
  }
  if (params.identity.sourceAccount.disableOnFailure) {
    const disabled = await params.providers.disableAccount({
      providerId: params.identity.sourceAccount.source,
      accountId: params.identity.sourceAccount.id,
      runId: params.runId,
    }).catch(() => false);
    if (disabled) {
      return;
    }
  }
  await params.providers.releaseAccount({
    providerId: params.identity.sourceAccount.source,
    accountId: params.identity.sourceAccount.id,
    runId: params.runId,
  }).catch(() => false);
}
