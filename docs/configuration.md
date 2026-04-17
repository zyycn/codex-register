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

启动配置文件示例见 [apps/api/.env.example](/home/zyy/Codes/codex-register/apps/api/.env.example)。

### 浏览器与自动化

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `BROWSER_PATH` | 空 | 自定义浏览器可执行文件路径。留空表示走默认查找逻辑。 |
| `SLOW_MO` | `0` | 浏览器操作慢放时间，单位毫秒。 |
| `START_URL` | `https://chatgpt.com` | 注册链路起始地址。 |
| `LOCALE` | `zh-CN` | 浏览器 locale。 |
| `ACCEPT_LANGUAGE` | `zh-CN,zh;q=0.9,en;q=0.8` | 请求头里的 `Accept-Language`。 |
| `HUMANIZE` | `true` | 是否启用更拟人的交互节奏。 |
| `CLOAK_STEALTH_ARGS` | `true` | 是否启用 CloakBrowser 的 stealth 参数。 |
| `FINGERPRINT_RANDOM` | `true` | 是否为每轮运行使用随机指纹种子。 |
| `FINGERPRINT_SEED` | 空 | 固定指纹种子；留空表示不固定。 |
| `FLOW_DELAY_MS` | `120` | 自动化步骤之间的默认等待间隔，单位毫秒。 |
| `NAVIGATION_TIMEOUT_MS` | `30000` | 页面导航超时时间，单位毫秒。 |

### 调试

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `DEBUG_KEEP_BROWSER_OPEN` | `false` | 任务结束后不自动关闭浏览器，便于调试接管。 |
| `DEBUG_PORT` | `9222` | 自动化浏览器远程调试端口。 |

### 路径

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `ARTIFACTS_DIR` | `./runtime/artifacts` | 运行产物目录，保存截图、`run.json` 等现场文件。 |
| `USER_DATA_DIR_BASE` | `./runtime/profiles` | 浏览器用户数据目录根路径。 |
| `DATABASE_PATH` | `./runtime/data/data.db` | SQLite 数据库路径。 |

### OAuth

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `OAUTH_ISSUER` | `https://auth.openai.com` | OAuth 发行方地址。 |
| `OAUTH_CLIENT_ID` | `app_EMoamEEZ73f0CkXaXp7hrann` | OAuth 客户端 ID。 |
| `OAUTH_REDIRECT_URI` | `http://localhost:1455/auth/callback` | OAuth 回调地址。 |
| `OAUTH_SCOPE` | `openid email profile offline_access` | OAuth scope。 |
| `OAUTH_CONSENT_PATH_FRAGMENT` | `/sign-in-with-chatgpt/codex/consent` | 同意页路径片段。 |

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
- `Sub2API` 没有单独开关
- `sub2apiApiUrl` 或 `sub2apiApiKey` 任一为空时，运行时会自动视为关闭

### 定时任务设置

接口：

- `GET /api/settings/schedule`
- `PUT /api/settings/schedule`

当前字段：

- `enabled`
- `unit`
- `every`
- `count`
- `windowStart`
- `windowEnd`

行为说明：

- `unit` 只支持 `minutes` 或 `hours`
- `every` 和 `count` 会被收敛为大于等于 `1` 的整数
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
- 运行时把有效库存注入 `mailPoolEmail`

说明：

- `mailPoolEmail` 是内部运行字段，不建议手工写入 `.env`
- 如果使用 `mailpool`，邮箱来源应以资源页库存为准

## 固定值

以下能力已经固定在代码里，不再作为外部配置项暴露：

- `browserProvider` 固定为 `cloakbrowser`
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

## 验证

修改配置说明或配置边界后，至少建议检查：

- `pnpm typecheck`
- `pnpm test`
- `pnpm --filter web exec vue-tsc --noEmit`
- `pnpm web:build`
