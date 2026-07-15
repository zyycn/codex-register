# 运行配置

配置分为启动配置、运行时设置和资源库存。当前架构不读取历史字段，也不提供 ChatGPT Web Session 配置。

## 配置来源

| 来源 | 用途 | 存储 |
| --- | --- | --- |
| 启动配置 | 浏览器、路径、调试端口、OpenAI OAuth 基础参数 | `apps/api/.env` |
| 运行时设置 | 邮件、短信、交付、节点代理、定时任务 | SQLite `system_settings` |
| 资源库存 | 注册邮箱、OAuth 邮箱、短信绑定 | SQLite 领域表 |

同名系统环境变量优先于 `apps/api/.env`。数据库运行时设置在任务执行前覆盖对应启动默认值。

> [!IMPORTANT]
> 密码、Cookie、OAuth Token、短信号码、邮箱管理员凭据和运行轨迹均按原值存储，不做字段加密或展示脱敏。不要把 `.env`、`runtime/` 或数据库提交到版本库。

## Provider 与流程

| 变量 | 默认值 | 可选值 |
| --- | --- | --- |
| `REGISTRATION_PROVIDER` | `grok` | `grok`、`openai` |
| `REGISTRATION_FLOW` | `oauth-only` | Grok：`oauth-only`、`full`；OpenAI：`codex-oauth` |
| `START_URL` | 空 | 可选流程起始地址覆盖；空值由 Provider driver 决定 |

Provider 与 flow 也会保存到运行时设置。API 最终通过 Provider registry 校验组合，不接受未注册流程。

## 浏览器

CloakBrowser 是唯一浏览器 wrapper。Grok 注册、登录、Turnstile 和 OAuth consent 都通过真实浏览器完成。

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `BROWSER_PROFILE` | `default` | `default` 或 `fingerprint-chromium` |
| `BROWSER_PATH` | 空 | 留空使用 CloakBrowser 官方 stealth Chromium；填写后固定使用该二进制 |
| `LOCALE` | `zh-CN` | 浏览器 locale |
| `ACCEPT_LANGUAGE` | `zh-CN,zh;q=0.9,en;q=0.8` | Accept-Language |
| `FINGERPRINT_RANDOM` | `true` | 每轮生成随机指纹种子 |
| `FINGERPRINT_SEED` | 空 | 固定指纹种子 |
| `SLOW_MO` | `0` | Playwright/CloakBrowser 慢放毫秒数 |
| `BROWSER_HUMANIZE` | `false` | 是否启用 CloakBrowser humanize patch |
| `BROWSER_HUMAN_PRESET` | `careful` | `default` 或 `careful` |
| `BROWSER_GEOIP` | `true` | 按出口 IP 匹配时区、语言与 WebRTC |
| `BROWSER_STEALTH_ARGS` | `true` | 启用 CloakBrowser stealth 参数 |

`fingerprint-chromium` 还支持：

- `FINGERPRINT_CHROMIUM_BRAND`
- `FINGERPRINT_CHROMIUM_PLATFORM`
- `FINGERPRINT_CHROMIUM_EXTRA_ARGS`，英文逗号分隔

选择规则：

- `BROWSER_PATH` 非空时只使用指定二进制。
- `BROWSER_PATH` 为空且 profile 为 `default` 时，允许 CloakBrowser 安装和维护内置浏览器。
- `BROWSER_PATH` 为空且 profile 为 `fingerprint-chromium` 时直接失败，不静默回退。

CloakBrowser 包自身还识别 `CLOAKBROWSER_BINARY_PATH`、`CLOAKBROWSER_CACHE_DIR`、`CLOAKBROWSER_DOWNLOAD_URL`、`CLOAKBROWSER_AUTO_UPDATE` 和 `CLOAKBROWSER_SKIP_CHECKSUM`。

## 运行与调试

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `NAVIGATION_TIMEOUT_MS` | `30000` | 页面导航超时 |
| `FLOW_DELAY_MS` | `120` | 动作编排基础间隔 |
| `DEBUG_KEEP_BROWSER_OPEN` | `false` | 任务结束后保留浏览器现场 |
| `DEBUG_BROWSER_VISIBLE` | `false` | 使用真实桌面；关闭时走 Xvfb |
| `DEBUG_BROWSER_DISPLAY` | 空 | 可见模式的 X display，例如 `:0` |
| `DEBUG_PORT` | `9222` | 任务浏览器 CDP 端口 |
| `XVFB_WIDTH` / `XVFB_HEIGHT` | `1600` / `900` | 虚拟显示与窗口尺寸 |
| `ARTIFACTS_DIR` | `./runtime/artifacts` | 截图、`run.json` 与现场目录 |
| `USER_DATA_DIR_BASE` | `./runtime/profiles` | 浏览器用户目录 |
| `DATABASE_PATH` | `./runtime/data/data.db` | SQLite 数据库 |

