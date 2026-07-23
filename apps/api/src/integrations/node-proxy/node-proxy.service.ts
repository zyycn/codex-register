import { Injectable } from "@nestjs/common";
import { existsSync } from "node:fs";

import {
  defaultRuntimeNodeProxyConfig,
  normalizeRuntimeNodeProxyConfig,
  providerScopedSettingKey,
  RUNTIME_NODE_PROXY_ROTATION_SETTINGS_KEY,
  RUNTIME_NODE_PROXY_SETTINGS_KEY,
  RuntimeNodeProxyConfig,
  RuntimeNodeProxyItem,
  RuntimeSettingsService,
} from "../../registration/configuration/runtime-settings.service";

export type NodeProxySelection = {
  selector: string;
  selectors: string[];
  node: string;
  delayMs: number;
  testedNodes: number;
  availableNodes: number;
};

export type NodeProxyDelayResult = {
  name: string;
  delayMs: number | null;
  ok: boolean;
};

export type NodeProxySelector = {
  name: string;
  now: string;
  type: string;
};

type NodeProxyRotationState = {
  signature: string;
  queue: string[];
};

@Injectable()
export class NodeProxyService {
  constructor(private readonly settings: RuntimeSettingsService) {}

  async activateRandomNode(providerId?: string): Promise<NodeProxySelection | null> {
    const config = await this.getConfig(providerId);
    if (!config.enabled) {
      return null;
    }
    const candidates = config.nodes.filter((node) => node.enabled && node.name.trim());
    if (candidates.length === 0) {
      return null;
    }
    const availableNodes = await filterAvailableNodes(config, candidates);
    if (availableNodes.length === 0) {
      throw new Error("节点代理已启用，但已勾选节点测速全部不可用");
    }
    const before = await getClashSelectorNow(config);
    const selected = await this.selectEvenlyDistributedNode(config, availableNodes, before, candidates, providerId);
    return switchAndVerifyClashNode(config, selected.node, {
      delayMs: selected.delayMs,
      testedNodes: candidates.length,
      availableNodes: availableNodes.length,
    });
  }

  async activateNode(nodeName: string, providerId?: string): Promise<NodeProxySelection | null> {
    const config = await this.getConfig(providerId);
    if (!config.enabled) {
      return null;
    }
    const name = String(nodeName || "").trim();
    if (!name) {
      throw new Error("节点名称不能为空");
    }
    const delay = await testNodeDelayWithConfig(config, name);
    if (!delay.ok || delay.delayMs === null) {
      throw new Error(`手机号绑定节点不可用: ${name}`);
    }
    return switchAndVerifyClashNode(config, { name, enabled: true }, {
      delayMs: delay.delayMs,
      testedNodes: 1,
      availableNodes: 1,
    });
  }

  async isNodeSelected(nodeName: string, providerId?: string): Promise<boolean> {
    const name = String(nodeName || "").trim();
    if (!name) {
      return false;
    }
    const config = await this.getConfig(providerId);
    if (!config.enabled) {
      return false;
    }
    return config.nodes.some((node) => node.enabled && node.name.trim() === name);
  }

  async listClashSelectors(input: Pick<RuntimeNodeProxyConfig, "controllerUrl" | "secret">): Promise<NodeProxySelector[]> {
    const config = normalizeRuntimeNodeProxyConfig({
      enabled: true,
      controllerUrl: input.controllerUrl,
      secret: input.secret,
      selector: "GLOBAL",
      nodes: [],
    });
    const data = await clashRequest<{ proxies?: Record<string, ClashProxyInfo> }>(
      config,
      `/proxies`,
      { method: "GET" },
    );
    const proxies = data.proxies ?? {};
    return Object.values(proxies)
      .filter(isSelectorProxy)
      .map((proxy) => ({
        name: String(proxy.name || "").trim(),
        now: String(proxy.now || "").trim(),
        type: String(proxy.type || "").trim(),
      }))
      .filter(selector => selector.name)
      .sort((left, right) => sortSelectorNames(left.name, right.name));
  }

