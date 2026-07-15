jest.mock("undici", () => ({
  Agent: jest.fn().mockImplementation(() => ({})),
  ProxyAgent: jest.fn().mockImplementation(() => ({})),
  fetch: jest.fn(),
}));

import { fetch as undiciFetch } from "undici";

import {
  createSmsPoolProvider,
  getSmsPoolCountries,
  getSmsPoolPools,
  getSmsPoolServices,
} from "../../../../src/registration/automation/sms/sms-pool";
import { SmsResendCooldownError } from "../../../../src/registration/automation/sms/provider";

const mockedFetch = jest.mocked(undiciFetch);

function jsonResponse(payload: unknown, ok = true, status = ok ? 200 : 500) {
  return {
    ok,
    status,
    text: jest.fn(async () => JSON.stringify(payload)),
  } as any;
}

describe("createSmsPoolProvider", () => {
  beforeEach(() => {
    mockedFetch.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("checks SMSPool price and purchases a phone number with native SMSPool parameters", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({ price: "0.07", high_price: "0.07", success_rate: 69 }))
      .mockResolvedValueOnce(jsonResponse({
        success: 1,
        number: "15551234567",
        order_id: "order-1",
        country: "United States",
        service: "OpenAI / ChatGPT",
        pool: 3,
        expires_in: 1200,
        cost: "0.07",
      }));

    const provider = createSmsPoolProvider({ apiKey: "key-1" });
    const activation = await provider.requestPhoneNumber({
      service: "671",
      country: 1,
      pool: "3",
      maxPrice: 0.1,
      pricingOption: 1,
    });

    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual(["/request/active", "/request/price", "/purchase/sms", "/request/active"]);
    const purchaseInit = mockedFetch.mock.calls[2]?.[1] as any;
    expect(String(purchaseInit.body)).toBe("key=key-1&service=671&country=1&pool=3&max_price=0.1&pricing_option=1");
    expect(activation).toEqual(expect.objectContaining({
      activationId: "order-1",
      phoneNumber: "15551234567",
      expiry: expect.any(Number),
      countryIso: "US",
      countryDialCode: "1",
      cost: 0.07,
    }));
  });

  it("normalizes purchased SMSPool numbers to the full phonenumber when both local and full numbers are returned", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({ price: "0.07", high_price: "0.07", success_rate: 69 }))
      .mockResolvedValueOnce(jsonResponse({
        success: 1,
        cc: "1",
        number: "4106088995",
        phonenumber: "14106088995",
        order_id: "order-full-phone",
        country: "United States",
        service: "OpenAI / ChatGPT",
        expires_in: 1200,
        cost: "0.07",
      }));

    const provider = createSmsPoolProvider({ apiKey: "key-1" });
    const activation = await provider.requestPhoneNumber({
      service: "671",
      country: 1,
      maxPrice: 0.1,
    });

    expect(activation).toEqual(expect.objectContaining({
      activationId: "order-full-phone",
      phoneNumber: "14106088995",
      countryIso: "US",
      countryDialCode: "1",
    }));
  });

  it("prefixes purchased local SMSPool numbers with the country code when phonenumber is missing", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({ price: "0.07", high_price: "0.07", success_rate: 69 }))
      .mockResolvedValueOnce(jsonResponse({
        success: 1,
        cc: "1",
        number: "4106088995",
        order_id: "order-local-phone",
        country: "United States",
        service: "OpenAI / ChatGPT",
        expires_in: 1200,
        cost: "0.07",
      }));

    const provider = createSmsPoolProvider({ apiKey: "key-1" });
    const activation = await provider.requestPhoneNumber({
      service: "671",
      country: 1,
      maxPrice: 0.1,
    });

    expect(activation.phoneNumber).toBe("14106088995");
  });

  it("prefixes purchased local SMSPool numbers with the requested country code when cc is also missing", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({ price: "0.07", high_price: "0.07", success_rate: 69 }))
      .mockResolvedValueOnce(jsonResponse({
        success: 1,
        number: "5187052654",
        order_id: "order-country-meta-phone",
        country: "United States",
        service: "OpenAI / ChatGPT",
        expires_in: 1200,
        cost: "0.07",
      }));

    const provider = createSmsPoolProvider({ apiKey: "key-1" });
    const activation = await provider.requestPhoneNumber({
      service: "671",
      country: 1,
      maxPrice: 0.1,
    });

    expect(activation).toEqual(expect.objectContaining({
      activationId: "order-country-meta-phone",
      phoneNumber: "15187052654",
      countryIso: "US",
      countryDialCode: "1",
    }));
  });

  it("prefers the requested country code over ambiguous purchase cc when phonenumber is missing", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({ price: "0.07", high_price: "0.07", success_rate: 69 }))
      .mockResolvedValueOnce(jsonResponse({
        success: 1,
        cc: "44",
        number: "4423607705",
        order_id: "order-ambiguous-cc-phone",
        country: "United States",
        service: "OpenAI / ChatGPT",
        expires_in: 1200,
        cost: "0.07",
      }));

    const provider = createSmsPoolProvider({ apiKey: "key-1" });
    const activation = await provider.requestPhoneNumber({
      service: "671",
      country: 1,
      maxPrice: 0.1,
    });

    expect(activation).toEqual(expect.objectContaining({
      activationId: "order-ambiguous-cc-phone",
      phoneNumber: "14423607705",
      countryIso: "US",
      countryDialCode: "1",
    }));
  });

  it("prefixes purchased SMSPool phonenumber when the purchase phonenumber is only local", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({ price: "0.07", high_price: "0.07", success_rate: 69 }))
      .mockResolvedValueOnce(jsonResponse({
        success: 1,
        number: "4233503142",
        phonenumber: "4233503142",
        order_id: "order-local-phonenumber",
        country: "United States",
        service: "OpenAI / ChatGPT",
        expires_in: 1200,
        cost: "0.07",
      }))
      .mockResolvedValueOnce(jsonResponse([]));

    const provider = createSmsPoolProvider({ apiKey: "key-1" });
    const activation = await provider.requestPhoneNumber({
      service: "671",
      country: 1,
      maxPrice: 0.1,
    });

    expect(activation).toEqual(expect.objectContaining({
      activationId: "order-local-phonenumber",
      phoneNumber: "14233503142",
      countryIso: "US",
      countryDialCode: "1",
    }));
  });

  it("uses active order phonenumber after purchase when active has the full phone number", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({ price: "0.07", high_price: "0.07", success_rate: 69 }))
      .mockResolvedValueOnce(jsonResponse({
        success: 1,
        number: "4233503142",
        phonenumber: "4233503142",
        order_id: "order-active-full-phone",
        country: "United States",
        service: "OpenAI / ChatGPT",
        expires_in: 1200,
        cost: "0.07",
      }))
      .mockResolvedValueOnce(jsonResponse([{
        order_code: "order-active-full-phone",
        number: "4233503142",
        phonenumber: "14233503142",
        short_name: "US",
        service: "OpenAI / ChatGPT",
        status: "pending",
        expiry: Math.floor(Date.now() / 1000) + 1200,
      }]));

    const provider = createSmsPoolProvider({ apiKey: "key-1" });
    const activation = await provider.requestPhoneNumber({
      service: "671",
      country: 1,
      maxPrice: 0.1,
    });

    expect(activation).toEqual(expect.objectContaining({
      activationId: "order-active-full-phone",
      phoneNumber: "14233503142",
      countryIso: "US",
      countryDialCode: "1",
    }));
  });

  it("purchases the configured SMSPool preferred phone number", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({ price: "0.07", high_price: "0.07", success_rate: 69 }))
      .mockResolvedValueOnce(jsonResponse({
        success: 1,
        number: "5551234567",
        phonenumber: "15551234567",
        order_id: "order-preferred-phone",
        country: "United States",
        service: "OpenAI / ChatGPT",
        expires_in: 1200,
        cost: "0.07",
      }))
      .mockResolvedValueOnce(jsonResponse([]));

    const provider = createSmsPoolProvider({ apiKey: "key-1" });
    const activation = await provider.requestPhoneNumber({
      service: "671",
      country: 1,
      maxPrice: 0.1,
      preferredPhoneNumber: "+1 (555) 123-4567",
    });

    const purchaseInit = mockedFetch.mock.calls[2]?.[1] as any;
    expect(String(purchaseInit.body)).toBe("key=key-1&service=671&country=1&max_price=0.1&pricing_option=1&phonenumber=15551234567");
    expect(activation).toEqual(expect.objectContaining({
      activationId: "order-preferred-phone",
      phoneNumber: "15551234567",
    }));
  });

  it("reuses only the configured SMSPool preferred phone number from active orders", async () => {
    mockedFetch.mockResolvedValueOnce(jsonResponse([
      {
        order_code: "order-other-phone",
        phonenumber: "15550000000",
        short_name: "US",
        service: "OpenAI / ChatGPT",
        status: "pending",
        expiry: Math.floor(Date.now() / 1000) + 1200,
      },
      {
        order_code: "order-preferred-active",
        phonenumber: "15551234567",
        short_name: "US",
        service: "OpenAI / ChatGPT",
        status: "pending",
        expiry: Math.floor(Date.now() / 1000) + 1200,
      },
    ]));

    const provider = createSmsPoolProvider({ apiKey: "key-1" });
    const activation = await provider.requestPhoneNumber({
      service: "671",
      country: 1,
      maxPrice: 0.1,
      preferredPhoneNumber: "15551234567",
    });

    expect(activation).toEqual(expect.objectContaining({
      activationId: "order-preferred-active",
      phoneNumber: "15551234567",
      reusedExisting: true,
    }));
    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual(["/request/active"]);
  });

  it("reuses a configured SMSPool preferred phone when active order stores a local US phonenumber", async () => {
    mockedFetch.mockResolvedValueOnce(jsonResponse([
      {
        order_code: "order-local-preferred-active",
        phonenumber: "2293493231",
        short_name: "US",
        service: "OpenAI / ChatGPT",
        status: "pending",
        expiry: Math.floor(Date.now() / 1000) + 1200,
      },
    ]));

    const provider = createSmsPoolProvider({ apiKey: "key-1" });
    const activation = await provider.requestPhoneNumber({
      service: "671",
      country: 1,
      maxPrice: 0.1,
      preferredPhoneNumber: "+1 2293493231",
    });

    expect(activation).toEqual(expect.objectContaining({
      activationId: "order-local-preferred-active",
      phoneNumber: "12293493231",
      reusedExisting: true,
    }));
    expect(activation.bypassLocalUsageLimit).toBeUndefined();
    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual(["/request/active"]);
  });

  it("reuses a configured SMSPool preferred active order even when it was locally ignored", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse([
        {
          order_code: "order-locally-ignored-preferred",
          phonenumber: "5551234567",
          short_name: "US",
          service: "OpenAI / ChatGPT",
          status: "completed",
          expiry: Math.floor(Date.now() / 1000) + 1200,
        },
      ]))
      .mockResolvedValueOnce(jsonResponse({ price: "0.07", high_price: "0.07", success_rate: 69 }))
      .mockResolvedValueOnce(jsonResponse({
        success: 0,
        message: "The phone number you have selected is currently not available",
      }));

    const provider = createSmsPoolProvider({
      apiKey: "key-1",
      ignoredActivationIds: new Set(["order-locally-ignored-preferred"]),
    });

    const activation = await provider.requestPhoneNumber({
      service: "671",
      country: 1,
      maxPrice: 0.1,
      preferredPhoneNumber: "+1 555 123 4567",
    });

    expect(activation).toEqual(expect.objectContaining({
      activationId: "order-locally-ignored-preferred",
      phoneNumber: "15551234567",
      reusedExisting: true,
      requiresAnotherSms: true,
      bypassLocalUsageLimit: true,
    }));
    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual(["/request/active"]);
  });

  it("fails strict SMSPool preferred phone requests instead of falling back to ordinary numbers", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({ price: "0.07", high_price: "0.07", success_rate: 69 }))
      .mockResolvedValueOnce(jsonResponse({
        success: 0,
        message: "This phonenumber is not available",
      }));

    const provider = createSmsPoolProvider({ apiKey: "key-1" });
    await expect(provider.requestPhoneNumber({
      service: "671",
      country: 1,
      maxPrice: 0.1,
      preferredPhoneNumber: "15551234567",
    })).rejects.toThrow("This phonenumber is not available");

    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual(["/request/active", "/request/price", "/purchase/sms"]);
  });

  it("does not purchase when SMSPool price exceeds the configured max price", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({ price: "0.31", high_price: "0.31", success_rate: 20 }));

    const provider = createSmsPoolProvider({ apiKey: "key-1" });
    await expect(provider.requestPhoneNumber({
      service: "671",
      country: 1,
      maxPrice: 0.3,
    })).rejects.toThrow("SMSPool 当前价格超过最高单价");

    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual(["/request/active", "/request/price"]);
  });

  it("retries transient SMSPool transport failures with a request timeout signal", async () => {
    jest.useFakeTimers();
    const logger = {
      warn: jest.fn(),
      info: jest.fn(),
    };
    mockedFetch
      .mockRejectedValueOnce(new Error("fetch failed"))
      .mockRejectedValueOnce(new Error("fetch failed"))
      .mockResolvedValueOnce(jsonResponse([{
        order_code: "order-retry-1",
        cc: "1",
        number: "5551234567",
        phonenumber: "15551234567",
        service: "OpenAI / ChatGPT",
        status: "pending",
        expiry: Math.floor(Date.now() / 1000) + 1200,
      }]));

    const provider = createSmsPoolProvider({ apiKey: "key-1", logger: logger as any });
    const activationPromise = provider.requestPhoneNumber({
      service: "671",
      country: 1,
      maxPrice: 0.1,
    });

    await jest.advanceTimersByTimeAsync(1000);
    await jest.advanceTimersByTimeAsync(2000);
    await expect(activationPromise).resolves.toEqual(expect.objectContaining({
      activationId: "order-retry-1",
      phoneNumber: "15551234567",
      reusedExisting: true,
    }));

    expect(mockedFetch).toHaveBeenCalledTimes(3);
    const retryLogs = logger.warn.mock.calls.filter(([message]) => message === "SMSPool 请求失败，准备重试");
    expect(retryLogs).toEqual([
      ["SMSPool 请求失败，准备重试", expect.objectContaining({ attempt: 1, maxAttempts: 6, delayMs: 1000 })],
      ["SMSPool 请求失败，准备重试", expect.objectContaining({ attempt: 2, maxAttempts: 6, delayMs: 2000 })],
    ]);
    for (const [, init] of mockedFetch.mock.calls) {
      expect((init as any).signal).toBeDefined();
    }
  });

  it("reuses active SMSPool orders when the active order service is a service name", async () => {
    mockedFetch.mockResolvedValueOnce(jsonResponse([{
      order_code: "order-active-1",
      cc: "1",
      number: "5551234567",
      phonenumber: "15551234567",
      service: "OpenAI / ChatGPT",
      status: "pending",
      expiry: Math.floor(Date.now() / 1000) + 1200,
    }]));

    const provider = createSmsPoolProvider({ apiKey: "key-1" });
    const activation = await provider.requestPhoneNumber({
      service: "671",
      country: 1,
      maxPrice: 0.1,
    });

    expect(activation).toEqual(expect.objectContaining({
      activationId: "order-active-1",
      phoneNumber: "15551234567",
      countryIso: "US",
      countryDialCode: "1",
      reusedExisting: true,
    }));
    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual(["/request/active"]);
  });

  it("reuses completed SMSPool active orders so the broker can request the next SMS", async () => {
    mockedFetch.mockResolvedValueOnce(jsonResponse([{
      order_code: "order-completed-1",
      cc: "1",
      number: "5551234567",
      phonenumber: "15551234567",
      code: "123456",
      full_code: "Your code is 123456",
      service: "OpenAI / ChatGPT",
      status: "completed",
      expiry: Math.floor(Date.now() / 1000) + 1200,
    }]));

    const provider = createSmsPoolProvider({ apiKey: "key-1" });
    const activation = await provider.requestPhoneNumber({
      service: "671",
      country: 1,
      maxPrice: 0.1,
    });

    expect(activation).toEqual(expect.objectContaining({
      activationId: "order-completed-1",
      phoneNumber: "15551234567",
      canRequestAnotherSms: true,
      reusedExisting: true,
      requiresAnotherSms: true,
    }));
    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual(["/request/active"]);
  });

  it("skips locally exhausted active SMSPool orders before choosing a reusable order", async () => {
    mockedFetch.mockResolvedValueOnce(jsonResponse([
      {
        order_code: "order-full-1",
        cc: "1",
        number: "5551234567",
        phonenumber: "15551234567",
        service: "OpenAI / ChatGPT",
        status: "completed",
        expiry: Math.floor(Date.now() / 1000) + 1200,
      },
      {
        order_code: "order-archived-local",
        cc: "1",
        number: "5552223333",
        phonenumber: "15552223333",
        service: "OpenAI / ChatGPT",
        status: "pending",
        expiry: Math.floor(Date.now() / 1000) + 1200,
      },
      {
        order_code: "order-reusable",
        cc: "1",
        number: "5557654321",
        phonenumber: "15557654321",
        service: "OpenAI / ChatGPT",
        status: "pending",
        expiry: Math.floor(Date.now() / 1000) + 1200,
      },
    ]));

    const provider = createSmsPoolProvider({
      apiKey: "key-1",
      ignoredActivationIds: new Set(["order-full-1", "order-archived-local"]),
    });
    const activation = await provider.requestPhoneNumber({
      service: "671",
      country: 1,
      maxPrice: 0.1,
    });

    expect(activation).toEqual(expect.objectContaining({
      activationId: "order-reusable",
      phoneNumber: "15557654321",
      reusedExisting: true,
    }));
    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual(["/request/active"]);
  });

  it("reuses completed SMSPool active orders even when provider reports zero time left", async () => {
    mockedFetch.mockResolvedValueOnce(jsonResponse([{
      order_code: "order-completed-zero-left",
      cc: "1",
      number: "5551234567",
      phonenumber: "15551234567",
      code: "123456",
      full_code: "Your code is 123456",
      service: "OpenAI / ChatGPT",
      status: "completed",
      time_left: 0,
      expiry: Math.floor(Date.now() / 1000) - 1200,
    }]));

    const provider = createSmsPoolProvider({ apiKey: "key-1" });
    const activation = await provider.requestPhoneNumber({
      service: "671",
      country: 1,
      maxPrice: 0.1,
    });

    expect(activation).toEqual(expect.objectContaining({
      activationId: "order-completed-zero-left",
      phoneNumber: "15551234567",
      canRequestAnotherSms: true,
      reusedExisting: true,
      requiresAnotherSms: true,
    }));
    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual(["/request/active"]);
  });

  it("does not reuse an active SMSPool order from another requested country", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse([{
        order_code: "order-active-us",
        phonenumber: "15551234567",
        short_name: "US",
        service: "OpenAI / ChatGPT",
        status: "pending",
        expiry: Math.floor(Date.now() / 1000) + 1200,
      }]))
      .mockResolvedValueOnce(jsonResponse({ price: "0.07" }))
      .mockResolvedValueOnce(jsonResponse({
        success: 1,
        number: "5491123456789",
        order_id: "order-ar",
        country: "Argentina",
        service: "OpenAI / ChatGPT",
        expires_in: 1200,
      }))
      .mockResolvedValueOnce(jsonResponse([]));

    const provider = createSmsPoolProvider({ apiKey: "key-1" });
    const activation = await provider.requestPhoneNumber({
      service: "671",
      country: 43,
      maxPrice: 0.1,
    });

    expect(activation).toEqual(expect.objectContaining({
      activationId: "order-ar",
      phoneNumber: "5491123456789",
      countryIso: "AR",
      countryDialCode: "54",
    }));
    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual(["/request/active", "/request/price", "/purchase/sms", "/request/active"]);
  });

  it("parses active SMSPool timestamps as UTC for cancellation delay calculations", async () => {
    mockedFetch.mockResolvedValueOnce(jsonResponse([{
      timestamp: "2026-05-02 20:04:08",
      order_code: "order-active-utc",
      cc: "1",
      number: "5551234567",
      phonenumber: "15551234567",
      service: "OpenAI / ChatGPT",
      status: "pending",
      expiry: Math.floor(Date.now() / 1000) + 1200,
    }]));

    const provider = createSmsPoolProvider({ apiKey: "key-1" });
    const activation = await provider.requestPhoneNumber({
      service: "671",
      country: 1,
      maxPrice: 0.1,
    });

    expect(activation.activationTime?.toISOString()).toBe("2026-05-02T20:04:08.000Z");
  });

  it("ignores future active SMSPool timestamps for cancellation delay calculations", async () => {
    const now = new Date("2026-05-04T13:20:03.000Z");
    jest.useFakeTimers();
    jest.setSystemTime(now);
    try {
      mockedFetch.mockResolvedValueOnce(jsonResponse([{
        timestamp: "2026-05-04 15:20:02",
        order_code: "order-future-active",
        cc: "1",
        number: "2694539567",
        phonenumber: "12694539567",
        service: "OpenAI / ChatGPT",
        status: "pending",
        expiry: Math.floor(Date.now() / 1000) + 1200,
      }]));

      const provider = createSmsPoolProvider({ apiKey: "key-1" });
      const activation = await provider.requestPhoneNumber({
        service: "671",
        country: 1,
        maxPrice: 0.1,
      });

      expect(activation.activationId).toBe("order-future-active");
      expect(activation.activationTime?.toISOString()).toBe(now.toISOString());
    } finally {
      jest.useRealTimers();
    }
  });

  it("restores a completed non-expired SMSPool order from the active list", async () => {
    mockedFetch.mockResolvedValueOnce(jsonResponse([{
      order_code: "order-bound",
      phonenumber: "15551234567",
      service: "OpenAI / ChatGPT",
      status: "completed",
      code: "654321",
      time_left: 600,
      expiry: Math.floor(Date.now() / 1000) + 600,
    }]));

    const provider = createSmsPoolProvider({ apiKey: "key-1" });
    await expect(provider.restoreActivation?.({
      activationId: "order-bound",
      phoneNumber: "15551234567",
    })).resolves.toEqual(expect.objectContaining({
      activationId: "order-bound",
      phoneNumber: "15551234567",
      reusedExisting: true,
      requiresAnotherSms: true,
    }));

    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual(["/request/active"]);
  });

  it("restores completed active SMSPool orders with zero time left so resend can decide availability", async () => {
    mockedFetch.mockResolvedValueOnce(jsonResponse([{
      order_code: "order-bound-zero-left",
      phonenumber: "15551234567",
      service: "OpenAI / ChatGPT",
      status: "completed",
      code: "654321",
      time_left: 0,
      expiry: Math.floor(Date.now() / 1000) - 600,
    }]));

    const provider = createSmsPoolProvider({ apiKey: "key-1" });
    await expect(provider.restoreActivation?.({
      activationId: "order-bound-zero-left",
      phoneNumber: "15551234567",
    })).resolves.toEqual(expect.objectContaining({
      activationId: "order-bound-zero-left",
      phoneNumber: "15551234567",
      reusedExisting: true,
      requiresAnotherSms: true,
    }));

    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual(["/request/active"]);
  });

  it("does not restore expired SMSPool orders from DB candidates", async () => {
    mockedFetch.mockResolvedValueOnce(jsonResponse([{
      order_code: "order-expired",
      phonenumber: "15551234567",
      service: "OpenAI / ChatGPT",
      status: "expired",
      code: "0",
      time_left: 0,
      expiry: Math.floor(Date.now() / 1000) - 60,
    }]));

    const provider = createSmsPoolProvider({ apiKey: "key-1" });
    await expect(provider.restoreActivation?.({
      activationId: "order-expired",
      phoneNumber: "15551234567",
    })).resolves.toBeNull();

    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual(["/request/active"]);
  });

  it("cancels the order when SMSPool purchase cost exceeds the configured max price", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({ price: "0.07", high_price: "0.07", success_rate: 69 }))
      .mockResolvedValueOnce(jsonResponse({
        success: 1,
        number: "15551234567",
        order_id: "order-1",
        expires_in: 1200,
        cost: "0.11",
      }))
      .mockResolvedValueOnce(jsonResponse({ success: 1, message: "cancelled" }));

    const provider = createSmsPoolProvider({ apiKey: "key-1" });
    await expect(provider.requestPhoneNumber({
      service: "671",
      country: 1,
      maxPrice: 0.1,
    })).rejects.toThrow("SMSPool 当前价格超过最高单价");

    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual(["/request/active", "/request/price", "/purchase/sms", "/sms/cancel"]);
    expect(String((mockedFetch.mock.calls[3]?.[1] as any).body)).toContain("key=key-1&orderid=order-1");
  });

  it("releases a completed SMSPool activation by order id with the known expiry", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({ price: "0.07", high_price: "0.07", success_rate: 69 }))
      .mockResolvedValueOnce(jsonResponse({
        success: 1,
        number: "15551234567",
        order_id: "order-1",
        expiration: 1777715735,
        cost: "0.07",
      }))
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({
        success: 1,
        message: "The order has been successfully archived.",
      }));

    const provider = createSmsPoolProvider({ apiKey: "key-1" });
    await provider.requestPhoneNumber({
      service: "671",
      country: 1,
      maxPrice: 0.1,
    });

    await expect(provider.completeActivation("order-1")).resolves.toContain("successfully archived");

    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual([
      "/request/active",
      "/request/price",
      "/purchase/sms",
      "/request/active",
      "/sms/cancel",
    ]);
    expect(String((mockedFetch.mock.calls[4]?.[1] as any).body)).toBe(
      "key=key-1&orderid=order-1&expiry=1777715735",
    );
  });

  it("does not reuse an archived SMSPool order even if it still appears in active orders", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({ price: "0.07", high_price: "0.07", success_rate: 69 }))
      .mockResolvedValueOnce(jsonResponse({
        success: 1,
        number: "15551234567",
        order_id: "order-1",
        expiration: 1777715735,
        cost: "0.07",
      }))
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({
        success: 1,
        message: "The order has been successfully archived.",
      }))
      .mockResolvedValueOnce(jsonResponse([{
        order_code: "order-1",
        phonenumber: "15551234567",
        service: "OpenAI / ChatGPT",
        status: "pending",
        expiry: Math.floor(Date.now() / 1000) + 1200,
      }]))
      .mockResolvedValueOnce(jsonResponse({ price: "0.08", high_price: "0.08", success_rate: 72 }))
      .mockResolvedValueOnce(jsonResponse({
        success: 1,
        number: "15557654321",
        order_id: "order-2",
        expiration: 1777716735,
        cost: "0.08",
      }))
      .mockResolvedValueOnce(jsonResponse([]));

    const provider = createSmsPoolProvider({ apiKey: "key-1" });
    await provider.requestPhoneNumber({
      service: "671",
      country: 1,
      maxPrice: 0.1,
    });
    await provider.completeActivation("order-1");
    const nextActivation = await provider.requestPhoneNumber({
      service: "671",
      country: 1,
      maxPrice: 0.1,
    });

    expect(nextActivation).toEqual(expect.objectContaining({
      activationId: "order-2",
      phoneNumber: "15557654321",
    }));
    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual([
      "/request/active",
      "/request/price",
      "/purchase/sms",
      "/request/active",
      "/sms/cancel",
      "/request/active",
      "/request/price",
      "/purchase/sms",
      "/request/active",
    ]);
  });

  it("can unarchive an SMSPool order by order id and make it reusable again", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({ price: "0.07", high_price: "0.07", success_rate: 69 }))
      .mockResolvedValueOnce(jsonResponse({
        success: 1,
        number: "15551234567",
        order_id: "order-1",
        expiration: 1777715735,
        cost: "0.07",
      }))
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({
        success: 1,
        message: "The order has been successfully archived.",
      }))
      .mockResolvedValueOnce(jsonResponse({
        success: 1,
        message: "Your order(s) has been unarchived, head over to your dashboard to view your order.",
      }))
      .mockResolvedValueOnce(jsonResponse([{
        order_code: "order-1",
        phonenumber: "15551234567",
        service: "OpenAI / ChatGPT",
        status: "pending",
        expiry: Math.floor(Date.now() / 1000) + 1200,
      }]));

    const provider = createSmsPoolProvider({ apiKey: "key-1" });
    await provider.requestPhoneNumber({
      service: "671",
      country: 1,
      maxPrice: 0.1,
    });
    await provider.completeActivation("order-1");
    await expect(provider.unarchiveActivation?.("order-1")).resolves.toContain("unarchived");
    const restored = await provider.requestPhoneNumber({
      service: "671",
      country: 1,
      maxPrice: 0.1,
    });

    expect(restored).toEqual(expect.objectContaining({
      activationId: "order-1",
      phoneNumber: "15551234567",
    }));
    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual([
      "/request/active",
      "/request/price",
      "/purchase/sms",
      "/request/active",
      "/sms/cancel",
      "/sms/unarchive",
      "/request/active",
    ]);
  });

  it("waits for verification codes from SMSPool check endpoint", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({ status: 1, sms: "0", full_sms: "" }))
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({ status: 3, sms: "123456", full_sms: "Your code is 123456" }));

    const provider = createSmsPoolProvider({ apiKey: "key-1", pollAttempts: 2, pollIntervalMs: 1 });
    await expect(provider.waitForVerificationCode("order-1")).resolves.toEqual(expect.objectContaining({
      code: "123456",
      text: "Your code is 123456",
    }));
  });

  it("can update the logger used by a cached SMSPool provider", async () => {
    const staleLogger = {
      wait: jest.fn(),
    };
    const currentLogger = {
      wait: jest.fn(),
    };
    mockedFetch.mockResolvedValue(jsonResponse({ status: 3, sms: "123456", full_sms: "Your code is 123456" }));

    const provider = createSmsPoolProvider({
      apiKey: "key-1",
      pollAttempts: 1,
      pollIntervalMs: 1,
      logger: staleLogger as any,
    });
    provider.setLogger(currentLogger as any);

    await expect(provider.waitForVerificationCode("order-1")).resolves.toEqual(expect.objectContaining({
      code: "123456",
    }));
    expect(staleLogger.wait).not.toHaveBeenCalled();
    expect(currentLogger.wait).toHaveBeenCalledWith(
      "短信验证码等待已开始",
      expect.objectContaining({
        provider: "sms-pool",
        activationId: "order-1",
      }),
    );
  });

  it("stops polling when the waiting SMS activation is abandoned", async () => {
    jest.useFakeTimers();
    let abandoned = false;
    mockedFetch.mockImplementation(async (input) => {
      const path = new URL(String(input)).pathname;
      if (path === "/request/active") {
        return jsonResponse([]);
      }
      return jsonResponse({ status: 1, sms: "0", full_sms: "" });
    });

    const provider = createSmsPoolProvider({ apiKey: "key-1", pollAttempts: 48, pollIntervalMs: 5000 });
    const verificationPromise = provider.waitForVerificationCode("order-abort", {
      waitTimeoutMs: 120000,
      shouldAbort: () => abandoned,
    });
    const verificationExpectation = expect(verificationPromise).rejects.toThrow("SMSPool 验证码等待已取消");

    await jest.advanceTimersByTimeAsync(1);
    abandoned = true;
    await jest.advanceTimersByTimeAsync(5000);
    await verificationExpectation;

    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual(["/sms/check", "/request/active"]);
  });

  it("snapshots existing status before requesting another SMS when immediate resend is required", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({ status: 3, sms: "111111", full_sms: "Your code is 111111" }))
      .mockResolvedValueOnce(jsonResponse({ success: 1, message: "resend requested" }))
      .mockResolvedValueOnce(jsonResponse({ status: 3, sms: "654321", full_sms: "Your code is 654321" }));

    const provider = createSmsPoolProvider({ apiKey: "key-1", pollAttempts: 1, pollIntervalMs: 1 });
    await expect(provider.waitForVerificationCode("order-1", {
      resendImmediately: true,
      suppressImmediateResendAction: true,
    })).resolves.toEqual(expect.objectContaining({
      code: "654321",
    }));

    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual(["/sms/check", "/sms/resend", "/sms/check"]);
  });

  it("requests SMSPool resend immediately on a reused activation before the first visible code arrives", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({ success: 1, message: "resend requested" }))
      .mockResolvedValueOnce(jsonResponse({ status: 1, sms: "0", full_sms: "" }))
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({ status: 1, sms: "0", full_sms: "" }))
      .mockResolvedValueOnce(jsonResponse([]));
    const resendAction = jest.fn().mockResolvedValue(undefined);

    const provider = createSmsPoolProvider({ apiKey: "key-1", pollAttempts: 1, pollIntervalMs: 1 });
    await expect(provider.waitForVerificationCode("order-1", {
      resendImmediately: true,
      suppressImmediateResendAction: true,
      resendAction,
    })).rejects.toThrow("SMSPool 长时间未收到验证码");

    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual(["/sms/check", "/request/active", "/sms/resend", "/sms/check", "/request/active"]);
    expect(resendAction).not.toHaveBeenCalled();
  });

  it("honors a 480s wait window with page-only resends every 240s before the first code arrives", async () => {
    jest.useFakeTimers();
    const logger = {
      wait: jest.fn(),
      action: jest.fn(),
      info: jest.fn(),
      warn: jest.fn(),
    };
    mockedFetch.mockImplementation(async (input) => {
      const path = new URL(String(input)).pathname;
      if (path === "/request/active") {
        return jsonResponse([]);
      }
      return jsonResponse({ status: 1, sms: "0", full_sms: "" });
    });
    const resendAction = jest.fn().mockResolvedValue(undefined);

    const provider = createSmsPoolProvider({ apiKey: "key-1", logger: logger as any });
    const verificationPromise = provider.waitForVerificationCode("order-timeout", {
      pollAttempts: 48,
      pollIntervalMs: 5000,
      waitTimeoutMs: 480000,
      resendIntervalMs: 240000,
      maxResendAttempts: 2,
      resendAction,
    });
    const verificationExpectation = expect(verificationPromise).rejects.toThrow("SMSPool 长时间未收到验证码");

    await jest.advanceTimersByTimeAsync(239999);
    expect(resendAction).toHaveBeenCalledTimes(0);

    await jest.advanceTimersByTimeAsync(1);
    await jest.advanceTimersByTimeAsync(240000);
    await verificationExpectation;

    expect(logger.wait).toHaveBeenCalledWith(
      "短信验证码等待已开始",
      expect.objectContaining({
        provider: "sms-pool",
        activationId: "order-timeout",
        waitTimeoutMs: 480000,
        resendIntervalMs: 240000,
        maxResendAttempts: 2,
      }),
    );
    expect(resendAction).toHaveBeenCalledTimes(2);
    expect(logger.action).toHaveBeenCalledWith(
      "短信验证码页面重发已触发",
      expect.objectContaining({
        provider: "sms-pool",
        activationId: "order-timeout",
        resendAttempt: 1,
        maxResendAttempts: 2,
      }),
    );
    expect(logger.wait).toHaveBeenCalledWith(
      "SMSPool 短信验证码轮询中",
      expect.objectContaining({
        activationId: "order-timeout",
        waitTimeoutMs: 480000,
      }),
    );
    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).not.toContain("/sms/resend");
  });

  it("honors zero resend attempts for first-use SMSPool numbers", async () => {
    jest.useFakeTimers();
    const logger = {
      wait: jest.fn(),
      action: jest.fn(),
      info: jest.fn(),
      warn: jest.fn(),
    };
    mockedFetch.mockImplementation(async (input) => {
      const path = new URL(String(input)).pathname;
      if (path === "/request/active") {
        return jsonResponse([{
          order_code: "JWXMTSKN",
          cc: "1",
          number: "3182672350",
          phonenumber: "13182672350",
          code: "0",
          full_code: "",
          short_name: "US",
          service: "OpenAI / ChatGPT",
          status: "pending",
          time_left: 697,
        }]);
      }
      return jsonResponse({ status: 1, sms: "0", full_sms: "" });
    });
    const resendAction = jest.fn().mockResolvedValue(undefined);

    const provider = createSmsPoolProvider({ apiKey: "key-1", logger: logger as any });
    const verificationPromise = provider.waitForVerificationCode("JWXMTSKN", {
      pollAttempts: 48,
      pollIntervalMs: 5000,
      waitTimeoutMs: 240000,
      resendIntervalMs: 240000,
      maxResendAttempts: 0,
      resendAction,
    });
    const verificationExpectation = expect(verificationPromise).rejects.toThrow("SMSPool 长时间未收到验证码");

    await jest.advanceTimersByTimeAsync(240000);
    await verificationExpectation;

    expect(resendAction).not.toHaveBeenCalled();
    expect(logger.action).not.toHaveBeenCalledWith(
      "短信验证码页面重发已触发",
      expect.anything(),
    );
    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).not.toContain("/sms/resend");
  });

  it("logs SMSPool check and active-order reconciliation while waiting without a code", async () => {
    const logger = {
      wait: jest.fn(),
    };
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({ status: 1, sms: "0", full_sms: "" }))
      .mockResolvedValueOnce(jsonResponse([{
        order_code: "order-1",
        status: "completed",
        code: "246810",
        full_code: "Your code is 246810",
        time_left: 650,
      }]));

    const provider = createSmsPoolProvider({
      apiKey: "key-1",
      pollAttempts: 1,
      pollIntervalMs: 1,
      logger: logger as any,
    });

    await expect(provider.waitForVerificationCode("order-1")).resolves.toEqual(expect.objectContaining({
      code: "246810",
    }));
    expect(logger.wait).toHaveBeenCalledWith(
      "SMSPool 验证码状态对账",
      expect.objectContaining({
        activationId: "order-1",
        checkStatus: 1,
        checkCodePresent: false,
        activeFound: true,
        activeStatus: "completed",
        activeCodePresent: true,
        activeTimeLeft: 650,
      }),
    );
    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual(["/sms/check", "/request/active"]);
  });

  it("fails after SMSPool stays pending without a code after activation started", async () => {
    jest.useFakeTimers();
    mockedFetch.mockImplementation(async (input) => {
      const path = new URL(String(input)).pathname;
      const checkCalls = mockedFetch.mock.calls.filter(([callInput]) => new URL(String(callInput)).pathname === "/sms/check").length;
      if (path === "/request/active") {
        return jsonResponse([{
          order_code: "order-1",
          status: checkCalls <= 1 ? "activating" : "pending",
          code: "0",
          full_code: "",
          time_left: 650,
        }]);
      }
      return jsonResponse({ status: checkCalls <= 1 ? 8 : 1, sms: "0", full_sms: "" });
    });

    const provider = createSmsPoolProvider({
      apiKey: "key-1",
      pollAttempts: 20,
      pollIntervalMs: 5000,
    });

    const verificationPromise = provider.waitForVerificationCode("order-1");
    const expectation = expect(verificationPromise).rejects.toMatchObject({
      name: "SmsCodeSendNotStartedError",
    });
    await jest.advanceTimersByTimeAsync(90000);
    await expectation;
    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    const activeReconcileCalls = paths.filter(path => path === "/request/active").length;
    const smsCheckCalls = paths.filter(path => path === "/sms/check").length;
    expect(activeReconcileCalls).toBeGreaterThanOrEqual(2);
    expect(activeReconcileCalls).toBeLessThan(smsCheckCalls);
  });

  it("does not fail a delayed code that arrives after SMSPool briefly returns pending", async () => {
    jest.useFakeTimers();
    mockedFetch.mockImplementation(async (input) => {
      const path = new URL(String(input)).pathname;
      const checkCalls = mockedFetch.mock.calls.filter(([callInput]) => new URL(String(callInput)).pathname === "/sms/check").length;
      if (path === "/request/active") {
        return jsonResponse([{
          order_code: "order-1",
          status: checkCalls <= 1 ? "activating" : "pending",
          code: "0",
          full_code: "",
          time_left: 650,
        }]);
      }
      if (checkCalls >= 4) {
        return jsonResponse({ status: 3, sms: "123456", full_sms: "Your code is 123456" });
      }
      return jsonResponse({ status: checkCalls <= 1 ? 8 : 1, sms: "0", full_sms: "" });
    });

    const provider = createSmsPoolProvider({
      apiKey: "key-1",
      pollAttempts: 20,
      pollIntervalMs: 5000,
    });

    const verificationPromise = provider.waitForVerificationCode("order-1");
    await jest.advanceTimersByTimeAsync(20000);
    await expect(verificationPromise).resolves.toEqual(expect.objectContaining({
      code: "123456",
    }));
  });

  it("returns a code that arrives at the scheduled page resend boundary instead of requesting another SMS", async () => {
    jest.useFakeTimers();
    mockedFetch.mockImplementation(async (input) => {
      const path = new URL(String(input)).pathname;
      if (path === "/request/active") {
        return jsonResponse([]);
      }
      return jsonResponse({ status: 1, sms: "0", full_sms: "" });
    });
    const resendAction = jest.fn().mockResolvedValue(undefined);

    const provider = createSmsPoolProvider({ apiKey: "key-1", pollAttempts: 10, pollIntervalMs: 5000 });
    const verificationPromise = provider.waitForVerificationCode("order-boundary", {
      waitTimeoutMs: 480000,
      resendIntervalMs: 240000,
      maxResendAttempts: 2,
      resendAction,
    });

    await jest.advanceTimersByTimeAsync(235000);
    mockedFetch.mockImplementation(async (input) => {
      const path = new URL(String(input)).pathname;
      if (path === "/request/active") {
        return jsonResponse([{
          order_code: "order-boundary",
          status: "completed",
          code: "246810",
          full_code: "Your code is 246810",
        }]);
      }
      return jsonResponse({ status: 3, sms: "246810", full_sms: "Your code is 246810" });
    });
    await jest.advanceTimersByTimeAsync(5000);

    await expect(verificationPromise).resolves.toEqual(expect.objectContaining({
      code: "246810",
    }));
    expect(resendAction).toHaveBeenCalledTimes(0);
    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).not.toContain("/sms/resend");
  });

  it("throws a resend cooldown error when SMSPool returns a resend retry-after window", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({ status: 3, sms: "654321", full_sms: "Your code is 654321" }))
      .mockResolvedValueOnce(jsonResponse({
        success: 0,
        message: "This phonenumber is not available at the moment, please try again later in 1786 seconds!",
      }));

    const provider = createSmsPoolProvider({ apiKey: "key-1", pollAttempts: 3, pollIntervalMs: 1 });
    await expect(provider.waitForVerificationCode("order-1")).resolves.toEqual(expect.objectContaining({
      code: "654321",
    }));
    await expect(provider.waitForVerificationCode("order-1", {
      resendImmediately: true,
      suppressImmediateResendAction: true,
    })).rejects.toMatchObject({
      name: "SmsResendCooldownError",
      retryAfterSeconds: 1786,
    } satisfies Partial<SmsResendCooldownError>);

    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual(["/sms/check", "/sms/resend"]);
  });

  it("returns a fresh SMSPool code after resend is accepted", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({ status: 3, sms: "654321", full_sms: "Your code is 654321" }))
      .mockResolvedValueOnce(jsonResponse({ success: 1, message: "resend requested" }))
      .mockResolvedValueOnce(jsonResponse({ status: 3, sms: "123456", full_sms: "Your code is 123456" }));

    const provider = createSmsPoolProvider({ apiKey: "key-1", pollAttempts: 1, pollIntervalMs: 1 });
    await expect(provider.waitForVerificationCode("order-1")).resolves.toEqual(expect.objectContaining({
      code: "654321",
    }));
    await expect(provider.waitForVerificationCode("order-1", {
      resendImmediately: true,
      suppressImmediateResendAction: true,
    })).resolves.toEqual(expect.objectContaining({
      code: "123456",
    }));

    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual(["/sms/check", "/sms/resend", "/sms/check"]);
  });

  it("snapshots an existing SMSPool code before immediate resend on a restored activation", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({ status: 3, sms: "654321", full_sms: "Your code is 654321" }))
      .mockResolvedValueOnce(jsonResponse({ success: 1, message: "resend requested" }))
      .mockResolvedValueOnce(jsonResponse({ status: 3, sms: "654321", full_sms: "Your code is 654321" }))
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({ status: 3, sms: "123456", full_sms: "Your code is 123456" }));

    const provider = createSmsPoolProvider({ apiKey: "key-1", pollAttempts: 2, pollIntervalMs: 1 });

    await expect(provider.waitForVerificationCode("order-1", {
      resendImmediately: true,
      suppressImmediateResendAction: true,
    })).resolves.toEqual(expect.objectContaining({
      code: "123456",
    }));

    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual(["/sms/check", "/sms/resend", "/sms/check", "/request/active", "/sms/check"]);
  });
});

