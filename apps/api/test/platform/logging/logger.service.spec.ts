import { AppLoggerService, buildFrontendLogEntries } from "../../../src/platform/logging/logger.service";

describe("AppLoggerService", () => {
  it("does not invent filler details for unmapped events", () => {
    const logger = new AppLoggerService().createLogger();

    logger.info("准备启动浏览器");

    expect(logger.entries[0].displayMessage).toBe("准备启动浏览器");
    expect(logger.entries[0].displayDetail).toBeUndefined();
  });

  it("adds human-readable fields while keeping the raw debug message", () => {
    const logger = new AppLoggerService().createLogger();

    logger.step("开始步骤 2/8: fill-email", {
      selector: "input[name='email']",
    });

    expect(logger.entries).toHaveLength(1);
    expect(logger.entries[0].message).toBe("开始步骤 2/8: fill-email");
    expect(logger.entries[0].displayMessage).toBe("开始处理「填写邮箱」，先把这一步走稳");
    expect(logger.entries[0].displayEmoji).toBe("🧩");
    expect(logger.entries[0].displayLevel).toBe("step");
    expect(logger.entries[0].displayDetail).toBe("「填写邮箱」已经开工，先稳稳做完，再接下一棒。");
  });

  it("marks skipped steps as not executed", () => {
    const logger = new AppLoggerService().createLogger();

    logger.info("步骤跳过: fill-password", {
      reason: "run-condition-not-met",
    });

    expect(logger.entries).toHaveLength(1);
    expect(logger.entries[0].message).toBe("步骤跳过: fill-password");
    expect(logger.entries[0].displayMessage).toBe("「填写密码」未执行");
    expect(logger.entries[0].displayEmoji).toBe("⏭️");
    expect(logger.entries[0].displayLevel).toBe("info");
    expect(logger.entries[0].displayDetail).toBe("「填写密码」的运行条件不满足，所以没有执行这个动作。");
  });

  it("makes resend logs readable without losing resend attempts", () => {
    const logger = new AppLoggerService().createLogger();

    logger.warn("60 秒未收到验证码，尝试重发", {
      attempt: 2,
    });

    expect(logger.entries).toHaveLength(1);
    expect(logger.entries[0].message).toBe("60 秒未收到验证码，尝试重发");
    expect(logger.entries[0].displayMessage).toBe("验证码还没到，已发起第 2 次重发");
    expect(logger.entries[0].displayEmoji).toBe("📮");
    expect(logger.entries[0].displayDetail).toBe("60 秒已经等满了，这会儿是第 2 次去敲邮箱的门。");
    expect(logger.entries[0].meta).toEqual({ attempt: 2 });
  });

  it("humanizes mailbox disable logs after verification timeouts", () => {
    const frontendLogs = buildFrontendLogEntries([
      {
        timestamp: "2026-04-16T04:00:00.000Z",
        level: "warn",
        emoji: "⚠️",
        message: "邮箱验证码持续未到，已停用邮箱池条目",
        meta: {
          email: "pool@example.com",
          reason: "mailbox_code_timeout",
        },
      },
    ]);

    expect(frontendLogs).toEqual([
      expect.objectContaining({
        message: "邮箱验证码持续未到，已停用邮箱池条目",
        displayEmoji: "🚫",
        displayMessage: "验证码一直没到，这个邮箱已停用",
        displayDetail: "这次验证码没等到，先把这个邮箱从池子里摘掉，免得继续占着位置。",
      }),
    ]);
  });

  it("humanizes resend click-only logs", () => {
    const frontendLogs = buildFrontendLogEntries([
      {
        timestamp: "2026-04-16T04:00:00.000Z",
        level: "warn",
        emoji: "⚠️",
        message: "验证码重发已点击，但尚未确认发送",
        meta: { attempt: 1, confirmation: "click_only" },
      },
    ]);

    expect(frontendLogs).toEqual([
      expect.objectContaining({
        message: "验证码重发已点击，但尚未确认发送",
        displayMessage: "已尝试点击重发，但还没确认真的发出去",
        displayDetail: "这一步还不能算成功重发，得等接口响应或页面状态变化来坐实。",
      }),
    ]);
  });

  it("separates SMS polling logs from resend action logs", () => {
    const frontendLogs = buildFrontendLogEntries([
      {
        timestamp: "2026-04-16T03:59:50.000Z",
        level: "wait",
        emoji: "⏳",
        message: "短信验证码等待已开始",
        meta: { activationId: "order-1", waitTimeoutMs: 120000 },
      },
      {
        timestamp: "2026-04-16T04:00:00.000Z",
        level: "wait",
        emoji: "⏳",
        message: "SMSPool 短信验证码轮询中",
        meta: { activationId: "order-1", attempt: 6 },
      },
      {
        timestamp: "2026-04-16T04:00:01.000Z",
        level: "wait",
        emoji: "🧾",
        message: "SMSPool 验证码状态对账",
        meta: {
          activationId: "order-1",
          checkStatus: 1,
          checkCodePresent: false,
          activeFound: true,
          activeStatus: "completed",
          activeCodePresent: true,
        },
      },
      {
        timestamp: "2026-04-16T04:00:40.000Z",
        level: "action",
        emoji: "👉",
        message: "短信验证码页面重发已触发",
        meta: { activationId: "order-1", resendAttempt: 1 },
      },
    ]);

    expect(frontendLogs).toEqual([
      expect.objectContaining({
        message: "短信验证码等待已开始",
        displayMessage: "短信验证码等待已开始",
        displayDetail: "这一刻开始进入等待阶段，后面会继续记录轮询和页面重发。",
      }),
      expect.objectContaining({
        message: "SMSPool 短信验证码轮询中",
        displayMessage: "SMSPool 正在持续检查短信验证码",
        displayDetail: "这里表示已经开始等待验证码，并持续检查接码平台有没有回新码。",
      }),
      expect.objectContaining({
        message: "短信验证码页面重发已触发",
        displayMessage: "短信验证码还没到，已触发页面重发",
        displayDetail: "这是页面侧的重发动作，和接码平台轮询分开记录，方便判断到底卡在哪一层。",
      }),
    ]);
  });

  it("keeps SMSPool reconcile logs in raw backend entries but hides them from frontend summaries", () => {
    const logger = new AppLoggerService().createLogger();

    logger.wait("SMSPool 验证码状态对账", {
      activationId: "order-1",
      checkStatus: 1,
      checkCodePresent: false,
      activeFound: true,
      activeStatus: "completed",
      activeCodePresent: true,
    });

    expect(logger.entries).toHaveLength(1);
    expect(logger.entries[0]).toEqual(expect.objectContaining({
      message: "SMSPool 验证码状态对账",
      displayMessage: "SMSPool 已对账验证码状态",
      displayDetail: "这里会同时记录 /sms/check 和 /request/active 的状态，用来判断程序等待和平台状态是否一致。",
    }));
    expect(buildFrontendLogEntries(logger.entries)).toEqual([]);
  });

  it("hides internal switch-to-otp step logs from frontend summaries", () => {
    const frontendLogs = buildFrontendLogEntries([
      {
        timestamp: "2026-04-16T04:00:00.000Z",
        level: "step",
        emoji: "🪜",
        message: "开始步骤 4/8: switch-to-otp-login",
        meta: {},
      },
      {
        timestamp: "2026-04-16T04:00:01.000Z",
        level: "success",
        emoji: "✅",
        message: "步骤完成: switch-to-otp-login",
        meta: {},
      },
      {
        timestamp: "2026-04-16T04:00:02.000Z",
        level: "info",
        emoji: "ℹ️",
        message: "OAuth 密码页已进入，直接切换一次性验证码登录",
        meta: {},
      },
    ]);

    expect(frontendLogs).toEqual([
      expect.objectContaining({
        message: "OAuth 密码页已进入，直接切换一次性验证码登录",
        displayMessage: "OAuth 密码页出现，准备切到邮箱验证码",
        displayDetail: "这里只是切换前的决策记录，真正进入验证码页会有后续状态日志确认。",
      }),
    ]);
  });

  it("humanizes AboutYou progress logs for frontend summaries", () => {
    const frontendLogs = buildFrontendLogEntries([
      {
        timestamp: "2026-04-16T04:00:00.000Z",
        level: "action",
        emoji: "👉",
        message: "开始填写 AboutYou",
        meta: {},
      },
      {
        timestamp: "2026-04-16T04:00:01.000Z",
        level: "action",
        emoji: "👉",
        message: "AboutYou 出现年龄/生日字段，开始补填",
        meta: {},
      },
    ]);

    expect(frontendLogs).toEqual([
      expect.objectContaining({
        message: "开始填写 AboutYou",
        displayMessage: "开始完善资料，先把基本信息填好",
        displayDetail: "先把名字这些基础项填稳，后面再看页面会不会临时加题。",
      }),
      expect.objectContaining({
        message: "AboutYou 出现年龄/生日字段，开始补填",
        displayMessage: "资料页还要补生日信息，继续补齐",
        displayDetail: "页面临时又加了一问，把生日这栏也顺手补完整。",
      }),
    ]);
  });

  it("humanizes signup page state changes for frontend summaries", () => {
    const frontendLogs = buildFrontendLogEntries([
      {
        timestamp: "2026-04-16T04:00:00.000Z",
        level: "step",
        emoji: "🪜",
        message: "Signup 页面状态: otp",
        meta: {
          url: "https://auth.openai.com/email-verification",
        },
      },
    ]);

    expect(frontendLogs).toEqual([
      expect.objectContaining({
        message: "Signup 页面状态: otp",
        displayMessage: "观察到注册验证码页",
        displayDetail: "这是注册页状态观察，不代表刚刚执行了该页面动作。",
      }),
    ]);
  });

  it("separates OAuth switch click from email OTP readiness", () => {
    const frontendLogs = buildFrontendLogEntries([
      {
        timestamp: "2026-04-16T04:00:00.000Z",
        level: "action",
        emoji: "👉",
        message: "OAuth 已点击一次性验证码登录",
        meta: {},
      },
      {
        timestamp: "2026-04-16T04:00:01.000Z",
        level: "success",
        emoji: "✅",
        message: "OAuth 已进入邮箱验证码页",
        meta: {},
      },
    ]);

    expect(frontendLogs).toEqual([
      expect.objectContaining({
        message: "OAuth 已点击一次性验证码登录",
        displayMessage: "已点击 OAuth 一次性验证码登录",
        displayDetail: "这是页面上的切换点击动作，后面还要等页面真正进入验证码页。",
      }),
      expect.objectContaining({
        message: "OAuth 已进入邮箱验证码页",
        displayMessage: "OAuth 邮箱验证码页已就绪",
        displayDetail: "页面已经确认在邮箱验证码输入页，下一步才会去收件箱取码。",
      }),
    ]);
  });

  it("filters debug noise out of frontend log summaries", () => {
    const frontendLogs = buildFrontendLogEntries([
      {
        timestamp: "2026-04-16T04:00:00.000Z",
        level: "warn",
        emoji: "⚠️",
        message: "网络请求失败",
        meta: { url: "https://chatgpt.com/api/auth" },
      },
      {
        timestamp: "2026-04-16T04:00:01.000Z",
        level: "wait",
        emoji: "⏳",
        message: "轮询邮箱收件箱",
        meta: {},
      },
      {
        timestamp: "2026-04-16T04:00:02.000Z",
        level: "success",
        emoji: "✅",
        message: "流程执行完成",
        displayMessage: "这一轮顺利跑完了",
        displayLevel: "success",
        meta: {},
      },
    ]);

    expect(frontendLogs).toEqual([
      expect.objectContaining({
        message: "流程执行完成",
        displayMessage: "这一轮顺利跑完了",
        displayDetail: "主流程已经稳稳收尾，关键结果也已经拿到手。",
      }),
    ]);
  });
});
