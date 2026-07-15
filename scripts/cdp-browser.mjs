#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const apiRequire = createRequire(pathToFileURL(path.join(rootDir, "apps/api/package.json")));
const apiEnvPath = path.join(rootDir, "apps/api/.env");
const apiEnv = readDotEnv(apiEnvPath);

function readArg(name, fallback = "") {
  const prefix = `--${name}=`;
  const match = process.argv.find((arg) => arg.startsWith(prefix));
  if (match) {
    return match.slice(prefix.length);
  }
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? String(process.argv[index + 1] ?? fallback) : fallback;
}

function hasFlag(name) {
  return process.argv.includes(`--${name}`);
}

function readPort() {
  return Number(readArg("port", process.env.CDP_PORT || "9222")) || 9222;
}

function readTimeoutMs() {
  return Number(readArg("timeout", "30000")) || 30000;
}

function readViewport() {
  const raw = readArg("viewport", "1440x900");
  const match = raw.match(/^(\d+)x(\d+)$/);
  if (!match) {
    return { width: 1440, height: 900 };
  }
  return {
    width: Math.max(320, Number(match[1]) || 1440),
    height: Math.max(240, Number(match[2]) || 900),
  };
}

function readDotEnv(filePath) {
  if (!fs.existsSync(filePath)) {
    return {};
  }
  const result = {};
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    const index = trimmed.indexOf("=");
    if (index <= 0) {
      continue;
    }
    const key = trimmed.slice(0, index).trim();
    const rawValue = trimmed.slice(index + 1).trim();
    result[key] = rawValue.replace(/^['"]|['"]$/g, "");
  }
  return result;
}

async function settle(page) {
  const waitMs = Number(readArg("wait", "500")) || 0;
  await page.waitForLoadState("domcontentloaded", { timeout: readTimeoutMs() }).catch(() => undefined);
  await page.waitForTimeout(waitMs).catch(() => undefined);
}

async function importFromApi(id) {
  if (id === "cloakbrowser") {
    return import(pathToFileURL(path.join(rootDir, "apps/api/node_modules/cloakbrowser/dist/index.js")).href);
  }
  return import(apiRequire.resolve(id));
}

async function readJson(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${url}`);
  }
  return response.json();
}

async function waitForCdp(port, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      return await readJson(`http://127.0.0.1:${port}/json/version`);
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  throw lastError ?? new Error(`CDP port ${port} did not become ready`);
}

async function listPages(port) {
  return readJson(`http://127.0.0.1:${port}/json/list`);
}

async function connect(port) {
  const playwright = await importFromApi("playwright-core");
  const chromium = playwright.chromium ?? playwright.default?.chromium ?? playwright["module.exports"]?.chromium;
  if (!chromium) {
    throw new Error("playwright-core chromium export not found");
  }
  const targetId = await selectTargetId(port);
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const context = browser.contexts()[0] ?? await browser.newContext();
  const pages = context.pages();
  const page = await selectPage(pages, targetId) ?? pages.find((candidate) => candidate.url() !== "about:blank") ?? pages[0] ?? await context.newPage();
  return { browser, context, page };
}

async function selectTargetId(port) {
  const targets = await listPages(port).catch(() => []);
  const index = readArg("page", "");
  if (index !== "") {
    return targets[Number(index)]?.id ?? "";
  }
  const urlPattern = readArg("url-match", "");
  if (urlPattern) {
    return targets.find((target) => String(target.url || "").includes(urlPattern))?.id ?? "";
  }
  const titlePattern = readArg("title-match", "");
  if (titlePattern) {
    return targets.find((target) => String(target.title || "").includes(titlePattern))?.id ?? "";
  }
  return "";
}

async function selectPage(pages, targetId) {
  if (targetId) {
    for (const page of pages) {
      if (await pageTargetId(page) === targetId) {
        return page;
      }
    }
  }
  return null;
}

async function pageTargetId(page) {
  const session = await page.context().newCDPSession(page);
  try {
    const { targetInfo } = await session.send("Target.getTargetInfo");
    return targetInfo.targetId;
  } finally {
    await session.detach().catch(() => undefined);
  }
}

async function launch() {
  const port = readPort();
  const url = readArg("url", "about:blank");
  const userDataDir = path.resolve(rootDir, readArg("user-data-dir", `runtime/profiles/cdp-${port}`));
  const browserPath = readArg("browser-path", process.env.BROWSER_PATH || apiEnv.BROWSER_PATH || "");
  const { default: cloakbrowser } = await importFromApi("cloakbrowser").then((module) => ({ default: module }));

  fs.mkdirSync(userDataDir, { recursive: true });
  if (browserPath) {
    process.env.CLOAKBROWSER_BINARY_PATH = path.resolve(rootDir, browserPath);
  }

  const context = await cloakbrowser.launchPersistentContext({
    userDataDir,
    headless: hasFlag("headless"),
    viewport: readViewport(),
    args: [
      "--no-first-run",
      "--no-default-browser-check",
      "--remote-debugging-address=127.0.0.1",
      `--remote-debugging-port=${port}`,
    ],
  });

  const page = context.pages()[0] ?? await context.newPage();
  if (url !== "about:blank") {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: readTimeoutMs() });
  }
  const version = await waitForCdp(port);
  console.log(JSON.stringify({
    ok: true,
    port,
    userDataDir,
    url: page.url(),
    browser: version.Browser,
  }, null, 2));
  await new Promise(() => {});
}

