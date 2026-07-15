jest.mock("undici", () => ({
  Agent: jest.fn().mockImplementation(() => ({})),
  ProxyAgent: jest.fn().mockImplementation(() => ({})),
  fetch: jest.fn(),
}));

import { fetch as undiciFetch } from "undici";

import {
  createHeroSmsProvider,
  getHeroSmsCountries,
  getHeroSmsOperators,
} from "../../../../src/registration/automation/sms/hero-sms";

const mockedFetch = jest.mocked(undiciFetch);

function jsonResponse(payload: unknown, ok = true, status = ok ? 200 : 500) {
  return {
    ok,
    status,
    text: jest.fn(async () => JSON.stringify(payload)),
  } as any;
}

async function flushMicrotasks(turns = 8): Promise<void> {
  for (let index = 0; index < turns; index += 1) {
    await Promise.resolve();
  }
}

function offersResponse(
  service: string,
  country: number,
  priceMap: Record<string, number>,
) {
  return jsonResponse({
    data: {
      [service]: {
        [country]: {
          prices: {
            default: 0.05,
            retail: 0.05,
            min: 0.045,
          },
          counts: {
            total: Object.values(priceMap).reduce((sum, count) => sum + count, 0),
            physical: Object.values(priceMap).reduce((sum, count) => sum + count, 0),
            defaultPrice: 0,
          },
          map: priceMap,
        },
      },
    },
  });
}

