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

async function flushPromises(count = 3): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    await Promise.resolve();
  }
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

  it("restores an unfinished reusable activation from the binding store before buying a new number", async () => {
    const provider = buildProvider({
      restoreActivation: jest.fn().mockResolvedValue({
        activationId: "act-bound",
        phoneNumber: "15551234567",
        expiresAt: new Date(Date.now() + 60_000),
        canRequestAnotherSms: true,
      }),
      requestActivation: jest.fn().mockResolvedValue({
        activationId: "act-new",
        phoneNumber: "15557654321",
        expiresAt: new Date(Date.now() + 60_000),
        canRequestAnotherSms: true,
      }),
    });
    const bindingStore = {
      getReusableActivation: jest.fn().mockResolvedValue({
        activationId: "act-bound",
        phoneNumber: "15551234567",
        successfulTokenBindings: 1,
      }),
      getUsage: jest.fn().mockResolvedValue({ successfulTokenBindings: 1 }),
    };
    const broker = new ActivationBroker(provider, bindingStore, "sms-pool");

    const lease = await broker.getActivation();

    expect(provider.requestActivation).not.toHaveBeenCalled();
    expect(provider.restoreActivation).toHaveBeenCalledWith({
      activationId: "act-bound",
      phoneNumber: "15551234567",
    });
    expect(bindingStore.getReusableActivation).toHaveBeenCalledWith("sms-pool", 3, []);
    expect(lease.activationId).toBe("act-bound");
    expect(lease.phoneNumber).toBe("15551234567");
    expect(lease.isNewActivation).toBe(false);
    expect(lease.requestedAnotherSms).toBe(true);
    expect(lease.round).toBe(2);
  });

  it("restores a pending activation before completed reuse candidates and before buying a new number", async () => {
    const provider = buildProvider({
      restoreActivation: jest.fn().mockResolvedValue({
        activationId: "act-pending",
        phoneNumber: "15551234567",
        expiresAt: new Date(Date.now() + 60_000),
        canRequestAnotherSms: true,
        requiresAnotherSms: true,
      }),
      requestActivation: jest.fn().mockResolvedValue({
        activationId: "act-new",
        phoneNumber: "15557654321",
        expiresAt: new Date(Date.now() + 60_000),
        canRequestAnotherSms: true,
      }),
    });
    const bindingStore = {
      getPendingActivation: jest.fn().mockResolvedValue({
        activationId: "act-pending",
        phoneNumber: "15551234567",
        round: 1,
      }),
      getReusableActivation: jest.fn().mockResolvedValue({
        activationId: "act-bound",
        phoneNumber: "15550001111",
        successfulTokenBindings: 1,
      }),
      getUsage: jest.fn().mockResolvedValue({ successfulTokenBindings: 0 }),
    };
    const broker = new ActivationBroker(provider, bindingStore, "sms-pool");

    const lease = await broker.getActivation();

    expect(provider.requestActivation).not.toHaveBeenCalled();
    expect(bindingStore.getPendingActivation).toHaveBeenCalledWith("sms-pool", []);
    expect(bindingStore.getReusableActivation).not.toHaveBeenCalled();
    expect(provider.restoreActivation).toHaveBeenCalledWith({
      activationId: "act-pending",
      phoneNumber: "15551234567",
    });
    expect(lease.activationId).toBe("act-pending");
    expect(lease.isNewActivation).toBe(false);
    expect(lease.requestedAnotherSms).toBe(false);
    expect(lease.round).toBe(1);
  });

  it("skips stale DB reusable activations that are not restorable by the provider", async () => {
    const provider = buildProvider({
      restoreActivation: jest.fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          activationId: "act-active",
          phoneNumber: "15557654321",
          expiresAt: new Date(Date.now() + 60_000),
          canRequestAnotherSms: true,
        }),
      requestActivation: jest.fn().mockResolvedValue({
        activationId: "act-new",
        phoneNumber: "15550000000",
        expiresAt: new Date(Date.now() + 60_000),
        canRequestAnotherSms: true,
      }),
    });
    const bindingStore = {
      getReusableActivation: jest.fn()
        .mockResolvedValueOnce({
          activationId: "act-expired",
          phoneNumber: "15551234567",
          successfulTokenBindings: 1,
        })
        .mockResolvedValueOnce({
          activationId: "act-active",
          phoneNumber: "15557654321",
          successfulTokenBindings: 1,
        }),
      getUsage: jest.fn().mockResolvedValue({ successfulTokenBindings: 1 }),
    };
    const broker = new ActivationBroker(provider, bindingStore, "sms-pool");

    const lease = await broker.getActivation();

    expect(provider.requestActivation).not.toHaveBeenCalled();
    expect(provider.restoreActivation).toHaveBeenNthCalledWith(1, {
      activationId: "act-expired",
      phoneNumber: "15551234567",
    });
    expect(provider.restoreActivation).toHaveBeenNthCalledWith(2, {
      activationId: "act-active",
      phoneNumber: "15557654321",
    });
    expect(bindingStore.getReusableActivation).toHaveBeenNthCalledWith(2, "sms-pool", 3, ["act-expired"]);
    expect(lease.activationId).toBe("act-active");
    expect(lease.isNewActivation).toBe(false);
    expect(lease.requestedAnotherSms).toBe(true);
  });

  it("buys a new activation when the provider cannot validate DB reuse candidates", async () => {
    const provider = buildProvider({
      restoreActivation: jest.fn().mockResolvedValue(null),
      requestActivation: jest.fn().mockResolvedValue({
        activationId: "act-new",
        phoneNumber: "15550000000",
        expiresAt: new Date(Date.now() + 60_000),
        canRequestAnotherSms: true,
      }),
    });
    const bindingStore = {
      getReusableActivation: jest.fn()
        .mockResolvedValueOnce({
          activationId: "act-expired",
          phoneNumber: "15551234567",
          successfulTokenBindings: 1,
        })
        .mockResolvedValueOnce(null),
      getUsage: jest.fn().mockResolvedValue({ successfulTokenBindings: 0 }),
    };
    const broker = new ActivationBroker(provider, bindingStore, "sms-pool");

    const lease = await broker.getActivation();

    expect(provider.restoreActivation).toHaveBeenCalledWith({
      activationId: "act-expired",
      phoneNumber: "15551234567",
    });
    expect(provider.requestActivation).toHaveBeenCalledTimes(1);
    expect(lease.activationId).toBe("act-new");
    expect(lease.isNewActivation).toBe(true);
  });

  it("closes stale pending DB activations when the provider no longer has the order active", async () => {
    const provider = buildProvider({
      restoreActivation: jest.fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          activationId: "act-pending-active",
          phoneNumber: "15557654321",
          expiresAt: new Date(Date.now() + 60_000),
          canRequestAnotherSms: true,
        }),
      requestActivation: jest.fn().mockResolvedValue({
        activationId: "act-new",
        phoneNumber: "15550000000",
        expiresAt: new Date(Date.now() + 60_000),
        canRequestAnotherSms: true,
      }),
    });
    const bindingStore = {
      getPendingActivation: jest.fn()
        .mockResolvedValueOnce({
          activationId: "act-pending-stale",
          phoneNumber: "15551234567",
          round: 1,
        })
        .mockResolvedValueOnce({
          activationId: "act-pending-active",
          phoneNumber: "15557654321",
          round: 1,
        }),
      getUsage: jest.fn().mockResolvedValue({ successfulTokenBindings: 0 }),
      markActivationClosed: jest.fn().mockResolvedValue(undefined),
    };
    const broker = new ActivationBroker(provider, bindingStore, "sms-pool");

    const lease = await broker.getActivation();

    expect(provider.requestActivation).not.toHaveBeenCalled();
    expect(provider.restoreActivation).toHaveBeenNthCalledWith(1, {
      activationId: "act-pending-stale",
      phoneNumber: "15551234567",
    });
    expect(bindingStore.markActivationClosed).toHaveBeenCalledWith({
      provider: "sms-pool",
      activationId: "act-pending-stale",
      status: "cancelled",
    });
    expect(bindingStore.getPendingActivation).toHaveBeenNthCalledWith(2, "sms-pool", ["act-pending-stale"]);
    expect(lease.activationId).toBe("act-pending-active");
    expect(lease.isNewActivation).toBe(false);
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

  it("marks a completed provider activation closed in the binding store", async () => {
    const provider = buildProvider();
    const bindingStore = {
      markActivationClosed: jest.fn().mockResolvedValue(undefined),
    };
    const broker = new ActivationBroker(provider, bindingStore, "sms-pool");

    await broker.getActivation();
    await expect(broker.completeCurrentActivation()).resolves.toBe("ACCESS_ACTIVATION");

    expect(provider.completeActivation).toHaveBeenCalledWith("act-1");
    expect(bindingStore.markActivationClosed).toHaveBeenCalledWith({
      provider: "sms-pool",
      activationId: "act-1",
      status: "archived",
    });
  });

  it("marks a cancelled provider activation closed in the binding store", async () => {
    jest.useFakeTimers();
    try {
      const provider = buildProvider({
        requestActivation: jest.fn()
          .mockResolvedValueOnce({
            activationId: "act-cancel",
            phoneNumber: "15551234567",
            activationTime: new Date(Date.now() - 125 * 1000),
            expiresAt: new Date(Date.now() + 60_000),
            canRequestAnotherSms: true,
          }),
      });
      const bindingStore = {
        markActivationClosed: jest.fn().mockResolvedValue(undefined),
      };
      const broker = new ActivationBroker(provider, bindingStore, "sms-pool");

      await broker.getActivation();
      await broker.discardAndCancelCurrentActivation("unused");
      await jest.advanceTimersByTimeAsync(0);

      expect(provider.cancelActivation).toHaveBeenCalledWith("act-cancel");
      expect(bindingStore.markActivationClosed).toHaveBeenCalledWith({
        provider: "sms-pool",
        activationId: "act-cancel",
        status: "cancelled",
      });
    } finally {
      jest.useRealTimers();
    }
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

  it("releases a preacquired unused attempt without consuming the next SMS round", async () => {
    const provider = buildProvider();
    const broker = new ActivationBroker(provider);

    await broker.getActivation();
    await broker.releaseUnusedAttempt();
    const nextLease = await broker.getActivation();

    expect(provider.completeActivation).not.toHaveBeenCalled();
    expect(provider.cancelActivation).not.toHaveBeenCalled();
    expect(provider.requestActivation).toHaveBeenCalledTimes(1);
    expect(provider.requestAnotherSms).not.toHaveBeenCalled();
    expect(nextLease.activationId).toBe("act-1");
    expect(nextLease.requestedAnotherSms).toBe(false);
    expect(nextLease.round).toBe(1);
  });

  it("rotates instead of issuing a fourth attempt after a released third-round lease", async () => {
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

    const firstLease = await broker.getActivation();
    expect(firstLease.round).toBe(1);
    await broker.markAsSucceed();

    const secondLease = await broker.getActivation();
    expect(secondLease.round).toBe(2);
    await broker.markAsSucceed();

    const thirdLease = await broker.getActivation();
    expect(thirdLease.round).toBe(3);
    await broker.releaseAttempt();

    const nextLease = await broker.getActivation();

    expect(provider.ignoreActivation).toHaveBeenCalledWith("act-1");
    expect(provider.requestActivation).toHaveBeenCalledTimes(2);
    expect(nextLease.activationId).toBe("act-2");
    expect(nextLease.round).toBe(1);
  });

  it("cancels an unused activation when replacement is explicitly requested", async () => {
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
    await broker.discardAndCancelCurrentActivation("replace_unused");
    const nextLease = await broker.getActivation();

    expect(provider.completeActivation).not.toHaveBeenCalled();
    expect(provider.cancelActivation).toHaveBeenCalledWith("act-1");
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

  it("cancels a timed-out activation before allowing a replacement number", async () => {
    let resolveCancel!: (value: string) => void;
    const cancelPromise = new Promise<string>((resolve) => {
      resolveCancel = resolve;
    });
    const waitError = new Error("SMS code timeout");
    const provider = buildProvider({
      cancelActivation: jest.fn(() => cancelPromise),
      requestActivation: jest.fn()
        .mockResolvedValueOnce({
          activationId: "act-timeout",
          phoneNumber: "15551234567",
          activationTime: new Date(Date.now() - 125 * 1000),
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
    const discardPromise = broker.discardCurrentActivationIfUnused("sms_code_timeout_unused");
    await flushPromises();

    expect(provider.ignoreActivation).toHaveBeenCalledWith("act-timeout");
    expect(provider.cancelActivation).toHaveBeenCalledWith("act-timeout");
    expect(provider.requestActivation).toHaveBeenCalledTimes(1);

    const replacementBeforeCancel = broker.getActivation();
    await flushPromises();
    expect(provider.requestActivation).toHaveBeenCalledTimes(1);

    resolveCancel("ACCESS_CANCEL");
    await expect(discardPromise).resolves.toBe(true);
    expect(provider.completeActivation).not.toHaveBeenCalled();

    const nextLease = await replacementBeforeCancel;
    expect(provider.requestActivation).toHaveBeenCalledTimes(2);
    expect(nextLease.activationId).toBe("act-next");
    expect(nextLease.round).toBe(1);
  });

  it("does not restore a pending activation after it was cancelled for unused timeout", async () => {
    jest.useFakeTimers();
    try {
      const waitError = new Error("SMS code timeout");
      const provider = buildProvider({
        restoreActivation: jest.fn().mockResolvedValue({
          activationId: "act-timeout",
          phoneNumber: "15551234567",
          expiresAt: new Date(Date.now() + 60_000),
          canRequestAnotherSms: true,
        }),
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
      let pendingLookupCount = 0;
      const bindingStore = {
        getPendingActivation: jest.fn(async (_provider: string, ignored: readonly string[] = []) => {
          pendingLookupCount += 1;
          if (pendingLookupCount === 1) {
            return null;
          }
          if (ignored.includes("act-timeout")) {
            return null;
          }
          return {
            activationId: "act-timeout",
            phoneNumber: "15551234567",
            round: 1,
          };
        }),
        getUsage: jest.fn().mockResolvedValue({ successfulTokenBindings: 0 }),
      };
      const broker = new ActivationBroker(provider, bindingStore, "sms-pool");

      const lease = await broker.getActivation();
      await expect(lease.waitForVerificationCode()).rejects.toThrow("SMS code timeout");
      const discardPromise = broker.discardCurrentActivationIfUnused("sms_code_timeout_unused");
      await Promise.resolve();
      await jest.advanceTimersByTimeAsync(125 * 1000);
      await expect(discardPromise).resolves.toBe(true);
      const nextLease = await broker.getActivation();

      expect(bindingStore.getPendingActivation).toHaveBeenLastCalledWith("sms-pool", ["act-timeout"]);
      expect(provider.restoreActivation).not.toHaveBeenCalled();
      expect(provider.requestActivation).toHaveBeenCalledTimes(2);
      expect(nextLease.activationId).toBe("act-next");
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

  it("rotates away from a timed-out activation with successful bindings without cancelling it", async () => {
    const waitError = new Error("SMS code timeout");
    const provider = buildProvider({
      requestActivation: jest.fn()
        .mockResolvedValueOnce({
          activationId: "act-bound",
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
      waitForVerificationCode: jest.fn().mockRejectedValue(waitError),
    });
    const bindingStore = {
      getUsage: jest.fn().mockResolvedValue({ successfulTokenBindings: 1 }),
      markActivationClosed: jest.fn().mockResolvedValue(undefined),
    };
    const broker = new ActivationBroker(provider, bindingStore, "sms-pool");

    const lease = await broker.getActivation();
    await expect(lease.waitForVerificationCode({ keepAttemptOpenOnFailure: true })).rejects.toThrow("SMS code timeout");
    await broker.markAsFailed(true);
    const nextLease = await broker.getActivation();

    expect(provider.ignoreActivation).toHaveBeenCalledWith("act-bound");
    expect(provider.cancelActivation).not.toHaveBeenCalled();
    expect(provider.completeActivation).not.toHaveBeenCalled();
    expect(bindingStore.markActivationClosed).toHaveBeenCalledWith({
      provider: "sms-pool",
      activationId: "act-bound",
      status: "cancelled",
    });
    expect(nextLease.activationId).toBe("act-next");
  });

  it("cancels and replaces a timed-out activation with successful bindings when explicitly requested", async () => {
    const provider = buildProvider({
      requestActivation: jest.fn()
        .mockResolvedValueOnce({
          activationId: "act-bound",
          phoneNumber: "15551234567",
          activationTime: new Date(Date.now() - 126_000),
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
      getUsage: jest.fn().mockResolvedValue({ successfulTokenBindings: 1 }),
      markActivationClosed: jest.fn().mockResolvedValue(undefined),
    };
    const broker = new ActivationBroker(provider, bindingStore, "sms-pool");

    await broker.getActivation();
    await broker.discardCurrentActivationForReplacement("sms_code_timeout_bound");
    const nextLease = await broker.getActivation();

    expect(provider.ignoreActivation).toHaveBeenCalledWith("act-bound");
    expect(provider.cancelActivation).toHaveBeenCalledWith("act-bound");
    expect(provider.completeActivation).not.toHaveBeenCalled();
    expect(bindingStore.markActivationClosed).toHaveBeenCalledWith({
      provider: "sms-pool",
      activationId: "act-bound",
      status: "cancelled",
    });
    expect(nextLease.activationId).toBe("act-next");
  });

  it("closes the local binding when a three-use activation is rotated after success", async () => {
    const provider = buildProvider({
      requestActivation: jest.fn().mockResolvedValue({
        activationId: "act-full",
        phoneNumber: "15551234567",
        expiresAt: new Date(Date.now() + 60_000),
        canRequestAnotherSms: true,
        reusedExisting: true,
      }),
    });
    const bindingStore = {
      getUsage: jest.fn().mockResolvedValue({ successfulTokenBindings: 2 }),
      markActivationClosed: jest.fn().mockResolvedValue(undefined),
    };
    const broker = new ActivationBroker(provider, bindingStore, "sms-pool");

    await broker.getActivation();
    await broker.markAsSucceed();

    expect(provider.ignoreActivation).toHaveBeenCalledWith("act-full");
    expect(bindingStore.markActivationClosed).toHaveBeenCalledWith({
      provider: "sms-pool",
      activationId: "act-full",
      status: "archived",
    });
  });

  it("discards a phone-in-use activation after cancelling it at the minimum age", async () => {
    jest.useFakeTimers();
    try {
      const provider = buildProvider({
        cancelAndWithdrawMinAgeMs: 125 * 1000,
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
      const discardPromise = broker.discardAndCancelCurrentActivation("phone_number_in_use");
      await Promise.resolve();

      expect(provider.ignoreActivation).toHaveBeenCalledWith("act-used");
      expect(provider.cancelActivation).not.toHaveBeenCalled();
      expect(provider.requestActivation).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(125 * 1000);
      await discardPromise;

      expect(provider.cancelActivation).toHaveBeenCalledWith("act-used");
      const nextLease = await broker.getActivation();
      expect(nextLease.activationId).toBe("act-next");
      expect(provider.requestActivation).toHaveBeenCalledTimes(2);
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
        cancelAndWithdrawMinAgeMs: 125 * 1000,
        handleBackgroundCancelResult: jest.fn(),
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
      const discardPromise = broker.discardAndCancelCurrentActivation("phone_number_in_use");
      await Promise.resolve();

      expect(lease.activationTime).toEqual(new Date(now.getTime() - 120 * 1000));
      expect(provider.ignoreActivation).toHaveBeenCalledWith("act-aged");
      expect(provider.cancelActivation).not.toHaveBeenCalled();
      expect(provider.requestActivation).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(4_999);
      expect(provider.cancelActivation).not.toHaveBeenCalled();

      await jest.advanceTimersByTimeAsync(1);
      await discardPromise;
      expect(provider.cancelActivation).toHaveBeenCalledWith("act-aged");
      expect(provider.handleBackgroundCancelResult).toHaveBeenCalledWith({
        activationId: "act-aged",
        reason: "phone_number_in_use",
        result: "ACCESS_CANCEL",
      });

      const nextLease = await broker.getActivation();
      expect(nextLease.activationId).toBe("act-next");
    } finally {
      jest.useRealTimers();
    }
  });

  it("throws cancellation failures before a replacement number can be requested", async () => {
    jest.useFakeTimers();
    try {
      const cancelError = new Error("cancel failed");
      const provider = buildProvider({
        cancelActivation: jest.fn().mockRejectedValue(cancelError),
        handleBackgroundCancelResult: jest.fn(),
        requestActivation: jest.fn()
          .mockResolvedValueOnce({
            activationId: "act-cancel-fails",
            phoneNumber: "15551234567",
            activationTime: new Date(Date.now() - 125 * 1000),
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
      await expect(broker.discardAndCancelCurrentActivation("sms_code_timeout_unused")).rejects.toThrow("cancel failed");
      await expect(broker.getActivation()).rejects.toThrow("cancel failed");

      expect(provider.handleBackgroundCancelResult).not.toHaveBeenCalled();
      expect(provider.requestActivation).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });
});
