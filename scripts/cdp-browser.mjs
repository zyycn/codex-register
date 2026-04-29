#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const apiRequire = createRequire(pathToFileURL(path.join(rootDir, "apps/api/package.json")));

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
  const browserPath = readArg("browser-path", process.env.BROWSER_PATH || "");
  const { default: cloakbrowser } = await importFromApi("cloakbrowser").then((module) => ({ default: module }));

  fs.mkdirSync(userDataDir, { recursive: true });
  if (browserPath) {
    process.env.CLOAKBROWSER_BINARY_PATH = path.resolve(rootDir, browserPath);
  }

  const context = await cloakbrowser.launchPersistentContext({
    userDataDir,
    headless: false,
    viewport: { width: 1440, height: 900 },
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
  return {
    url,
    title,
    text: text.slice(0, 4000),
    controls,
  };
}


async function main() {
  const command = process.argv[2] || "status";
  if (command === "launch") {
    await launch();
  } else if (command === "status") {
    await status();
  } else if (command === "list") {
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
