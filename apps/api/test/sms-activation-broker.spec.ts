import { ActivationBroker } from "../src/automation/sms/activation-broker";
import type { SmsProvider } from "../src/automation/sms/provider";

function buildProvider(overrides: Partial<SmsProvider> = {}): SmsProvider {
  return {
    requestActivation: jest.fn().mockResolvedValue({
      activationId: "act-1",
      phoneNumber: "15551234567",
      expiresAt: new Date(Date.now() + 60_000),
      canRequestAnotherSms: true,
    }),
    requestAnotherSms: jest.fn().mockResolvedValue("ACCESS_RETRY_GET"),
    waitForVerificationCode: jest.fn().mockResolvedValue({
      code: "123456",
      source: "sms",
      rawStatus: "STATUS_OK:123456",
    }),
    completeActivation: jest.fn().mockResolvedValue("ACCESS_ACTIVATION"),
    cancelAndWithdraw: jest.fn().mockResolvedValue("ACCESS_CANCEL"),
    cancelActivation: jest.fn().mockResolvedValue("ACCESS_CANCEL"),
    ...overrides,
  };
}

describe("ActivationBroker", () => {
  it("reuses an activation and requests another SMS after a successful attempt", async () => {
    const provider = buildProvider();
    const broker = new ActivationBroker(provider);

    const firstLease = await broker.getActivation();
    await expect(firstLease.waitForVerificationCode()).resolves.toEqual(expect.objectContaining({
      code: "123456",
      source: "sms",
    }));
    await broker.markAsSucceed();

    const secondLease = await broker.getActivation();

    expect(provider.requestActivation).toHaveBeenCalledTimes(1);
    expect(provider.requestAnotherSms).toHaveBeenCalledWith("act-1");
    expect(secondLease.isNewActivation).toBe(false);
    expect(secondLease.requestedAnotherSms).toBe(true);
    expect(secondLease.round).toBe(2);
  });

  it("restores successful binding count when reusing an active provider-side activation after restart", async () => {
    const provider = buildProvider({
      requestActivation: jest.fn().mockResolvedValue({
        activationId: "act-1",
        phoneNumber: "15551234567",
        expiresAt: new Date(Date.now() + 60_000),
        canRequestAnotherSms: true,
        reusedExisting: true,
      }),
    });
    const bindingStore = {
      getUsage: jest.fn().mockResolvedValue({ successfulTokenBindings: 2 }),
    };
    const broker = new ActivationBroker(provider, bindingStore, "herosms");

    const lease = await broker.getActivation();

    expect(bindingStore.getUsage).toHaveBeenCalledWith({
      provider: "herosms",
      activationId: "act-1",
    });
    expect(lease.round).toBe(3);
    expect(provider.requestAnotherSms).not.toHaveBeenCalled();
  });

  it("keeps the activation after three page-accepted uses until three token bindings are confirmed", async () => {
    const provider = buildProvider();
    const bindingStore = {
      confirmSuccess: jest.fn()
        .mockResolvedValueOnce({ successfulTokenBindings: 1, confirmed: true })
        .mockResolvedValueOnce({ successfulTokenBindings: 2, confirmed: true })
        .mockResolvedValueOnce({ successfulTokenBindings: 3, confirmed: true }),
    };
    const broker = new ActivationBroker(provider, bindingStore, "herosms");
    const rounds: number[] = [];

    for (let index = 0; index < 3; index += 1) {
      const lease = await broker.getActivation();
      rounds.push(lease.round);
      await lease.waitForVerificationCode();
      await broker.markAsSucceed();
      expect(provider.completeActivation).not.toHaveBeenCalled();
      await broker.confirmAccountSuccess({
        runId: `run-${index + 1}`,
        email: `user-${index + 1}@example.com`,
        accountId: `account-${index + 1}`,
        tokenPresent: true,
      });
    }

    expect(rounds).toEqual([1, 2, 3]);
    expect(provider.requestActivation).toHaveBeenCalledTimes(1);
    expect(provider.requestAnotherSms).toHaveBeenCalledTimes(2);
    expect(provider.requestAnotherSms).toHaveBeenNthCalledWith(1, "act-1");
    expect(provider.requestAnotherSms).toHaveBeenNthCalledWith(2, "act-1");
    expect(provider.completeActivation).toHaveBeenCalledWith("act-1");
    expect(bindingStore.confirmSuccess).toHaveBeenCalledTimes(3);

    await broker.getActivation();
    expect(provider.requestActivation).toHaveBeenCalledTimes(2);
  });

  it("does not complete an activation when the account had no recorded SMS attempt", async () => {
    const provider = buildProvider();
    const bindingStore = {
      confirmSuccess: jest.fn().mockResolvedValue({ successfulTokenBindings: 3, confirmed: false }),
    };
    const broker = new ActivationBroker(provider, bindingStore, "herosms");

    await broker.getActivation();
    await broker.confirmAccountSuccess({
      runId: "run-no-attempt",
      email: "skip-phone@example.com",
      accountId: "account-no-attempt",
      tokenPresent: true,
    });

    expect(provider.completeActivation).not.toHaveBeenCalled();
  });

  it("queues concurrent activation requests and reuses the current phone after the active attempt finishes", async () => {
    let resolveFirstCode!: () => void;
    const firstCodeReady = new Promise<void>((resolve) => {
      resolveFirstCode = resolve;
    });
    const waitForVerificationCode = jest.fn()
      .mockImplementationOnce(async () => {
        await firstCodeReady;
        return {
          code: "111111",
          source: "sms",
          rawStatus: "STATUS_OK:111111",
        };
      })
      .mockResolvedValue({
        code: "222222",
        source: "sms",
        rawStatus: "STATUS_OK:222222",
      });
    const provider = buildProvider({ waitForVerificationCode });
    const broker = new ActivationBroker(provider);

    const firstLease = await broker.getActivation();
    const firstCodePromise = firstLease.waitForVerificationCode();
    const secondLeasePromise = broker.getActivation();

    await Promise.resolve();
    expect(provider.requestAnotherSms).not.toHaveBeenCalled();

    resolveFirstCode();
    await expect(firstCodePromise).resolves.toEqual(expect.objectContaining({ code: "111111" }));
    await broker.markAsSucceed();
    const secondLease = await secondLeasePromise;

    expect(provider.requestAnotherSms).toHaveBeenCalledWith("act-1");
    expect(secondLease.isNewActivation).toBe(false);
    expect(secondLease.requestedAnotherSms).toBe(true);
    expect(secondLease.round).toBe(2);
  });

  it("does not mark an attempt successful until the caller confirms page acceptance", async () => {
    const provider = buildProvider();
    const broker = new ActivationBroker(provider);

    const lease = await broker.getActivation();
    await expect(lease.waitForVerificationCode()).resolves.toEqual(expect.objectContaining({ code: "123456" }));

    expect(provider.requestAnotherSms).not.toHaveBeenCalled();
    expect(provider.completeActivation).not.toHaveBeenCalled();
    await broker.markAsFailed();
    expect(provider.completeActivation).not.toHaveBeenCalled();
  });

  it("cancels the current activation when a phone submission failure forces rotation", async () => {
    const provider = buildProvider();
    const broker = new ActivationBroker(provider);

    await broker.getActivation();
    await broker.markAsFailed(true);

    expect(provider.completeActivation).toHaveBeenCalledWith("act-1");
    expect(provider.cancelActivation).not.toHaveBeenCalled();
  });

  it("discards a phone-in-use activation immediately and withdraws it after the minimum age", async () => {
    jest.useFakeTimers();
    try {
      const provider = buildProvider({
        requestActivation: jest.fn()
          .mockResolvedValueOnce({
            activationId: "act-used",
            phoneNumber: "15551234567",
            expiresAt: new Date(Date.now() + 60_000),
            canRequestAnotherSms: true,
          })
          .mockResolvedValueOnce({
            activationId: "act-next",
            phoneNumber: "15557654321",
            expiresAt: new Date(Date.now() + 60_000),
            canRequestAnotherSms: true,
          }),
      });
      const broker = new ActivationBroker(provider);

      await broker.getActivation();
      await broker.discardAndCancelCurrentActivation("phone_number_in_use");
      const nextLease = await broker.getActivation();

      expect(nextLease.activationId).toBe("act-next");
      expect(provider.requestActivation).toHaveBeenCalledTimes(2);
      expect(provider.cancelActivation).not.toHaveBeenCalled();

      await jest.advanceTimersByTimeAsync(2 * 60 * 1000);

      expect(provider.cancelActivation).toHaveBeenCalledWith("act-used");
    } finally {
      jest.useRealTimers();
    }
  });
});
