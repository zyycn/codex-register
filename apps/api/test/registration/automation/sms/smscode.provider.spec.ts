jest.mock("@smscode/sdk", () => ({
  SmscodeClient: jest.fn(),
  NoOfferAvailableError: class NoOfferAvailableError extends Error {},
  OtpTimeoutError: class OtpTimeoutError extends Error {},
  NotFoundError: class NotFoundError extends Error {},
}));

import { NoOfferAvailableError, OtpTimeoutError, SmscodeClient } from "@smscode/sdk";

import {
  createSmsCodeGgProvider,
  getSmsCodeGgCatalogCountries,
  getSmsCodeGgCatalogOperators,
  getSmsCodeGgCatalogProducts,
  getSmsCodeGgCatalogServices,
} from "../../../../src/registration/automation/sms/smscode";
import { SmsVerificationCodeTimeoutError } from "../../../../src/registration/automation/sms/provider";
import { SmsCodeProductNoOfferBackoffError } from "../../../../src/registration/automation/sms/smscode-product-strategy";

const mockedSmscodeClient = jest.mocked(SmscodeClient);

const mockOrders = {
  create: jest.fn(),
  get: jest.fn(),
  resend: jest.fn(),
  finish: jest.fn(),
  cancel: jest.fn(),
  waitForOtp: jest.fn(),
};

const mockCatalog = {
  countries: jest.fn(),
  services: jest.fn(),
  products: jest.fn(),
  operators: jest.fn(),
};

const routedProducts = [
  {
    id: 101,
    catalog_product_id: 2889,
    name: "OpenAI low price",
    price: { amount: "0.0550" },
    available: 10,
    active: true,
    operator_id: 0,
    operator_name: "",
  },
  {
    id: 102,
    catalog_product_id: 2889,
    name: "OpenAI sticky",
    price: { amount: "0.0948" },
    available: 20,
    active: true,
    operator_id: 0,
    operator_name: "",
  },
];

function createProductStrategyStore(snapshot: Record<string, unknown>) {
  return {
    getSnapshot: jest.fn().mockResolvedValue({
      preferredProductId: null,
      lastCheaperProbeAt: null,
      products: [],
      ...snapshot,
    }),
    recordSelection: jest.fn().mockResolvedValue(undefined),
    recordOtpSuccess: jest.fn().mockResolvedValue(undefined),
    recordOtpTimeout: jest.fn().mockResolvedValue({
      consecutiveFailures: 1,
      cooldownUntil: null,
    }),
    recordNoOffer: jest.fn().mockResolvedValue({
      cooldownUntil: new Date("2026-08-08T14:05:00.000Z"),
    }),
  };
}

function mockRoutedOrder(productId: number, priceUsd: string) {
  mockOrders.create.mockResolvedValue({
    orders: [{
      id: 501,
      phone_number: "+34 612 345 678",
      product_id: productId,
      catalog_product_id: 2889,
      amount: { amount: priceUsd },
    }],
  });
}

