import crypto from "crypto";
import { execFile } from "child_process";
import fs from "fs";
import http from "http";
import net from "net";
import path from "path";
import { promisify } from "util";

import { createRuntimeTimestamp, nowIso } from "../common/datetime";
import type {
  AutomationBrowser,
  AutomationBrowserContext,
  AutomationConfig,
  AutomationPage,
  AutomationPageScope,
  BrowserInfo,
  BrowserLaunchResult,
  RunLogger,
} from "./automation.types";

const reservedDebugPorts = new Set<number>();
const MAX_NETWORK_IDLE_SETTLE_MS = 1200;
const FLOW_DELAY_PROPERTY = "__flowDelayMs";
const ACTION_CHALLENGE_TIMEOUT_MS = 15000;
const execFileAsync = promisify(execFile);

type BrowserLaunchSessionOptions = {
  runId?: string;
  artifactsDir?: string;
  userDataDir?: string;
  launchAttempt?: number;
};

type FlowDelayCarrier = {
  __flowDelayMs?: unknown;
  flowDelayMs?: unknown;
};

type CloakBrowserModule = {
  binaryInfo(): { binaryPath?: string } | null;
  launchPersistentContext(options: Record<string, unknown>): Promise<AutomationBrowserContext>;
};

export function setPageFlowDelay(source: (FlowDelayCarrier & object) | null | undefined, flowDelayMs: number): void {
  const carrier = readFlowDelayCarrier(source);
  if (!carrier) {
    return;
  }
  carrier.__flowDelayMs = flowDelayMs;
}

export function resolveFlowDelayMs(source: (FlowDelayCarrier & object) | object | null | undefined, fallback = 120): number {
  const carrier = readFlowDelayCarrier(source);
  const raw = Number(carrier?.__flowDelayMs ?? carrier?.flowDelayMs ?? fallback);
  if (!Number.isFinite(raw) || raw <= 0) {
    return fallback;
  }
  return Math.max(40, Math.round(raw));
}

function readFlowDelayCarrier(value: unknown): FlowDelayCarrier | null {
  return value && typeof value === "object"
    ? value as FlowDelayCarrier
    : null;
}

export async function launchBrowser(
  config: AutomationConfig & { fingerprintSeedUsed?: string | number },
  sessionOptions: BrowserLaunchSessionOptions = {},
): Promise<BrowserLaunchResult> {
  const { runId, artifactsDir, userDataDir } = buildBrowserSessionPaths(config, sessionOptions);

  fs.mkdirSync(artifactsDir, { recursive: true });

  const debugPort = await resolveDebugPort(config);
  const launchArgs = buildLaunchArgs(config, debugPort);

  fs.mkdirSync(userDataDir, { recursive: true });

  try {
    const browserContext = await launchCloakBrowserContext({
      config,
      userDataDir,
      launchArgs,
    });

    const page = browserContext.pages()[0] || await browserContext.newPage();
    await configureContext(browserContext, config);
    browserContext.setDefaultTimeout(config.package.navigationTimeoutMs);
    browserContext.setDefaultNavigationTimeout(config.package.navigationTimeoutMs);
    page.setDefaultTimeout(config.package.navigationTimeoutMs);
    page.setDefaultNavigationTimeout(config.package.navigationTimeoutMs);
    await applyInitialBrowserWindowBounds(page, config.package.browserVisible).catch(() => {});

    const browserHandle = typeof browserContext.browser === "function"
      ? browserContext.browser()
      : null;
    const browserInfo = await resolveBrowserInfo({
      browserHandle,
      browserProfile: config.browser.profile,
      browserPath: config.browser.path,
      provider: "cloakbrowser",
      fingerprintSeedUsed: config.fingerprintSeedUsed ?? "",
      debugPort,
    });

    return {
      browser: browserHandle,
      browserContext,
      page,
      artifactsDir,
      runId,
      userDataDir,
      browserInfo,
      ownsBrowserContext: true,
      ownsPage: true,
      ownsDebugPort: true,
    };
  } catch (error) {
    releaseDebugPort(debugPort);
    throw error;
  }
}

