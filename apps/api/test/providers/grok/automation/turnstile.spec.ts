import {
  clickGrokTurnstile,
  hasGrokTurnstileRetryFrame,
  inspectGrokTurnstileFrameState,
} from "../../../../src/providers/grok/automation/turnstile";

describe("clickGrokTurnstile", () => {
  it("uses a trusted Playwright click inside the Cloudflare frame", async () => {
    const click = jest.fn().mockResolvedValue(undefined);
    const checkbox = {
      first: () => checkbox,
      innerText: jest.fn().mockResolvedValue("Verify you are human"),
      isVisible: jest.fn().mockResolvedValue(true),
      click,
    };
    const frame = {
      url: () => "https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/g/turnstile/if/ov2/",
      locator: jest.fn().mockReturnValue(checkbox),
    };
    const mainFrame = { url: () => "https://accounts.x.ai/sign-in" };
    const page = {
      mainFrame: () => mainFrame,
      frames: () => [mainFrame, frame],
    };

    await expect(clickGrokTurnstile(page as any)).resolves.toBe(true);
    expect(click).toHaveBeenCalledWith(expect.objectContaining({ timeout: 5000 }));
  });

  it("waits for Cloudflare to replace a first-round failure retry frame", async () => {
    const click = jest.fn().mockResolvedValue(undefined);
    const checkbox = {
      first: () => checkbox,
      isVisible: jest.fn().mockResolvedValue(true),
      click,
    };
    const frame = {
      url: () => "https://challenges.cloudflare.com/cdn-cgi/challenge-platform/failure_retry/",
      locator: jest.fn().mockReturnValue(checkbox),
    };
    const mainFrame = { url: () => "https://accounts.x.ai/sign-in" };
    const page = {
      mainFrame: () => mainFrame,
      frames: () => [mainFrame, frame],
    };

    expect(hasGrokTurnstileRetryFrame(page as any)).toBe(true);
    await expect(clickGrokTurnstile(page as any)).resolves.toBe(false);
    expect(click).not.toHaveBeenCalled();
  });

  it("does not synthesize a click when no challenge frame exists", async () => {
    const mainFrame = { url: () => "https://accounts.x.ai/sign-in" };
    const page = {
      mainFrame: () => mainFrame,
      frames: () => [mainFrame],
    };

    await expect(clickGrokTurnstile(page as any)).resolves.toBe(false);
  });

  it("trusted-clicks the exact Turnstile host when Chromium exposes the OOPIF as blank", async () => {
    const mouseClick = jest.fn().mockResolvedValue(undefined);
    const mainFrame = { url: () => "https://accounts.x.ai/sign-in" };
    const blankOopif = { url: () => "about:blank" };
    const page = {
      mainFrame: () => mainFrame,
      frames: () => [mainFrame, blankOopif],
      evaluate: jest.fn().mockResolvedValue({ x: 220, y: 486 }),
      mouse: { click: mouseClick },
    };

    await expect(clickGrokTurnstile(page as any)).resolves.toBe(true);
    expect(mouseClick).toHaveBeenCalledWith(220, 486, { delay: 100 });
  });

  it("uses trusted CDP mouse input for a blank OOPIF Turnstile host", async () => {
    const send = jest.fn().mockResolvedValue({});
    const detach = jest.fn().mockResolvedValue(undefined);
    const targetPage = {
      context: () => context,
    };
    const newCDPSession = jest.fn().mockResolvedValue({ send, detach });
    const context = {
      newCDPSession,
    };
    const page = {
      mainFrame: () => ({ url: () => "https://accounts.x.ai/sign-in" }),
      frames: () => [],
      evaluate: jest.fn().mockResolvedValue({ x: 220, y: 468 }),
      __getTargetPage: () => targetPage,
      mouse: {
        click: jest.fn(),
      },
    };

    await expect(clickGrokTurnstile(page as any)).resolves.toBe(true);
    expect(send).toHaveBeenCalledWith("Input.dispatchMouseEvent", expect.objectContaining({
      type: "mousePressed",
      x: 220,
      y: 468,
      button: "left",
    }));
    expect(page.mouse.click).not.toHaveBeenCalled();
    expect(newCDPSession).toHaveBeenCalledWith(targetPage);
    expect(detach).toHaveBeenCalled();
  });

  it("prefers a fresh second-round checkbox over a lingering retry target", async () => {
    const retryFrame = {
      url: () => "https://challenges.cloudflare.com/cdn-cgi/challenge-platform/failure_retry/",
    };
    const checkbox = {
      first: () => checkbox,
      innerText: jest.fn().mockResolvedValue("Verify you are human"),
      isVisible: jest.fn().mockResolvedValue(true),
      click: jest.fn().mockResolvedValue(undefined),
    };
    const readyFrame = {
      url: () => "https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/g/turnstile/if/second/",
      locator: jest.fn().mockReturnValue(checkbox),
    };
    const mainFrame = { url: () => "https://accounts.x.ai/sign-in" };
    const page = {
      mainFrame: () => mainFrame,
      frames: () => [mainFrame, retryFrame, readyFrame],
    };

    await expect(inspectGrokTurnstileFrameState(page as any)).resolves.toBe("ready");
    await expect(clickGrokTurnstile(page as any)).resolves.toBe(true);
    expect(checkbox.click).toHaveBeenCalledTimes(1);
  });

  it("clicks once per ready round and never clicks the failure retry frame", async () => {
    const click = jest.fn().mockResolvedValue(undefined);
    const checkbox = {
      first: () => checkbox,
      innerText: jest.fn().mockResolvedValue("Verify you are human"),
      isVisible: jest.fn().mockResolvedValue(true),
      click,
    };
    const mainFrame = { url: () => "https://accounts.x.ai/sign-in" };
    const firstRound = {
      url: () => "https://challenges.cloudflare.com/cdn-cgi/challenge-platform/turnstile/round-1",
      locator: jest.fn().mockReturnValue(checkbox),
    };
    const retryFrame = {
      url: () => "https://challenges.cloudflare.com/cdn-cgi/challenge-platform/failure_retry/",
      locator: jest.fn().mockReturnValue(checkbox),
    };
    const secondRound = {
      url: () => "https://challenges.cloudflare.com/cdn-cgi/challenge-platform/turnstile/round-2",
      locator: jest.fn().mockReturnValue(checkbox),
    };
    let frames = [mainFrame, firstRound];
    const page = {
      mainFrame: () => mainFrame,
      frames: () => frames,
    };

    await expect(inspectGrokTurnstileFrameState(page as any)).resolves.toBe("ready");
    await expect(clickGrokTurnstile(page as any)).resolves.toBe(true);

    frames = [mainFrame, retryFrame];
    await expect(inspectGrokTurnstileFrameState(page as any)).resolves.toBe("retry");
    await expect(clickGrokTurnstile(page as any)).resolves.toBe(false);

    frames = [mainFrame, secondRound];
    await expect(inspectGrokTurnstileFrameState(page as any)).resolves.toBe("ready");
    await expect(clickGrokTurnstile(page as any)).resolves.toBe(true);

    expect(click).toHaveBeenCalledTimes(2);
  });
});