`ARTIFACTS_DIR` 与 `USER_DATA_DIR_BASE` 各自最多保留 50 个直接子目录。当前任务目录始终受保护；旧目录清理失败不会终止任务。

## OpenAI Codex OAuth

| 变量 | 默认值 |
| --- | --- |
| `OAUTH_ISSUER` | `https://auth.openai.com` |
| `OAUTH_CLIENT_ID` | `app_EMoamEEZ73f0CkXaXp7hrann` |
| `OAUTH_REDIRECT_URI` | `http://localhost:1455/auth/callback` |
| `OAUTH_SCOPE` | `openid profile email offline_access` |
| `OAUTH_CONSENT_PATH_FRAGMENT` | `/sign-in-with-chatgpt/codex/consent` |

这些字段只服务于 `codex-oauth`。当前没有 ChatGPT session、workspace 切换或 session token 配置。

## 管理端鉴权

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `ADMIN_TOKEN` | 空 | 空值时本机开发放行；配置后 `/api/*` 必须携带匹配的 Bearer Token |

## 邮件通道

设置页支持：

- `cfworker`：CF 自建邮箱。
- `mailpool`：注册邮箱池与自建邮箱。
- `oauth-mailpool`：OAuth 邮箱池与自建邮箱。
- `sub2api-error-mailpool`：恢复队列与自建邮箱。

主要字段为 `mailApiBase`、`mailAdminEmail`、`mailAdminPassword`、`mailDomain`。邮箱库存通过 `/resources` 管理，分别写入 `resource_mailboxes` 与 `resource_oauth_mailboxes`。

## 短信通道

`SMS_PROVIDER` 支持 `none`、`herosms`、`sms-pool`、`smsbower`。运行时设置页可修改同一组字段。

通用字段：

- `SMS_MAX_SUCCESSFUL_TOKEN_BINDINGS`：同一号码最大成功绑定次数，默认 3。

HeroSMS：

- `HERO_SMS_API_KEY`、`HERO_SMS_BASE_URL`、`HERO_SMS_SERVICE`、`HERO_SMS_COUNTRY`
- `HERO_SMS_OPERATOR`、`HERO_SMS_MIN_PRICE`、`HERO_SMS_MAX_PRICE`
- `HERO_SMS_POLL_ATTEMPTS`、`HERO_SMS_POLL_INTERVAL_MS`

SMSPool：

- `SMS_POOL_API_KEY`、`SMS_POOL_BASE_URL`、`SMS_POOL_SERVICE`、`SMS_POOL_COUNTRY`
- `SMS_POOL_POOL`、`SMS_POOL_MAX_PRICE`、`SMS_POOL_PRICING_OPTION`
- `SMS_POOL_POLL_ATTEMPTS`、`SMS_POOL_POLL_INTERVAL_MS`

SMSBower：

- `SMSBOWER_API_KEY`、`SMSBOWER_BASE_URL`、`SMSBOWER_SERVICE`、`SMSBOWER_COUNTRY`
- `SMSBOWER_PREFERRED_PHONE_NUMBER`、`SMSBOWER_MIN_PRICE`、`SMSBOWER_MAX_PRICE`
- `SMSBOWER_POLL_ATTEMPTS`、`SMSBOWER_POLL_INTERVAL_MS`

未选择短信通道时，普通运行不会产生“手机号已绑定节点”日志；只有真实手机号租约绑定或恢复时才使用该语义。

## 凭据交付

设置页将交付目标分成两个独立区域：

- Sub2API：URL、管理密钥、默认分组、账号优先级。
- CPR：导入 URL、管理密钥。

启用状态由 URL 与密钥是否同时非空推导。Grok 凭据交付记录写入 `grok_credential_deliveries`，OpenAI 写入 `openai_credential_deliveries`。

## 节点代理

节点代理设置包括控制地址、控制密钥、策略组、启用节点与延迟测试。每个任务只从启用节点中选择；Grok 的 Provider manifest 要求代理可用，未启用或切换失败时任务不会启动。

## 定时任务

支持随机、顺序与连续三种模式，并包含：

- 主任务窗口、间隔、任务数。
- 顺序任务间隔。
- Sub2API 错误恢复监控。
- 短信库存监控。

运行时设置统一写入 `system_settings`，不再维护同名历史表。

## 验证

修改配置模型后至少运行：

```bash
pnpm typecheck
pnpm web:typecheck
pnpm test
pnpm web:build
```
