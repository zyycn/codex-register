import {
  cleanupText,
  decodeMimeHeaderValue,
  extractCodeFromMessages,
  inspectVerificationMessages,
  MailboxTerminalError,
  resolveMailboxTerminalDisposition,
  summarizeMailMessages,
} from "../../../../src/registration/automation/mail/utils";

const OPENAI_VERIFICATION_SUBJECT_PATTERNS: Array<string | RegExp> = [
  /(openai|chatgpt).*(code|otp|one[-\s]?time|temporary|verification|verify|代码|验证码|驗證碼)/i,
  /(code|otp|one[-\s]?time|temporary|verification|verify|代码|验证码|驗證碼).*(openai|chatgpt)/i,
];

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
        subjectAllowPatterns: OPENAI_VERIFICATION_SUBJECT_PATTERNS,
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
        subjectAllowPatterns: OPENAI_VERIFICATION_SUBJECT_PATTERNS,
        subjectIgnorePatterns: ["several accounts created for openai"],
      },
    );

    expect(outcome.code).toBe("946146");
    expect(outcome.terminalError).toBeNull();
  });

  it("decodes UTF-8 Q-encoded Chinese subjects without mojibake", () => {
    const subject = "=?utf-8?Q?=E6=82=A8=E7=9A=84=E4=B8=B4=E6=97=B6ChatGPT=E9=AA=8C?= =?utf-8?Q?=E8=AF=81=E7=A0=81?=";

    expect(decodeMimeHeaderValue(subject)).toBe("您的临时ChatGPT验证码");
  });

  it("does not misclassify normal verification mail just because raw headers contain abuse contacts", () => {
    const outcome = inspectVerificationMessages(
      [
        {
          id: "mail-raw-abuse-header",
          sendEmail: "noreply@tm.openai.com",
          raw: [
            "X-Complaints-To: abuse@help.addy.io",
            "X-Report-Abuse: abuse@help.addy.io",
            "Subject: =?utf-8?Q?=E6=82=A8=E7=9A=84=E4=B8=B4=E6=97=B6ChatGPT=E9=AA=8C?= =?utf-8?Q?=E8=AF=81=E7=A0=81?=",
            "Content-Transfer-Encoding: quoted-printable",
            "",
            "<p>您的临时 ChatGPT 验证码为 <b>123456</b></p>",
          ].join("\n"),
        },
      ],
      {
        beforeIds: new Set<string>(),
        senderHint: "",
        codePattern: "",
        emailHint: "",
      },
    );

    expect(outcome.terminalError).toBeNull();
    expect(outcome.code).toBe("123456");
  });

  it("accepts forwarded OpenAI OTP mail when sender and alias only appear in raw headers", () => {
    const outcome = inspectVerificationMessages(
      [
        {
          id: "mail-anonaddy-forwarded-openai",
          address: "xx@aivify.cc",
          raw: [
            "From: \"OpenAI 'otp at tm1.openai.com'\" <iu293k95+otp=tm1.openai.com@anonaddy.me>",
            "To: iu293k95@anonaddy.me",
            "Subject: =?utf-8?Q?=E6=82=A8=E7=9A=84=E4=B8=B4=E6=97=B6ChatGPT=E9=AA=8C?= =?utf-8?Q?=E8=AF=81=E7=A0=81?=",
            "X-AnonAddy-Original-Sender: otp@tm1.openai.com",
            "X-AnonAddy-Original-To: iu293k95@anonaddy.me",
            "X-Report-Abuse: abuse@help.addy.io",
            "Content-Transfer-Encoding: quoted-printable",
            "",
            "<p>OpenAI</p><p>输入此临时验证码以继续：</p><p>905814</p>",
          ].join("\n"),
        },
      ],
      {
        beforeIds: new Set<string>(),
        senderHint: "openai",
        emailHint: "iu293k95@anonaddy.me",
        subjectAllowPatterns: OPENAI_VERIFICATION_SUBJECT_PATTERNS,
        subjectIgnorePatterns: ["several accounts created for openai"],
      },
    );

    expect(outcome.terminalError).toBeNull();
    expect(outcome.code).toBe("905814");
  });

  it("accepts English OpenAI verification subjects without relying on exact wording", () => {
    const outcome = inspectVerificationMessages(
      [
        {
          id: "mail-openai-temp-code",
          raw: [
            "From: OpenAI <otp@tm1.openai.com>",
            "To: alias@example.com",
            "Subject: Your temporary ChatGPT code",
            "",
            "Use 482193 to continue.",
          ].join("\n"),
        },
      ],
      {
        beforeIds: new Set<string>(),
        senderHint: "openai",
        emailHint: "alias@example.com",
        subjectAllowPatterns: OPENAI_VERIFICATION_SUBJECT_PATTERNS,
      },
    );

    expect(outcome.terminalError).toBeNull();
    expect(outcome.code).toBe("482193");
  });

  it("treats naive mailbox timestamps as UTC so current-run messages are not filtered out", () => {
    const outcome = inspectVerificationMessages(
      [
        {
          id: "mail-naive-utc-created-at",
          address: "xx@aivify.cc",
          createdAt: "2026-04-22 06:02:32",
          raw: [
            "From: \"noreply at tm.openai.com\" <43ptnnw8+noreply=tm.openai.com@anonaddy.me>",
            "To: 43ptnnw8@anonaddy.me",
            "Subject: =?utf-8?Q?=E4=BD=A0=E7=9A=84=E4=B8=B4=E6=97=B6?= ChatGPT",
            " =?utf-8?Q?=E7=99=BB=E5=BD=95=E4=BB=A3=E7=A0=81?=",
            "X-AnonAddy-Original-Sender: noreply@tm.openai.com",
            "X-AnonAddy-Original-To: 43ptnnw8@anonaddy.me",
            "Content-Type: text/html; charset=utf-8",
            "Content-Transfer-Encoding: quoted-printable",
            "",
            "输入此临时验证码以继续：",
            "",
            "690527",
          ].join("\n"),
        },
      ],
      {
        beforeIds: new Set<string>(),
        senderHint: "openai",
        emailHint: "43ptnnw8@anonaddy.me",
        notBeforeMs: Date.parse("2026-04-22T06:02:28.000Z"),
        subjectAllowPatterns: OPENAI_VERIFICATION_SUBJECT_PATTERNS,
        subjectIgnorePatterns: ["several accounts created for openai"],
      },
    );

    expect(outcome.terminalError).toBeNull();
    expect(outcome.code).toBe("690527");
  });
});