describe("SMSPool metadata", () => {
  beforeEach(() => {
    mockedFetch.mockReset();
  });

  it("reads countries, services and pools from SMSPool public endpoints", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse([{ ID: 1, name: "United States", short_name: "US", cc: "1", region: "North America" }]))
      .mockResolvedValueOnce(jsonResponse([{ ID: 671, name: "OpenAI / ChatGPT", favourite: 0 }]))
      .mockResolvedValueOnce(jsonResponse([{ ID: 3, name: "Charlie" }]));

    await expect(getSmsPoolCountries()).resolves.toEqual([expect.objectContaining({
      id: 1,
      eng: "United States",
      shortName: "US",
      visible: true,
      retry: true,
      disabled: false,
    })]);
    await expect(getSmsPoolServices({}, { country: 1 })).resolves.toEqual([expect.objectContaining({
      id: 671,
      name: "OpenAI / ChatGPT",
      disabled: false,
    })]);
    await expect(getSmsPoolPools()).resolves.toEqual([expect.objectContaining({
      id: 3,
      name: "Charlie",
      disabled: false,
    })]);

    const urls = mockedFetch.mock.calls.map(([input]) => new URL(String(input)));
    expect(urls.map(url => url.pathname)).toEqual([
      "/country/retrieve_all",
      "/service/retrieve_all",
      "/pool/retrieve_all",
    ]);
    expect(urls[1].searchParams.get("country")).toBe("1");
  });
});
