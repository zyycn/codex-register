# 运行配置

配置分成启动配置、Provider 运行时设置和资源库存。启动环境变量只提供基础默认值；日常运行以工作台写入 SQLite 的 Provider scoped 设置为准。

## 配置来源

| 来源 | 用途 | 存储 |
| --- | --- | --- |
| 启动配置 | 浏览器、路径、调试端口、OAuth 基础参数、管理令牌 | `apps/api/.env` |
| Provider 设置 | 流程、邮件、短信、交付、代理和调度 | SQLite `system_settings` |
| 资源库存 | 注册邮箱、OAuth 邮箱和短信绑定 | SQLite 资源表 |

同名系统环境变量优先于 `apps/api/.env`。Provider 设置在任务执行前覆盖环境变量默认值。

> [!IMPORTANT]
> 密码、Cookie、OAuth Token、短信号码、邮箱凭据和运行轨迹按原值存储。不要提交 `.env`、`runtime/` 或数据库。

## Provider 与任务流程

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `REGISTRATION_PROVIDER` | `grok` | 启动默认值：`grok` 或 `openai` |
| `REGISTRATION_FLOW` | `oauth-only` | Grok：`oauth-only` / `full`；OpenAI：`codex-oauth` |
| `OPENAI_AGENT_IDENTITY_ENABLED` | `false` | OpenAI 注册后保存 Agent Identity，而不是继续 Codex OAuth |
| `START_URL` | 空 | 覆盖 Provider driver 的起始 URL |

创建任务时携带的 `providerId` 和 `providerFlow` 优先。OpenAI 的邮箱优先 / 手机号优先以及 Agent Identity 开关保存在 OpenAI scoped 设置中，不影响 Grok。

## 浏览器

CloakBrowser 是唯一浏览器 wrapper。`BROWSER_PATH` 留空时使用镜像或本机安装的 CloakBrowser stealth Chromium；填写后只使用指定二进制，不静默回退。

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `BROWSER_PROFILE` | `default` | `default` 或 `fingerprint-chromium` |
| `BROWSER_PATH` | 空 | 可选外挂浏览器路径 |
| `LOCALE` | `zh-CN` | 浏览器 locale |
| `ACCEPT_LANGUAGE` | `zh-CN,zh;q=0.9,en;q=0.8` | 请求语言 |
| `FINGERPRINT_RANDOM` | `true` | 每轮随机指纹种子 |
| `FINGERPRINT_SEED` | 空 | 固定指纹种子 |
| `SLOW_MO` | `0` | 浏览器动作慢放毫秒数 |
| `BROWSER_HUMANIZE` | `false` | 启用 CloakBrowser humanize patch |
| `BROWSER_HUMAN_PRESET` | `careful` | `default` 或 `careful` |
| `BROWSER_GEOIP` | `true` | 按出口 IP 匹配时区和 WebRTC |
| `BROWSER_STEALTH_ARGS` | `true` | 启用 stealth 参数 |

`fingerprint-chromium` 还支持 `FINGERPRINT_CHROMIUM_BRAND`、`FINGERPRINT_CHROMIUM_PLATFORM` 和英文逗号分隔的 `FINGERPRINT_CHROMIUM_EXTRA_ARGS`。

## 运行与调试

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `NAVIGATION_TIMEOUT_MS` | `30000` | 页面导航和常规步骤超时 |
| `FLOW_DELAY_MS` | `120` | 动作编排基础间隔 |
| `DEBUG_KEEP_BROWSER_OPEN` | `false` | 失败或结束后保留浏览器 |
| `DEBUG_BROWSER_VISIBLE` | `false` | 本机使用真实 display；Docker 会强制使用容器内 Xvfb |
| `DEBUG_BROWSER_DISPLAY` | 空 | 可见模式 display，例如 `:0` |
| `DEBUG_PORT` | `9222` | 本机任务浏览器 CDP 端口 |
| `XVFB_WIDTH` / `XVFB_HEIGHT` | `1600` / `900` | 虚拟显示尺寸 |
| `ARTIFACTS_DIR` | `./runtime/artifacts` | 截图和 `run.json` |
| `USER_DATA_DIR_BASE` | `./runtime/profiles` | 浏览器用户目录 |
| `DATABASE_PATH` | `./runtime/data/data.db` | SQLite 数据库 |

Docker 内任务浏览器使用 `19222`，宿主机 `9222` 由按需 CDP 代理暴露。

## OpenAI OAuth

| 变量 | 默认值 |
| --- | --- |
| `OAUTH_ISSUER` | `https://auth.openai.com` |
| `OAUTH_CLIENT_ID` | `app_EMoamEEZ73f0CkXaXp7hrann` |
| `OAUTH_REDIRECT_URI` | `http://localhost:1455/auth/callback` |
| `OAUTH_SCOPE` | `openid profile email offline_access` |
| `OAUTH_CONSENT_PATH_FRAGMENT` | `/sign-in-with-chatgpt/codex/consent` |

这些字段用于 Codex OAuth。Agent Identity 仍通过同一个 OpenAI 注册 flow 启动，但交付和持久化使用独立 credential kind。

