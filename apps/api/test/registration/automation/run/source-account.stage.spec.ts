import { releaseSourceAccountStage } from "../../../../src/registration/automation/run/source-account.stage";

describe("releaseSourceAccountStage", () => {
  it("disables a source account marked as terminal instead of releasing it", async () => {
    const providers = {
      disableAccount: jest.fn().mockResolvedValue(true),
      releaseAccount: jest.fn(),
    };

    await releaseSourceAccountStage({
      plan: { stages: ["source-account"] },
      providers: providers as any,
      identity: {
        sourceAccount: {
          id: "account-1",
          source: "grok",
          secrets: {},
          disableOnFailure: true,
        },
      } as any,
      runId: "run-1",
      runCompletedSuccessfully: false,
    });

    expect(providers.disableAccount).toHaveBeenCalledWith({
      providerId: "grok",
      accountId: "account-1",
      runId: "run-1",
    });
    expect(providers.releaseAccount).not.toHaveBeenCalled();
  });

  it("releases an ordinary failed source account", async () => {
    const providers = {
      disableAccount: jest.fn(),
      releaseAccount: jest.fn().mockResolvedValue(true),
    };

    await releaseSourceAccountStage({
      plan: { stages: ["source-account"] },
      providers: providers as any,
      identity: {
        sourceAccount: {
          id: "account-1",
          source: "grok",
          secrets: {},
        },
      } as any,
      runId: "run-1",
      runCompletedSuccessfully: false,
    });

    expect(providers.disableAccount).not.toHaveBeenCalled();
    expect(providers.releaseAccount).toHaveBeenCalledWith({
      providerId: "grok",
      accountId: "account-1",
      runId: "run-1",
    });
  });
});
