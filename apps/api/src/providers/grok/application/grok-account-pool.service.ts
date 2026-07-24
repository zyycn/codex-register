import { Injectable } from "@nestjs/common";
import { createHash } from "crypto";

import type {
  GrokAccountImportInput,
  GrokApiAccessResult,
  GrokAccountListPage,
  GrokClaimedAccount,
  GrokImportResult,
  GrokOAuthCredentialSnapshot,
} from "../domain/grok-account.types";
import { GrokAccountRepository } from "../infrastructure/persistence/grok-account.repository";
import { parseGrokAccountsCli } from "./accounts-cli.parser";
import { GrokApiAccessProbeService } from "../infrastructure/access/grok-api-access-probe.service";

@Injectable()
export class GrokAccountPoolService {
  constructor(
    private readonly repository: GrokAccountRepository,
    private readonly apiAccessProbe: GrokApiAccessProbeService = new GrokApiAccessProbeService(),
  ) {}

  list(options: {
    page?: number;
    pageSize?: number;
    search?: string;
    availability?: string;
  } = {}): Promise<GrokAccountListPage> {
    return this.repository.list(options);
  }

  async importAccounts(
    inputs: GrokAccountImportInput[],
    source = "manual-import",
  ): Promise<GrokImportResult> {
    const result = await this.repository.importAccounts(inputs, source);
    await this.repository.recordImport({
      origin: source,
      contentSha256: sha256(JSON.stringify(inputs)),
      result,
    });
    return result;
  }

  async importAccountsCliText(
    raw: string,
    source = "accounts_cli.txt",
  ): Promise<GrokImportResult> {
    const parsed = parseGrokAccountsCli(raw);
    const result = await this.repository.importAccounts(parsed.items, source);
    const combined = {
      ...result,
      skipped: result.skipped + parsed.skipped,
      total: result.total + parsed.skipped,
    };
    await this.repository.recordImport({
      origin: source,
      contentSha256: sha256(raw),
      result: combined,
    });
    return combined;
  }

  claimNextAccount(runId: string, accountId?: string): Promise<GrokClaimedAccount | null> {
    return this.repository.claimNextAccount(runId, accountId);
  }

  releaseClaim(accountId: string, runId: string): Promise<boolean> {
    return this.repository.releaseClaim(accountId, runId);
  }

  disableClaim(accountId: string, runId: string): Promise<boolean> {
    return this.repository.disableClaim(accountId, runId);
  }

  updateAvailability(accountId: string, availability: string): Promise<boolean> {
    return this.repository.updateAvailability(accountId, availability);
  }

  delete(accountId: string): Promise<boolean> {
    return this.repository.delete(accountId);
  }

  saveOAuthCredential(snapshot: GrokOAuthCredentialSnapshot): Promise<string> {
    return this.repository.saveOAuthCredential(snapshot);
  }

  updateApiAccessStatus(accountId: string, result: GrokApiAccessResult): Promise<boolean> {
    return this.repository.updateApiAccessStatus(accountId, result);
  }

  async testApiAccess(accountIdInput: string): Promise<GrokApiAccessTestResult> {
    const accountId = String(accountIdInput || "").trim();
    const credential = await this.repository.findOAuthCredentialByAccountId(accountId);
    if (!credential) {
      const result: GrokApiAccessResult = {
        status: "test-failed",
        message: "账号没有可用的 OAuth 凭据",
      };
      await this.repository.updateApiAccessStatus(accountId, result);
      return { accountId, ...result };
    }
    const result = await this.apiAccessProbe.probe({
      accessToken: credential.accessToken,
      baseUrl: credential.baseUrl,
    });
    await this.repository.updateApiAccessStatus(accountId, result);
    return { accountId, ...result };
  }

  async testApiAccessBatch(accountIds: string[]): Promise<GrokApiAccessTestResult[]> {
    const uniqueIds = [...new Set(accountIds.map((value) => String(value || "").trim()).filter(Boolean))];
    const results: GrokApiAccessTestResult[] = [];
    for (const accountId of uniqueIds) {
      results.push(await this.testApiAccess(accountId));
    }
    return results;
  }

  findOAuthCredentialByRunId(runId: string) {
    return this.repository.findOAuthCredentialByRunId(runId);
  }

  findOAuthCredentialByAccountId(accountId: string) {
    return this.repository.findOAuthCredentialByAccountId(accountId);
  }
}

export type GrokApiAccessTestResult = GrokApiAccessResult & {
  accountId: string;
};

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