async function attachToRunningBrowser(params: {
  config: AutomationConfig & { fingerprintSeedUsed?: string | number };
  runId: string;
  artifactsDir: string;
  userDataDir: string;
  debugPort: number;
}): Promise<BrowserLaunchResult> {
  const { chromium } = await import("playwright-core");
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${params.debugPort}`);
  const existingContext = browser.contexts()[0] ?? null;
  const browserContext = existingContext || await browser.newContext({
    locale: params.config.browser.locale,
  });
  const page = await browserContext.newPage();

  browserContext.setDefaultTimeout(params.config.package.navigationTimeoutMs);
  browserContext.setDefaultNavigationTimeout(params.config.package.navigationTimeoutMs);
  page.setDefaultTimeout(params.config.package.navigationTimeoutMs);
  page.setDefaultNavigationTimeout(params.config.package.navigationTimeoutMs);

  const browserInfo = await resolveBrowserInfo({
    browserHandle: browser,
    browserProfile: params.config.browser.profile,
    browserPath: params.config.browser.path,
    provider: "attached",
    fingerprintSeedUsed: params.config.fingerprintSeedUsed ?? "",
    debugPort: params.debugPort,
  });

  return {
    browser,
    browserContext,
    page,
    artifactsDir: params.artifactsDir,
    runId: params.runId,
    userDataDir: params.userDataDir,
    browserInfo,
    ownsBrowserContext: !existingContext,
    ownsPage: true,
    ownsDebugPort: false,
  };
}

export function buildBrowserSessionPaths(
  config: AutomationConfig,
  options: BrowserLaunchSessionOptions = {},
): { runId: string; artifactsDir: string; userDataDir: string } {
  const runId = String(options.runId || createRunId());
  const launchAttempt = Number(options.launchAttempt || 1);
  const artifactsDir = options.artifactsDir || path.join(config.package.artifactsDir, runId);
  const userDataDir = options.userDataDir
    || path.join(
      config.package.userDataDirBase,
      launchAttempt > 1 ? `${runId}-launch-${launchAttempt}` : runId,
    );
  return {
    runId,
    artifactsDir,
    userDataDir,
  };
}

async function launchCloakBrowserContext({
  config,
  userDataDir,
  launchArgs,
}: {
  config: AutomationConfig;
  userDataDir: string;
  launchArgs: string[];
}): Promise<AutomationBrowserContext> {
  const configuredBrowserPath = resolveConfiguredBrowserPath(config.browser.path);
  const initialWindowWidth = resolveInitialWindowDimension(process.env.XVFB_WIDTH, 1600);
  const initialWindowHeight = resolveInitialWindowDimension(process.env.XVFB_HEIGHT, 900);
  const previousBinaryPath = process.env.CLOAKBROWSER_BINARY_PATH;
  try {
    if (configuredBrowserPath) {
      process.env.CLOAKBROWSER_BINARY_PATH = configuredBrowserPath;
    }
    const cloakbrowser = await importCloakBrowser();
    return await cloakbrowser.launchPersistentContext({
      userDataDir,
      headless: false,
      args: launchArgs,
      locale: config.browser.locale,
      viewport: {
        width: initialWindowWidth,
        height: initialWindowHeight,
      },
      contextOptions: {
        deviceScaleFactor: 1,
        screen: {
          width: initialWindowWidth,
          height: initialWindowHeight,
        },
      },
      humanize: Boolean(config.package.cloakbrowser.humanize),
      humanPreset: config.package.cloakbrowser.humanPreset,
      stealthArgs: config.package.cloakbrowser.stealthArgs !== false,
      launchOptions: {
        slowMo: config.package.slowMo,
        env: buildInvisibleBrowserEnv(process.env, configuredBrowserPath, {
          browserVisible: config.package.browserVisible,
        }),
        handleSIGINT: !config.package.debugKeepBrowserOpen,
        handleSIGTERM: !config.package.debugKeepBrowserOpen,
        handleSIGHUP: !config.package.debugKeepBrowserOpen,
      },
    });
  } catch (error) {
    throw normalizeCloakLaunchError(error);
  } finally {
    if (configuredBrowserPath) {
      if (previousBinaryPath === undefined) {
        delete process.env.CLOAKBROWSER_BINARY_PATH;
      } else {
        process.env.CLOAKBROWSER_BINARY_PATH = previousBinaryPath;
      }
    }
  }
}

function resolveConfiguredBrowserPath(browserPath: string): string | undefined {
  const executablePath = String(browserPath || "").trim();
  if (!executablePath) {
    return undefined;
  }
  ensureExecutableOnLinux(executablePath);
  return executablePath;
}

function ensureExecutableOnLinux(filePath: string): void {
  if (process.platform !== "linux" || !filePath) {
    return;
  }
  const stat = fs.statSync(filePath);
  if ((stat.mode & 0o111) !== 0) {
    return;
  }
  fs.chmodSync(filePath, stat.mode | 0o755);
}

async function resolveBrowserInfo({
  browserHandle,
  browserProfile,
  browserPath,
  provider,
  fingerprintSeedUsed,
  debugPort,
}: {
  browserHandle: AutomationBrowser;
  browserProfile: string;
  browserPath: string;
  provider: string;
  fingerprintSeedUsed: string | number;
  debugPort: number;
}): Promise<BrowserInfo> {
  let actualExecutablePath = String(browserPath || "").trim();
  let browserVersion = "";

  try {
    const cloakbrowser = await importCloakBrowser();
    const info = cloakbrowser.binaryInfo();
    if (!actualExecutablePath && info?.binaryPath) {
      actualExecutablePath = info.binaryPath;
    }
  } catch (error) {
    // Ignore metadata lookup failures.
  }

  try {
    browserVersion = browserHandle?.version ? await browserHandle.version() : "";
  } catch (error) {
    browserVersion = "";
  }

  return {
    provider,
    profile: browserProfile,
    requestedExecutablePath: browserPath,
    actualExecutablePath,
    browserVersion,
    headless: false,
    fingerprintSeedUsed,
    debugPort,
    lifecycleState: "open",
    openedAt: nowIso(),
  };
}

async function configureContext(browserContext: AutomationBrowserContext, config: AutomationConfig): Promise<void> {
  const languages = buildNavigatorLanguages(config.browser.locale);
  const acceptLanguage = String(config.browser.acceptLanguage || config.browser.locale || "").trim();

  if (acceptLanguage) {
    await browserContext.setExtraHTTPHeaders({
      "Accept-Language": acceptLanguage,
    });
  }

  await browserContext.addInitScript(
    ({ locale, languages: nextLanguages }: { locale: string; languages: string[] }) => {
      const defineGetter = (target: object, key: string, value: unknown) => {
        Object.defineProperty(target, key, {
          configurable: true,
          get: () => value,
        });
      };

      defineGetter(navigator, "language", locale);
      defineGetter(navigator, "languages", nextLanguages);

      const originalResolvedOptions = Intl.DateTimeFormat.prototype.resolvedOptions;
      Intl.DateTimeFormat.prototype.resolvedOptions = function resolvedOptions(...args) {
        const result = originalResolvedOptions.apply(this, args);
        return {
          ...result,
          locale,
        };
      };
    },
    { locale: config.browser.locale, languages },
  );
}

export async function saveScreenshot(page: AutomationPage, artifactsDir: string, name: string): Promise<string | null> {
  const filePath = path.join(artifactsDir, `${name}.png`);
  try {
    await page.screenshot({
      path: filePath,
      fullPage: true,
    });
  } catch (error) {
    const message = errorMessage(error);
    if (
      message.includes("0 width")
      || message.includes("Target crashed")
      || message.includes("Target page, context or browser has been closed")
      || message.includes("Protocol error")
    ) {
      return null;
    }
    return null;
  }
  await Promise.resolve(page?.__recordRunEvent?.({
    eventType: "artifact",
    timestamp: nowIso(),
    level: "info",
    emoji: "📸",
    message: "截图已保存",
    meta: {
      kind: "screenshot",
      name,
      filePath,
      url: safePageUrl(page),
    },
  })).catch(() => {});
  return filePath;
}

export async function recordPageSnapshot(
  page: AutomationPage,
  params: {
    label: string;
    level?: string;
    emoji?: string;
    message?: string;
    meta?: Record<string, unknown>;
    bodyMaxLength?: number;
  },
): Promise<void> {
  const timestamp = nowIso();
  const title = String(await page?.title?.().catch(() => "") || "");
  const body = String(await page?.evaluate?.(() => String(document.body?.innerText || "")).catch(() => "") || "");
  await Promise.resolve(page?.__recordRunEvent?.({
    eventType: "page",
    timestamp,
    level: String(params.level || "info"),
    emoji: String(params.emoji || "🧾"),
    message: String(params.message || "页面快照"),
    meta: {
      label: params.label,
      url: safePageUrl(page),
      title,
      body: summarizePageText(body, params.bodyMaxLength ?? 240),
      ...(params.meta ?? {}),
    },
  })).catch(() => {});
}

export async function saveActiveScreenshot(
  browserContext: AutomationBrowserContext,
  fallbackPage: AutomationPage,
  artifactsDir: string,
  name: string,
): Promise<string | null> {
  const targetPage = await resolveActivePage(browserContext, fallbackPage);
  if (!targetPage) {
    return null;
  }
  return saveScreenshot(targetPage, artifactsDir, name);
}

export function createManagedPage(
  page: AutomationPage,
  options: { onReplace?: (page: AutomationPage) => void } = {},
): AutomationPage {
  let currentPage = page;
  const assignedProps = new Map<PropertyKey, unknown>();

  const applyAssignedProps = (targetPage: AutomationPage) => {
    for (const [key, value] of assignedProps.entries()) {
      try {
        Reflect.set(targetPage, key, value);
      } catch (error) {
        // Ignore target mutation failures.
      }
    }
  };

  return new Proxy({} as AutomationPage, {
    get(_target, prop) {
      if (prop === "__replaceTargetPage") {
        return async (nextPage: AutomationPage) => {
          currentPage = nextPage;
          applyAssignedProps(currentPage);
          options.onReplace?.(currentPage);
          return currentPage;
        };
      }
      if (prop === "__getTargetPage") {
        return () => currentPage;
      }

      if (assignedProps.has(prop)) {
        return assignedProps.get(prop);
      }

      const value = currentPage ? Reflect.get(currentPage as object, prop) : undefined;
      return typeof value === "function" ? value.bind(currentPage) : value;
    },
    set(_target, prop, value) {
      assignedProps.set(prop, value);
      try {
        Reflect.set(currentPage, prop, value);
      } catch (error) {
        // Ignore target mutation failures.
      }
      return true;
    },
    has(_target, prop) {
      return prop === "__replaceTargetPage"
        || prop === "__getTargetPage"
        || assignedProps.has(prop)
        || prop in (currentPage || {});
    },
  });
}

export async function recoverNavigationWithFreshPage(
  page: AutomationPage,
  error: unknown,
  logger?: RunLogger,
  label = "Navigation",
): Promise<boolean> {
  const message = errorMessage(error);
  const currentUrl = safePageUrl(page);
  if (!isTransientNavigationFailure(page, error)) {
    return false;
  }

  const replaceTargetPage = page?.__replaceTargetPage;
  const getTargetPage = page?.__getTargetPage;
  if (typeof replaceTargetPage !== "function") {
    return false;
  }

  const activePage = typeof getTargetPage === "function" ? getTargetPage() : page;
  const context = activePage && typeof activePage.context === "function" ? activePage.context() : null;
  if (!context || typeof context.newPage !== "function") {
    return false;
  }

  try {
    const nextPage = await context.newPage();
    await nextPage.bringToFront?.().catch(() => {});
    await replaceTargetPage(nextPage);
    if (activePage && activePage !== nextPage && typeof activePage.close === "function") {
      await activePage.close().catch(() => {});
    }
    logger?.warn("页面打开失败，已切换新标签页重试", {
      step: label,
      message,
      url: currentUrl,
    });
    return true;
  } catch (replacementError) {
    logger?.warn("页面切换新标签页失败，继续沿用当前页面重试", {
      step: label,
      message: errorMessage(replacementError),
      url: currentUrl,
    });
    return false;
  }
}

async function resizeBrowserWindow(
  page: AutomationPage,
  bounds: {
    left: number;
    top: number;
    width: number;
    height: number;
  },
): Promise<boolean> {
  try {
    const windowId = await resolveVisibleBrowserWindowId();
    if (windowId) {
      const resized = await resizeBrowserWindowWithXdotool(windowId, bounds);
      if (resized) {
        return true;
      }
    }
  } catch {
    // Fall through to browser CDP below.
  }

  try {
    const context = typeof page?.context === "function" ? page.context() : null;
    const browser = context && typeof context.browser === "function" ? context.browser() : null;
    if (browser && typeof browser.newBrowserCDPSession === "function" && context && typeof context.newCDPSession === "function") {
      const browserSession = await browser.newBrowserCDPSession();
      const pageSession = await context.newCDPSession(page);
      const targetInfo = await pageSession.send("Target.getTargetInfo").catch(() => null);
      const targetId = String(targetInfo?.targetInfo?.targetId || "").trim();
      const { windowId } = await browserSession.send(
        "Browser.getWindowForTarget",
        targetId ? { targetId } : {},
      );
      await browserSession.send("Browser.setWindowBounds", {
        windowId,
        bounds: {
          left: bounds.left,
          top: bounds.top,
          width: bounds.width,
          height: bounds.height,
          windowState: "normal",
        },
      });
      if (bounds.left === 0 && bounds.top === 0) {
        await page.bringToFront?.().catch(() => {});
      }
      return true;
    }
  } catch {
    // Fall through to viewport resize below.
  }

  try {
    if (typeof page?.setViewportSize === "function") {
      await page.setViewportSize({ width: bounds.width, height: bounds.height });
      return true;
    }
  } catch {
    // Ignore viewport resize failures.
  }

  return false;
}

async function resizeBrowserWindowWithXdotool(
  windowId: string,
  bounds: {
    left: number;
    top: number;
    width: number;
    height: number;
  },
): Promise<boolean> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    if (bounds.left === 0 && bounds.top === 0) {
      await execFileAsync("xdotool", ["windowactivate", "--sync", windowId]).catch(() => {});
    }
    await execFileAsync("xdotool", ["windowmove", windowId, String(bounds.left), String(bounds.top)]).catch(() => {});
    await execFileAsync("xdotool", ["windowsize", windowId, String(bounds.width), String(bounds.height)]).catch(() => {});
    await waitMs(120);

    const geometry = await resolveBrowserWindowGeometry(windowId).catch(() => null);
    if (geometry && isGeometryCloseToTarget(geometry, bounds)) {
      return true;
    }
  }

  return false;
}

async function applyInitialBrowserWindowBounds(page: AutomationPage, browserVisible: boolean): Promise<void> {
  const width = resolveInitialWindowDimension(process.env.XVFB_WIDTH, 1600);
  const height = resolveInitialWindowDimension(process.env.XVFB_HEIGHT, 900);
  const bounds = resolveInitialWindowBounds(browserVisible, width, height);
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const resized = await resizeBrowserWindow(page, bounds).catch(() => false);
    if (resized) {
      if (browserVisible) {
        await ensureBrowserFullscreen().catch(() => {});
      }
      return;
    }
    await waitMs(150);
  }
  if (browserVisible) {
    await ensureBrowserFullscreen().catch(() => {});
  }
}

async function ensureBrowserFullscreen(): Promise<void> {
  const screenWidth = resolveInitialWindowDimension(process.env.XVFB_WIDTH, 1600);
  const screenHeight = resolveInitialWindowDimension(process.env.XVFB_HEIGHT, 900);
  const windowId = await resolveVisibleBrowserWindowId().catch(() => "");
  if (!windowId) {
    return;
  }

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const geometry = await resolveBrowserWindowGeometry(windowId).catch(() => null);
    if (geometry && isGeometryCloseToTarget(geometry, {
      left: 0,
      top: 0,
      width: screenWidth,
      height: screenHeight,
    })) {
      return;
    }

    await execFileAsync("xdotool", ["windowactivate", "--sync", windowId]).catch(() => {});
    await execFileAsync("xdotool", ["key", "--window", windowId, "F11"]).catch(() => {});
    await waitMs(250);
  }
}

async function resolveVisibleBrowserWindowId(): Promise<string> {
  const { stdout } = await execFileAsync("xdotool", ["search", "--onlyvisible", "--class", "chromium"]);
  const candidates = String(stdout || "")
    .split(/\s+/)
    .map(value => value.trim())
    .filter(Boolean);
  return candidates[candidates.length - 1] || "";
}

async function resolveBrowserWindowGeometry(windowId: string): Promise<{
  x: number;
  y: number;
  width: number;
  height: number;
}> {
  if (!windowId) {
    throw new Error("missing browser window");
  }

  const { stdout } = await execFileAsync("xdotool", ["getwindowgeometry", "--shell", windowId]);
  const lines = String(stdout || "")
    .split("\n")
    .map(line => line.trim())
    .filter(Boolean);
  const values = new Map(
    lines
      .map((line) => {
        const [key, value] = line.split("=", 2);
        return [String(key || ""), String(value || "")] as const;
      })
      .filter(([key]) => key),
  );

  return {
    x: Number.parseInt(values.get("X") || "0", 10) || 0,
    y: Number.parseInt(values.get("Y") || "0", 10) || 0,
    width: Number.parseInt(values.get("WIDTH") || "0", 10) || 0,
    height: Number.parseInt(values.get("HEIGHT") || "0", 10) || 0,
  };
}

function isGeometryCloseToTarget(
  geometry: { x: number; y: number; width: number; height: number },
  bounds: { left: number; top: number; width: number; height: number },
): boolean {
  return Math.abs(geometry.x - bounds.left) <= 8
    && Math.abs(geometry.y - bounds.top) <= 8
    && Math.abs(geometry.width - bounds.width) <= 4
    && Math.abs(geometry.height - bounds.height) <= 4;
}

function resolveInitialWindowBounds(browserVisible: boolean, width: number, height: number): {
  left: number;
  top: number;
  width: number;
  height: number;
} {
  if (browserVisible) {
    return { left: 0, top: 0, width, height };
  }
  return {
    left: resolveOffscreenWindowPosition(process.env.BROWSER_HIDDEN_WINDOW_LEFT, 32000),
    top: resolveOffscreenWindowPosition(process.env.BROWSER_HIDDEN_WINDOW_TOP, 32000),
    width,
    height,
  };
}

function resolveOffscreenWindowPosition(value: string | undefined, fallback: number): number {
  const raw = Number.parseInt(String(value || "").trim(), 10);
  if (!Number.isFinite(raw)) {
    return fallback;
  }
  return raw;
}

function waitMs(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export function isTransientNavigationFailure(page: AutomationPage, error: unknown): boolean {
  const message = errorMessage(error);
  const currentUrl = safePageUrl(page);
  return message.includes("ERR_CONNECTION_CLOSED")
    || currentUrl.startsWith("chrome-error://chromewebdata/")
    || message.includes("chrome-error://chromewebdata/");
}

export function isRetryableBrowserLaunchError(error: unknown): boolean {
  const message = errorMessage(error);
  if (!message) {
    return false;
  }

  const normalized = message.toLowerCase();
  const nonRetryableMarkers = [
    "缺少 chromium 运行库",
    "error while loading shared libraries",
    "executable doesn't exist",
    "enoent",
    "eacces",
    "permission denied",
    "unsupported",
    "invalid --fingerprint",
  ];
  if (nonRetryableMarkers.some((marker) => normalized.includes(marker))) {
    return false;
  }

  const retryableMarkers = [
    "failed to launch browser process",
    "browser closed",
    "browser has been closed",
    "target page, context or browser has been closed",
    "launchpersistentcontext",
    "browsertype.launch",
    "browser process exited",
    "econnreset",
    "econnrefused",
    "epipe",
    "socket hang up",
    "timed out",
    "timeout",
  ];
  return retryableMarkers.some((marker) => normalized.includes(marker));
}

async function resolveActivePage(
  browserContext: AutomationBrowserContext,
  fallbackPage: AutomationPage,
): Promise<AutomationPage> {
  if (fallbackPage && typeof fallbackPage.isClosed === "function" && !fallbackPage.isClosed()) {
    return fallbackPage;
  }

  const pages = browserContext?.pages ? browserContext.pages() : [];
  if (!Array.isArray(pages) || pages.length === 0) {
    return fallbackPage;
  }

  for (const page of pages) {
    try {
      const isActive = await page.evaluate(() => document.visibilityState === "visible" && document.hasFocus());
      if (isActive) {
        return page;
      }
    } catch (error) {
      // Ignore pages that cannot be evaluated.
    }
  }

  const nonBlank = pages.filter((page) => {
    try {
      const url = String(page.url() || "");
      return url && !url.startsWith("about:blank");
    } catch (error) {
      return false;
    }
  });

  if (nonBlank.length) {
    return nonBlank[nonBlank.length - 1];
  }

  return pages[pages.length - 1] || fallbackPage;
}

export async function waitForPageSettled(
  page: AutomationPage,
  timeoutMs: number,
  options: { timeoutMs?: number; postIdleDelayMs?: number } = {},
): Promise<void> {
  const settleTimeoutMs = Math.min(Number(timeoutMs) || 30000, options.timeoutMs || 5000);
  const networkIdleTimeoutMs = Math.min(settleTimeoutMs, MAX_NETWORK_IDLE_SETTLE_MS);
  const postIdleDelayMs = options.postIdleDelayMs ?? Math.max(60, resolveFlowDelayMs(page));

  await page.waitForLoadState("domcontentloaded", {
    timeout: settleTimeoutMs,
  }).catch(() => {});

  await page.waitForLoadState("networkidle", {
    timeout: networkIdleTimeoutMs,
  }).catch(() => {});

  await page.evaluate(async () => {
    if (!document.fonts?.ready) {
      return;
    }
    await Promise.race([
      document.fonts.ready,
      new Promise((resolve) => {
        setTimeout(resolve, 800);
      }),
    ]);
  }).catch(() => {});

  if (postIdleDelayMs > 0) {
    await delay(postIdleDelayMs);
  }
}

export async function waitForCloudflareClear(
  page: AutomationPage,
  timeoutMs: number,
  logger?: RunLogger,
  label = "Cloudflare",
): Promise<boolean> {
  if (!(await isCloudflareChallengePage(page))) {
    return false;
  }

  const startedAt = Date.now();
  const deadline = startedAt + timeoutMs;

  logger?.warn(`${label} 触发 Cloudflare 验证`, {
    url: safePageUrl(page),
  });

  while (Date.now() < deadline) {
    if (!(await isCloudflareChallengePage(page))) {
      logger?.success(`${label} Cloudflare 已放行`, {
        url: safePageUrl(page),
      });
      return true;
    }

    const clicked = await clickCloudflareCheckbox(page, logger, label);
    if (clicked) {
      await delay(Math.max(120, resolveFlowDelayMs(page)));
      continue;
    }

    await delay(Math.max(120, resolveFlowDelayMs(page)));
  }

  if (!(await isCloudflareChallengePage(page))) {
    logger?.success(`${label} Cloudflare 已放行`, {
      url: safePageUrl(page),
    });
    return true;
  }

  logger?.warn(`${label} Cloudflare 超时`, {
    url: safePageUrl(page),
  });

  return false;
}

export async function runGuardedPageAction(
  page: AutomationPage,
  timeoutMs: number,
  execute: () => Promise<void>,
  options: {
    logger?: RunLogger;
    label?: string;
    preSettleMs?: number;
    postSettleMs?: number;
    challengeTimeoutMs?: number;
  } = {},
): Promise<void> {
  const {
    logger,
    label = "Page action",
    preSettleMs = 0,
    postSettleMs = 0,
    challengeTimeoutMs = ACTION_CHALLENGE_TIMEOUT_MS,
  } = options;

  const guardedChallengeTimeoutMs = Math.min(timeoutMs, Math.max(1000, challengeTimeoutMs));
  await waitForCloudflareClear(page, guardedChallengeTimeoutMs, logger, label).catch(() => false);

  if (preSettleMs > 0) {
    await waitForPageSettled(page, timeoutMs, {
      timeoutMs: preSettleMs,
      postIdleDelayMs: resolveFlowDelayMs(page),
    });
  }

  await execute();

  await waitForCloudflareClear(page, guardedChallengeTimeoutMs, logger, label).catch(() => false);

  if (postSettleMs > 0) {
    await waitForPageSettled(page, timeoutMs, {
      timeoutMs: postSettleMs,
      postIdleDelayMs: resolveFlowDelayMs(page),
    });
  }
}

async function clickCloudflareCheckbox(page: AutomationPage, logger?: RunLogger, label = "Cloudflare"): Promise<boolean> {
  const scopes = getCloudflareScopes(page);
  const selectors = [
    "input[type='checkbox']",
    "[role='checkbox']",
    "label input[type='checkbox']",
    "button[aria-label*='verify' i]",
    "button[title*='verify' i]",
    "text=/请验证您是真人/i",
    "text=/请验证您是人/i",
    "text=/verify you are human/i",
    "text=/I'm not a robot/i",
    "text=/I am human/i",
  ];

  for (const scope of scopes) {
    if (typeof scope.$ !== "function") {
      continue;
    }

    for (const selector of selectors) {
      if (selector.startsWith("text=/") || selector.startsWith("text=")) {
        const textClicked = await clickCloudflareTextTarget(scope, selector, page, logger, label);
        if (textClicked) {
          return true;
        }
        continue;
      }

      const handle = await scope.$(selector).catch(() => null);
      if (!handle) {
        continue;
      }

      try {
        const visible = await handle.isVisible().catch(() => false);
        if (!visible) {
          continue;
        }

        const checked = typeof handle.isChecked === "function"
          ? await handle.isChecked().catch(() => false)
          : false;
        if (checked) {
          continue;
        }

        if (typeof handle.scrollIntoViewIfNeeded === "function") {
          await handle.scrollIntoViewIfNeeded().catch(() => {});
        }
        await handle.click({ timeout: 3000 }).catch(async () => {
          await handle.click({ force: true, timeout: 3000 }).catch(() => {});
        });

        logger?.warn(`${label} Cloudflare 识别到确认框，已尝试点击 checkbox`, {
          url: safePageUrl(page),
          selector,
          frameUrl: safeFrameUrl(scope),
        });
        return true;
      } finally {
        await handle.dispose().catch(() => {});
      }
    }
  }

  const iframeBoxes = await collectCloudflareIframeBoxes(page);
  for (const box of iframeBoxes) {
    const points = [
      { x: box.x + Math.max(18, box.width * 0.12), y: box.y + box.height * 0.52 },
      { x: box.x + Math.max(26, box.width * 0.16), y: box.y + box.height * 0.52 },
      { x: box.x + Math.max(36, box.width * 0.24), y: box.y + box.height * 0.52 },
    ];

    for (const point of points) {
      await page.mouse.click(point.x, point.y).catch(() => {});
      await delay(Math.max(120, resolveFlowDelayMs(page)));
      if (!(await isCloudflareChallengePage(page))) {
        logger?.warn(`${label} Cloudflare 识别到 iframe 验证框，已尝试点击`, {
          url: safePageUrl(page),
          box,
          point,
        });
        return true;
      }
    }
  }

  return false;
}

async function clickCloudflareTextTarget(
  scope: AutomationPageScope,
  selector: string,
  page: AutomationPage,
  logger?: RunLogger,
  label = "Cloudflare",
): Promise<boolean> {
  if (typeof scope.locator !== "function") {
    return false;
  }

  const locator = scope.locator(selector).first();
  const box = await locator.boundingBox({ timeout: 500 }).catch(() => null);
  if (!box || box.width <= 0 || box.height <= 0) {
    return false;
  }

  const clickPoint = {
    x: Math.max(box.x - Math.max(12, Math.min(24, box.width * 0.35)), 1),
    y: box.y + box.height / 2,
  };

  await page.mouse.click(clickPoint.x, clickPoint.y).catch(() => {});
  logger?.warn(`${label} Cloudflare 识别到文字验证框，已尝试点击左侧 checkbox`, {
    url: safePageUrl(page),
    selector,
    box,
    clickPoint,
  });
  return true;
}

export async function isOpenAiErrorPage(
  page: {
    title?: () => Promise<string>;
    evaluate?: AutomationPage["evaluate"];
  },
): Promise<boolean> {
  const title = String(await page.title?.().catch(() => "") || "").toLowerCase();
  const bodyText = String(await page.evaluate?.(() => document.body?.innerText || "").catch(() => "") || "").toLowerCase();
  const errorPatterns = [
    "糟糕，出错了",
    "something went wrong",
    "error",
    "gateway time-out",
    "gateway timeout",
    "the web server reported a gateway time-out error",
  ];

  if (errorPatterns.some((pattern) => title.includes(pattern) || bodyText.includes(pattern))) {
    return true;
  }

  return bodyText.includes("糟糕，出错了")
    || bodyText.includes("something went wrong")
    || bodyText.includes("try again")
    || bodyText.includes("重试")
    || bodyText.includes("gateway time-out")
    || bodyText.includes("gateway timeout");
}

function getCloudflareScopes(page: AutomationPage): AutomationPageScope[] {
  const scopes: AutomationPageScope[] = [page];
  try {
    const frames = typeof page.frames === "function" ? page.frames() : [];
    if (Array.isArray(frames) && frames.length > 0) {
      scopes.push(...frames.filter(Boolean));
    }
  } catch (error) {
    // Ignore frame discovery failures.
  }

  return scopes;
}

async function collectCloudflareIframeBoxes(page: AutomationPage): Promise<Array<{ x: number; y: number; width: number; height: number }>> {
  if (typeof page.$$ !== "function") {
    return [];
  }

  const handles = await page.$$("iframe").catch(() => []);
  const boxes: Array<{ x: number; y: number; width: number; height: number }> = [];

  for (const handle of handles || []) {
    try {
      const box = await handle.boundingBox();
      if (!box || box.width <= 0 || box.height <= 0) {
        continue;
      }

      const meta = await handle.evaluate((element: Element) => ({
        src: String(element.getAttribute("src") || ""),
        title: String(element.getAttribute("title") || ""),
        ariaLabel: String(element.getAttribute("aria-label") || ""),
      })).catch(() => ({ src: "", title: "", ariaLabel: "" }));

      const text = `${meta.src} ${meta.title} ${meta.ariaLabel}`.toLowerCase();
      if (
        text.includes("challenges.cloudflare.com")
        || text.includes("/cdn-cgi/challenge-platform")
        || text.includes("cloudflare")
      ) {
        boxes.push(box);
      }
    } finally {
      await handle.dispose().catch(() => {});
    }
  }

  return boxes;
}

export async function typeLikeHuman(
  page: AutomationPage,
  selector: string | string[],
  value: unknown,
  timeoutMs: number,
  options: { preTypeDelayMs?: number; charDelayMs?: number; postTypeDelayMs?: number } = {},
): Promise<void> {
  const query = toSelectorQuery(selector);
  const text = String(value ?? "");
  await page.waitForSelector(query, {
    state: "visible",
    timeout: timeoutMs,
  });

  await focusInput(page, query);
  await delay(options.preTypeDelayMs ?? Math.max(40, Math.round(resolveFlowDelayMs(page) * 0.5)));
  await page.keyboard.press(selectAllShortcut()).catch(() => {});
  await page.keyboard.press("Backspace").catch(() => {});
  await page.type(query, text, {
    delay: options.charDelayMs ?? Math.max(25, Math.round(resolveFlowDelayMs(page) / 3)),
    timeout: timeoutMs,
  });
  const typedValue = await readElementValue(page, query);
  if (typedValue !== text) {
    await setNativeValue(page, query, text);
  }
  await delay(options.postTypeDelayMs ?? resolveFlowDelayMs(page));
}

export async function waitForUrlIncludes(
  page: AutomationPage,
  fragment: string | string[],
  timeoutMs: number,
): Promise<void> {
  const expectedFragments = Array.isArray(fragment) ? fragment.filter(Boolean) : [fragment].filter(Boolean);
  await page.waitForFunction(
    (expectedList: string[]) => expectedList.some((expected) => window.location.href.includes(expected)),
    expectedFragments,
    { timeout: timeoutMs },
  );
}

export async function closeBrowser(target: { close?: () => Promise<void> } | null | undefined): Promise<void> {
  if (target && typeof target.close === "function") {
    await target.close();
  }
}

export function createRunId(): string {
  const suffix = Math.random().toString(36).slice(2, 8);
  return `${createRuntimeTimestamp()}-${suffix}`;
}

function normalizeCloakLaunchError(error: unknown): Error {
  const message = errorMessage(error);
  if (!message.includes("error while loading shared libraries")) {
    return error instanceof Error ? error : new Error(message || "unknown browser launch error");
  }

  const detail = message.split("stderr:").pop()?.trim() || message;
  return new Error(
    `CloakBrowser 启动失败，当前机器缺少 Chromium 运行库。原始错误: ${detail}. `
    + "请先安装常见依赖，例如 libnspr4、libnss3、libatk1.0-0、libatk-bridge2.0-0、libdbus-1-3、libcups2、libxkbcommon0、libatspi2.0-0、libxcomposite1、libxdamage1、libxfixes3、libxrandr2、libgbm1、libasound2。",
  );
}

export function buildLaunchArgs(
  config: AutomationConfig & { fingerprintSeedUsed?: string | number },
  debugPort: number,
): string[] {
  const initialWindowWidth = resolveInitialWindowDimension(process.env.XVFB_WIDTH, 1600);
  const initialWindowHeight = resolveInitialWindowDimension(process.env.XVFB_HEIGHT, 900);
  const initialWindowBounds = resolveInitialWindowBounds(
    Boolean(config.package.browserVisible),
    initialWindowWidth,
    initialWindowHeight,
  );
  const args = [
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-dev-shm-usage",
    "--remote-debugging-address=127.0.0.1",
    `--remote-debugging-port=${debugPort}`,
    `--window-position=${initialWindowBounds.left},${initialWindowBounds.top}`,
    `--window-size=${initialWindowWidth},${initialWindowHeight}`,
  ];

  const fingerprintSeed = resolveFingerprintSeed(config);
  if (fingerprintSeed !== "") {
    config.fingerprintSeedUsed = fingerprintSeed;
    args.push(`--fingerprint=${fingerprintSeed}`);
  } else {
    config.fingerprintSeedUsed = "auto-random";
  }

  if (process.platform === "linux") {
    args.push("--ozone-platform=x11", "--ozone-platform-hint=x11");
  }

  if (config.browser.profile === "fingerprint-chromium") {
    const brand = String(config.browser.fingerprintChromium.brand || "").trim();
    const platform = String(config.browser.fingerprintChromium.platform || "").trim();
    if (brand) {
      args.push(`--fingerprint-brand=${brand}`);
    }
    if (platform) {
      args.push(`--fingerprint-platform=${platform}`);
    }
    for (const extraArg of config.browser.fingerprintChromium.extraArgs || []) {
      const value = String(extraArg || "").trim();
      if (value) {
        args.push(value);
      }
    }
  }

  return args;
}

function resolveInitialWindowDimension(value: string | undefined, fallback: number): number {
  const raw = Number.parseInt(String(value || "").trim(), 10);
  if (!Number.isFinite(raw) || raw < 320) {
    return fallback;
  }
  return raw;
}

export function buildInvisibleBrowserEnv(
  baseEnv: NodeJS.ProcessEnv = process.env,
  browserPath = "",
  options: {
    browserVisible?: boolean;
  } = {},
): NodeJS.ProcessEnv {
  const nextEnv: NodeJS.ProcessEnv = {
    ...baseEnv,
  };

  if (process.platform === "linux") {
    nextEnv.WAYLAND_DISPLAY = "";
    nextEnv.XDG_SESSION_TYPE = "x11";
    nextEnv.GDK_BACKEND = "x11";
    nextEnv.QT_QPA_PLATFORM = "xcb";
    nextEnv.MOZ_ENABLE_WAYLAND = "0";
  }

  if (options.browserVisible) {
    const visibleDisplay = normalizeVisibleDisplay(baseEnv.DEBUG_BROWSER_DISPLAY || baseEnv.BROWSER_VISIBLE_DISPLAY);
    if (visibleDisplay) {
      nextEnv.DISPLAY = visibleDisplay;
    }
  }

  if (String(browserPath || "").trim().endsWith(".AppImage")) {
    nextEnv.APPIMAGE_EXTRACT_AND_RUN = "1";
  }

  return nextEnv;
}

function normalizeVisibleDisplay(value: unknown): string {
  const normalized = String(value || "").trim();
  if (!normalized) {
    return "";
  }
  if (/^(?:true|false|1|0)$/i.test(normalized)) {
    return "";
  }
  return normalized;
}

export async function resolveDebugPort(config: AutomationConfig): Promise<number> {
  const explicit = Number(config.package.debugPort);

  if (Number.isFinite(explicit) && explicit > 0) {
    if (!reservedDebugPorts.has(explicit) && !(await isDebugPortListening(explicit))) {
      reservedDebugPorts.add(explicit);
      return explicit;
    }
    if (reservedDebugPorts.has(explicit) && !(await isDebugPortListening(explicit))) {
      reservedDebugPorts.delete(explicit);
      reservedDebugPorts.add(explicit);
      return explicit;
    }
    return pickFreePort();
  }

  return pickFreePort();
}

function pickFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();

    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close(() => resolve(9223));
        return;
      }
      const port = address.port;
      server.close((closeError) => {
        if (closeError) {
          reject(closeError);
          return;
        }

        if (reservedDebugPorts.has(port)) {
          resolve(pickFreePort());
          return;
        }

        reservedDebugPorts.add(port);
        resolve(port);
      });
    });
  });
}

export function releaseDebugPort(port?: number): void {
  if (!port) {
    return;
  }
  reservedDebugPorts.delete(port);
}

export async function isDebugPortListening(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: "127.0.0.1", port });
    const finish = (value: boolean) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(value);
    };

    socket.setTimeout(300);
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
    socket.once("timeout", () => finish(false));
  });
}

export async function isDebugBrowserAlive(port: number): Promise<boolean> {
  if (!Number.isFinite(port) || port <= 0) {
    return false;
  }

  if (!(await isDebugPortListening(port))) {
    return false;
  }

  return new Promise((resolve) => {
    const request = http.get(
      {
        host: "127.0.0.1",
        port,
        path: "/json/version",
        timeout: 500,
      },
      (response) => {
        if ((response.statusCode || 0) >= 400) {
          response.resume();
          resolve(false);
          return;
        }

        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => {
          body += chunk;
        });
        response.on("end", () => {
          try {
            const parsed = JSON.parse(body);
            resolve(Boolean(parsed?.Browser || parsed?.webSocketDebuggerUrl));
          } catch (error) {
            resolve(false);
          }
        });
      },
    );

    request.on("timeout", () => {
      request.destroy();
      resolve(false);
    });
    request.on("error", () => {
      resolve(false);
    });
  });
}

function resolveFingerprintSeed(config: AutomationConfig): string | number {
  const raw = config.browser.fingerprintSeed;
  if (raw !== "" && raw !== null && raw !== undefined && String(raw).toLowerCase() !== "random") {
    return raw;
  }

  if (config.browser.fingerprintRandom || String(raw).toLowerCase() === "random") {
    const buf = crypto.randomBytes(4);
    return buf.readUInt32BE(0);
  }

  return "";
}

function buildNavigatorLanguages(locale: string): string[] {
  const baseLanguage = locale.split("-")[0];
  return Array.from(new Set([locale, baseLanguage, "en-US", "en"]));
}

async function importCloakBrowser(): Promise<CloakBrowserModule> {
  const importer = new Function("modulePath", "return import(modulePath)") as (modulePath: string) => Promise<unknown>;
  return await importer("cloakbrowser") as CloakBrowserModule;
}

function toSelectorQuery(selectors: string | string[]): string {
  if (Array.isArray(selectors)) {
    return selectors.filter(Boolean).join(", ");
  }

  return String(selectors || "").trim();
}

function delay(timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, timeoutMs);
  });
}

export async function isCloudflareChallengePage(
  page: Pick<AutomationPage, "evaluate"> & { url?: () => string },
): Promise<boolean> {
  if (isCloudflareChallengeUrl(safePageUrl(page))) {
    return true;
  }

  return page.evaluate(() => {
    const normalize = (value: string) => String(value || "").toLowerCase().replace(/\s+/g, " ").trim();
    const bodyText = normalize(document.body?.innerText || "");
    const title = normalize(document.title || "");
    const hasIframe = Array.from(document.querySelectorAll("iframe")).some((iframe) => {
      const src = normalize(iframe.getAttribute("src") || "");
      const titleValue = normalize(iframe.getAttribute("title") || "");
      return src.includes("challenges.cloudflare.com")
        || src.includes("/cdn-cgi/challenge-platform")
        || titleValue.includes("cloudflare");
    });

    if (hasIframe) {
      return true;
    }

    const cloudflarePatterns = [
      "checking your browser",
      "正在验证",
      "正在进行安全验证",
      "请验证您是真人",
      "cloudflare",
      "turnstile",
    ];
    return cloudflarePatterns.some((pattern) => bodyText.includes(pattern) || title.includes(pattern));
  }).catch(() => false);
}

export function isCloudflareChallengeUrl(rawUrl: string): boolean {
  const url = String(rawUrl || "").toLowerCase();
  return url.includes("challenges.cloudflare.com")
    || url.includes("/cdn-cgi/challenge-platform")
    || url.includes("/cdn-cgi/")
    || url.includes("__cf_chl")
    || url.includes("cf_chl_");
}

function safePageUrl(page: { url?: () => string } | null | undefined): string {
  try {
    return page ? String(page.url?.() || "") : "";
  } catch (error) {
    return "";
  }
}

function summarizePageText(value: string, maxLength: number): string {
  const normalized = String(value || "").replace(/\s+/g, " ").trim();
  if (!normalized) {
    return "";
  }
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, maxLength - 1)}…`;
}