async function waitCommand() {
  const port = readPort();
  const version = await waitForCdp(port, readTimeoutMs());
  console.log(JSON.stringify({ ok: true, port, version }, null, 2));
}

async function status() {
  const port = readPort();
  const version = await readJson(`http://127.0.0.1:${port}/json/version`);
  const pages = await listPages(port);
  console.log(JSON.stringify({ port, version, pages: summarizePages(pages) }, null, 2));
}

function summarizePages(pages) {
  return pages.map((page, index) => ({
    index,
    id: page.id,
    type: page.type,
    title: page.title,
    url: page.url,
  }));
}

async function list() {
  const pages = await listPages(readPort());
  console.log(JSON.stringify(summarizePages(pages), null, 2));
}

async function gotoPage() {
  const port = readPort();
  const url = readArg("url");
  if (!url) {
    throw new Error("missing --url");
  }
  const { browser, page } = await connect(port);
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: readTimeoutMs() });
  await settle(page);
  console.log(JSON.stringify(await describePage(page), null, 2));
  await browser.close();
}

async function snapshot() {
  const { browser, page } = await connect(readPort());
  await settle(page);
  console.log(JSON.stringify(await describePage(page), null, 2));
  await browser.close();
}

async function screenshot() {
  const output = path.resolve(rootDir, readArg("output", `runtime/artifacts/cdp-${Date.now()}.png`));
  const { browser, page } = await connect(readPort());
  await settle(page);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  await page.screenshot({ path: output, fullPage: hasFlag("full-page") });
  console.log(output);
  await browser.close();
}

async function click() {
  const selector = readArg("selector");
  if (!selector) {
    throw new Error("missing --selector");
  }
  const { browser, page } = await connect(readPort());
  await settle(page);
  await page.click(selector, { timeout: readTimeoutMs() });
  await settle(page);
  console.log(JSON.stringify(await describePage(page), null, 2));
  await browser.close();
}

async function fill() {
  const selector = readArg("selector");
  const text = readArg("text", readArg("value"));
  if (!selector) {
    throw new Error("missing --selector");
  }
  const { browser, page } = await connect(readPort());
  await settle(page);
  await page.fill(selector, text, { timeout: readTimeoutMs() });
  await settle(page);
  console.log(JSON.stringify(await describePage(page), null, 2));
  await browser.close();
}

async function typeText() {
  const selector = readArg("selector");
  const text = readArg("text", readArg("value"));
  if (!selector) {
    throw new Error("missing --selector");
  }
  const { browser, page } = await connect(readPort());
  await settle(page);
  await page.type(selector, text, {
    delay: Number(readArg("delay", "30")) || 0,
    timeout: readTimeoutMs(),
  });
  await settle(page);
  console.log(JSON.stringify(await describePage(page), null, 2));
  await browser.close();
}

async function press() {
  const selector = readArg("selector", "body");
  const key = readArg("key");
  if (!key) {
    throw new Error("missing --key");
  }
  const { browser, page } = await connect(readPort());
  await settle(page);
  await page.press(selector, key, { timeout: readTimeoutMs() });
  await settle(page);
  console.log(JSON.stringify(await describePage(page), null, 2));
  await browser.close();
}

async function waitForSelector() {
  const selector = readArg("selector");
  if (!selector) {
    throw new Error("missing --selector");
  }
  const state = readArg("state", "visible");
  const { browser, page } = await connect(readPort());
  await page.waitForSelector(selector, { state, timeout: readTimeoutMs() });
  await settle(page);
  console.log(JSON.stringify(await describePage(page), null, 2));
  await browser.close();
}

async function evaluate() {
  const expression = readArg("expr");
  if (!expression) {
    throw new Error("missing --expr");
  }
  const { browser, page } = await connect(readPort());
  await settle(page);
  const result = await page.evaluate(async (source) => {
    const value = (0, eval)(`(${source})`);
    return typeof value === "function" ? await value() : value;
  }, expression);
  console.log(JSON.stringify(result, null, 2));
  await browser.close();
}

async function html() {
  const selector = readArg("selector", "body");
  const { browser, page } = await connect(readPort());
  await settle(page);
  const result = await page.locator(selector).evaluate((element) => element.outerHTML);
  console.log(result);
  await browser.close();
}

