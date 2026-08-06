jest.mock("@smscode/sdk", () => ({
  SmscodeClient: jest.fn(),
  OtpTimeoutError: class OtpTimeoutError extends Error {},
  NotFoundError: class NotFoundError extends Error {},
}));

import { SmscodeClient } from "@smscode/sdk";

import {
  createSmsCodeGgProvider,
  getSmsCodeGgCatalogCountries,
  getSmsCodeGgCatalogOperators,
  getSmsCodeGgCatalogProducts,
  getSmsCodeGgCatalogServices,
} from "../../../../src/registration/automation/sms/smscode";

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
