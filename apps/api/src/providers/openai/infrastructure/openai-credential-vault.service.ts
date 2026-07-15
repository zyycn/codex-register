import { Injectable } from "@nestjs/common";

import type { SourceCredentialSnapshot } from "../../../registration/automation/automation.types";
import type { ProviderCredentialVault } from "../../../registration/providers/provider-plugin";
import { DrizzleService } from "../../../platform/persistence/sqlite/drizzle.service";
import { tokens } from "../../../platform/persistence/sqlite/schema";

@Injectable()
export class OpenAiCredentialVaultService implements ProviderCredentialVault {
  constructor(private readonly drizzle: DrizzleService) {}

  async save(snapshot: SourceCredentialSnapshot): Promise<{ sourceAccountId: string }> {
    if (snapshot.source !== "openai" || !["oauth", "session"].includes(snapshot.kind)) {
      throw new Error(`OpenAI 凭据类型无效: ${snapshot.kind}`);
    }

    const payload = snapshot.payload;
    const accountId = String(payload.accountId || snapshot.sourceAccountId || "").trim();
    const createdAt = String(payload.createdAt || "").trim() || new Date().toISOString();
    const values = {
      id: snapshot.runId,
      runId: snapshot.runId,
      email: snapshot.email,
      accessToken: String(payload.accessToken || ""),
      refreshToken: String(payload.refreshToken || ""),
      idToken: String(payload.idToken || ""),
      expiresIn: normalizeNonNegativeInteger(payload.expiresIn),
      accountId,
      createdAt,
    };

    this.drizzle.db
      .insert(tokens)
      .values(values)
      .onConflictDoUpdate({
        target: tokens.id,
        set: values,
      })
      .run();

    return {
      sourceAccountId: accountId || snapshot.sourceAccountId,
    };
  }
}

function normalizeNonNegativeInteger(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed)) : 0;
}