## 管理端鉴权

`ADMIN_TOKEN` 为空时本机开发放行；设置后所有 `/api/*` 请求必须携带：

```http
Authorization: Bearer <ADMIN_TOKEN>
```

生产部署必须设置强随机令牌，并只通过受信任的反向代理暴露 `1455`。

## 邮件通道

运行时设置支持：

- `catchmail`：通过 `https://api.catchmail.io/api/v1/mailbox` 和 `/api/v1/message/:id` 读取邮件。
- `cfworker`：CF Worker 自建邮箱。
- `mailpool`：注册邮箱库存。
- `oauth-mailpool`：OAuth 邮箱库存。

CatchMail 字段：

- `mailCatchmailApiBase`：默认 `https://api.catchmail.io`。
- `mailCatchmailDomains`：可用自定义域名列表；邮箱本地部分使用三段式英文词组。

CF Worker / 邮箱池使用 `mailApiBase`、管理员账号或 token、域名、OTP 超时和轮询间隔。资源页面按 Provider 写入 `resource_mailboxes` 与 `resource_oauth_mailboxes`。

## 短信通道

`SMS_PROVIDER` 支持 `none`、`smscode`、`herosms`、`sms-pool`、`smsbower` 和 `grizzlysms`。Provider 设置页可覆盖同名环境默认值。

- 通用：`SMS_MAX_SUCCESSFUL_TOKEN_BINDINGS`。
- SMSCode：使用官方 `@smscode/sdk` 的 v2 客户端。保存 Token 后，管理端会从 SDK catalog 提供国家、服务、精确产品、目录产品和运营商下拉，并保存 `SMSCODE_GG_COUNTRY_ID`、`SMSCODE_GG_PLATFORM_ID` 与选择的产品 ID。`SMSCODE_GG_PRODUCT_ID` 或 `SMSCODE_GG_CATALOG_PRODUCT_ID` 必须二选一；后者可额外设置运营商、USD 价格范围、供应商偏好和策略。`SMSCODE_GG_BASE_URL` 仅填源站，不要加 `/v2`。SDK 负责创建、重发、验证码等待、完成和取消订单。
- HeroSMS：`HERO_SMS_API_KEY`、`BASE_URL`、`SERVICE`、`COUNTRY`、`OPERATOR`、价格和轮询参数。
- SMSPool：`SMS_POOL_API_KEY`、`BASE_URL`、`SERVICE`、`COUNTRY`、`POOL`、`MAX_PRICE`、`PRICING_OPTION` 和轮询参数。
- SMSBower：`SMSBOWER_API_KEY`、`BASE_URL`、`SERVICE`、`COUNTRY`、`PREFERRED_PHONE_NUMBER`、价格和轮询参数。
- GrizzlySMS：`GRIZZLYSMS_API_KEY`、`BASE_URL`、`SERVICE`、`COUNTRY`、`PREFERRED_PHONE_NUMBER`、价格和轮询参数。

手机号优先注册必须配置可用 SMS provider。`none` 不会隐式购买号码。

## 凭据交付

Sub2API 与 CPR 都有独立启用开关，关闭后保留地址和密钥但不交付。启用时仍要求 URL 与密钥完整。

- Grok Sub2API：上传 xAI OAuth。
- Grok CPR：使用 `provider=xai` 导入 xAI OAuth 文档。
- OpenAI Sub2API OAuth：使用账号创建/更新接口。
- OpenAI Sub2API Agent Identity：使用 `POST /api/v1/admin/accounts/import/codex-session`，包含 `auth_mode=agentIdentity` 和 `agent_identity`。
- OpenAI CPR OAuth：使用 `provider=openai` 导入 OAuth 文档。
- OpenAI CPR Agent Identity：使用 `provider=openai` 导入 `auth_mode=agentIdentity` 文档。

CPR 地址可以填写服务根地址或完整的 `/api/admin/accounts/import` 地址。服务端会先读取 CPR `configRevision`，并在 revision 冲突时重新协商。Sub2API 还支持默认分组和账号优先级；Sub2API 与 CPR 的结果分别写入 delivery 记录，单个目标失败不会覆盖另一个目标的状态。

Grok 创建任务时可选择仅保存到账号库、保存并上传 Sub2API、保存并上传 CPR。交付在 credential vault 持久化之后执行，目标不可用不会丢失已经获取的 OAuth 凭据。

## 节点代理

节点代理设置按 Provider 隔离，包括控制地址、密钥、策略组、启用节点和延迟测试。Docker 中填写宿主机 loopback 控制地址时会映射为 `host.docker.internal`。

当前 Grok 与 OpenAI manifest 的代理策略均允许不配置代理；一旦启用，任务只从健康且已启用的节点中选择。

## 定时任务

调度配置显式保存 `providerId` 和 `providerFlow`，支持随机、顺序和连续模式，并包含主任务间隔、任务数、Sub2API 错误恢复和短信库存监控。运行时设置统一写入 `system_settings`。

## 修改后的验证

```bash
pnpm typecheck
pnpm web:typecheck
pnpm test
pnpm web:build
pnpm build
```