describe("createSmsCodeGgProvider", () => {
  beforeEach(() => {
    Object.values(mockOrders).forEach(mock => mock.mockReset());
    Object.values(mockCatalog).forEach(mock => mock.mockReset());
    mockedSmscodeClient.mockReset();
    mockedSmscodeClient.mockImplementation(() => ({ orders: mockOrders, catalog: mockCatalog }) as any);
  });

  it("uses the official v2 SDK client to buy a routed catalog product", async () => {
    mockOrders.create.mockResolvedValue({
      orders: [{
        id: 101,
        phone_number: "+1 555 123 4567",
        expires_at: "2026-08-06T12:00:00.000Z",
      }],
    });

    const provider = createSmsCodeGgProvider({
      apiKey: "sc-token",
      baseUrl: "https://api.smscode.gg/v2",
    });
    const activation = await provider.requestPhoneNumber({
      catalogProductId: 88,
      operatorId: 42,
      minPrice: "0.20",
      maxPrice: "0.50",
      preferProvider: "carrier-a",
      policy: "best_success",
    });

    expect(mockedSmscodeClient).toHaveBeenCalledWith({
      token: "sc-token",
      baseUrl: "https://api.smscode.gg",
      timeoutMs: 15000,
      maxRetries: 2,
    });
    expect(mockOrders.create).toHaveBeenCalledWith({
      catalog_product_id: 88,
      quantity: 1,
      operator_id: 42,
      min_price: "0.20",
      max_price: "0.50",
      prefer_provider: "carrier-a",
      policy: "best_success",
    });
    expect(activation).toEqual(expect.objectContaining({
      activationId: "101",
      phoneNumber: "15551234567",
      canRequestAnotherSms: true,
    }));
  });

  it("uses the SDK OTP wait helper with the configured polling window", async () => {
    mockOrders.waitForOtp.mockResolvedValue({
      otpCode: "123456",
      order: {
        otp_message: "Your code is 123456",
        otp_received_at: "2026-08-06T12:00:00.000Z",
      },
    });
    const provider = createSmsCodeGgProvider({
      apiKey: "sc-token",
      pollAttempts: 1,
      pollIntervalMs: 25,
    });

    await expect(provider.waitForVerificationCode("101", {
      waitTimeoutMs: 1000,
      pollIntervalMs: 25,
      maxResendAttempts: 0,
    })).resolves.toEqual(expect.objectContaining({
      code: "123456",
      source: "smscode",
      text: "Your code is 123456",
    }));
    expect(mockOrders.waitForOtp).toHaveBeenCalledWith(101, expect.objectContaining({
      timeoutMs: expect.any(Number),
      pollIntervalMs: 25,
      sleep: expect.any(Function),
    }));
  });

  it("keeps ordering the OTP-successful product while its sticky window is active", async () => {
    mockCatalog.products.mockResolvedValue({ products: routedProducts });
    mockRoutedOrder(102, "0.0948");
    const productStrategyStore = createProductStrategyStore({
      preferredProductId: 102,
      lastCheaperProbeAt: new Date(),
    });
    const provider = createSmsCodeGgProvider({
      apiKey: "sc-token",
      productStrategyStore,
    });

    await expect(provider.requestPhoneNumber({
      countryId: 34,
      platformId: 20,
      catalogProductId: 2889,
      maxPrice: "0.1000",
    })).resolves.toEqual(expect.objectContaining({
      activationId: "501",
      productId: 102,
      priceUsd: "0.0948",
    }));

    expect(mockOrders.create).toHaveBeenCalledWith({ product_id: 102, quantity: 1 });
    expect(productStrategyStore.recordSelection).toHaveBeenCalledWith(
      { countryId: 34, platformId: 20, catalogProductId: 2889, operatorId: 0 },
      expect.objectContaining({ productId: 102, priceUsd: "0.0948" }),
      "sticky",
      expect.any(Date),
    );
  });

  it("periodically probes a cheaper product instead of staying on one segment forever", async () => {
    mockCatalog.products.mockResolvedValue({ products: routedProducts });
    mockRoutedOrder(101, "0.0550");
    const productStrategyStore = createProductStrategyStore({
      preferredProductId: 102,
      lastCheaperProbeAt: new Date(Date.now() - 5 * 60 * 1000),
    });
    const provider = createSmsCodeGgProvider({
      apiKey: "sc-token",
      productStrategyStore,
    });

    await provider.requestPhoneNumber({
      countryId: 34,
      platformId: 20,
      catalogProductId: 2889,
    });

    expect(mockOrders.create).toHaveBeenCalledWith({ product_id: 101, quantity: 1 });
    expect(productStrategyStore.recordSelection).toHaveBeenCalledWith(
      { countryId: 34, platformId: 20, catalogProductId: 2889, operatorId: 0 },
      expect.objectContaining({ productId: 101, priceUsd: "0.0550" }),
      "cheaper_probe",
      expect.any(Date),
    );
  });

  it("backs off a product with no purchasable offer and tries another segment", async () => {
    mockCatalog.products.mockResolvedValue({ products: routedProducts });
    mockOrders.create
      .mockRejectedValueOnce(new NoOfferAvailableError("NO_OFFER_AVAILABLE"))
      .mockResolvedValueOnce({
        orders: [{
          id: 502,
          phone_number: "+34 612 345 679",
          product_id: 102,
          catalog_product_id: 2889,
          amount: { amount: "0.0948" },
        }],
      });
    const productStrategyStore = createProductStrategyStore({});
    const provider = createSmsCodeGgProvider({
      apiKey: "sc-token",
      productStrategyStore,
    });

    await expect(provider.requestPhoneNumber({
      countryId: 34,
      platformId: 20,
      catalogProductId: 2889,
    })).resolves.toEqual(expect.objectContaining({
      activationId: "502",
      productId: 102,
    }));

    expect(mockOrders.create).toHaveBeenNthCalledWith(1, { product_id: 101, quantity: 1 });
    expect(mockOrders.create).toHaveBeenNthCalledWith(2, { product_id: 102, quantity: 1 });
    expect(productStrategyStore.recordNoOffer).toHaveBeenCalledWith(
      { countryId: 34, platformId: 20, catalogProductId: 2889, operatorId: 0 },
      expect.objectContaining({ productId: 101, priceUsd: "0.0550" }),
      expect.any(Date),
      2 * 60 * 1000,
    );
    expect(productStrategyStore.recordOtpTimeout).not.toHaveBeenCalled();
  });

  it("treats the SDK no-numbers message as no-offer and tries the next segment in range", async () => {
    mockCatalog.products.mockResolvedValue({ products: routedProducts });
    mockOrders.create
      .mockRejectedValueOnce(new Error("No numbers available right now. Try another option."))
      .mockResolvedValueOnce({
        orders: [{
          id: 502,
          phone_number: "+34 612 345 679",
          product_id: 102,
          catalog_product_id: 2889,
          amount: { amount: "0.0948" },
        }],
      });
    const productStrategyStore = createProductStrategyStore({});
    const provider = createSmsCodeGgProvider({
      apiKey: "sc-token",
      productStrategyStore,
    });

    await expect(provider.requestPhoneNumber({
      countryId: 34,
      platformId: 20,
      catalogProductId: 2889,
      minPrice: "0.03",
      maxPrice: "0.10",
    })).resolves.toEqual(expect.objectContaining({
      activationId: "502",
      productId: 102,
    }));

    expect(mockOrders.create).toHaveBeenNthCalledWith(1, { product_id: 101, quantity: 1 });
    expect(mockOrders.create).toHaveBeenNthCalledWith(2, { product_id: 102, quantity: 1 });
    expect(productStrategyStore.recordNoOffer).toHaveBeenCalledWith(
      { countryId: 34, platformId: 20, catalogProductId: 2889, operatorId: 0 },
      expect.objectContaining({ productId: 101, priceUsd: "0.0550" }),
      expect.any(Date),
      2 * 60 * 1000,
    );
  });

  it("does not try another segment when an explicitly configured product has no offer", async () => {
    mockCatalog.products.mockResolvedValue({ products: routedProducts });
    mockOrders.create.mockRejectedValue(new NoOfferAvailableError("NO_OFFER_AVAILABLE"));
    const productStrategyStore = createProductStrategyStore({
      preferredProductId: 102,
      lastCheaperProbeAt: new Date(),
    });
    const provider = createSmsCodeGgProvider({
      apiKey: "sc-token",
      productStrategyStore,
    });

    await expect(provider.requestPhoneNumber({
      countryId: 34,
      platformId: 20,
      productId: 101,
    })).rejects.toBeInstanceOf(SmsCodeProductNoOfferBackoffError);

    expect(mockOrders.create).toHaveBeenCalledTimes(1);
    expect(mockOrders.create).toHaveBeenCalledWith({ product_id: 101, quantity: 1 });
    expect(productStrategyStore.recordNoOffer).toHaveBeenCalledWith(
      { countryId: 34, platformId: 20, catalogProductId: 2889, operatorId: 0 },
      expect.objectContaining({ productId: 101, priceUsd: "0.0550" }),
      expect.any(Date),
      2 * 60 * 1000,
    );
    expect(productStrategyStore.recordSelection).toHaveBeenCalledWith(
      { countryId: 34, platformId: 20, catalogProductId: 2889, operatorId: 0 },
      expect.objectContaining({ productId: 101, priceUsd: "0.0550" }),
      "configured",
      expect.any(Date),
    );
  });

  it("orders an exact product id directly when it is absent from catalog candidates", async () => {
    mockCatalog.products.mockResolvedValue({ products: routedProducts });
    mockOrders.create.mockResolvedValue({
      orders: [{
        id: 503,
        phone_number: "+34 612 345 680",
        product_id: 999,
        catalog_product_id: 2889,
        amount: { amount: "0.0314" },
      }],
    });
    const productStrategyStore = createProductStrategyStore({
      preferredProductId: 102,
      lastCheaperProbeAt: new Date(),
    });
    const provider = createSmsCodeGgProvider({
      apiKey: "sc-token",
      productStrategyStore,
    });

    await expect(provider.requestPhoneNumber({
      countryId: 34,
      platformId: 20,
      productId: 999,
    })).resolves.toEqual(expect.objectContaining({
      activationId: "503",
      productId: 999,
      priceUsd: "0.0314",
    }));

    expect(mockOrders.create).toHaveBeenCalledTimes(1);
    expect(mockOrders.create).toHaveBeenCalledWith({ product_id: 999, quantity: 1 });
    expect(productStrategyStore.recordSelection).not.toHaveBeenCalled();
  });

  it("stops after all available product segments report no purchasable offer", async () => {
    mockCatalog.products.mockResolvedValue({ products: routedProducts });
    mockOrders.create.mockRejectedValue(new NoOfferAvailableError("NO_OFFER_AVAILABLE"));
    const productStrategyStore = createProductStrategyStore({});
    const provider = createSmsCodeGgProvider({
      apiKey: "sc-token",
      productStrategyStore,
    });

    await expect(provider.requestPhoneNumber({
      countryId: 34,
      platformId: 20,
      catalogProductId: 2889,
    })).rejects.toBeInstanceOf(SmsCodeProductNoOfferBackoffError);

    expect(mockOrders.create).toHaveBeenCalledTimes(2);
    expect(productStrategyStore.recordNoOffer).toHaveBeenCalledTimes(2);
    expect(productStrategyStore.recordOtpTimeout).not.toHaveBeenCalled();
  });

  it("promotes the selected product only after an OTP is actually received", async () => {
    mockCatalog.products.mockResolvedValue({ products: routedProducts });
    mockRoutedOrder(102, "0.0948");
    const productStrategyStore = createProductStrategyStore({});
    mockOrders.waitForOtp
      .mockRejectedValueOnce(new OtpTimeoutError(501, 1000))
      .mockResolvedValueOnce({
        otpCode: "654321",
        order: {
          otp_message: "Your code is 654321",
          otp_received_at: "2026-08-08T14:00:00.000Z",
        },
      });
    const provider = createSmsCodeGgProvider({
      apiKey: "sc-token",
      productStrategyStore,
    });
    const activation = await provider.requestPhoneNumber({
      countryId: 34,
      platformId: 20,
      productId: 102,
    });

    await expect(provider.waitForVerificationCode(activation.activationId, {
      waitTimeoutMs: 5000,
      pollIntervalMs: 25,
      resendIntervalMs: 1000,
      maxResendAttempts: 1,
    })).resolves.toEqual(expect.objectContaining({ code: "654321" }));

    expect(productStrategyStore.recordOtpTimeout).not.toHaveBeenCalled();
    expect(productStrategyStore.recordOtpSuccess).toHaveBeenCalledWith(
      { countryId: 34, platformId: 20, catalogProductId: 2889, operatorId: 0 },
      expect.objectContaining({ productId: 102, priceUsd: "0.0948" }),
      new Date("2026-08-08T14:00:00.000Z"),
    );
  });

  it("counts a product failure only when the final OTP wait times out", async () => {
    mockCatalog.products.mockResolvedValue({ products: routedProducts });
    mockRoutedOrder(102, "0.0948");
    const productStrategyStore = createProductStrategyStore({});
    mockOrders.waitForOtp.mockRejectedValue(new OtpTimeoutError(501, 1000));
    const provider = createSmsCodeGgProvider({
      apiKey: "sc-token",
      productStrategyStore,
    });
    const activation = await provider.requestPhoneNumber({
      countryId: 34,
      platformId: 20,
      productId: 102,
    });

    await expect(provider.waitForVerificationCode(activation.activationId, {
      waitTimeoutMs: 1000,
      pollIntervalMs: 25,
      maxResendAttempts: 0,
    })).rejects.toBeInstanceOf(SmsVerificationCodeTimeoutError);

    expect(productStrategyStore.recordOtpSuccess).not.toHaveBeenCalled();
    expect(productStrategyStore.recordOtpTimeout).toHaveBeenCalledTimes(1);
    expect(productStrategyStore.recordOtpTimeout).toHaveBeenCalledWith(
      { countryId: 34, platformId: 20, catalogProductId: 2889, operatorId: 0 },
      expect.objectContaining({ productId: 102, priceUsd: "0.0948" }),
      expect.any(Date),
      3,
      5 * 60 * 1000,
    );
  });

  it("does not resend when the server capability says the order cannot be resent", async () => {
    mockOrders.get.mockResolvedValue({ can_resend: false });
    const provider = createSmsCodeGgProvider({ apiKey: "sc-token" });

    await expect(provider.requestAnotherSms("101"))
      .rejects.toThrow("SMSCode 当前订单不可重发短信");
    expect(mockOrders.resend).not.toHaveBeenCalled();
  });

  it("lists active country, service, product and operator choices through the SDK catalog", async () => {
    mockCatalog.countries.mockResolvedValue([{ id: 48, code: "co", name: "Colombia", dial_code: "57", emoji: "🇨🇴", active: true }]);
    mockCatalog.services.mockResolvedValue([{ id: 62, code: "openai", name: "OpenAI (ChatGPT)", active: true }]);
    mockCatalog.products.mockResolvedValue({
      products: [{
        id: 1024,
        catalog_product_id: 88,
        name: "OpenAI (ChatGPT) - Colombia",
        price: { amount: "0.0800" },
        available: 12,
        active: true,
        operator_id: 42,
        operator_name: "Claro",
      }],
    });
    mockCatalog.operators.mockResolvedValue([{ operator_id: 42, code: "claro", name: "Claro" }]);
    const clientConfig = { apiKey: "sc-token" };

    await expect(getSmsCodeGgCatalogCountries(clientConfig)).resolves.toEqual([{
      id: 48,
      code: "co",
      name: "Colombia",
      dialCode: "57",
      emoji: "🇨🇴",
    }]);
    await expect(getSmsCodeGgCatalogServices(clientConfig, 48)).resolves.toEqual([{
      id: 62,
      code: "openai",
      name: "OpenAI (ChatGPT)",
    }]);
    await expect(getSmsCodeGgCatalogProducts(clientConfig, { countryId: 48, platformId: 62 })).resolves.toEqual([{
      id: 1024,
      catalogProductId: 88,
      name: "OpenAI (ChatGPT) - Colombia",
      priceUsd: "0.0800",
      available: 12,
      operatorId: 42,
      operatorName: "Claro",
    }]);
    await expect(getSmsCodeGgCatalogOperators(clientConfig, { countryId: 48, platformId: 62 })).resolves.toEqual([{
      id: 42,
      code: "claro",
      name: "Claro",
    }]);
    expect(mockCatalog.products).toHaveBeenCalledWith({ country_id: 48, platform_id: 62, limit: 1000 });
  });
});