describe("createHeroSmsProvider", () => {
  beforeEach(() => {
    mockedFetch.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("requests phone numbers with HeroSMS getNumberV2 parameters when no active purchase can be reused", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({ status: "success", data: [] }))
      .mockResolvedValueOnce(offersResponse("dr", 52, { "0.0500": 10 }))
      .mockResolvedValueOnce(jsonResponse({
        activationId: "act-1",
        phoneNumber: "15551234567",
        activationEndTime: "2026-04-29 12:00:00",
        canGetAnotherSms: "1",
      }));

    const provider = createHeroSmsProvider({ apiKey: "key-1" });
    const activation = await provider.requestPhoneNumber({
      service: "dr",
      country: 52,
      minPrice: 0.01,
      maxPrice: 0.05,
    });

    const actions = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).searchParams.get("action"));
    expect(actions).toEqual(["getActiveActivations", null, "getNumberV2"]);
    const priceUrl = new URL(String(mockedFetch.mock.calls[1]?.[0]));
    expect(priceUrl.pathname).toBe("/api/v1/activations/offers");
    expect(priceUrl.searchParams.get("services")).toBe("dr");
    expect(priceUrl.searchParams.get("countries")).toBe("52");
    expect(mockedFetch.mock.calls[1]?.[1]).toEqual(expect.objectContaining({
      headers: expect.objectContaining({
        Authorization: "ApiKey key-1",
      }),
    }));
    const requestedUrl = new URL(String(mockedFetch.mock.calls[2]?.[0]));
    expect(requestedUrl.searchParams.get("api_key")).toBe("key-1");
    expect(requestedUrl.searchParams.get("service")).toBe("dr");
    expect(requestedUrl.searchParams.get("country")).toBe("52");
    expect(requestedUrl.searchParams.get("maxPrice")).toBe("0.05");
    expect(requestedUrl.searchParams.get("fixedPrice")).toBe("true");
    expect(activation).toEqual(expect.objectContaining({
      activationId: "act-1",
      phoneNumber: "15551234567",
      canRequestAnotherSms: true,
    }));
  });

  it("selects the cheapest available HeroSMS price inside the configured range", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({ status: "success", data: [] }))
      .mockResolvedValueOnce(offersResponse("dr", 182, {
        "0.1100": 4,
        "0.0900": 7,
        "0.3000": 3,
      }))
      .mockResolvedValueOnce(jsonResponse({
        activationId: "act-1",
        phoneNumber: "819012345678",
      }));

    const provider = createHeroSmsProvider({ apiKey: "key-1" });
    await expect(provider.requestPhoneNumber({
      service: "dr",
      country: 182,
      minPrice: 0.06,
      maxPrice: 0.3,
    })).resolves.toEqual(expect.objectContaining({
      activationId: "act-1",
      phoneNumber: "819012345678",
    }));

    const requestedUrl = new URL(String(mockedFetch.mock.calls[2]?.[0]));
    expect(requestedUrl.searchParams.get("action")).toBe("getNumberV2");
    expect(requestedUrl.searchParams.get("maxPrice")).toBe("0.09");
    expect(requestedUrl.searchParams.get("fixedPrice")).toBe("true");
  });

  it("uses selected operator offers for price filtering and getNumberV2 requests", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({ status: "success", data: [] }))
      .mockResolvedValueOnce(jsonResponse({
        data: {
          dr: {
            operators: [
              {
                name: "lycamobile",
                localName: "Lycamobile",
                activationsCount: 4,
                countPhysical: 4,
                freePriceOffers: { "0.0150": 3 },
              },
              {
                name: "ee",
                localName: "EE",
                activationsCount: 2,
                countPhysical: 2,
                freePriceOffers: { "0.0190": 2 },
              },
            ],
          },
        },
      }))
      .mockResolvedValueOnce(jsonResponse({
        activationId: "act-1",
        phoneNumber: "447700900123",
      }));

    const provider = createHeroSmsProvider({ apiKey: "key-1" });
    await expect(provider.requestPhoneNumber({
      service: "dr",
      country: 16,
      operator: "lycamobile,ee",
      minPrice: 0,
      maxPrice: 0.02,
    })).resolves.toEqual(expect.objectContaining({
      activationId: "act-1",
      phoneNumber: "447700900123",
    }));

    const requestNames = mockedFetch.mock.calls.map(([input]) => {
      const url = new URL(String(input));
      return url.searchParams.get("action") ?? url.pathname;
    });
    expect(requestNames).toEqual(["getActiveActivations", "/api/v1/left-menu/service/dr/country/16/offers", "getNumberV2"]);
    const requestedUrl = new URL(String(mockedFetch.mock.calls[2]?.[0]));
    expect(requestedUrl.searchParams.get("operator")).toBe("lycamobile,ee");
    expect(requestedUrl.searchParams.get("maxPrice")).toBe("0.015");
    expect(requestedUrl.searchParams.get("fixedPrice")).toBe("true");
  });

  it("fails before price filtering and purchase when the configured HeroSMS operator is unavailable", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({ status: "success", data: [] }))
      .mockResolvedValueOnce(jsonResponse({
        data: {
          dr: {
            operators: [
              {
                name: "ee",
                localName: "EE",
                activationsCount: 2,
                countPhysical: 2,
                freePriceOffers: { "0.0190": 2 },
              },
            ],
          },
        },
      }));

    const provider = createHeroSmsProvider({ apiKey: "key-1" });
    await expect(provider.requestPhoneNumber({
      service: "dr",
      country: 16,
      operator: "lycamobile",
      minPrice: 0,
      maxPrice: 0.02,
    })).rejects.toThrow("HeroSMS left-menu 未找到指定运营商");

    const requestNames = mockedFetch.mock.calls.map(([input]) => {
      const url = new URL(String(input));
      return url.searchParams.get("action") ?? url.pathname;
    });
    expect(requestNames).toEqual(["getActiveActivations", "/api/v1/left-menu/service/dr/country/16/offers"]);
  });

  it("uses selected operator offers even when no global price range is configured", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({ status: "success", data: [] }))
      .mockResolvedValueOnce(jsonResponse({
        data: {
          dr: {
            operators: [
              {
                name: "lycamobile",
                localName: "Lycamobile",
                activationsCount: 4,
                countPhysical: 4,
                freePriceOffers: { "0.0150": 3 },
              },
            ],
          },
        },
      }))
      .mockResolvedValueOnce(jsonResponse({
        activationId: "act-1",
        phoneNumber: "447700900123",
      }));

    const provider = createHeroSmsProvider({ apiKey: "key-1" });
    await expect(provider.requestPhoneNumber({
      service: "dr",
      country: 16,
      operator: "lycamobile",
    })).resolves.toEqual(expect.objectContaining({
      activationId: "act-1",
      phoneNumber: "447700900123",
    }));

    const requestNames = mockedFetch.mock.calls.map(([input]) => {
      const url = new URL(String(input));
      return url.searchParams.get("action") ?? url.pathname;
    });
    expect(requestNames).toEqual(["getActiveActivations", "/api/v1/left-menu/service/dr/country/16/offers", "getNumberV2"]);
    const requestedUrl = new URL(String(mockedFetch.mock.calls[2]?.[0]));
    expect(requestedUrl.searchParams.get("operator")).toBe("lycamobile");
    expect(requestedUrl.searchParams.get("maxPrice")).toBe("0.015");
    expect(requestedUrl.searchParams.get("fixedPrice")).toBe("true");
  });

  it("reads HeroSMS countries from getCountries and marks disabled entries", async () => {
    mockedFetch.mockResolvedValueOnce(jsonResponse([
      { id: 52, rus: "Таиланд", eng: "Thailand", chn: "泰国", visible: 1, retry: 1 },
      { id: 999, rus: "Disabled", eng: "Disabled", chn: "禁用", visible: 0, retry: 1 },
    ]));

    await expect(getHeroSmsCountries({ apiKey: "key-1" })).resolves.toEqual([
      {
        id: 52,
        rus: "Таиланд",
        eng: "Thailand",
        chn: "泰国",
        visible: true,
        retry: true,
        disabled: false,
      },
      {
        id: 999,
        rus: "Disabled",
        eng: "Disabled",
        chn: "禁用",
        visible: false,
        retry: true,
        disabled: true,
      },
    ]);

    const requestedUrl = new URL(String(mockedFetch.mock.calls[0]?.[0]));
    expect(requestedUrl.searchParams.get("action")).toBe("getCountries");
  });

  it("reads HeroSMS operators from left-menu offers and marks zero-count operators disabled", async () => {
    mockedFetch.mockResolvedValueOnce(jsonResponse({
      data: {
        dr: {
          operators: [
            {
              name: "truemove",
              localName: "TrueMove H",
              activationsCount: 0,
              countPhysical: 0,
              freePriceOffers: null,
            },
            {
              name: "any",
              localName: "任何操作员",
              activationsCount: 761,
              countPhysical: 0,
              freePriceOffers: { "0.1183": 761 },
            },
            {
              name: "rent_only",
              localName: "Rent Only",
              activationsCount: 0,
              countPhysical: 0,
              freePriceOffers: null,
              rentOffers: { "0": { "168": { count: 6, price: 2.5 } } },
            },
          ],
        },
      },
    }));

    await expect(getHeroSmsOperators({ apiKey: "key-1" }, {
      service: "dr",
      country: 52,
    })).resolves.toEqual([
      {
        name: "truemove",
        localName: "TrueMove H",
        availableCount: 0,
        disabled: true,
      },
      {
        name: "any",
        localName: "任何操作员",
        availableCount: 761,
        disabled: false,
      },
      {
        name: "rent_only",
        localName: "Rent Only",
        availableCount: 0,
        disabled: true,
      },
    ]);

    const requestedUrl = new URL(String(mockedFetch.mock.calls[0]?.[0]));
    expect(requestedUrl.pathname).toBe("/api/v1/left-menu/service/dr/country/52/offers");
  });

  it("returns an empty operator list when left-menu has no stock metadata", async () => {
    mockedFetch.mockResolvedValueOnce(jsonResponse({ data: {} }));

    await expect(getHeroSmsOperators({ apiKey: "key-1" }, {
      service: "dr",
      country: 78,
    })).resolves.toEqual([]);
    expect(mockedFetch).toHaveBeenCalledTimes(1);
  });

  it("waits and retries when no HeroSMS price is available inside the configured range", async () => {
    jest.useFakeTimers();
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({ status: "success", data: [] }))
      .mockResolvedValueOnce(offersResponse("dr", 182, { "0.5000": 10 }))
      .mockResolvedValueOnce(offersResponse("dr", 182, { "0.0800": 2 }))
      .mockResolvedValueOnce(jsonResponse({
        activationId: "act-1",
        phoneNumber: "819012345678",
      }));

    const provider = createHeroSmsProvider({ apiKey: "key-1" });
    const activationPromise = provider.requestPhoneNumber({
      service: "dr",
      country: 182,
      minPrice: 0.03,
      maxPrice: 0.1,
    });

    await flushMicrotasks();
    expect(mockedFetch).toHaveBeenCalledTimes(2);

    await jest.advanceTimersByTimeAsync(5000);
    await expect(activationPromise).resolves.toEqual(expect.objectContaining({
      activationId: "act-1",
      phoneNumber: "819012345678",
    }));

    const requestNames = mockedFetch.mock.calls.map(([input]) => {
      const url = new URL(String(input));
      return url.searchParams.get("action") ?? url.pathname;
    });
    expect(requestNames).toEqual([
      "getActiveActivations",
      "/api/v1/activations/offers",
      "/api/v1/activations/offers",
      "getNumberV2",
    ]);
  });

  it("selects the lowest available HeroSMS offer price inside the configured range", async () => {
    jest.useFakeTimers();
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({ status: "success", data: [] }))
      .mockResolvedValueOnce(offersResponse("dr", 52, {
        "0.5883": 1000,
        "0.2709": 999,
        "0.1183": 828,
        "0.0942": 72,
      }))
      .mockResolvedValueOnce(jsonResponse({
        activationId: "act-1",
        phoneNumber: "66938145475",
        activationCost: 0.0942,
      }));

    const provider = createHeroSmsProvider({ apiKey: "key-1" });
    await expect(provider.requestPhoneNumber({
      service: "dr",
      country: 52,
      minPrice: 0,
      maxPrice: 0.1,
    })).resolves.toEqual(expect.objectContaining({
      activationId: "act-1",
      phoneNumber: "66938145475",
    }));

    const actions = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).searchParams.get("action"));
    expect(actions).toEqual(["getActiveActivations", null, "getNumberV2"]);
    const requestedUrl = new URL(String(mockedFetch.mock.calls[2]?.[0]));
    expect(requestedUrl.searchParams.get("maxPrice")).toBe("0.0942");
    expect(requestedUrl.searchParams.get("fixedPrice")).toBe("true");
  });

  it("tries the next HeroSMS offer price in the same retry round when the cheapest fixed price has no numbers", async () => {
    jest.useFakeTimers();
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({ status: "success", data: [] }))
      .mockResolvedValueOnce(offersResponse("dr", 52, {
        "0.1000": 10,
        "0.2000": 20,
      }))
      .mockResolvedValueOnce(jsonResponse("NO_NUMBERS"))
      .mockResolvedValueOnce(jsonResponse({
        activationId: "act-1",
        phoneNumber: "15551234567",
      }));

    const provider = createHeroSmsProvider({ apiKey: "key-1" });
    const activationPromise = provider.requestPhoneNumber({
      service: "dr",
      country: 52,
      minPrice: 0.1,
      maxPrice: 0.3,
    });

    await flushMicrotasks();
    await expect(activationPromise).resolves.toEqual(expect.objectContaining({
      activationId: "act-1",
      phoneNumber: "15551234567",
    }));

    const getNumberUrls = mockedFetch.mock.calls
      .map(([input]) => new URL(String(input)))
      .filter(url => url.searchParams.get("action") === "getNumberV2");
    expect(getNumberUrls.map(url => url.searchParams.get("maxPrice"))).toEqual(["0.1", "0.2"]);
    expect(getNumberUrls.map(url => url.searchParams.get("fixedPrice"))).toEqual(["true", "true"]);
  });

  it("does not buy when no HeroSMS offer price is inside the configured range", async () => {
    jest.useFakeTimers();
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({ status: "success", data: [] }))
      .mockResolvedValue(offersResponse("dr", 52, {
        "0.1105": 198,
        "0.1183": 828,
      }));

    const provider = createHeroSmsProvider({ apiKey: "key-1" });
    const activationPromise = provider.requestPhoneNumber({
      service: "dr",
      country: 52,
      minPrice: 0,
      maxPrice: 0.1,
    });

    await flushMicrotasks();
    await jest.advanceTimersByTimeAsync(5000);
    await flushMicrotasks();

    const actions = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).searchParams.get("action"));
    expect(actions).toEqual(["getActiveActivations", null, null]);
    expect(actions).not.toContain("getNumberV2");

    const expectation = expect(activationPromise).rejects.toThrow("HeroSMS getNumberV2 取号超时");
    await jest.advanceTimersByTimeAsync(120000);
    await expectation;
    const finalActions = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).searchParams.get("action"));
    expect(finalActions).not.toContain("getNumberV2");
  });

  it("reuses an active HeroSMS purchase before requesting a new number", async () => {
    mockedFetch.mockResolvedValueOnce(jsonResponse({
      status: "success",
      data: [{
        activationId: "act-existing",
        phoneNumber: "+15557654321",
        serviceCode: "dr",
        countryCode: 52,
        activationStatus: "1",
        activationEndTime: "2099-04-29 12:00:00",
        canGetAnotherSms: "1",
      }],
    }));

    const provider = createHeroSmsProvider({ apiKey: "key-1" });
    const activation = await provider.requestPhoneNumber({
      service: "dr",
      country: 52,
      maxPrice: 0.05,
      fixedPrice: true,
    });

    const actions = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).searchParams.get("action"));
    expect(actions).toEqual(["getActiveActivations"]);
    expect(activation).toEqual(expect.objectContaining({
      activationId: "act-existing",
      phoneNumber: "15557654321",
      reusedExisting: true,
      canRequestAnotherSms: true,
    }));
  });

  it("does not reuse an active HeroSMS purchase from a different configured operator", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({
        status: "success",
        data: [{
          activationId: "act-existing",
          phoneNumber: "+447700900123",
          serviceCode: "dr",
          countryCode: 16,
          activationOperator: "ee",
          activationStatus: "1",
          activationEndTime: "2099-04-29 12:00:00",
          canGetAnotherSms: "1",
        }],
      }))
      .mockResolvedValueOnce(jsonResponse({
        data: {
          dr: {
            operators: [
              {
                name: "lycamobile",
                localName: "Lycamobile",
                activationsCount: 4,
                countPhysical: 4,
                freePriceOffers: { "0.0150": 3 },
              },
            ],
          },
        },
      }))
      .mockResolvedValueOnce(jsonResponse({
        activationId: "act-next",
        phoneNumber: "447700900456",
      }));

    const provider = createHeroSmsProvider({ apiKey: "key-1" });
    const activation = await provider.requestPhoneNumber({
      service: "dr",
      country: 16,
      operator: "lycamobile",
      maxPrice: 0.02,
    });

    const requestNames = mockedFetch.mock.calls.map(([input]) => {
      const url = new URL(String(input));
      return url.searchParams.get("action") ?? url.pathname;
    });
    expect(requestNames).toEqual(["getActiveActivations", "/api/v1/left-menu/service/dr/country/16/offers", "getNumberV2"]);
    expect(activation).toEqual(expect.objectContaining({
      activationId: "act-next",
      phoneNumber: "447700900456",
    }));
  });

  it("does not reuse an activation that is waiting for delayed cancellation", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({
        title: "EARLY_CANCEL_DENIED",
        details: "Activation cannot be cancelled at this time. Minimum activation period must pass.",
      }, false, 409))
      .mockResolvedValueOnce(jsonResponse({
        status: "success",
        data: [{
          activationId: "act-used",
          phoneNumber: "+15557654321",
          serviceCode: "dr",
          countryCode: 52,
          activationStatus: "1",
          activationEndTime: "2099-04-29 12:00:00",
          canGetAnotherSms: "1",
        }],
      }))
      .mockResolvedValueOnce(offersResponse("dr", 52, { "0.0500": 3 }))
      .mockResolvedValueOnce(jsonResponse({
        activationId: "act-next",
        phoneNumber: "15551234567",
        activationEndTime: "2026-04-29 12:00:00",
        canGetAnotherSms: "1",
      }));

    const provider = createHeroSmsProvider({ apiKey: "key-1" });

    await expect(provider.cancelActivation("act-used")).rejects.toThrow("EARLY_CANCEL_DENIED");
    const activation = await provider.requestPhoneNumber({
      service: "dr",
      country: 52,
      maxPrice: 0.05,
    });

    const actions = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).searchParams.get("action"));
    expect(actions).toEqual(["setStatus", "getActiveActivations", null, "getNumberV2"]);
    expect(activation).toEqual(expect.objectContaining({
      activationId: "act-next",
      phoneNumber: "15551234567",
    }));
  });

  it("does not reuse a completed HeroSMS activation even if it still appears active", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({ status: "success", data: [] }))
      .mockResolvedValueOnce(offersResponse("dr", 52, { "0.0500": 3 }))
      .mockResolvedValueOnce(jsonResponse({
        activationId: "act-1",
        phoneNumber: "15551234567",
        activationEndTime: "2099-04-29 12:00:00",
        canGetAnotherSms: "1",
      }))
      .mockResolvedValueOnce(jsonResponse("ACCESS_ACTIVATION"))
      .mockResolvedValueOnce(jsonResponse({
        status: "success",
        data: [{
          activationId: "act-1",
          phoneNumber: "+15551234567",
          serviceCode: "dr",
          countryCode: 52,
          activationStatus: "1",
          activationEndTime: "2099-04-29 12:00:00",
          canGetAnotherSms: "1",
        }],
      }))
      .mockResolvedValueOnce(offersResponse("dr", 52, { "0.0500": 3 }))
      .mockResolvedValueOnce(jsonResponse({
        activationId: "act-2",
        phoneNumber: "15557654321",
        activationEndTime: "2099-04-29 12:00:00",
        canGetAnotherSms: "1",
      }));

    const provider = createHeroSmsProvider({ apiKey: "key-1" });
    await provider.requestPhoneNumber({
      service: "dr",
      country: 52,
      maxPrice: 0.05,
    });
    await provider.completeActivation("act-1");
    const activation = await provider.requestPhoneNumber({
      service: "dr",
      country: 52,
      maxPrice: 0.05,
    });

    const requestNames = mockedFetch.mock.calls.map(([input]) => {
      const url = new URL(String(input));
      return url.searchParams.get("action") ?? url.pathname;
    });
    expect(requestNames).toEqual([
      "getActiveActivations",
      "/api/v1/activations/offers",
      "getNumberV2",
      "setStatus",
      "getActiveActivations",
      "/api/v1/activations/offers",
      "getNumberV2",
    ]);
    expect(activation).toEqual(expect.objectContaining({
      activationId: "act-2",
      phoneNumber: "15557654321",
    }));
  });

  it("reads verification codes from delivered active activations before status fallbacks", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({ data: [] }))
      .mockResolvedValueOnce(jsonResponse({
        status: "success",
        data: [{
          activationId: "act-1",
          activationStatus: "4",
          smsCode: "654321",
          smsText: "Your code is 654321",
          repeated: "1",
        }],
      }));

    const provider = createHeroSmsProvider({ apiKey: "key-1" });
    const verification = await provider.waitForVerificationCode("act-1", {
      pollAttempts: 1,
      pollIntervalMs: 1,
    });

    expect(verification).toEqual(expect.objectContaining({
      code: "654321",
      source: "sms",
      text: "Your code is 654321",
    }));
    expect(mockedFetch).toHaveBeenCalledTimes(2);
  });

  it("reads the newest unseen SMS from getAllSms before status fallbacks", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({
        data: [
          { id: "old", code: "111111", text: "Your code is 111111", date: "2026-02-16T12:36:59+03:00", type: "sms" },
        ],
      }))
      .mockResolvedValueOnce(jsonResponse({
        data: [
          { id: "new", code: "222222", text: "Your code is 222222", date: "2026-02-16T12:38:59+03:00", type: "sms" },
          { id: "old", code: "111111", text: "Your code is 111111", date: "2026-02-16T12:36:59+03:00", type: "sms" },
        ],
      }));

    const provider = createHeroSmsProvider({ apiKey: "key-1" });
    await expect(provider.waitForVerificationCode("act-1", {
      pollAttempts: 1,
      pollIntervalMs: 1,
    })).resolves.toEqual(expect.objectContaining({ code: "111111" }));
    await expect(provider.waitForVerificationCode("act-1", {
      pollAttempts: 1,
      pollIntervalMs: 1,
    })).resolves.toEqual(expect.objectContaining({ code: "222222" }));

    const actions = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).searchParams.get("action"));
    expect(actions).toEqual(["getAllSms", "getAllSms"]);
  });

  it("does not walk backward to older getAllSms codes while waiting for the next SMS", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({
        data: [
          { id: "20", code: "222222", text: "Your code is 222222", date: "2026-02-16T12:38:59+03:00", type: "sms" },
          { id: "10", code: "111111", text: "Your code is 111111", date: "2026-02-16T12:36:59+03:00", type: "sms" },
        ],
      }))
      .mockResolvedValueOnce(jsonResponse({
        data: [
          { id: "20", code: "222222", text: "Your code is 222222", date: "2026-02-16T12:38:59+03:00", type: "sms" },
          { id: "10", code: "111111", text: "Your code is 111111", date: "2026-02-16T12:36:59+03:00", type: "sms" },
        ],
      }))
      .mockResolvedValueOnce(jsonResponse({
        status: "success",
        data: [{
          activationId: "act-1",
          activationStatus: "2",
          smsCode: "222222",
          smsText: "Your code is 222222",
          receiveSmsDate: "2026-02-16T12:38:59+03:00",
          last_sms_id: "20",
        }],
      }))
      .mockResolvedValueOnce(jsonResponse({ sms: { code: "222222", text: "Your code is 222222" } }))
      .mockResolvedValueOnce(jsonResponse("STATUS_OK:222222"))
      .mockResolvedValueOnce(jsonResponse({
        data: [
          { id: "30", code: "333333", text: "Your code is 333333", date: "2026-02-16T12:40:59+03:00", type: "sms" },
          { id: "20", code: "222222", text: "Your code is 222222", date: "2026-02-16T12:38:59+03:00", type: "sms" },
          { id: "10", code: "111111", text: "Your code is 111111", date: "2026-02-16T12:36:59+03:00", type: "sms" },
        ],
      }));

    const provider = createHeroSmsProvider({ apiKey: "key-1" });
    await expect(provider.waitForVerificationCode("act-1", {
      pollAttempts: 1,
      pollIntervalMs: 1,
    })).resolves.toEqual(expect.objectContaining({ code: "222222" }));
    await expect(provider.waitForVerificationCode("act-1", {
      pollAttempts: 2,
      pollIntervalMs: 1,
    })).resolves.toEqual(expect.objectContaining({ code: "333333" }));

    const actions = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).searchParams.get("action"));
    expect(actions).toEqual([
      "getAllSms",
      "getAllSms",
      "getActiveActivations",
      "getStatusV2",
      "getStatus",
      "getAllSms",
    ]);
  });

  it("does not treat repeated getAllSms codes with new ids as a fresh SMS", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({
        data: [
          { id: "10", code: "111111", text: "Your code is 111111", date: "2026-02-16T12:36:59+03:00", type: "sms" },
        ],
      }))
      .mockResolvedValueOnce(jsonResponse({
        data: [
          { id: "20", code: "111111", text: "Your latest code is 111111", date: "2026-02-16T12:38:59+03:00", type: "sms" },
          { id: "10", code: "111111", text: "Your code is 111111", date: "2026-02-16T12:36:59+03:00", type: "sms" },
        ],
      }))
      .mockResolvedValueOnce(jsonResponse({ status: "success", data: [] }))
      .mockResolvedValueOnce(jsonResponse({}))
      .mockResolvedValueOnce(jsonResponse("STATUS_WAIT_CODE"))
      .mockResolvedValueOnce(jsonResponse({
        data: [
          { id: "30", code: "222222", text: "Your code is 222222", date: "2026-02-16T12:40:59+03:00", type: "sms" },
          { id: "20", code: "111111", text: "Your latest code is 111111", date: "2026-02-16T12:38:59+03:00", type: "sms" },
          { id: "10", code: "111111", text: "Your code is 111111", date: "2026-02-16T12:36:59+03:00", type: "sms" },
        ],
      }));

    const provider = createHeroSmsProvider({ apiKey: "key-1" });
    await expect(provider.waitForVerificationCode("act-1", {
      pollAttempts: 1,
      pollIntervalMs: 1,
    })).resolves.toEqual(expect.objectContaining({ code: "111111" }));
    await expect(provider.waitForVerificationCode("act-1", {
      pollAttempts: 2,
      pollIntervalMs: 1,
    })).resolves.toEqual(expect.objectContaining({ code: "222222" }));

    const actions = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).searchParams.get("action"));
    expect(actions).toEqual([
      "getAllSms",
      "getAllSms",
      "getActiveActivations",
      "getStatusV2",
      "getStatus",
      "getAllSms",
    ]);
  });

  it("does not treat repeated active activation metadata as a fresh SMS when code text is unchanged", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({ data: [] }))
      .mockResolvedValueOnce(jsonResponse({
        status: "success",
        data: [{
          activationId: "act-1",
          activationStatus: "2",
          smsCode: "111111",
          smsText: "Your code is 111111",
          repeated: "1",
        }],
      }))
      .mockResolvedValueOnce(jsonResponse({ data: [] }))
      .mockResolvedValueOnce(jsonResponse({
        status: "success",
        data: [{
          activationId: "act-1",
          activationStatus: "2",
          smsCode: "111111",
          smsText: "Your code is 111111",
          repeated: "2",
        }],
      }))
      .mockResolvedValueOnce(jsonResponse({}))
      .mockResolvedValueOnce(jsonResponse("STATUS_WAIT_CODE"))
      .mockResolvedValueOnce(jsonResponse({ data: [] }))
      .mockResolvedValueOnce(jsonResponse({
        status: "success",
        data: [{
          activationId: "act-1",
          activationStatus: "2",
          smsCode: "222222",
          smsText: "Your code is 222222",
          repeated: "3",
        }],
      }));

    const provider = createHeroSmsProvider({ apiKey: "key-1" });
    await expect(provider.waitForVerificationCode("act-1", {
      pollAttempts: 1,
      pollIntervalMs: 1,
    })).resolves.toEqual(expect.objectContaining({ code: "111111" }));
    await expect(provider.waitForVerificationCode("act-1", {
      pollAttempts: 2,
      pollIntervalMs: 1,
    })).resolves.toEqual(expect.objectContaining({ code: "222222" }));

    const actions = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).searchParams.get("action"));
    expect(actions).toEqual([
      "getAllSms",
      "getActiveActivations",
      "getAllSms",
      "getActiveActivations",
      "getStatusV2",
      "getStatus",
      "getAllSms",
      "getActiveActivations",
    ]);
  });

  it("falls back to getStatusV2 when active activations have not delivered SMS", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({ data: [] }))
      .mockResolvedValueOnce(jsonResponse({ status: "success", data: [] }))
      .mockResolvedValueOnce(jsonResponse({ sms: { code: "112233", text: "112233" } }));

    const provider = createHeroSmsProvider({ apiKey: "key-1" });
    const verification = await provider.waitForVerificationCode("act-1", {
      pollAttempts: 1,
      pollIntervalMs: 1,
    });

    const actions = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).searchParams.get("action"));
    expect(actions).toEqual(["getAllSms", "getActiveActivations", "getStatusV2"]);
    expect(verification.code).toBe("112233");
  });

  it("requests another SMS before reading status when immediate resend is required", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse("ACCESS_RETRY_GET"))
      .mockResolvedValueOnce(jsonResponse({ data: [{ text: "Your code is 654321", code: "654321" }] }));

    const provider = createHeroSmsProvider({ apiKey: "key-1" });
    await expect(provider.waitForVerificationCode("act-1", {
      resendImmediately: true,
      suppressImmediateResendAction: true,
      pollAttempts: 1,
      pollIntervalMs: 1,
    })).resolves.toEqual(expect.objectContaining({
      code: "654321",
    }));

    const actions = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).searchParams.get("action"));
    expect(actions).toEqual(["setStatus", "getAllSms"]);
  });

  it("continues waiting when SMS status polling hits a transport failure", async () => {
    jest.useFakeTimers();
    const logger = { info: jest.fn(), warn: jest.fn() } as any;
    mockedFetch
      .mockRejectedValueOnce(new Error("fetch failed"))
      .mockResolvedValueOnce(jsonResponse({ data: [] }))
      .mockResolvedValueOnce(jsonResponse({ status: "success", data: [] }))
      .mockResolvedValueOnce(jsonResponse({}))
      .mockResolvedValueOnce(jsonResponse("STATUS_WAIT_CODE"))
      .mockResolvedValueOnce(jsonResponse({ data: [] }))
      .mockResolvedValueOnce(jsonResponse({ status: "success", data: [] }))
      .mockResolvedValueOnce(jsonResponse({ sms: { code: "445566", text: "445566" } }));

    const provider = createHeroSmsProvider({ apiKey: "key-1", logger });
    const verificationPromise = provider.waitForVerificationCode("act-1", {
      pollAttempts: 2,
      pollIntervalMs: 1000,
    });

    await flushMicrotasks();
    expect(mockedFetch.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(logger.warn).toHaveBeenCalledWith(
      "HeroSMS 请求失败，准备重试",
      expect.objectContaining({
        action: "getAllSms",
        attempt: 1,
        maxAttempts: 3,
      }),
    );

    await jest.advanceTimersByTimeAsync(999);
    expect(mockedFetch).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(1);
    await flushMicrotasks();

    await jest.advanceTimersByTimeAsync(1000);
    await expect(verificationPromise).resolves.toEqual(expect.objectContaining({
      code: "445566",
      source: "sms",
    }));

    const actions = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).searchParams.get("action"));
    expect(actions).toEqual(["getAllSms", "getAllSms", "getActiveActivations", "getStatusV2", "getStatus", "getAllSms", "getActiveActivations", "getStatusV2"]);
  });

  it("keeps waiting after the final resend so slow SMS codes can arrive", async () => {
    jest.useFakeTimers();
    let resendCount = 0;
    mockedFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const action = url.searchParams.get("action");
      if (action === "getAllSms") {
        if (resendCount >= 3) {
          return jsonResponse({
            data: [
              { id: "30", code: "333333", text: "Your code is 333333", date: "2026-02-16T12:40:59+03:00", type: "sms" },
            ],
          });
        }
        return jsonResponse({ data: [] });
      }
      if (action === "getActiveActivations") {
        return jsonResponse({ status: "success", data: [] });
      }
      if (action === "getStatusV2") {
        return jsonResponse({});
      }
      if (action === "getStatus") {
        return jsonResponse("STATUS_WAIT_CODE");
      }
      if (action === "setStatus") {
        resendCount += 1;
        return jsonResponse("ACCESS_RETRY_GET");
      }
      return jsonResponse("BAD_ACTION", false, 400);
    });

    const provider = createHeroSmsProvider({ apiKey: "key-1" });
    const resendAction = jest.fn(async () => undefined);
    const verificationPromise = provider.waitForVerificationCode("act-1", {
      pollAttempts: 48,
      pollIntervalMs: 10000,
      resendIntervalMs: 60000,
      maxResendAttempts: 3,
      resendAction,
    });

    await flushMicrotasks();
    const initialActions = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).searchParams.get("action"));
    expect(initialActions.slice(0, 2)).toEqual(["getAllSms", "getActiveActivations"]);
    expect(resendAction).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(59999);
    expect(resendAction).not.toHaveBeenCalled();
    expect(mockedFetch.mock.calls.some(([input]) => {
      const url = new URL(String(input));
      return url.searchParams.get("action") === "setStatus" && url.searchParams.get("status") === "3";
    })).toBe(false);

    await jest.advanceTimersByTimeAsync(1);
    expect(resendAction).toHaveBeenCalledTimes(1);
    const actionsAfterResend = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).searchParams.get("action"));
    expect(actionsAfterResend).toContain("setStatus");
    const resendCalls = mockedFetch.mock.calls.filter(([input]) => {
      const url = new URL(String(input));
      return url.searchParams.get("action") === "setStatus" && url.searchParams.get("status") === "3";
    });
    expect(resendCalls).toHaveLength(1);

    await jest.advanceTimersByTimeAsync(60000);
    await flushMicrotasks();
    await jest.advanceTimersByTimeAsync(60000);
    await flushMicrotasks();
    await jest.advanceTimersByTimeAsync(60000);
    await jest.advanceTimersByTimeAsync(10000);
    await expect(verificationPromise).resolves.toEqual(expect.objectContaining({
      code: "333333",
      source: "sms",
    }));
    expect(resendAction).toHaveBeenCalledTimes(3);
    const allResendCalls = mockedFetch.mock.calls.filter(([input]) => {
      const url = new URL(String(input));
      return url.searchParams.get("action") === "setStatus" && url.searchParams.get("status") === "3";
    });
    expect(allResendCalls).toHaveLength(3);
  });

  it("wraps HeroSMS transport failures with action and sanitized URL", async () => {
    jest.useFakeTimers();
    mockedFetch.mockRejectedValue(new Error("fetch failed"));

    const provider = createHeroSmsProvider({ apiKey: "secret-key" });
    const activationPromise = provider.requestPhoneNumber({
      service: "dr",
      country: 52,
    });
    const expectation = expect(activationPromise).rejects.toThrow(
      "HeroSMS getActiveActivations 网络请求失败: fetch failed; url=https://hero-sms.com/stubs/handler_api.php?action=getActiveActivations&start=0&limit=100",
    );

    await flushMicrotasks();
    expect(mockedFetch).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(1000);
    expect(mockedFetch).toHaveBeenCalledTimes(2);

    await jest.advanceTimersByTimeAsync(2000);
    await expectation;
    expect(mockedFetch).toHaveBeenCalledTimes(3);
  });

  it("retries transient getNumberV2 transport failures before returning a phone number", async () => {
    jest.useFakeTimers();
    const logger = { info: jest.fn(), warn: jest.fn() } as any;
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({ status: "success", data: [] }))
      .mockRejectedValueOnce(new Error("fetch failed"))
      .mockRejectedValueOnce(new Error("fetch failed"))
      .mockResolvedValueOnce(jsonResponse({
        activationId: "act-1",
        phoneNumber: "15551234567",
      }));

    const provider = createHeroSmsProvider({ apiKey: "key-1", logger });
    const activationPromise = provider.requestPhoneNumber({
      service: "dr",
      country: 52,
    });

    await flushMicrotasks();
    expect(mockedFetch).toHaveBeenCalledTimes(2);

    await jest.advanceTimersByTimeAsync(1000);
    expect(mockedFetch).toHaveBeenCalledTimes(3);

    await jest.advanceTimersByTimeAsync(2000);
    await expect(activationPromise).resolves.toEqual(expect.objectContaining({
      activationId: "act-1",
      phoneNumber: "15551234567",
    }));
    expect(mockedFetch).toHaveBeenCalledTimes(4);
    expect(logger.warn).toHaveBeenCalledTimes(2);
    expect(logger.warn).toHaveBeenCalledWith(
      "HeroSMS 请求失败，准备重试",
      expect.objectContaining({
        action: "getNumberV2",
        attempt: 1,
        maxAttempts: 3,
      }),
    );
  });

  it("retries transient setStatus transport failures for SMS lifecycle requests", async () => {
    jest.useFakeTimers();
    const logger = { warn: jest.fn() } as any;
    mockedFetch
      .mockRejectedValueOnce(new Error("fetch failed"))
      .mockResolvedValueOnce(jsonResponse("ACCESS_READY"));

    const provider = createHeroSmsProvider({ apiKey: "key-1", logger });
    const readyPromise = provider.markActivationReady("act-1");

    await flushMicrotasks();
    expect(mockedFetch).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(1000);
    await expect(readyPromise).resolves.toBe("ACCESS_READY");
    expect(mockedFetch).toHaveBeenCalledTimes(2);

    const actions = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).searchParams.get("action"));
    expect(actions).toEqual(["setStatus", "setStatus"]);
    expect(logger.warn).toHaveBeenCalledWith(
      "HeroSMS 请求失败，准备重试",
      expect.objectContaining({
        action: "setStatus",
        attempt: 1,
        maxAttempts: 3,
      }),
    );
  });

  it("retries phone number requests every 5 seconds when HeroSMS has no numbers", async () => {
    jest.useFakeTimers();
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({ status: "success", data: [] }))
      .mockResolvedValueOnce(jsonResponse("NO_NUMBERS"))
      .mockResolvedValueOnce(jsonResponse("NO_NUMBERS: Numbers Not Found. Try Later"))
      .mockResolvedValueOnce(jsonResponse({
        activationId: "act-1",
        phoneNumber: "15551234567",
      }));

    const provider = createHeroSmsProvider({ apiKey: "key-1" });
    const activationPromise = provider.requestPhoneNumber({
      service: "dr",
      country: 52,
    });

    await flushMicrotasks();
    expect(mockedFetch).toHaveBeenCalledTimes(2);

    await jest.advanceTimersByTimeAsync(4999);
    expect(mockedFetch).toHaveBeenCalledTimes(2);

    await jest.advanceTimersByTimeAsync(1);
    expect(mockedFetch).toHaveBeenCalledTimes(3);

    await jest.advanceTimersByTimeAsync(5000);
    await expect(activationPromise).resolves.toEqual(expect.objectContaining({
      activationId: "act-1",
      phoneNumber: "15551234567",
    }));
    expect(mockedFetch).toHaveBeenCalledTimes(4);
  });

  it("times out phone number requests after 2 minutes of no numbers", async () => {
    jest.useFakeTimers();
    mockedFetch.mockResolvedValue(jsonResponse("NO_NUMBERS: Numbers Not Found. Try Later"));
    mockedFetch.mockResolvedValueOnce(jsonResponse({ status: "success", data: [] }));

    const provider = createHeroSmsProvider({ apiKey: "key-1" });
    const activationPromise = provider.requestPhoneNumber({
      service: "dr",
      country: 52,
    });
    const expectation = expect(activationPromise).rejects.toThrow(
      "HeroSMS getNumberV2 取号超时: 120 秒内仍无号码: NO_NUMBERS: Numbers Not Found. Try Later",
    );

    await flushMicrotasks();
    expect(mockedFetch).toHaveBeenCalledTimes(2);

    await jest.advanceTimersByTimeAsync(120000);
    await expectation;
    expect(mockedFetch).toHaveBeenCalledTimes(26);
  });
});
