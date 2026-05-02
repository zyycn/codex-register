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
    expect(paths).toEqual(["/sms/resend", "/sms/check"]);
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
