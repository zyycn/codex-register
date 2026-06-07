# 运行配置

本文档只说明当前项目的配置来源、参数含义和修改入口。
不记录迁移历史，也不承担重构说明职责。

## 配置模型

当前配置分成三类：

- 启动配置：`apps/api/.env`
- 运行时配置：SQLite `app_settings`
- 资源库存：SQLite `mailbox_pool_entries`

生效顺序：

- API 启动时先读取 `apps/api/.env`
- 同名环境变量会覆盖 `.env` 文件值
- 部分运行时配置会在执行前由数据库中的设置覆盖启动配置

说明：

- `.env` 适合放启动期参数、路径、调试端口、OAuth 基础配置
- 控制台设置页适合放邮件集成、Sub2API、定时任务
- 邮箱库存不在设置表单里维护，统一在资源页维护

## 启动配置

启动配置文件示例见 [apps/api/.env.example](../apps/api/.env.example)。

路径补充说明：

- 文档里形如 `./runtime/...` 的默认值，最终都会按仓库根目录解析
- `BROWSER_PATH`、`ARTIFACTS_DIR`、`USER_DATA_DIR_BASE`、`DATABASE_PATH` 都支持相对路径和绝对路径
- 如果 `BROWSER_PATH` 指向的文件不存在，服务会在启动或首次读取配置时直接报错
- 如果需要使用 CloakBrowser 内置浏览器，将 `BROWSER_PROFILE=default` 且 `BROWSER_PATH=` 留空

### 底层浏览器选择

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `BROWSER_PROFILE` | `default` | 当前底层浏览器参数模板。wrapper 固定是 CloakBrowser，这里只决定底层浏览器参数行为。 |
| `BROWSER_PATH` | `./runtime/browser/ungoogled-chromium-144.0.7559.132-1-x86_64.AppImage` | 底层浏览器二进制路径。非空时会映射到官方 `CLOAKBROWSER_BINARY_PATH`。ARM64 内置浏览器模式应留空；当 `BROWSER_PROFILE=fingerprint-chromium` 时必填。 |

### 通用浏览器参数

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `LOCALE` | `zh-CN` | 浏览器 locale。 |
| `ACCEPT_LANGUAGE` | `zh-CN,zh;q=0.9,en;q=0.8` | 请求头里的 `Accept-Language`。 |
| `FINGERPRINT_RANDOM` | `true` | 是否为每轮运行使用随机指纹种子。 |
| `FINGERPRINT_SEED` | 空 | 固定指纹种子；留空表示不固定。 |

### CloakBrowser wrapper 参数

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `SLOW_MO` | `0` | wrapper 启动时传给 Playwright/CloakBrowser 的慢放时间。 |
| `BROWSER_HUMANIZE` | `true` | 项目级配置，映射到 CloakBrowser launch option `humanize`。这是 wrapper 行为层参数，不是官方 env。 |
| `BROWSER_HUMAN_PRESET` | `careful` | 项目级配置，映射到 CloakBrowser launch option `humanPreset`。 |
| `BROWSER_STEALTH_ARGS` | `true` | 项目级配置，映射到 CloakBrowser launch option `stealthArgs`。这是 wrapper 传入的浏览器指纹参数开关，不是官方 env。 |

### fingerprint-chromium profile 专属参数

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `FINGERPRINT_CHROMIUM_BRAND` | 空 | 传给底层 `fingerprint-chromium` 的品牌伪装参数。 |
| `FINGERPRINT_CHROMIUM_PLATFORM` | 空 | 传给底层 `fingerprint-chromium` 的平台伪装参数。 |
| `FINGERPRINT_CHROMIUM_EXTRA_ARGS` | 空 | 额外底层浏览器参数，使用英文逗号分隔。 |

