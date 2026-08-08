import { eq, sql } from "drizzle-orm";

import { DrizzleService } from "../../../platform/persistence/sqlite/drizzle.service";
import {
  smsCodeProductStats,
  smsCodeProductStrategyScopes,
} from "../../../platform/persistence/sqlite/schema";
import {
  buildSmsCodeProductStrategyScopeKey,
  type SmsCodeProductCandidate,
  type SmsCodeProductFailureResult,
  type SmsCodeProductNoOfferResult,
  type SmsCodeProductSelectionReason,
  type SmsCodeProductStrategyScope,
  type SmsCodeProductStrategySnapshot,
  type SmsCodeProductStrategyStore,
} from "./smscode-product-strategy";

export class SqliteSmsCodeProductStrategyStore implements SmsCodeProductStrategyStore {
  constructor(private readonly drizzle: DrizzleService) {}

  async getSnapshot(scope: SmsCodeProductStrategyScope): Promise<SmsCodeProductStrategySnapshot> {
    const scopeKey = buildSmsCodeProductStrategyScopeKey(scope);
    const [scopeRow] = await this.drizzle.db
      .select({
        preferredProductId: smsCodeProductStrategyScopes.preferredProductId,
        lastCheaperProbeAt: smsCodeProductStrategyScopes.lastCheaperProbeAt,
      })
      .from(smsCodeProductStrategyScopes)
      .where(eq(smsCodeProductStrategyScopes.scopeKey, scopeKey))
      .limit(1);
    const productRows = await this.drizzle.db
      .select({
        productId: smsCodeProductStats.productId,
        consecutiveTimeouts: smsCodeProductStats.consecutiveTimeouts,
        cooldownUntil: smsCodeProductStats.cooldownUntil,
        lastSuccessAt: smsCodeProductStats.lastSuccessAt,
      })
      .from(smsCodeProductStats)
      .where(eq(smsCodeProductStats.scopeKey, scopeKey));

    return {
      preferredProductId: normalizePositiveInteger(scopeRow?.preferredProductId) ?? null,
      lastCheaperProbeAt: parseOptionalDate(scopeRow?.lastCheaperProbeAt),
      products: productRows.map(row => ({
        productId: row.productId,
        consecutiveFailures: Math.max(0, Math.floor(Number(row.consecutiveTimeouts || 0))),
        cooldownUntil: parseOptionalDate(row.cooldownUntil),
        lastSuccessAt: parseOptionalDate(row.lastSuccessAt),
      })),
    };
  }

  async recordSelection(
    scope: SmsCodeProductStrategyScope,
    product: SmsCodeProductCandidate,
    reason: SmsCodeProductSelectionReason,
    selectedAt: Date,
  ): Promise<void> {
    const selectedAtIso = selectedAt.toISOString();
    await this.ensureScope(scope, selectedAtIso);
    if (reason === "cheaper_probe") {
      await this.drizzle.db
        .update(smsCodeProductStrategyScopes)
        .set({
          lastCheaperProbeAt: selectedAtIso,
          updatedAt: selectedAtIso,
        })
        .where(eq(
          smsCodeProductStrategyScopes.scopeKey,
          buildSmsCodeProductStrategyScopeKey(scope),
        ))
        .run();
    }
    await this.upsertProduct(scope, product, selectedAtIso, {
      lastSelectedAt: selectedAtIso,
    });
  }

  async recordOtpSuccess(
    scope: SmsCodeProductStrategyScope,
    product: SmsCodeProductCandidate,
    receivedAt: Date,
  ): Promise<void> {
    const receivedAtIso = receivedAt.toISOString();
    const scopeKey = buildSmsCodeProductStrategyScopeKey(scope);
    await this.ensureScope(scope, receivedAtIso);
    const [currentScope] = await this.drizzle.db
      .select({
        preferredProductId: smsCodeProductStrategyScopes.preferredProductId,
        lastCheaperProbeAt: smsCodeProductStrategyScopes.lastCheaperProbeAt,
      })
      .from(smsCodeProductStrategyScopes)
      .where(eq(smsCodeProductStrategyScopes.scopeKey, scopeKey))
      .limit(1);
    const preferredChanged = Number(currentScope?.preferredProductId || 0) !== product.productId;
    await this.drizzle.db
      .update(smsCodeProductStrategyScopes)
      .set({
        preferredProductId: product.productId,
        lastCheaperProbeAt: preferredChanged
          ? receivedAtIso
          : currentScope?.lastCheaperProbeAt ?? receivedAtIso,
        updatedAt: receivedAtIso,
      })
      .where(eq(smsCodeProductStrategyScopes.scopeKey, scopeKey))
      .run();

    await this.drizzle.db
      .insert(smsCodeProductStats)
      .values(buildProductInsert(scopeKey, product, receivedAtIso, {
        successCount: 1,
        lastSuccessAt: receivedAtIso,
      }))
      .onConflictDoUpdate({
        target: [smsCodeProductStats.scopeKey, smsCodeProductStats.productId],
        set: {
          catalogProductId: product.catalogProductId,
          priceUsd: product.priceUsd,
          available: product.available,
          operatorId: product.operatorId,
          successCount: sql`${smsCodeProductStats.successCount} + 1`,
          consecutiveTimeouts: 0,
          cooldownUntil: null,
          lastSuccessAt: receivedAtIso,
          updatedAt: receivedAtIso,
        },
      })
      .run();
  }

