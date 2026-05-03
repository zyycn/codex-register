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
} from "../src/automation/sms/sms-pool";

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
    expect(paths).toEqual(["/request/active", "/request/price", "/purchase/sms"]);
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
      }));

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
    expect(paths).toEqual(["/request/active", "/request/price", "/purchase/sms"]);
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

  it("archives a completed SMSPool activation with the known expiry", async () => {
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
      .mockResolvedValueOnce(jsonResponse({
        success: 1,
        message: "The order has been successfully archived.",
      }))
      .mockResolvedValueOnce(jsonResponse({
        success: 1,
        message: "All your inactive orders have been archived.",
      }));

    const provider = createSmsPoolProvider({ apiKey: "key-1" });
    await provider.requestPhoneNumber({
      service: "671",
      country: 1,
      maxPrice: 0.1,
    });

    await expect(provider.completeActivation("order-1")).resolves.toContain("inactive orders have been archived");

    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual([
      "/request/active",
      "/request/price",
      "/purchase/sms",
      "/sms/cancel",
      "/request/archive",
    ]);
    expect(String((mockedFetch.mock.calls[3]?.[1] as any).body)).toBe(
      "key=key-1&orderid=order-1&expiry=1777715735",
    );
    expect(String((mockedFetch.mock.calls[4]?.[1] as any).body)).toBe("key=key-1");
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
      .mockResolvedValueOnce(jsonResponse({
        success: 1,
        message: "The order has been successfully archived.",
      }))
      .mockResolvedValueOnce(jsonResponse({
        success: 1,
        message: "All your inactive orders have been archived.",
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
      }));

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
      "/sms/cancel",
      "/request/archive",
      "/request/active",
      "/request/price",
      "/purchase/sms",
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

  it("requests another SMS before reading status when immediate resend is required", async () => {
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

  it("uses the page resend action instead of SMSPool resend before the first code arrives", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({ status: 1, sms: "0", full_sms: "" }))
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse({ status: 1, sms: "0", full_sms: "" }))
      .mockResolvedValueOnce(jsonResponse([]));
    const resendAction = jest.fn().mockResolvedValue(undefined);

    const provider = createSmsPoolProvider({ apiKey: "key-1", pollAttempts: 1, pollIntervalMs: 1 });
    await expect(provider.waitForVerificationCode("order-1", {
      resendImmediately: true,
      resendAction,
    })).rejects.toThrow("SMSPool 长时间未收到验证码");

    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual(["/sms/check", "/request/active", "/sms/check", "/request/active"]);
    expect(resendAction).toHaveBeenCalledTimes(1);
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

  it("does not return the same SMSPool code again when resend is rejected", async () => {
    mockedFetch
      .mockResolvedValueOnce(jsonResponse({ status: 3, sms: "654321", full_sms: "Your code is 654321" }))
      .mockResolvedValueOnce(jsonResponse({
        success: 0,
        message: "This phonenumber is not available at the moment, please try again later in 1786 seconds!",
      }))
      .mockResolvedValueOnce(jsonResponse({ status: 3, sms: "654321", full_sms: "Your code is 654321" }))
      .mockResolvedValueOnce(jsonResponse([]));

    const provider = createSmsPoolProvider({ apiKey: "key-1", pollAttempts: 1, pollIntervalMs: 1 });
    await expect(provider.waitForVerificationCode("order-1")).resolves.toEqual(expect.objectContaining({
      code: "654321",
    }));
    await expect(provider.waitForVerificationCode("order-1", {
      resendImmediately: true,
      suppressImmediateResendAction: true,
    })).rejects.toThrow("SMSPool 长时间未收到验证码");

    const paths = mockedFetch.mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(paths).toEqual(["/sms/check", "/sms/resend", "/sms/check", "/request/active"]);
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