### 项目运行参数

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `START_URL` | `https://chatgpt.com` | 注册链路起始地址。 |
| `NAVIGATION_TIMEOUT_MS` | `30000` | wrapper 使用的导航超时时间。 |
| `FLOW_DELAY_MS` | `120` | 项目动作编排层的默认等待间隔。 |
| `DEBUG_KEEP_BROWSER_OPEN` | `false` | 任务结束后不自动关闭浏览器，便于调试接管。 |
| `DEBUG_BROWSER_VISIBLE` | `false` | 是否把任务浏览器窗口放到屏幕内。Docker 里仍需要 noVNC/CDP 接管，不会弹到宿主机桌面。 |
| `DEBUG_BROWSER_DISPLAY` | 空 | 可见窗口使用的真实 X display，例如 `:0`。不要填 `true`/`false`；留空表示使用 API 当前 DISPLAY。 |
| `BROWSER_HIDDEN_WINDOW_LEFT` / `BROWSER_HIDDEN_WINDOW_TOP` | `32000` / `32000` | 不可见任务在真实 DISPLAY 上的屏幕外窗口位置。 |
| `DEBUG_PORT` | `9222` | 自动化浏览器远程调试端口。本地直接运行时通常就是浏览器监听端口；Docker 模式下会在容器启动时被重定向到容器内目标端口 `19222`，宿主机仍通过 `9222` 附着。 |
| `ARTIFACTS_DIR` | `./runtime/artifacts` | 运行产物目录。 |
| `USER_DATA_DIR_BASE` | `./runtime/profiles` | 浏览器用户数据目录根路径。 |
| `DATABASE_PATH` | `./runtime/data/data.db` | SQLite 数据库路径。 |

### CloakBrowser 官方环境变量

这些是 CloakBrowser 包本身支持的官方 env，不是项目动作/指纹配置：

| 变量 | 说明 |
| --- | --- |
| `CLOAKBROWSER_BINARY_PATH` | 跳过下载，直接使用本地 Chromium 二进制 |
| `CLOAKBROWSER_CACHE_DIR` | 二进制缓存目录 |
| `CLOAKBROWSER_DOWNLOAD_URL` | 自定义下载地址 |
| `CLOAKBROWSER_AUTO_UPDATE` | 是否禁用后台自动更新检查 |
| `CLOAKBROWSER_SKIP_CHECKSUM` | 是否跳过下载校验 |

### 选择规则

- `BROWSER_PATH` 非空：始终走外挂浏览器目录，不回退到 CloakBrowser 默认下载浏览器。
- `BROWSER_PATH` 为空且 `BROWSER_PROFILE=default`：允许 CloakBrowser 下载默认浏览器。
- `BROWSER_PATH` 为空且 `BROWSER_PROFILE=fingerprint-chromium`：直接报错，避免静默回退到 CloakBrowser 默认浏览器。

### 管理端鉴权

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `ADMIN_TOKEN` | 空 | 管理端 API 令牌。留空时 `/api/*` 放行；配置后必须携带 `Authorization: Bearer <ADMIN_TOKEN>`。 |

前端登录页会调用 `/api/auth/verify` 校验令牌。未配置 `ADMIN_TOKEN` 时，任意非空输入都会通过；配置后，只有匹配的令牌会写入浏览器本地并进入控制台。

### ARM64 Docker

ARM64 镜像不要使用仓库默认的 x86_64 AppImage。使用：

```bash
pnpm docker:up:arm
```

该命令会叠加 `docker-compose.arm.yml`：

- `platform=linux/arm64`
- `BROWSER_PROFILE=default`
- `BROWSER_PATH=` 留空
- `CLOAKBROWSER_BINARY_PATH=` 留空

Dockerfile 构建阶段会执行 `cloakbrowser install`，ARM64 构建会安装 CloakBrowser 对应架构的内置浏览器。

### OAuth

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `OAUTH_ISSUER` | `https://auth.openai.com` | OAuth 发行方地址。 |
| `OAUTH_CLIENT_ID` | `app_EMoamEEZ73f0CkXaXp7hrann` | OAuth 客户端 ID。 |
| `OAUTH_REDIRECT_URI` | `http://localhost:1455/auth/callback` | OAuth 回调地址。 |
| `OAUTH_SCOPE` | `openid profile email offline_access` | OAuth scope。 |
| `OAUTH_CONSENT_PATH_FRAGMENT` | `/sign-in-with-chatgpt/codex/consent` | 同意页路径片段。 |