  async recordOtpTimeout(
    scope: SmsCodeProductStrategyScope,
    product: SmsCodeProductCandidate,
    timedOutAt: Date,
    failureThreshold: number,
    backoffMs: number,
  ): Promise<SmsCodeProductFailureResult> {
    const timedOutAtIso = timedOutAt.toISOString();
    const scopeKey = buildSmsCodeProductStrategyScopeKey(scope);
    await this.ensureScope(scope, timedOutAtIso);
    const [currentProduct] = await this.drizzle.db
      .select({ consecutiveTimeouts: smsCodeProductStats.consecutiveTimeouts })
      .from(smsCodeProductStats)
      .where(sql`${smsCodeProductStats.scopeKey} = ${scopeKey}
        and ${smsCodeProductStats.productId} = ${product.productId}`)
      .limit(1);
    const consecutiveFailures = Math.max(
      1,
      Math.floor(Number(currentProduct?.consecutiveTimeouts || 0)) + 1,
    );
    const normalizedThreshold = Math.max(1, Math.floor(Number(failureThreshold) || 1));
    const normalizedBackoffMs = Math.max(1, Math.floor(Number(backoffMs) || 1));
    const cooldownUntil = consecutiveFailures >= normalizedThreshold
      ? new Date(timedOutAt.getTime() + normalizedBackoffMs)
      : null;

    await this.drizzle.db
      .insert(smsCodeProductStats)
      .values(buildProductInsert(scopeKey, product, timedOutAtIso, {
        timeoutCount: 1,
        consecutiveTimeouts: consecutiveFailures,
        cooldownUntil: cooldownUntil?.toISOString() ?? null,
        lastTimeoutAt: timedOutAtIso,
      }))
      .onConflictDoUpdate({
        target: [smsCodeProductStats.scopeKey, smsCodeProductStats.productId],
        set: {
          catalogProductId: product.catalogProductId,
          priceUsd: product.priceUsd,
          available: product.available,
          operatorId: product.operatorId,
          timeoutCount: sql`${smsCodeProductStats.timeoutCount} + 1`,
          consecutiveTimeouts: consecutiveFailures,
          cooldownUntil: cooldownUntil?.toISOString() ?? null,
          lastTimeoutAt: timedOutAtIso,
          updatedAt: timedOutAtIso,
        },
      })
      .run();

    return {
      consecutiveFailures,
      cooldownUntil,
    };
  }

  async recordNoOffer(
    scope: SmsCodeProductStrategyScope,
    product: SmsCodeProductCandidate,
    observedAt: Date,
    backoffMs: number,
  ): Promise<SmsCodeProductNoOfferResult> {
    const observedAtIso = observedAt.toISOString();
    const normalizedBackoffMs = Math.max(1, Math.floor(Number(backoffMs) || 1));
    const cooldownUntil = new Date(observedAt.getTime() + normalizedBackoffMs);
    await this.ensureScope(scope, observedAtIso);
    await this.upsertProduct(scope, {
      ...product,
      available: 0,
    }, observedAtIso, {
      cooldownUntil: cooldownUntil.toISOString(),
    });
    return { cooldownUntil };
  }

  private async ensureScope(scope: SmsCodeProductStrategyScope, updatedAt: string): Promise<void> {
    const scopeKey = buildSmsCodeProductStrategyScopeKey(scope);
    await this.drizzle.db
      .insert(smsCodeProductStrategyScopes)
      .values({
        scopeKey,
        countryId: scope.countryId,
        platformId: scope.platformId,
        catalogProductId: scope.catalogProductId,
        operatorId: scope.operatorId,
        preferredProductId: null,
        lastCheaperProbeAt: null,
        createdAt: updatedAt,
        updatedAt,
      })
      .onConflictDoUpdate({
        target: smsCodeProductStrategyScopes.scopeKey,
        set: {
          countryId: scope.countryId,
          platformId: scope.platformId,
          catalogProductId: scope.catalogProductId,
          operatorId: scope.operatorId,
          updatedAt,
        },
      })
      .run();
  }

  private async upsertProduct(
    scope: SmsCodeProductStrategyScope,
    product: SmsCodeProductCandidate,
    updatedAt: string,
    fields: Partial<typeof smsCodeProductStats.$inferInsert>,
  ): Promise<void> {
    const scopeKey = buildSmsCodeProductStrategyScopeKey(scope);
    await this.drizzle.db
      .insert(smsCodeProductStats)
      .values(buildProductInsert(scopeKey, product, updatedAt, fields))
      .onConflictDoUpdate({
        target: [smsCodeProductStats.scopeKey, smsCodeProductStats.productId],
        set: {
          catalogProductId: product.catalogProductId,
          priceUsd: product.priceUsd,
          available: product.available,
          operatorId: product.operatorId,
          ...fields,
          updatedAt,
        },
      })
      .run();
  }
}

function buildProductInsert(
  scopeKey: string,
  product: SmsCodeProductCandidate,
  updatedAt: string,
  fields: Partial<typeof smsCodeProductStats.$inferInsert>,
): typeof smsCodeProductStats.$inferInsert {
  return {
    id: `${scopeKey}:${product.productId}`,
    scopeKey,
    productId: product.productId,
    catalogProductId: product.catalogProductId,
    priceUsd: product.priceUsd,
    available: product.available,
    operatorId: product.operatorId,
    successCount: 0,
    timeoutCount: 0,
    consecutiveTimeouts: 0,
    cooldownUntil: null,
    lastSelectedAt: null,
    lastSuccessAt: null,
    lastTimeoutAt: null,
    createdAt: updatedAt,
    updatedAt,
    ...fields,
  };
}

function normalizePositiveInteger(value: unknown): number | undefined {
  const parsed = Math.round(Number(value));
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function parseOptionalDate(value: unknown): Date | null {
  const timestamp = Date.parse(String(value ?? ""));
  return Number.isFinite(timestamp) ? new Date(timestamp) : null;
}