  async listClashNodes(input: Pick<RuntimeNodeProxyConfig, "controllerUrl" | "secret" | "selector">): Promise<RuntimeNodeProxyItem[]> {
    const config = normalizeRuntimeNodeProxyConfig({
      enabled: true,
      controllerUrl: input.controllerUrl,
      secret: input.secret,
      selector: input.selector,
      nodes: [],
    });
    const data = await clashRequest<{ proxies?: Record<string, ClashProxyInfo> }>(
      config,
      `/proxies`,
      { method: "GET" },
    );
    const proxies = data.proxies ?? {};
    const selector = proxies[config.selector];
    const names = Array.isArray(selector?.all) ? selector.all : [];
    return names
      .map((name: unknown) => String(name || "").trim())
      .filter(Boolean)
      .filter(name => isSelectableLeafProxy(name, proxies))
      .map((name) => ({ name, enabled: true }));
  }

  async testNodeDelay(
    input: Pick<RuntimeNodeProxyConfig, "controllerUrl" | "secret"> & { name: string },
  ): Promise<NodeProxyDelayResult> {
    const config = normalizeRuntimeNodeProxyConfig({
      enabled: true,
      controllerUrl: input.controllerUrl,
      secret: input.secret,
      selector: "GLOBAL",
      nodes: [],
    });
    const name = String(input.name || "").trim();
    if (!name) {
      throw new Error("节点名称不能为空");
    }
    return testNodeDelayWithConfig(config, name);
  }

  private async getConfig(providerId?: string): Promise<RuntimeNodeProxyConfig> {
    return normalizeRuntimeNodeProxyConfig(
      await this.settings.getJson<RuntimeNodeProxyConfig>(
        providerId
          ? providerScopedSettingKey(RUNTIME_NODE_PROXY_SETTINGS_KEY, providerId)
          : RUNTIME_NODE_PROXY_SETTINGS_KEY,
        defaultRuntimeNodeProxyConfig(),
      ),
    );
  }

  private async selectEvenlyDistributedNode(
    config: RuntimeNodeProxyConfig,
    availableNodes: AvailableNodeProxy[],
    currentNode: string,
    checkedNodes: RuntimeNodeProxyItem[],
    providerId?: string,
  ): Promise<AvailableNodeProxy> {
    const names = availableNodes.map(item => item.node.name);
    const signature = buildNodeRotationSignature(config, checkedNodes.map(node => node.name));
    const state = normalizeNodeProxyRotationState(
      await this.settings.getJson<NodeProxyRotationState>(
        providerId
          ? providerScopedSettingKey(RUNTIME_NODE_PROXY_ROTATION_SETTINGS_KEY, providerId)
          : RUNTIME_NODE_PROXY_ROTATION_SETTINGS_KEY,
        { signature: "", queue: [] },
      ),
    );
    let queue = state.signature === signature
      ? state.queue.filter(name => names.includes(name))
      : [];
    if (queue.length === 0) {
      queue = shuffleNodes(names);
    }

    const selected = selectFromRotationQueue(queue, availableNodes, currentNode);
    await this.settings.setJson(
      providerId
        ? providerScopedSettingKey(RUNTIME_NODE_PROXY_ROTATION_SETTINGS_KEY, providerId)
        : RUNTIME_NODE_PROXY_ROTATION_SETTINGS_KEY,
      {
      signature,
      queue: selected.remainingQueue,
      },
    );
    return selected.node;
  }
}

type ClashProxyInfo = {
  all?: unknown[];
  name?: unknown;
  now?: unknown;
  type?: unknown;
};

const CLASH_BUILT_IN_PROXY_NAMES = new Set(["DIRECT", "REJECT", "GLOBAL"]);
const CLASH_GROUP_PROXY_TYPES = new Set([
  "Selector",
  "URLTest",
  "Fallback",
  "LoadBalance",
  "Relay",
]);