### SMS 接码

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `SMS_PROVIDER` | `none` | SMS provider。当前支持 `none`、`herosms`、`sms-pool`、`smsbower`；`none` 表示遇到 OAuth `add-phone` 时直接失败。 |
| `SMS_MAX_SUCCESSFUL_TOKEN_BINDINGS` | `3` | 同一个手机号最多成功绑定账号次数。 |
| `HERO_SMS_API_KEY` | 空 | HeroSMS API key；`SMS_PROVIDER=herosms` 时必填。 |
| `HERO_SMS_BASE_URL` | `https://hero-sms.com/stubs/handler_api.php` | HeroSMS API 地址。 |
| `HERO_SMS_SERVICE` | `dr` | HeroSMS 服务代码。 |
| `HERO_SMS_COUNTRY` | `182` | HeroSMS 国家代码；`182` 是日本。 |
| `HERO_SMS_OPERATOR` | 空 | HeroSMS 运营商参数；多个运营商用英文逗号分隔。配置后会从 left-menu offer 读取该运营商的可用价格档，并在 `getNumberV2` 购买请求中携带 `operator`。 |
| `HERO_SMS_MIN_PRICE` | `0` | HeroSMS 单号最低价格。 |
| `HERO_SMS_MAX_PRICE` | `0.3` | HeroSMS 单号最高价格。系统会先读取当前 offer；指定运营商时读取该运营商的价格档，在区间内选择最低可用价格并用固定价格购买。 |
| `HERO_SMS_POLL_ATTEMPTS` | `48` | 等待短信验证码的轮询次数。默认 5 秒轮询一次，覆盖 3 次 60 秒重发窗口。 |
| `HERO_SMS_POLL_INTERVAL_MS` | `5000` | 等待短信验证码的轮询间隔，单位毫秒。 |
| `SMS_POOL_API_KEY` | 空 | SMSPool API key；`SMS_PROVIDER=sms-pool` 时必填。 |
| `SMS_POOL_BASE_URL` | `https://api.smspool.net` | SMSPool API 地址。 |
| `SMS_POOL_SERVICE` | `671` | SMSPool 服务 ID；`671` 是 `OpenAI / ChatGPT`。 |
| `SMS_POOL_COUNTRY` | `1` | SMSPool 国家 ID；`1` 是 `United States`。 |
| `SMS_POOL_POOL` | 空 | SMSPool pool ID/name，留空表示自动选择。 |
| `SMS_POOL_MAX_PRICE` | `0.3` | SMSPool 单号最高价格。系统会先读取 `/request/price`，超过该价格不会调用 `/purchase/sms`。 |
| `SMS_POOL_PRICING_OPTION` | `1` | SMSPool 定价选项。`1` 表示优先成功率，`0` 表示优先便宜。 |
| `SMS_POOL_POLL_ATTEMPTS` | `120` | SMSPool 单次等待验证码的轮询次数。OAuth 手机验证码阶段会按 480 秒总等待扩展有效轮询次数，避免配置值过小提前退出。 |
| `SMS_POOL_POLL_INTERVAL_MS` | `4000` | SMSPool 单次轮询验证码间隔，单位毫秒。 |
| `SMSBOWER_API_KEY` | 空 | SMSBower API key；`SMS_PROVIDER=smsbower` 时必填。 |
| `SMSBOWER_BASE_URL` | `https://smsbower.page/stubs/handler_api.php` | SMSBower API 地址。 |
| `SMSBOWER_SERVICE` | `dr` | SMSBower 服务代码。 |
| `SMSBOWER_COUNTRY` | `1` | SMSBower 国家代码；`1` 是 `United States`。 |
| `SMSBOWER_PREFERRED_PHONE_NUMBER` | 空 | SMSBower 指定号码。留空表示自动取号；配置后会优先复用本地未耗尽激活，SMSBower `getNumber` 本身不支持按指定号码购买，找不到可复用激活时仍自动取新号。 |
| `SMSBOWER_MIN_PRICE` | `0` | SMSBower 单号最低价格。系统会先读取 `getPricesV3` 的供应商价格，低于该价格的 provider 不会用于 `getNumber`。 |
| `SMSBOWER_MAX_PRICE` | `0.3` | SMSBower 单号最高价格。系统会先读取 `getPricesV3` 的供应商价格，超过该价格的 provider 不会用于 `getNumber`。 |
| `SMSBOWER_POLL_ATTEMPTS` | `48` | SMSBower 单次等待验证码的轮询次数。 |
| `SMSBOWER_POLL_INTERVAL_MS` | `5000` | SMSBower 单次轮询验证码间隔，单位毫秒。 |

OAuth 手机验证码阶段的统一行为：

- 最长等待验证码 `480` 秒。
- 页面重发短信间隔 `240` 秒。
- 同一个手机号最多成功绑定次数由 `SMS_MAX_SUCCESSFUL_TOKEN_BINDINGS` 或设置页“号码最大绑定次数”控制，默认 `3` 次。
- 复用第 2、3 次时会先请求下一条短信，避免吃到上一次验证码。

HeroSMS broker 会按相同配置在服务进程内复用当前 activation；达到三次成功后调用 `setStatus=6` 完成并释放。