function safeFrameUrl(scope: AutomationPageScope): string {
  try {
    return String(scope?.url?.() || "");
  } catch (error) {
    return "";
  }
}

function selectAllShortcut(): string {
  return process.platform === "darwin" ? "Meta+A" : "Control+A";
}

async function focusInput(page: AutomationPage, selector: string): Promise<void> {
  const focused = await page.$eval(selector, (element: HTMLElement & { select?: () => void }) => {
    if (typeof element.focus === "function") {
      element.focus();
    }
    if (typeof element.select === "function") {
      element.select();
    }
    return document.activeElement === element;
  }).catch(() => false);

  if (!focused) {
    await page.focus(selector).catch(() => {});
    await page.click(selector).catch(() => {});
  }
}

async function readElementValue(page: AutomationPage, selector: string): Promise<string> {
  return page.$eval(selector, (element: HTMLElement & { value?: string | number }) => {
    if ("value" in element) {
      return String(element.value ?? "");
    }
    if (element.isContentEditable) {
      return String(element.textContent ?? "");
    }
    const ariaNow = element.getAttribute("aria-valuenow") || element.getAttribute("aria-valuetext");
    if (ariaNow) {
      return String(ariaNow);
    }
    return "";
  }).catch(() => "");
}

async function setNativeValue(page: AutomationPage, selector: string, value: string): Promise<void> {
  await page.evaluate(({ selector: targetSelector, value: nextValue }: { selector: string; value: string }) => {
    const element = document.querySelector(targetSelector) as
      | (HTMLElement & { value?: string; focus?: () => void })
      | null;
    if (!element) {
      return;
    }

    const text = String(nextValue ?? "");
    const prototype = element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : element instanceof HTMLInputElement
        ? HTMLInputElement.prototype
        : null;

    const descriptor = prototype
      ? Object.getOwnPropertyDescriptor(prototype, "value")
      : null;

    if (descriptor?.set) {
      descriptor.set.call(element, text);
    } else if ("value" in element) {
      element.value = text;
    } else if (element.isContentEditable) {
      element.textContent = text;
    } else if (element.getAttribute("role") === "spinbutton") {
      element.textContent = text;
      element.setAttribute("aria-valuenow", text);
      element.setAttribute("aria-valuetext", text);
    } else if (["textbox", "combobox"].includes(String(element.getAttribute("role") || ""))) {
      element.textContent = text;
      element.setAttribute("aria-valuetext", text);
    }

    if (typeof element.focus === "function") {
      element.focus();
    }

    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  }, {
    selector,
    value,
  });
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? String(error.message || "")
    : String(error || "");
}