function isSelectableLeafProxy(name: string, proxies: Record<string, ClashProxyInfo>): boolean {
  if (CLASH_BUILT_IN_PROXY_NAMES.has(name.toUpperCase())) {
    return false;
  }
  const proxy = proxies[name];
  const type = String(proxy?.type || "").trim();
  return !CLASH_GROUP_PROXY_TYPES.has(type);
}

function isSelectorProxy(proxy: ClashProxyInfo): boolean {
  return String(proxy?.type || "").trim() === "Selector" && Array.isArray(proxy.all);
}

function sortSelectorNames(left: string, right: string): number {
  if (left === "GLOBAL") {
    return 1;
  }
  if (right === "GLOBAL") {
    return -1;
  }
  return left.localeCompare(right, "zh-Hans-CN");
}

const NODE_PROXY_DELAY_TIMEOUT_MS = 5000;
const NODE_PROXY_DELAY_TEST_URL = "https://www.gstatic.com/generate_204";
const NODE_PROXY_HEALTHCHECK_CONCURRENCY = 6;

type AvailableNodeProxy = {
  node: RuntimeNodeProxyItem;
  delayMs: number;
};

function selectFromRotationQueue(
  queue: string[],
  nodes: AvailableNodeProxy[],
  currentNode: string,
): { node: AvailableNodeProxy; remainingQueue: string[] } {
  if (nodes.length === 0) {
    throw new Error("节点代理已启用，但已勾选节点测速全部不可用");
  }
  if (nodes.length === 1) {
    return { node: nodes[0], remainingQueue: [] };
  }

  const names = nodes.map(item => item.node.name);
  const remainingQueue = queue.filter(name => names.includes(name));

  const normalizedCurrentNode = String(currentNode || "").trim();
  let selectedName = remainingQueue[0];
  if (normalizedCurrentNode && remainingQueue.length > 1 && selectedName === normalizedCurrentNode) {
    const alternateIndex = remainingQueue.findIndex(name => name !== normalizedCurrentNode);
    if (alternateIndex > 0) {
      selectedName = remainingQueue[alternateIndex];
      remainingQueue.splice(alternateIndex, 1);
    } else {
      remainingQueue.shift();
    }
  } else {
    remainingQueue.shift();
  }

  return {
    node: nodes.find(item => item.node.name === selectedName) ?? nodes[0],
    remainingQueue,
  };
}

function buildNodeRotationSignature(config: RuntimeNodeProxyConfig, names: string[]): string {
  return JSON.stringify({
    controllerUrl: config.controllerUrl,
    selectors: resolveTargetSelectors(config),
    nodes: [...names].sort(),
  });
}

function normalizeNodeProxyRotationState(value: unknown): NodeProxyRotationState {
  const source = value && typeof value === "object" ? value as Record<string, unknown> : {};
  return {
    signature: String(source.signature || "").trim(),
    queue: Array.isArray(source.queue)
      ? source.queue.map(item => String(item || "").trim()).filter(Boolean)
      : [],
  };
}

function shuffleNodes(names: string[]): string[] {
  const queue = [...names];
  for (let index = queue.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [queue[index], queue[swapIndex]] = [queue[swapIndex], queue[index]];
  }
  return queue;
}

async function filterAvailableNodes(
  config: RuntimeNodeProxyConfig,
  nodes: RuntimeNodeProxyItem[],
): Promise<AvailableNodeProxy[]> {
  const results = await mapWithConcurrency(nodes, NODE_PROXY_HEALTHCHECK_CONCURRENCY, async (node) => {
    const result = await testNodeDelayWithConfig(config, node.name).catch(() => null);
    if (!result?.ok || result.delayMs === null) {
      return null;
    }
    return {
      node,
      delayMs: result.delayMs,
    };
  });
  return results.filter((result): result is AvailableNodeProxy => result !== null);
}