async function metrics() {
  const { browser, page } = await connect(readPort());
  await settle(page);
  const result = await page.evaluate(() => {
    const scrollables = Array.from(document.querySelectorAll("html,body,*"))
      .filter((element) => element.scrollHeight > element.clientHeight + 2 || element.scrollWidth > element.clientWidth + 2)
      .slice(0, 80)
      .map((element) => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return {
          tag: element.tagName.toLowerCase(),
          id: element.id || "",
          className: String(element.className || ""),
          text: String(element.textContent || "").replace(/\s+/g, " ").trim().slice(0, 120),
          rect: {
            x: Math.round(rect.x),
            y: Math.round(rect.y),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
          },
          clientWidth: element.clientWidth,
          scrollWidth: element.scrollWidth,
          clientHeight: element.clientHeight,
          scrollHeight: element.scrollHeight,
          overflowX: style.overflowX,
          overflowY: style.overflowY,
        };
      });
    return {
      viewport: { width: window.innerWidth, height: window.innerHeight },
      document: {
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
      },
      scrollables,
    };
  });
  console.log(JSON.stringify(result, null, 2));
  await browser.close();
}

async function describePage(page) {
  const [title, url, text, controls] = await Promise.all([
    page.title().catch(() => ""),
    Promise.resolve(page.url()),
    page.locator("body").innerText({ timeout: 2000 }).catch(() => ""),
    page.evaluate(() => {
      const maskDomValue = (element) => {
        const value = String(element.value || "");
        if (!value) {
          return "";
        }
        const type = String(element.getAttribute("type") || "").toLowerCase();
        if (type !== "password") {
          return value;
        }
        return value.length <= 8 ? "***" : `${value.slice(0, 3)}...${value.slice(-3)}`;
      };
      return Array.from(document.querySelectorAll("input,textarea,button,select,a"))
        .slice(0, 80)
        .map((element) => ({
        tag: element.tagName.toLowerCase(),
        text: String(element.innerText || element.textContent || "").trim().slice(0, 120),
        name: element.getAttribute("name") || "",
        type: element.getAttribute("type") || "",
        placeholder: element.getAttribute("placeholder") || "",
        value: element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement
          ? maskDomValue(element)
          : "",
        ariaLabel: element.getAttribute("aria-label") || "",
        href: element.getAttribute("href") || "",
        disabled: Boolean(element.disabled),
        }));
    }).catch(() => []),
  ]);
  const viewport = page.viewportSize();
  return {
    url,
    title,
    viewport,
    text: text.slice(0, 4000),
    controls,
  };
}

function printHelp() {
  console.log(`Usage:
  pnpm cdp help
  pnpm cdp launch --port=9223 --url=http://127.0.0.1:5174 --viewport=1440x900
  pnpm cdp wait --port=9222 --timeout=30000
  pnpm cdp status --port=9222
  pnpm cdp list --port=9222
  pnpm cdp snapshot --port=9222 [--page=0|--url-match=...]
  pnpm cdp screenshot --port=9222 [--output=runtime/artifacts/cdp.png] [--full-page]
  pnpm cdp goto --port=9223 --url=http://127.0.0.1:5174/settings
  pnpm cdp click --port=9223 --selector='button'
  pnpm cdp fill --port=9223 --selector='input[name=email]' --text='a@example.com'
  pnpm cdp type --port=9223 --selector='input' --text='hello' [--delay=30]
  pnpm cdp press --port=9223 --key=Enter [--selector=body]
  pnpm cdp wait-for --port=9223 --selector='.ready' [--state=visible]
  pnpm cdp html --port=9223 [--selector=body]
  pnpm cdp metrics --port=9223
  pnpm cdp eval --port=9223 --expr='() => location.href'

Notes:
  --port defaults to CDP_PORT or 9222.
  launch reads BROWSER_PATH from process env or apps/api/.env unless --browser-path is provided.
  --page selects /json/list index. --url-match and --title-match select by target metadata.
  launch keeps running until interrupted.`);
}

async function main() {
  const command = process.argv[2] || "status";
  if (command === "help" || command === "-h" || command === "--help") {
    printHelp();
  } else if (command === "launch") {
    await launch();
  } else if (command === "wait") {
    await waitCommand();
  } else if (command === "status") {
    await status();
  } else if (command === "list" || command === "pages") {
    await list();
  } else if (command === "goto") {
    await gotoPage();
  } else if (command === "snapshot") {
    await snapshot();
  } else if (command === "screenshot") {
    await screenshot();
  } else if (command === "click") {
    await click();
  } else if (command === "fill") {
    await fill();
  } else if (command === "type") {
    await typeText();
  } else if (command === "press") {
    await press();
  } else if (command === "wait-for") {
    await waitForSelector();
  } else if (command === "html") {
    await html();
  } else if (command === "metrics") {
    await metrics();
  } else if (command === "eval") {
    await evaluate();
  } else {
    throw new Error(`unknown command: ${command}`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
