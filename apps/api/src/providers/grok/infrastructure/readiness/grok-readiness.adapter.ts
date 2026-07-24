import { Injectable } from "@nestjs/common";
import { existsSync } from "fs";

import {
  applyRuntimeOverrides,
  loadConfigFromEnv,
} from "../../../../platform/config/automation-config";
import { CprImportService } from "../../../../integrations/cpr/cpr-import.service";
import { Sub2ApiService } from "../../../../integrations/sub2api/sub2api.service";
import {
  defaultRuntimeNodeProxyConfig,
  normalizeRuntimeNodeProxyConfig,
  providerScopedSettingKey,
  RUNTIME_NODE_PROXY_SETTINGS_KEY,
  RuntimeSettingsService,
} from "../../../../registration/configuration/runtime-settings.service";
import type {
  GrokReadinessCheck,
  GrokReadinessFlow,
  GrokReadinessPort,
  GrokReadinessSnapshot,
} from "../../application/ports/grok-readiness.port";
import { GrokAccountRepository } from "../persistence/grok-account.repository";

@Injectable()
export class GrokReadinessAdapter implements GrokReadinessPort {
  constructor(
    private readonly settings: RuntimeSettingsService,
    private readonly accounts: GrokAccountRepository,
    private readonly sub2api: Sub2ApiService,
    private readonly cpr: CprImportService,
  ) {}

  async inspect(flow: GrokReadinessFlow): Promise<GrokReadinessSnapshot> {
    const runtime = await this.settings.ensureProviderRuntimeOverrides("grok");
    const config = applyRuntimeOverrides(loadConfigFromEnv(), runtime);
    const proxy = normalizeRuntimeNodeProxyConfig(
      await this.settings.getJson(
        providerScopedSettingKey(RUNTIME_NODE_PROXY_SETTINGS_KEY, "grok"),
        defaultRuntimeNodeProxyConfig(),
      ),
    );
    const accountPage = await this.accounts.list({
      page: 1,
      pageSize: 1,
      availability: "available",
    });
    const sub2api = this.sub2api.resolveConfig(runtime as Record<string, unknown>);
    const cpr = this.cpr.resolveConfig(runtime as Record<string, unknown>);
    const sub2apiReady = Boolean(sub2api.enabled && sub2api.apiUrl && sub2api.apiKey);
    const cprReady = Boolean(cpr.enabled && cpr.apiUrl && cpr.adminKey);
    const fingerprintReady = await isFingerprintBrowserReady(config.browser.path);
    const proxyReady = proxy.enabled
      && proxy.nodes.some((node) => node.enabled && node.name.trim());
    const mailReady = flow === "oauth-only" || config.mail.provider !== "none";
    const checks: GrokReadinessCheck[] = [
      {
        id: "accounts",
        label: "Grok 账号池",
        ready: flow === "full" || accountPage.total > 0,
        blocking: flow === "oauth-only",
        detail: flow === "full"
          ? "完整注册将创建新账号"
          : `可领取账号 ${accountPage.total} 个`,
      },
      {
        id: "browser",
        label: "指纹浏览器",
        ready: fingerprintReady,
        blocking: true,
        detail: fingerprintReady
          ? "CloakBrowser Chromium 已就绪"
          : "需要可用的 CloakBrowser Chromium",
      },
      {
        id: "mail",
        label: "邮箱资源",
        ready: mailReady,
        blocking: flow === "full",
        detail: flow === "oauth-only"
          ? "仅 OAuth 不申请新邮箱"
          : `当前邮箱 provider: ${config.mail.provider}`,
      },
      {
        id: "proxy",
        label: "节点代理",
        ready: true,
        blocking: false,
        detail: proxyReady ? "已启用并选择可用节点" : "未启用节点，任务将直接连接",
      },
      {
        id: "sub2api",
        label: "Sub2API",
        ready: sub2apiReady,
        blocking: false,
        detail: sub2apiReady
          ? "可直接交付"
          : sub2api.apiUrl && sub2api.apiKey
            ? "连接已停用"
            : "可先入库，稍后再配置交付",
      },
      {
        id: "cpr",
        label: "CPR",
        ready: cprReady,
        blocking: false,
        detail: cprReady
          ? "可导入 xAI OAuth"
          : cpr.apiUrl && cpr.adminKey
            ? "连接已停用"
            : "未配置 CPR 连接",
      },
    ];
    const blockers = checks
      .filter((check) => check.blocking && !check.ready)
      .map((check) => check.detail);
    return {
      flow,
      ready: blockers.length === 0,
      checks,
      blockers,
    };
  }
}

async function isFingerprintBrowserReady(configuredPath: string): Promise<boolean> {
  const browserPath = String(configuredPath || "").trim();
  if (browserPath) {
    return existsSync(browserPath);
  }
  try {
    const importer = new Function("modulePath", "return import(modulePath)") as (
      modulePath: string,
    ) => Promise<{
      binaryInfo(): {
        installed: boolean;
        binaryPath: string;
      };
    }>;
    const cloakbrowser = await importer("cloakbrowser");
    const binary = cloakbrowser.binaryInfo();
    return Boolean(binary.installed && binary.binaryPath && existsSync(binary.binaryPath));
  } catch (error) {
    return false;
  }
}
