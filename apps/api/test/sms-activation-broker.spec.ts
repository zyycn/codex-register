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
    ignoreActivation: jest.fn(),
    cancelAndWithdraw: jest.fn().mockResolvedValue("ACCESS_CANCEL"),
    cancelActivation: jest.fn().mockResolvedValue("ACCESS_CANCEL"),
    ...overrides,
  };
}

describe("ActivationBroker", () => {
  it("reuses an activation and delays requesting another SMS until code wait starts", async () => {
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
    expect(provider.requestAnotherSms).not.toHaveBeenCalled();
    expect(secondLease.isNewActivation).toBe(false);
    expect(secondLease.requestedAnotherSms).toBe(true);
    expect(secondLease.round).toBe(2);
    await secondLease.waitForVerificationCode({ resendImmediately: secondLease.requestedAnotherSms });
    expect(provider.waitForVerificationCode).toHaveBeenLastCalledWith("act-1", {
      resendImmediately: true,
    });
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

  it("reports current successful binding usage for the active activation", async () => {
    const provider = buildProvider({
      requestActivation: jest.fn().mockResolvedValue({
        activationId: "act-usage",
        phoneNumber: "15551234567",
        expiresAt: new Date(Date.now() + 60_000),
        canRequestAnotherSms: true,
        reusedExisting: true,
      }),
    });
    const bindingStore = {
      getUsage: jest.fn().mockResolvedValue({ successfulTokenBindings: 1 }),
    };
    const broker = new ActivationBroker(provider, bindingStore, "herosms");

    await broker.getActivation();

    await expect(broker.getCurrentUsage()).resolves.toEqual({
      successfulTokenBindings: 1,
    });
    expect(bindingStore.getUsage).toHaveBeenLastCalledWith({
      provider: "herosms",
      activationId: "act-usage",
    });
  });

  it("reads binding usage from the database even when the provider does not mark the activation reused", async () => {
    const provider = buildProvider({
      requestActivation: jest.fn().mockResolvedValue({
        activationId: "act-db-bound",
        phoneNumber: "15551234567",
        expiresAt: new Date(Date.now() + 60_000),
        canRequestAnotherSms: true,
      }),
    });
    const bindingStore = {
      getUsage: jest.fn().mockResolvedValue({ successfulTokenBindings: 1 }),
    };
    const broker = new ActivationBroker(provider, bindingStore, "herosms");

    const lease = await broker.getActivation();

    expect(lease.round).toBe(2);
    expect(bindingStore.getUsage).toHaveBeenCalledWith({
      provider: "herosms",
      activationId: "act-db-bound",
    });
    await expect(broker.discardCurrentActivationIfUnused("sms_code_timeout_bound")).resolves.toBe(false);
    expect(provider.cancelActivation).not.toHaveBeenCalled();
  });

  it("skips provider-side reusable activations that already have three token bindings", async () => {
    const provider = buildProvider({
      requestActivation: jest.fn()
        .mockResolvedValueOnce({
          activationId: "act-full",
          phoneNumber: "15551234567",
          expiresAt: new Date(Date.now() + 60_000),
          canRequestAnotherSms: true,
          reusedExisting: true,
        })
        .mockResolvedValueOnce({
          activationId: "act-next",
          phoneNumber: "15557654321",
          expiresAt: new Date(Date.now() + 60_000),
          canRequestAnotherSms: true,
        }),
    });
    const bindingStore = {
      getUsage: jest.fn().mockResolvedValueOnce({ successfulTokenBindings: 3 }),
    };
    const broker = new ActivationBroker(provider, bindingStore, "herosms");

    const lease = await broker.getActivation();

    expect(provider.ignoreActivation).toHaveBeenCalledWith("act-full");
    expect(provider.requestActivation).toHaveBeenCalledTimes(2);
    expect(lease.activationId).toBe("act-next");
    expect(lease.round).toBe(1);
  });

  it("stops reusing an activation after three page-accepted uses and completes it after token confirmation", async () => {
    const provider = buildProvider({
      requestActivation: jest.fn()
        .mockResolvedValueOnce({
          activationId: "act-1",
          phoneNumber: "15551234567",
          expiresAt: new Date(Date.now() + 60_000),
          canRequestAnotherSms: true,
        })
        .mockResolvedValueOnce({
          activationId: "act-2",
          phoneNumber: "15557654321",
          expiresAt: new Date(Date.now() + 60_000),
          canRequestAnotherSms: true,
        }),
    });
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
      await broker.recordAttempt({
        runId: `run-${index + 1}`,
        email: `user-${index + 1}@example.com`,
        activationId: lease.activationId,
        phoneNumber: lease.phoneNumber,
        round: lease.round,
      });
      await lease.waitForVerificationCode();
      await broker.markAsSucceed();
      expect(provider.completeActivation).not.toHaveBeenCalled();
      if (index < 2) {
        await broker.confirmAccountSuccess({
          runId: `run-${index + 1}`,
          email: `user-${index + 1}@example.com`,
          accountId: `account-${index + 1}`,
          tokenPresent: true,
        });
      }
    }

    expect(rounds).toEqual([1, 2, 3]);
    expect(provider.requestActivation).toHaveBeenCalledTimes(1);
    expect(provider.requestAnotherSms).not.toHaveBeenCalled();
    expect(provider.ignoreActivation).toHaveBeenCalledWith("act-1");
    const nextLease = await broker.getActivation();
    expect(nextLease.activationId).toBe("act-2");
    expect(provider.requestActivation).toHaveBeenCalledTimes(2);

    await broker.confirmAccountSuccess({
      runId: "run-3",
      email: "user-3@example.com",
      accountId: "account-3",
      tokenPresent: true,
    });

    expect(provider.completeActivation).toHaveBeenCalledWith("act-1");
    expect(bindingStore.confirmSuccess).toHaveBeenCalledTimes(3);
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

    expect(provider.requestAnotherSms).not.toHaveBeenCalled();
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

  it("releases an active attempt without ending the provider activation", async () => {
    const provider = buildProvider();
    const broker = new ActivationBroker(provider);

    await broker.getActivation();
    await broker.releaseAttempt();
    const nextLease = await broker.getActivation();

    expect(provider.completeActivation).not.toHaveBeenCalled();
    expect(provider.cancelActivation).not.toHaveBeenCalled();
    expect(provider.requestAnotherSms).not.toHaveBeenCalled();
    expect(nextLease.activationId).toBe("act-1");
    expect(nextLease.requestedAnotherSms).toBe(true);
    expect(nextLease.round).toBe(2);
  });

  it("discards the local activation without ending provider activation when rotation is forced", async () => {
    const provider = buildProvider({
      requestActivation: jest.fn()
        .mockResolvedValueOnce({
          activationId: "act-1",
          phoneNumber: "15551234567",
          expiresAt: new Date(Date.now() + 60_000),
          canRequestAnotherSms: true,
        })
        .mockResolvedValueOnce({
          activationId: "act-2",
          phoneNumber: "15557654321",
          expiresAt: new Date(Date.now() + 60_000),
          canRequestAnotherSms: true,
        }),
    });
    const broker = new ActivationBroker(provider);

    await broker.getActivation();
    await broker.markAsFailed(true);
    const nextLease = await broker.getActivation();

    expect(provider.completeActivation).not.toHaveBeenCalled();
    expect(provider.cancelActivation).not.toHaveBeenCalled();
    expect(provider.ignoreActivation).toHaveBeenCalledWith("act-1");
    expect(nextLease.activationId).toBe("act-2");
  });

  it("does not end the provider activation after repeated ordinary failures", async () => {
    const provider = buildProvider();
    const broker = new ActivationBroker(provider);

    for (let index = 0; index < 3; index += 1) {
      await broker.getActivation();
      await broker.markAsFailed();
    }

    expect(provider.completeActivation).not.toHaveBeenCalled();
    expect(provider.cancelActivation).not.toHaveBeenCalled();
  });

  it("treats repeated failure marks for the same attempt as no-ops", async () => {
    const provider = buildProvider();
    const broker = new ActivationBroker(provider);

    await broker.getActivation();
    await broker.markAsFailed();
    await expect(broker.markAsFailed()).resolves.toBeUndefined();

    expect(provider.completeActivation).not.toHaveBeenCalled();
    expect(provider.cancelActivation).not.toHaveBeenCalled();
  });

  it("requests a fresh activation when requesting another SMS fails", async () => {
    const provider = buildProvider({
      requestActivation: jest.fn()
        .mockResolvedValueOnce({
          activationId: "act-dead",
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
      requestAnotherSms: jest.fn().mockRejectedValue(new Error("BAD_STATUS: Wrong status code")),
    });
    const broker = new ActivationBroker(provider);

    await broker.getActivation();
    await broker.markAsSucceed();
    const nextLease = await broker.getActivation();

    expect(provider.requestAnotherSms).not.toHaveBeenCalled();
    expect(provider.requestActivation).toHaveBeenCalledTimes(1);
    expect(nextLease.activationId).toBe("act-dead");
    expect(nextLease.isNewActivation).toBe(false);
    expect(nextLease.requestedAnotherSms).toBe(true);
    expect(nextLease.round).toBe(2);
  });

  it("keeps the provider activation when waiting for the verification code fails until the caller discards it", async () => {
    const waitError = new Error("SMS code timeout");
    const provider = buildProvider({
      requestActivation: jest.fn()
        .mockResolvedValueOnce({
          activationId: "act-timeout",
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
      waitForVerificationCode: jest.fn().mockRejectedValue(waitError),
      completeActivation: jest.fn().mockRejectedValue(new Error("BAD_STATUS: Wrong status code")),
    });
    const broker = new ActivationBroker(provider);

    const lease = await broker.getActivation();
    await expect(lease.waitForVerificationCode()).rejects.toThrow("SMS code timeout");
    const nextLease = await broker.getActivation();

    expect(provider.completeActivation).not.toHaveBeenCalled();
    expect(provider.cancelActivation).not.toHaveBeenCalled();
    expect(provider.requestActivation).toHaveBeenCalledTimes(1);
    expect(provider.requestAnotherSms).not.toHaveBeenCalled();
    expect(nextLease.activationId).toBe("act-timeout");
    expect(nextLease.round).toBe(2);
  });

  it("discards a timed-out activation with no successful bindings when the caller marks it unused", async () => {
    jest.useFakeTimers();
    try {
      const waitError = new Error("SMS code timeout");
      const provider = buildProvider({
        requestActivation: jest.fn()
          .mockResolvedValueOnce({
            activationId: "act-timeout",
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
        waitForVerificationCode: jest.fn().mockRejectedValue(waitError),
      });
      const broker = new ActivationBroker(provider);

      const lease = await broker.getActivation();
      await expect(lease.waitForVerificationCode()).rejects.toThrow("SMS code timeout");
      await expect(broker.discardCurrentActivationIfUnused("sms_code_timeout_unused")).resolves.toBe(true);
      const nextLease = await broker.getActivation();

      expect(provider.ignoreActivation).toHaveBeenCalledWith("act-timeout");
      expect(provider.cancelActivation).not.toHaveBeenCalled();
      expect(provider.requestActivation).toHaveBeenCalledTimes(2);
      expect(nextLease.activationId).toBe("act-next");
      expect(nextLease.round).toBe(1);

      await jest.advanceTimersByTimeAsync(125 * 1000);
      expect(provider.cancelActivation).toHaveBeenCalledWith("act-timeout");
      expect(provider.completeActivation).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it("does not discard a timed-out activation that already has successful bindings", async () => {
    const provider = buildProvider({
      requestActivation: jest.fn().mockResolvedValue({
        activationId: "act-bound",
        phoneNumber: "15551234567",
        expiresAt: new Date(Date.now() + 60_000),
        canRequestAnotherSms: true,
        reusedExisting: true,
      }),
    });
    const bindingStore = {
      getUsage: jest.fn().mockResolvedValue({ successfulTokenBindings: 1 }),
    };
    const broker = new ActivationBroker(provider, bindingStore, "herosms");

    await broker.getActivation();

    await expect(broker.discardCurrentActivationIfUnused("sms_code_timeout_bound")).resolves.toBe(false);
    expect(provider.cancelActivation).not.toHaveBeenCalled();
    expect(await broker.getCurrentUsage()).toEqual({ successfulTokenBindings: 1 });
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

      expect(provider.ignoreActivation).toHaveBeenCalledWith("act-used");
      expect(nextLease.activationId).toBe("act-next");
      expect(provider.requestActivation).toHaveBeenCalledTimes(2);
      expect(provider.cancelActivation).not.toHaveBeenCalled();

      await jest.advanceTimersByTimeAsync(125 * 1000);

      expect(provider.cancelActivation).toHaveBeenCalledWith("act-used");
    } finally {
      jest.useRealTimers();
    }
  });

  it("calculates unused activation withdrawal delay from the provider purchase time", async () => {
    jest.useFakeTimers();
    try {
      const now = new Date("2026-04-15T01:36:00.000Z");
      jest.setSystemTime(now);
      const provider = buildProvider({
        requestActivation: jest.fn()
          .mockResolvedValueOnce({
            activationId: "act-aged",
            phoneNumber: "15551234567",
            activationTime: new Date(now.getTime() - 120 * 1000),
            expiresAt: new Date(now.getTime() + 60_000),
            canRequestAnotherSms: true,
          })
          .mockResolvedValueOnce({
            activationId: "act-next",
            phoneNumber: "15557654321",
            activationTime: now,
            expiresAt: new Date(now.getTime() + 60_000),
            canRequestAnotherSms: true,
          }),
      });
      const broker = new ActivationBroker(provider);

      const lease = await broker.getActivation();
      await broker.discardAndCancelCurrentActivation("phone_number_in_use");
      const nextLease = await broker.getActivation();

      expect(lease.activationTime).toEqual(new Date(now.getTime() - 120 * 1000));
      expect(nextLease.activationId).toBe("act-next");
      expect(provider.ignoreActivation).toHaveBeenCalledWith("act-aged");
      expect(provider.cancelActivation).not.toHaveBeenCalled();

      await jest.advanceTimersByTimeAsync(4_999);
      expect(provider.cancelActivation).not.toHaveBeenCalled();

      await jest.advanceTimersByTimeAsync(1);
      expect(provider.cancelActivation).toHaveBeenCalledWith("act-aged");
    } finally {
      jest.useRealTimers();
    }
  });
});