SMSPool 使用独立 provider，走 SMSPool 原生 `/purchase/sms`、`/sms/check`、`/sms/resend`、`/sms/cancel` 和 `/request/active` 接口；国家、服务、pool 下拉分别来自 `/country/retrieve_all`、`/service/retrieve_all`、`/pool/retrieve_all`。

SMSBower 使用兼容 `handler_api.php` 的文本协议：购买前用 `getPricesV3` 找到价格区间内最低可用 provider 并带入 `getNumber` 的 `providerIds`，验证码轮询用 `getStatus`，请求下一条短信、完成和取消分别用 `setStatus=3/6/8`。

## 运行时配置

运行时配置由后端写入 SQLite `app_settings`，主要通过控制台设置页维护。

页面入口：

- `/settings`：集成与定时任务
- `/resources`：邮箱资源库存

### 集成设置

接口：

- `GET /api/settings/integrations`
- `PUT /api/settings/integrations`

当前可维护项：

- `mailProvider`
- `mailApiBase`
- `mailAdminEmail`
- `mailAdminPassword`
- `mailDomain`
- `sub2apiApiUrl`
- `sub2apiApiKey`
- `sub2apiGroupIds`

行为说明：

- `mailProvider` 当前支持 `cfworker`、`mailpool`、`memory`
- `Sub2API` 没有独立的可编辑开关，启用状态由 `sub2apiApiUrl` 和 `sub2apiApiKey` 是否同时非空推导
- `GET /api/settings/integrations` 会额外返回 `sub2apiEnabled`，它是服务端推导值，不是当前前端表单的独立字段
- 运行时 mail override 还有 `adminToken`、`otpTimeoutMs`、`pollIntervalMs` 三个内部字段，但当前设置页没有暴露对应表单

### 定时任务设置

接口：

- `GET /api/settings/schedule`
- `PUT /api/settings/schedule`

当前字段：

- `enabled`
- `unit`
- `every`
- `count`
- `mode`
- `windowStart`
- `windowEnd`

行为说明：

- `unit` 只支持 `minutes` 或 `hours`
- `every` 和 `count` 会被收敛为大于等于 `1` 的整数
- `mode` 只支持 `random` 或 `sequential`，`sequential` 会让定时批次按顺序执行
- `windowStart` 和 `windowEnd` 只接受 `HH:mm` 格式

## 资源库存

邮箱库存不是启动配置，也不是设置表单字段，而是独立资源数据。

存储位置：

- SQLite `mailbox_pool_entries`

页面入口：

- `/resources`

用途：

- 维护可用邮箱池
- 维护邮箱状态、冷却时间、最近使用时间
- 运行时把有效库存按入库时间顺序注入 `mailPoolEmail`

接口：

- `GET /api/resources/mailboxes`
- `POST /api/resources/mailboxes`
- `POST /api/resources/mailboxes/import`
- `PATCH /api/resources/mailboxes/:id`
- `DELETE /api/resources/mailboxes/:id`

说明：

- `mailPoolEmail` 是内部运行字段，不建议手工写入 `.env`
- 如果使用 `mailpool`，邮箱来源应以资源页库存为准
- 资源状态当前支持 `active`、`used`、`disabled`
- 列表默认按 `createdAt desc`、`updatedAt desc`、`email asc` 排序展示；真正注入运行时会按 `createdAt asc` 顺序组装邮箱池

## 固定值

以下能力已经固定在代码里，不再作为外部配置项暴露：

- wrapper 固定为 `cloakbrowser`
- `signupScenario` 固定为 `chatgpt`

这两项仍可能出现在内部运行对象或历史记录中，但不再建议也不再需要通过 `.env` 配置。

## 常见修改入口

常见场景对应的修改位置如下：

- 改浏览器路径：`apps/api/.env` 的 `BROWSER_PATH`
- 改自动化节奏：`apps/api/.env` 的 `SLOW_MO`、`FLOW_DELAY_MS`
- 改运行目录：`apps/api/.env` 的 `ARTIFACTS_DIR`、`USER_DATA_DIR_BASE`、`DATABASE_PATH`
- 改 OAuth 基础参数：`apps/api/.env` 的 `OAUTH_*`
- 改邮件集成和 Sub2API：控制台 `/settings`
- 改定时任务：控制台 `/settings`
- 改邮箱库存：控制台 `/resources`
- 看 Docker 构建时间：`GET /api/meta`
- 看 OAuth 回调落点：`GET /auth/callback`

## 验证

修改配置说明或配置边界后，至少建议检查：

- `pnpm typecheck`
- `pnpm test`
- `pnpm --filter web exec vue-tsc --noEmit`
- `pnpm web:build`