async function testNodeDelayWithConfig(config: RuntimeNodeProxyConfig, name: string): Promise<NodeProxyDelayResult> {
  const query = new URLSearchParams({
    timeout: String(NODE_PROXY_DELAY_TIMEOUT_MS),
    url: NODE_PROXY_DELAY_TEST_URL,
  });
  const result = await clashRequest<{ delay?: unknown }>(
    config,
    `/proxies/${encodeURIComponent(name)}/delay?${query}`,
    { method: "GET" },
  );
  const delayMs = Number(result.delay);
  return {
    name,
    delayMs: Number.isFinite(delayMs) ? delayMs : null,
    ok: Number.isFinite(delayMs),
  };
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let index = 0;
  const workerCount = Math.min(Math.max(1, concurrency), items.length);
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (index < items.length) {
      const currentIndex = index;
      index += 1;
      results[currentIndex] = await mapper(items[currentIndex]);
    }
  }));
  return results;
}

function resolveTargetSelectors(config: RuntimeNodeProxyConfig): string[] {
  const source = Array.isArray(config.selectors) && config.selectors.length > 0
    ? config.selectors
    : [config.selector];
  return [...new Set(source.map(selector => String(selector || "").trim()).filter(Boolean))];
}

async function switchClashNode(config: RuntimeNodeProxyConfig, selector: string, node: RuntimeNodeProxyItem): Promise<void> {
  await clashRequest(config, `/proxies/${encodeURIComponent(selector)}`, {
    method: "PUT",
    body: JSON.stringify({ name: node.name }),
    headers: {
      "Content-Type": "application/json",
    },
  });
}

async function switchAndVerifyClashNode(
  config: RuntimeNodeProxyConfig,
  node: RuntimeNodeProxyItem,
  stats: Pick<NodeProxySelection, "delayMs" | "testedNodes" | "availableNodes">,
): Promise<NodeProxySelection> {
  const selectors = resolveTargetSelectors(config);
  for (const selector of selectors) {
    await switchClashNode(config, selector, node);
    const actual = await getClashSelectorNow(config, selector);
    if (actual !== node.name) {
      throw new Error(`节点代理切换未生效: ${selector} 当前为 ${actual || "未知"}，目标为 ${node.name}`);
    }
  }
  return {
    selector: config.selector,
    selectors,
    node: node.name,
    delayMs: stats.delayMs,
    testedNodes: stats.testedNodes,
    availableNodes: stats.availableNodes,
  };
}

async function getClashSelectorNow(config: RuntimeNodeProxyConfig, selector = config.selector): Promise<string> {
  const data = await clashRequest<{ now?: unknown }>(
    config,
    `/proxies/${encodeURIComponent(selector)}`,
    { method: "GET" },
  );
  return String(data.now || "").trim();
}

async function clashRequest<T>(
  config: RuntimeNodeProxyConfig,
  path: string,
  init: RequestInit,
): Promise<T> {
  const controllerUrl = resolveClashControllerUrl(config.controllerUrl);
  const response = await fetch(`${controllerUrl}${path}`, {
    ...init,
    headers: {
      Accept: "application/json, text/plain, */*",
      ...init.headers,
      ...(config.secret ? { Authorization: `Bearer ${config.secret}` } : {}),
    },
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`Clash 控制接口失败: HTTP ${response.status}${body ? ` ${body.slice(0, 180)}` : ""}`);
  }
  if (response.status === 204) {
    return {} as T;
  }
  return await response.json() as T;
}

export function resolveClashControllerUrl(
  controllerUrl: string,
  options: { dockerRuntime?: boolean; dockerHost?: string } = {},
): string {
  const url = new URL(controllerUrl);
  const dockerRuntime = options.dockerRuntime ?? isDockerRuntime();
  if (dockerRuntime && isLoopbackHost(url.hostname)) {
    url.hostname = options.dockerHost || process.env.NODE_PROXY_DOCKER_HOST || "host.docker.internal";
  }
  return url.toString().replace(/\/$/, "");
}

function isDockerRuntime(): boolean {
  return existsSync("/.dockerenv");
}

function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === "localhost"
    || host === "127.0.0.1"
    || host === "::1"
    || host === "[::1]";
}
