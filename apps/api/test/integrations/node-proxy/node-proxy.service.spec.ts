import { NodeProxyService, resolveClashControllerUrl } from "../../../src/integrations/node-proxy/node-proxy.service";

describe("NodeProxyService", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  function createSettings(config: Record<string, unknown>, store: Record<string, unknown> = {}) {
    return {
      getJson: jest.fn(async (key: string, fallback: unknown) => {
        if (key === "runtime_node_proxy_config") {
          return config;
        }
        return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : fallback;
      }),
      setJson: jest.fn(async (key: string, value: unknown) => {
        store[key] = value;
      }),
    };
  }

  it("lists only leaf proxy nodes from the selected Clash selector", async () => {
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        proxies: {
          GLOBAL: {
            type: "Selector",
            all: [
              "DIRECT",
              "REJECT",
              "Auto",
              "HK 01",
              "US 01",
              "Fallback",
            ],
          },
          Auto: { type: "URLTest", all: ["HK 01", "US 01"] },
          Fallback: { type: "Fallback", all: ["HK 01", "US 01"] },
          "HK 01": { type: "Shadowsocks" },
          "US 01": { type: "Vmess" },
        },
      }),
    } as Response);
    const service = new NodeProxyService({} as any);

    const nodes = await service.listClashNodes({
      controllerUrl: "http://127.0.0.1:9090",
      secret: "secret",
      selector: "GLOBAL",
    });

    expect(nodes).toEqual([
      { name: "HK 01", enabled: true },
      { name: "US 01", enabled: true },
    ]);
    expect(fetchMock).toHaveBeenCalledWith("http://127.0.0.1:9090/proxies", expect.objectContaining({
      method: "GET",
      headers: expect.objectContaining({
        Authorization: "Bearer secret",
      }),
    }));
  });

  it("tests checked nodes before switching and only chooses an available node", async () => {
    const settings = createSettings({
      enabled: true,
      controllerUrl: "http://127.0.0.1:9090",
      secret: "",
      selector: "GLOBAL",
      selectors: ["GLOBAL"],
      nodes: [
        { name: "HK 01", enabled: true },
        { name: "US 01", enabled: true },
        { name: "JP 01", enabled: false },
      ],
    });
    const fetchMock = jest.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      const href = String(url);
      if (href.includes("/proxies/HK%2001/delay")) {
        return {
          ok: false,
          status: 504,
          text: async () => "timeout",
        } as Response;
      }
      if (href.includes("/proxies/US%2001/delay")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ delay: 180 }),
        } as Response;
      }
      if (href.endsWith("/proxies/GLOBAL")) {
        if (init?.method === "GET") {
          return {
            ok: true,
            status: 200,
            json: async () => ({ now: "US 01" }),
          } as Response;
        }
        expect(init?.method).toBe("PUT");
        expect(JSON.parse(String(init?.body))).toEqual({ name: "US 01" });
        return {
          ok: true,
          status: 204,
        } as Response;
      }
      throw new Error(`unexpected fetch: ${href}`);
    });
    const service = new NodeProxyService(settings as any);

    const selection = await service.activateRandomNode();

    expect(selection).toEqual({
      selector: "GLOBAL",
      selectors: ["GLOBAL"],
      node: "US 01",
      delayMs: 180,
      testedNodes: 2,
      availableNodes: 1,
    });
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it("keeps a direct connection when no proxy node is selected", async () => {
    const settings = createSettings({
      enabled: true,
      controllerUrl: "http://127.0.0.1:9090",
      secret: "",
      selector: "GLOBAL",
      selectors: ["GLOBAL"],
      nodes: [
        { name: "HK 01", enabled: false },
        { name: "US 01", enabled: false },
      ],
    });
    const fetchMock = jest.spyOn(globalThis, "fetch");
    const service = new NodeProxyService(settings as any);

    await expect(service.activateRandomNode()).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports whether a node is currently checked", async () => {
    const settings = createSettings({
      enabled: true,
      controllerUrl: "http://127.0.0.1:9090",
      secret: "",
      selector: "GLOBAL",
      nodes: [
        { name: "US 01", enabled: true },
        { name: "DE 01", enabled: false },
      ],
    });
    const service = new NodeProxyService(settings as any);

    await expect(service.isNodeSelected("US 01")).resolves.toBe(true);
    await expect(service.isNodeSelected("DE 01")).resolves.toBe(false);
    await expect(service.isNodeSelected("")).resolves.toBe(false);
  });

  it("does not choose the current Clash node when another checked node is available", async () => {
    const settings = createSettings({
      enabled: true,
      controllerUrl: "http://127.0.0.1:9090",
      secret: "",
      selector: "OpenAI",
      selectors: ["OpenAI"],
      nodes: [
        { name: "US 01", enabled: true },
        { name: "JP 01", enabled: true },
      ],
    });
    jest.spyOn(Math, "random").mockReturnValue(0);
    let selectorReads = 0;
    const fetchMock = jest.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      const href = String(url);
      if (href.includes("/proxies/US%2001/delay") || href.includes("/proxies/JP%2001/delay")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ delay: 180 }),
        } as Response;
      }
      if (href.endsWith("/proxies/OpenAI")) {
        if (init?.method === "GET") {
          selectorReads += 1;
          return {
            ok: true,
            status: 200,
            json: async () => ({ now: selectorReads === 1 ? "US 01" : "JP 01" }),
          } as Response;
        }
        expect(JSON.parse(String(init?.body))).toEqual({ name: "JP 01" });
        return {
          ok: true,
          status: 204,
        } as Response;
      }
      throw new Error(`unexpected fetch: ${href}`);
    });
    const service = new NodeProxyService(settings as any);

    const selection = await service.activateRandomNode();

    expect(selection?.node).toBe("JP 01");
    expect(fetchMock).toHaveBeenCalledWith("http://127.0.0.1:9090/proxies/OpenAI", expect.objectContaining({
      method: "PUT",
      body: JSON.stringify({ name: "JP 01" }),
    }));
  });

  it("spreads random node selection across all available nodes before repeating", async () => {
    const settings = createSettings({
      enabled: true,
      controllerUrl: "http://127.0.0.1:9090",
      secret: "",
      selector: "OpenAI",
      selectors: ["OpenAI"],
      nodes: [
        { name: "US 01", enabled: true },
        { name: "JP 01", enabled: true },
        { name: "HK 01", enabled: true },
      ],
    });
    const selectedNodes: string[] = [];
    let currentNode = "";
    jest.spyOn(Math, "random").mockReturnValue(0);
    jest.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      const href = String(url);
      if (
        href.includes("/proxies/US%2001/delay")
        || href.includes("/proxies/JP%2001/delay")
        || href.includes("/proxies/HK%2001/delay")
      ) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ delay: 180 }),
        } as Response;
      }
      if (href.endsWith("/proxies/OpenAI")) {
        if (init?.method === "GET") {
          return {
            ok: true,
            status: 200,
            json: async () => ({ now: currentNode }),
          } as Response;
        }
        currentNode = JSON.parse(String(init?.body)).name;
        selectedNodes.push(currentNode);
        return {
          ok: true,
          status: 204,
        } as Response;
      }
      throw new Error(`unexpected fetch: ${href}`);
    });
    const service = new NodeProxyService(settings as any);

    await service.activateRandomNode();
    await service.activateRandomNode();
    await service.activateRandomNode();

    expect(new Set(selectedNodes)).toEqual(new Set(["US 01", "JP 01", "HK 01"]));
  });

  it("keeps rotation state across service instances so checked nodes are not reshuffled from the start", async () => {
    const config = {
      enabled: true,
      controllerUrl: "http://127.0.0.1:9090",
      secret: "",
      selector: "OpenAI",
      selectors: ["OpenAI"],
      nodes: [
        { name: "US 01", enabled: true },
        { name: "JP 01", enabled: true },
        { name: "KR 01", enabled: true },
      ],
    };
    const store: Record<string, unknown> = {};
    const settings = createSettings(config, store);
    const selectedNodes: string[] = [];
    let currentNode = "";
    jest.spyOn(Math, "random").mockReturnValue(0);
    jest.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      const href = String(url);
      if (
        href.includes("/proxies/US%2001/delay")
        || href.includes("/proxies/JP%2001/delay")
        || href.includes("/proxies/KR%2001/delay")
      ) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ delay: 180 }),
        } as Response;
      }
      if (href.endsWith("/proxies/OpenAI")) {
        if (init?.method === "GET") {
          return {
            ok: true,
            status: 200,
            json: async () => ({ now: currentNode }),
          } as Response;
        }
        currentNode = JSON.parse(String(init?.body)).name;
        selectedNodes.push(currentNode);
        return {
          ok: true,
          status: 204,
        } as Response;
      }
      throw new Error(`unexpected fetch: ${href}`);
    });

    await new NodeProxyService(settings as any).activateRandomNode();
    await new NodeProxyService(settings as any).activateRandomNode();
    await new NodeProxyService(settings as any).activateRandomNode();

    expect(selectedNodes).toEqual(["JP 01", "KR 01", "US 01"]);
  });

  it("applies the selected node to every configured Clash selector", async () => {
    const settings = createSettings({
      enabled: true,
      controllerUrl: "http://127.0.0.1:9090",
      secret: "",
      selector: "OpenAI",
      selectors: ["OpenAI", "Fallback"],
      nodes: [{ name: "US 01", enabled: true }],
    });
    const reads: Record<string, number> = {};
    const fetchMock = jest.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      const href = String(url);
      if (href.includes("/proxies/US%2001/delay")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ delay: 180 }),
        } as Response;
      }
      if (href.endsWith("/proxies/OpenAI") || href.endsWith("/proxies/Fallback")) {
        if (init?.method === "GET") {
          reads[href] = (reads[href] || 0) + 1;
          return {
            ok: true,
            status: 200,
            json: async () => ({ now: reads[href] === 1 && href.endsWith("/proxies/OpenAI") ? "JP 01" : "US 01" }),
          } as Response;
        }
        expect(JSON.parse(String(init?.body))).toEqual({ name: "US 01" });
        return {
          ok: true,
          status: 204,
        } as Response;
      }
      throw new Error(`unexpected fetch: ${href}`);
    });
    const service = new NodeProxyService(settings as any);

    const selection = await service.activateRandomNode();

    expect(selection?.selectors).toEqual(["OpenAI", "Fallback"]);
    expect(fetchMock).toHaveBeenCalledWith("http://127.0.0.1:9090/proxies/OpenAI", expect.objectContaining({
      method: "PUT",
      body: JSON.stringify({ name: "US 01" }),
    }));
    expect(fetchMock).toHaveBeenCalledWith("http://127.0.0.1:9090/proxies/Fallback", expect.objectContaining({
      method: "PUT",
      body: JSON.stringify({ name: "US 01" }),
    }));
  });

  it("lists selectable Clash selectors", async () => {
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        proxies: {
          GLOBAL: { name: "GLOBAL", type: "Selector", now: "US 01", all: ["US 01"] },
          OpenAI: { name: "OpenAI", type: "Selector", now: "JP 01", all: ["JP 01"] },
          Auto: { name: "Auto", type: "URLTest", now: "US 01", all: ["US 01"] },
          "US 01": { name: "US 01", type: "Vmess" },
        },
      }),
    } as Response);
    const service = new NodeProxyService({} as any);

    const selectors = await service.listClashSelectors({
      controllerUrl: "http://127.0.0.1:9090",
      secret: "secret",
    });

    expect(selectors).toEqual([
      { name: "OpenAI", now: "JP 01", type: "Selector" },
      { name: "GLOBAL", now: "US 01", type: "Selector" },
    ]);
    expect(fetchMock).toHaveBeenCalledWith("http://127.0.0.1:9090/proxies", expect.objectContaining({
      method: "GET",
      headers: expect.objectContaining({
        Authorization: "Bearer secret",
      }),
    }));
  });

  it("fails when Clash does not apply the selected node", async () => {
    const settings = createSettings({
      enabled: true,
      controllerUrl: "http://127.0.0.1:9090",
      secret: "",
      selector: "OpenAI",
      selectors: ["OpenAI"],
      nodes: [{ name: "US 01", enabled: true }],
    });
    jest.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      const href = String(url);
      if (href.includes("/proxies/US%2001/delay")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ delay: 180 }),
        } as Response;
      }
      if (href.endsWith("/proxies/OpenAI")) {
        if (init?.method === "GET") {
          return {
            ok: true,
            status: 200,
            json: async () => ({ now: "JP 01" }),
          } as Response;
        }
        return {
          ok: true,
          status: 204,
        } as Response;
      }
      throw new Error(`unexpected fetch: ${href}`);
    });
    const service = new NodeProxyService(settings as any);

    await expect(service.activateRandomNode()).rejects.toThrow("节点代理切换未生效");
  });

  it("fails before switching when every checked node is unavailable", async () => {
    const settings = createSettings({
      enabled: true,
      controllerUrl: "http://127.0.0.1:9090",
      secret: "",
      selector: "GLOBAL",
      selectors: ["GLOBAL"],
      nodes: [
        { name: "HK 01", enabled: true },
        { name: "US 01", enabled: true },
      ],
    });
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: false,
      status: 504,
      text: async () => "timeout",
    } as Response);
    const service = new NodeProxyService(settings as any);

    await expect(service.activateRandomNode()).rejects.toThrow("已勾选节点测速全部不可用");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).not.toHaveBeenCalledWith("http://127.0.0.1:9090/proxies/GLOBAL", expect.anything());
  });

  it("rewrites loopback Clash controller URLs to the Docker host inside containers", () => {
    expect(resolveClashControllerUrl("http://127.0.0.1:9090", { dockerRuntime: true })).toBe("http://host.docker.internal:9090");
    expect(resolveClashControllerUrl("http://localhost:9090/", { dockerRuntime: true, dockerHost: "172.17.0.1" })).toBe("http://172.17.0.1:9090");
    expect(resolveClashControllerUrl("http://192.168.1.20:9090", { dockerRuntime: true })).toBe("http://192.168.1.20:9090");
    expect(resolveClashControllerUrl("http://127.0.0.1:9090", { dockerRuntime: false })).toBe("http://127.0.0.1:9090");
  });
});
