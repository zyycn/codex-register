# ChatGPT Phone-First 注册设计

## 背景

当前 `codex-register` 的 ChatGPT 注册路径以邮箱为入口：先创建邮箱、提交邮箱、收邮箱验证码、完成资料页，再进入 OAuth 并在需要时处理 `add-phone`。用户希望把 `qiontoo/gptfree-chatgpt-batch-registration` 中“先手机号注册”的流程移植进来。

目标不是复制 qiontoo 的 Python/CDP/HeroSMS 实现，而是移植流程语义：先进入手机号登录/注册入口，提交手机号，设置密码，收短信验证码，完成资料页，然后继续本项目现有 OAuth、邮箱绑定、token 持久化和 Sub2API 上传链路。

## 范围

本次新增一个 phone-first 注册模式，不替换现有邮箱注册模式。

包含：

- 新增注册场景，例如 `chatgpt-phone-first`。
- 在 `runSignupFlow` 内按场景分流到新的 phone-first flow。
- 复用现有 `SmsActivationBroker` 和 SMS provider，不引入 qiontoo 的独立 HeroSMS curl 逻辑。
- 复用现有浏览器启动、截图、日志、停止信号、运行记录和 OAuth 完成逻辑。
- 注册成功后继续执行现有 `finalizeAccountRegistration` / `runOAuthFlow`，用已创建的邮箱完成后续 `/add-email` 或邮箱 OTP。

不包含：

- 不新增 Python 脚本运行器。
- 不替换现有邮箱优先注册。
- 不新增新的 SMS 平台。
- 不改动账号列表、Sub2API 上传协议或 token 文件格式。

## 架构

新增模块建议为 `apps/api/src/automation/phone-signup-flow.ts`。它暴露 `runChatgptPhoneSignupFlow`，签名与 `runSignupFlow` 现有依赖保持一致：

- `page`
- `config`
- `context`
- `artifactsDir`
- `timeoutMs`
- `logger`

`signup-flow.ts` 保留通用入口、导航重试和场景分流。邮箱注册逻辑继续留在现有 `runChatgptSignup`。phone-first 的页面操作和手机号/SMS 状态处理放进新文件，避免继续扩大 `signup-flow.ts`。

`AutomationConfig.signupScenario` 从单值 `"chatgpt"` 扩展为：

- `"chatgpt"`：现有邮箱优先路径。
- `"chatgpt-phone-first"`：新增手机号优先路径。

## Phone-First 数据流

1. `AutomationService.runOnce` 仍按现有逻辑创建邮箱和 SMS broker。
2. 如果启用 SMS provider，现有预申请手机号逻辑继续保留，phone-first flow 优先消费 `context.reservedSmsActivation`。
3. 打开 `config.startUrl || https://chatgpt.com`。
4. 等待 Cloudflare 通过并关闭 cookie 弹层。
5. 进入注册入口：
   - 若页面已经显示手机号输入框，直接继续。
   - 若显示“登录或注册”弹层，点击 `Continue with phone` / `继续使用手机登录`。
   - 若在旧 landing，先点 `Sign up` / `免费注册`，再找手机号入口。
   - 如果无法点击入口，可兜底导航到 `https://auth.openai.com/log-in-or-create-account?usernameKind=phone_number`。
6. 从 SMS broker 获取 lease，填入手机号：
   - 优先根据 `countryIso` / `countryDialCode` 选择国家。
   - 国家选择失败时填完整 E.164 号码。
7. 提交手机号，处理明显拒绝：
   - 已注册/已使用/超过关联上限：block 或 discard 当前 activation，换号重试。
   - 号码无效/无法发送：discard 当前 activation，换号重试。
   - 频控：失败并记录证据，不无限重试。
8. 进入创建密码页后，填入 `context.password` 并提交。
9. 等待短信验证码：
   - 使用 lease 的 `waitForVerificationCode`。
   - 支持 provider resend callback：页面有 resend 时点击页面按钮。
   - 验证码超时或验证码无效时换号重试，最大次数沿用 OAuth 手机验证上限的保守配置或 phone-first 私有常量。
10. 填写短信验证码并提交。
11. 进入 about-you 时复用或抽取现有资料填写能力，填姓名、年龄/生日和同意勾选。
12. 成功进入 `chatgpt.com` 主站或 OAuth handoff 后返回给 `AutomationService`。
13. `AutomationService` 继续现有账号完成流程，执行 OAuth 并拿 token。

## 错误处理

Phone-first flow 应产生可诊断错误，不吞掉关键失败：

- 未配置 SMS provider：直接失败，错误信息说明 phone-first 需要 SMS。
- 手机号入口不可达：保存截图和页面快照。
- 号码已使用、号码上限、号码无效、无法发送短信：记录 activation、masked phone 和页面摘要，换号重试。
- SMS 超时：释放或取消当前 activation，按 provider 能力换号。
- 验证码错误：记录页面证据并换号，避免旧码死循环。
- 页面跳到 email 输入页：尝试切回 phone；如果连续失败，明确报错。
- 用户停止或 watchdog 触发：所有等待循环检查 `context.assertNotStopped`。

成功拿到 token 后，由现有 `confirmAccountSuccess` / `markAsSucceed` 路径确认 SMS activation 成功绑定；如果注册阶段用了短信但 OAuth/token 未完成，记录为失败或 cooldown，避免污染可复用号码状态。

## 配置

新增配置应尽量小：

- 环境变量或运行配置：`SIGNUP_SCENARIO=chatgpt-phone-first`。
- UI 设置可以后置；第一版允许通过 `.env` 或 job payload 覆盖。

`SMS_PROVIDER=none` 时，phone-first 模式不可运行。

## 测试

新增和更新测试：

- `automation-config.spec.ts`：接受 `chatgpt-phone-first` 并保持默认 `chatgpt`。
- `signup-flow.spec.ts` 或新 `phone-signup-flow.spec.ts`：
  - 场景分流到 phone-first。
  - 手机入口选择优先级。
  - 无 SMS broker 时失败。
  - 号码被拒时调用 broker 换号。
  - SMS code 填写后能推进。
- `automation.service.spec.ts`：phone-first 模式仍创建邮箱，且 SMS provider 预申请可被消费。

验证命令：

```bash
pnpm typecheck
pnpm test
```

## 验收标准

- 默认邮箱注册行为不变。
- 设置 `SIGNUP_SCENARIO=chatgpt-phone-first` 后，注册阶段先填手机号，不先提交邮箱。
- 使用现有 SMS provider 配置即可跑 phone-first，不需要 qiontoo 的 Python 脚本或额外 HeroSMS 配置。
- 运行记录、截图、日志、token snapshot、account snapshot 与现有流程兼容。
- 失败时可以从 run artifacts 看出卡在手机号入口、号码提交、短信等待、密码页还是 about-you。
