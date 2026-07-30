jest.mock("undici", () => ({
  Agent: jest.fn().mockImplementation(() => ({})),
  ProxyAgent: jest.fn().mockImplementation(() => ({})),
  fetch: jest.fn(),
}));

import { fetch as undiciFetch } from "undici";

import { createSmsBowerProvider, getSmsBowerCountries } from "../../../../src/registration/automation/sms/smsbower";

const mockedFetch = jest.mocked(undiciFetch);

function textResponse(payload: string, ok = true, status = ok ? 200 : 500) {
  return {
    ok,
    status,
    text: jest.fn(async () => payload),
  } as any;
}

function jsonResponse(payload: unknown, ok = true, status = ok ? 200 : 500) {
  return textResponse(JSON.stringify(payload), ok, status);
}

async function flushPromises(count = 3): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    await Promise.resolve();
  }
}

describe("createSmsBowerProvider", () => {
  beforeEach(() => {
    mockedFetch.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("checks SMSBower price and purchases a phone number with documented getNumber parameters", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({
        1: {
          dr: {
            101: {
              count: 4,
              price: 0.07,
              provider_id: 101,
            },
          },
        },
      }))
      .mockResolvedValueOnce(textResponse("ACCESS_NUMBER:act-1:15551234567"));

    const provider = createSmsBowerProvider({ apiKey: "key-1" });
    const activation = await provider.requestPhoneNumber({
      service: "dr",
      country: 1,
      minPrice: 0.01,
      maxPrice: 0.1,
    });

    const actions = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).searchParams.get("action"));
    expect(actions).toEqual(["getPricesV3", "getNumber"]);
    const priceUrl = new URL(String(mockedFetch.mock.calls[0]?.[0]));
    expect(priceUrl.searchParams.get("api_key")).toBe("key-1");
    expect(priceUrl.searchParams.get("service")).toBe("dr");
    expect(priceUrl.searchParams.get("country")).toBe("1");
    const numberUrl = new URL(String(mockedFetch.mock.calls[1]?.[0]));
    expect(numberUrl.origin + numberUrl.pathname).toBe("https://smsbower.page/stubs/handler_api.php");
    expect(numberUrl.searchParams.get("api_key")).toBe("key-1");
    expect(numberUrl.searchParams.get("service")).toBe("dr");
    expect(numberUrl.searchParams.get("country")).toBe("1");
    expect(numberUrl.searchParams.get("minPrice")).toBe("0.01");
    expect(numberUrl.searchParams.get("maxPrice")).toBe("0.1");
    expect(numberUrl.searchParams.get("providerIds")).toBe("101");
    expect(activation).toEqual(expect.objectContaining({
      activationId: "act-1",
      phoneNumber: "15551234567",
      canRequestAnotherSms: true,
    }));
  });

  it("uses getPricesV3 to buy from the cheapest provider inside the configured price range", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({
        33: {
          dr: {
            2266: {
              count: 5,
              price: 0.054,
              provider_id: 2266,
            },
            3253: {
              count: 2359,
              price: 0.016,
              provider_id: 3253,
            },
          },
        },
      }))
      .mockResolvedValueOnce(textResponse("ACCESS_NUMBER:act-1:573001234567"));

    const provider = createSmsBowerProvider({ apiKey: "key-1" });
    const activation = await provider.requestPhoneNumber({
      service: "dr",
      country: 33,
      maxPrice: 0.02,
    });

    const actions = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).searchParams.get("action"));
    expect(actions).toEqual(["getPricesV3", "getNumber"]);
    const priceUrl = new URL(String(mockedFetch.mock.calls[0]?.[0]));
    expect(priceUrl.searchParams.get("service")).toBe("dr");
    expect(priceUrl.searchParams.get("country")).toBe("33");
    const numberUrl = new URL(String(mockedFetch.mock.calls[1]?.[0]));
    expect(numberUrl.searchParams.get("providerIds")).toBe("3253");
    expect(numberUrl.searchParams.get("maxPrice")).toBe("0.02");
    expect(activation).toEqual(expect.objectContaining({
      activationId: "act-1",
      phoneNumber: "573001234567",
    }));
  });

  it("accepts GrizzlySMS direct price payload without provider ids", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({
        46: {
          dr: {
            price: 0.11,
            count: 1913,
          },
        },
      }))
      .mockResolvedValueOnce(textResponse("ACCESS_NUMBER:act-46:15557654321"));

    const provider = createSmsBowerProvider({ apiKey: "key-1", label: "GrizzlySMS" });
    const activation = await provider.requestPhoneNumber({
      service: "dr",
      country: 46,
      minPrice: 0,
      maxPrice: 0.3,
    });

    const actions = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).searchParams.get("action"));
    expect(actions).toEqual(["getPricesV3", "getNumber"]);
    const priceUrl = new URL(String(mockedFetch.mock.calls[0]?.[0]));
    expect(priceUrl.searchParams.get("service")).toBe("dr");
    expect(priceUrl.searchParams.get("country")).toBe("46");
    const numberUrl = new URL(String(mockedFetch.mock.calls[1]?.[0]));
    expect(numberUrl.searchParams.get("providerIds")).toBeNull();
    expect(numberUrl.searchParams.get("maxPrice")).toBe("0.3");
    expect(activation).toEqual(expect.objectContaining({
      activationId: "act-46",
      phoneNumber: "15557654321",
    }));
  });

  it("retries GrizzlySMS getNumber NO_NUMBERS up to ten attempts", async () => {
    jest.useFakeTimers();
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({
        46: {
          dr: {
            price: 0.11,
            count: 1913,
          },
        },
      }));
    for (let index = 0; index < 9; index += 1) {
      mockedFetch.mockResolvedValueOnce(textResponse("NO_NUMBERS"));
    }
    mockedFetch.mockResolvedValueOnce(textResponse("ACCESS_NUMBER:act-46:15557654321"));

    const logger = {
      info: jest.fn(),
      warn: jest.fn(),
    };
    const provider = createSmsBowerProvider({ apiKey: "key-1", label: "GrizzlySMS", logger: logger as any });
    const activationPromise = provider.requestPhoneNumber({
      service: "dr",
      country: 46,
      maxPrice: 0.3,
    });

    await flushPromises();
    for (let index = 0; index < 9; index += 1) {
      await jest.advanceTimersByTimeAsync(1000);
      await flushPromises();
    }

    await expect(activationPromise).resolves.toEqual(expect.objectContaining({
      activationId: "act-46",
      phoneNumber: "15557654321",
    }));
    const getNumberCalls = mockedFetch.mock.calls.filter(([input]) => (
      new URL(String(input)).searchParams.get("action") === "getNumber"
    ));
    expect(getNumberCalls).toHaveLength(10);
    expect(logger.warn).toHaveBeenCalledTimes(9);
    expect(logger.warn).toHaveBeenLastCalledWith("GrizzlySMS getNumber 暂无号码，准备重试", expect.objectContaining({
      attempt: 9,
      maxAttempts: 10,
      delayMs: 1000,
      message: "GrizzlySMS getNumber 请求失败: NO_NUMBERS",
    }));
  });

  it("fails GrizzlySMS getNumber only after ten NO_NUMBERS attempts", async () => {
    jest.useFakeTimers();
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({
        46: {
          dr: {
            price: 0.11,
            count: 1913,
          },
        },
      }));
    for (let index = 0; index < 10; index += 1) {
      mockedFetch.mockResolvedValueOnce(textResponse("NO_NUMBERS"));
    }

    const logger = {
      info: jest.fn(),
      warn: jest.fn(),
    };
    const provider = createSmsBowerProvider({ apiKey: "key-1", label: "GrizzlySMS", logger: logger as any });
    const activationPromise = provider.requestPhoneNumber({
      service: "dr",
      country: 46,
      maxPrice: 0.3,
    });
    const rejection = expect(activationPromise).rejects.toThrow("GrizzlySMS getNumber 请求失败: NO_NUMBERS");

    await flushPromises();
    for (let index = 0; index < 9; index += 1) {
      await jest.advanceTimersByTimeAsync(1000);
      await flushPromises();
    }

    await rejection;
    const getNumberCalls = mockedFetch.mock.calls.filter(([input]) => (
      new URL(String(input)).searchParams.get("action") === "getNumber"
    ));
    expect(getNumberCalls).toHaveLength(10);
    expect(logger.warn).toHaveBeenCalledTimes(9);
  });

  it("falls back to price-only purchase when the selected SMSBower provider has no numbers", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({
        33: {
          dr: {
            3243: {
              count: 142,
              price: 0.016,
              provider_id: 3243,
            },
          },
        },
      }))
      .mockResolvedValueOnce(textResponse("NO_NUMBERS"))
      .mockResolvedValueOnce(textResponse("ACCESS_NUMBER:act-2:573001234568"));

    const logger = {
      info: jest.fn(),
      warn: jest.fn(),
    };
    const provider = createSmsBowerProvider({ apiKey: "key-1", logger: logger as any });
    const activation = await provider.requestPhoneNumber({
      service: "dr",
      country: 33,
      maxPrice: 0.016,
    });

    const actions = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).searchParams.get("action"));
    expect(actions).toEqual(["getPricesV3", "getNumber", "getNumber"]);
    const firstNumberUrl = new URL(String(mockedFetch.mock.calls[1]?.[0]));
    expect(firstNumberUrl.searchParams.get("providerIds")).toBe("3243");
    const fallbackNumberUrl = new URL(String(mockedFetch.mock.calls[2]?.[0]));
    expect(fallbackNumberUrl.searchParams.get("providerIds")).toBeNull();
    expect(fallbackNumberUrl.searchParams.get("maxPrice")).toBe("0.016");
    expect(logger.warn).toHaveBeenCalledWith("SMSBower 指定 provider 暂无号码，改用价格区间自动取号", expect.objectContaining({
      providerIds: "3243",
      maxPrice: 0.016,
      message: "SMSBower getNumber 请求失败: NO_NUMBERS",
    }));
    expect(activation).toEqual(expect.objectContaining({
      activationId: "act-2",
      phoneNumber: "573001234568",
    }));
  });

  it("waits for a STATUS_OK code from getStatus", async () => {
    mockedFetch.mockResolvedValueOnce(textResponse("STATUS_OK:654321"));

    const provider = createSmsBowerProvider({
      apiKey: "key-1",
      pollAttempts: 1,
      pollIntervalMs: 1,
    });

    await expect(provider.waitForVerificationCode("act-1")).resolves.toEqual(expect.objectContaining({
      code: "654321",
      source: "status",
      rawStatus: "STATUS_OK:654321",
    }));

    const statusUrl = new URL(String(mockedFetch.mock.calls[0]?.[0]));
    expect(statusUrl.searchParams.get("action")).toBe("getStatus");
    expect(statusUrl.searchParams.get("id")).toBe("act-1");
  });

  it("maps lifecycle methods to documented setStatus values", async () => {
    mockedFetch
      .mockResolvedValueOnce(textResponse("ACCESS_READY"))
      .mockResolvedValueOnce(textResponse("ACCESS_RETRY_GET"))
      .mockResolvedValueOnce(textResponse("ACCESS_ACTIVATION"))
      .mockResolvedValueOnce(textResponse("ACCESS_CANCEL"));

    const provider = createSmsBowerProvider({ apiKey: "key-1" });

    await expect(provider.markActivationReady("act-1")).resolves.toBe("ACCESS_READY");
    await expect(provider.requestAnotherSms("act-1")).resolves.toBe("ACCESS_RETRY_GET");
    await expect(provider.completeActivation("act-1")).resolves.toBe("ACCESS_ACTIVATION");
    await expect(provider.cancelAndWithdraw("act-1")).resolves.toBe("ACCESS_CANCEL");

    const statuses = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).searchParams.get("status"));
    expect(statuses).toEqual(["1", "3", "6", "8"]);
  });

  it("restores an active SMSBower activation by checking getStatus", async () => {
    mockedFetch.mockResolvedValueOnce(textResponse("STATUS_WAIT_CODE"));

    const provider = createSmsBowerProvider({ apiKey: "key-1" });

    await expect(provider.restoreActivation?.({
      activationId: "act-bound",
      phoneNumber: "+573181231372",
    })).resolves.toEqual(expect.objectContaining({
      activationId: "act-bound",
      phoneNumber: "573181231372",
      reusedExisting: true,
      requiresAnotherSms: true,
      canRequestAnotherSms: true,
    }));

    const statusUrl = new URL(String(mockedFetch.mock.calls[0]?.[0]));
    expect(statusUrl.searchParams.get("action")).toBe("getStatus");
    expect(statusUrl.searchParams.get("id")).toBe("act-bound");
  });

  it("does not restore inactive SMSBower activations", async () => {
    mockedFetch.mockResolvedValueOnce(textResponse("NO_ACTIVATION"));

    const provider = createSmsBowerProvider({ apiKey: "key-1" });

    await expect(provider.restoreActivation?.({
      activationId: "act-missing",
      phoneNumber: "573181231372",
    })).resolves.toBeNull();
  });

  it("reads SMSBower countries from getCountries and normalizes documented country fields", async () => {
    mockedFetch.mockResolvedValueOnce(jsonResponse([
      {
        id: 69,
        title: "United States",
        iso: "US",
        prefix: 1,
      },
      {
        id: 352,
        title: "United States (virtual)",
        iso: "UV",
        prefix: "1",
      },
    ]));

    await expect(getSmsBowerCountries({ apiKey: "key-1" })).resolves.toEqual([
      {
        id: 69,
        rus: "",
        eng: "United States",
        chn: "",
        name: "United States",
        shortName: "US",
        cc: "1",
        visible: true,
        retry: true,
        disabled: false,
      },
      {
        id: 352,
        rus: "",
        eng: "United States (virtual)",
        chn: "",
        name: "United States (virtual)",
        shortName: "UV",
        cc: "1",
        visible: true,
        retry: true,
        disabled: false,
      },
    ]);

    const requestedUrl = new URL(String(mockedFetch.mock.calls[0]?.[0]));
    expect(requestedUrl.searchParams.get("action")).toBe("getCountries");
  });
});
