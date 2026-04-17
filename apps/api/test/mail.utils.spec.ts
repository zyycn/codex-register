import {
  cleanupText,
  extractCodeFromMessages,
  inspectVerificationMessages,
  MailboxTerminalError,
  resolveMailboxTerminalDisposition,
  summarizeMailMessages,
} from "../src/automation/mail/utils";

describe("mail utils", () => {
  it("ignores style and script noise when extracting the verification code", () => {
    const raw = [
      "DKIM-Signature: v=1",
      "Reply-To: noreply@tm.openai.com",
      "Subject: =?UTF-8?B?KHRvcnkpIOS9oOeahCBDaGF0R1BUIOS7o+eggeS4uiAxNTY0NDU=?=",
      "",
      "<html>",
      "<head>",
      "<style type=\"text/css\">",
      "  body { color: #000000; background: #ffffff; }",
      "</style>",
      "</head>",
      "<body>",
      "  <title>你的 ChatGPT 代码为 156445</title>",
      "  <p>请输入验证码 156445</p>",
      "</body>",
      "</html>",
    ].join("\n");

    expect(cleanupText(raw)).toContain("156445");
    expect(cleanupText(raw)).not.toContain("000000");

    const code = extractCodeFromMessages(
      [
        {
          id: 302,
          source: "relay@example.net",
          address: "admin@example.com",
          raw,
        },
      ],
      {
        beforeIds: new Set<string>(),
        senderHint: "openai",
        codePattern: "",
        emailHint: "tory@example.net",
      },
    );

    expect(code).toBe("156445");
  });

  it("summarizes mailbox messages for run logs", () => {
    const summary = summarizeMailMessages([
      {
        id: "mail-1",
        subject: "Your OpenAI code",
        sendEmail: "noreply@tm.openai.com",
        toEmail: "test@example.com",
        text: "Your code is 123456",
      },
    ]);

    expect(summary).toEqual([
      {
        index: 0,
        id: "mail-1",
        subject: "Your OpenAI code",
        from: "noreply@tm.openai.com",
        to: "test@example.com",
        textPreview: "Your code is 123456",
        htmlPreview: "",
      },
    ]);
  });

  it("detects terminal mailbox policy warnings before waiting for timeout", () => {
    const outcome = inspectVerificationMessages(
      [
        {
          id: 429,
          sendEmail: "noreply@simplelogin.io",
          toEmail: "alias@example.com",
          subject: "Several accounts created for OpenAI",
          text: [
            "Hello,",
            "You have tried to register multiple times to OpenAI, and this is against the terms of service of SimpleLogin.",
            "If you continue registering multiple accounts to a single service we will have to disable your account.",
          ].join("\n"),
        },
      ],
      {
        beforeIds: new Set<string>(),
        senderHint: "openai",
        codePattern: "",
        emailHint: "alias@example.com",
      },
    );

    expect(outcome.code).toBe("");
    expect(outcome.terminalError).toBeInstanceOf(MailboxTerminalError);
    expect(outcome.terminalError).toEqual(expect.objectContaining({
      reason: "provider_policy_block",
      summary: expect.objectContaining({
        subject: "Several accounts created for OpenAI",
        from: "noreply@simplelogin.io",
        to: "alias@example.com",
      }),
    }));
    expect(resolveMailboxTerminalDisposition(outcome.terminalError?.reason || "")).toEqual({
      action: "cooldown",
      cooldownMs: 30 * 60 * 1000,
    });
  });

  it("maps mailbox terminal reasons to generic handling policies", () => {
    expect(resolveMailboxTerminalDisposition("signup_risk_control")).toEqual({
      action: "cooldown",
      cooldownMs: 30 * 60 * 1000,
    });
    expect(resolveMailboxTerminalDisposition("unknown_reason")).toEqual({
      action: "fail",
      cooldownMs: 0,
    });
  });

  it("ignores old or noisy subjects and only accepts recent code subjects", () => {
    const outcome = inspectVerificationMessages(
      [
        {
          id: "old-code",
          sendEmail: "noreply@tm.openai.com",
          toEmail: "alpha@example.com",
          subject: "你的 OpenAI 代码为 111111",
          text: "111111",
          createdAt: "2026-04-16T03:59:40.000Z",
        },
        {
          id: "noise",
          sendEmail: "noreply@simplelogin.io",
          toEmail: "alpha@example.com",
          subject: "Several accounts created for OpenAI",
          text: "policy warning",
          createdAt: "2026-04-16T04:00:20.000Z",
        },
        {
          id: "fresh-code",
          sendEmail: "noreply@tm.openai.com",
          toEmail: "alpha@example.com",
          subject: "你的 ChatGPT 代码为 222222",
          text: "222222",
          createdAt: "2026-04-16T04:00:30.000Z",
        },
      ],
      {
        beforeIds: new Set<string>(),
        senderHint: "openai",
        codePattern: "",
        emailHint: "alpha@example.com",
        notBeforeMs: Date.parse("2026-04-16T04:00:00.000Z"),
        subjectAllowPatterns: ["你的 openai 代码为", "你的 chatgpt 代码为"],
        subjectIgnorePatterns: ["several accounts created for openai"],
      },
    );

    expect(outcome.code).toBe("222222");
    expect(outcome.terminalError).toBeNull();
  });

  it("accepts address-filtered inbox messages even when recipient fields are missing", () => {
    const outcome = inspectVerificationMessages(
      [
        {
          id: "fresh-code",
          sendEmail: "relay@example.net",
          subject: "你的 OpenAI 代码为 946146",
          text: "946146",
          createdAt: "2026-04-16T04:00:30.000Z",
        },
      ],
      {
        beforeIds: new Set<string>(),
        senderHint: "openai",
        codePattern: "",
        emailHint: "sample.mailbox@example.com",
        addressFiltered: true,
        notBeforeMs: Date.parse("2026-04-16T04:00:00.000Z"),
        subjectAllowPatterns: ["你的 openai 代码为", "你的 chatgpt 代码为"],
        subjectIgnorePatterns: ["several accounts created for openai"],
      },
    );

    expect(outcome.code).toBe("946146");
    expect(outcome.terminalError).toBeNull();
  });
});
