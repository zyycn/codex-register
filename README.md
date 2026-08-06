# codex-register

基于 NestJS、Vue 3、SQLite 与 CloakBrowser 的真实浏览器自动化工作台。系统按 Provider 组织 Grok 与 OpenAI 的注册、授权、资源、运行阶段和凭据交付。

## 当前能力

- Grok `full`：邮箱注册、验证码、Turnstile、SSO、xAI Authorization Code + PKCE 与 Sub2API 交付。
- Grok `oauth-only`：从账号池领取账号，在指纹浏览器中登录并完成 PKCE 授权。
- OpenAI `codex-oauth`：邮箱或手机号优先注册，获取 Codex OAuth 或 Agent Identity 凭据。
- 邮件通道：CF Worker、CatchMail、自建注册邮箱池和 OAuth 邮箱池。
- 凭据交付：Grok 任务可选择仅入库、Sub2API 或 CPR；OpenAI OAuth 与 Agent Identity 均可交付到 Sub2API 或 CPR。
- 管理工作台：Provider 独立导航、运行阶段、邮箱资源、交付记录、运行配置和实时浏览器画面。
- Provider 插件：后端通过 Nest Discovery 注册，前端通过 Vite `import.meta.glob` 发现。

> [!IMPORTANT]
> 凭据、邮箱密码、Cookie、Token、手机号和完整运行轨迹按当前业务要求直接存储。只应部署在可信环境中，并保护 `ADMIN_TOKEN`、`apps/api/.env`、`runtime/` 和 SQLite 数据库。

## 环境要求

- Node.js 24
- pnpm 11.13.0
- Linux 图形环境、Xvfb 或 Docker Engine

## 本地启动

```bash
cp apps/api/.env.example apps/api/.env
pnpm install
pnpm dev
```

另开终端启动前端开发服务器：

```bash
pnpm web:dev
```

- Web 开发服务器：`http://127.0.0.1:5174`
- API：`http://127.0.0.1:1455`
- 健康检查：`http://127.0.0.1:1455/health`

生产方式由 API 托管前端产物：

```bash
pnpm web:build
pnpm build
pnpm start
```

## 工作台入口

- `/`：总览、浏览器画面、日志与最近运行。
- `/providers/openai/codex-oauth`：创建 OpenAI Codex OAuth 或 Agent Identity 任务。
- `/providers/openai/stages`：OpenAI 运行阶段。
- `/providers/openai/mailboxes`：OpenAI 邮箱资源。
- `/providers/openai/delivery`：OpenAI Sub2API / CPR 交付记录。
- `/providers/openai/settings`：OpenAI 邮件、短信、交付、代理和调度配置。
- `/providers/grok/full`：Grok 注册并授权。
- `/providers/grok/oauth`：Grok 账号授权。
- `/providers/grok/stages`、`accounts`、`delivery`、`mailboxes`、`settings`：Grok 独立工作区。
- `/runs`：跨 Provider 运行档案与完整轨迹。

旧的 `/settings` 与 `/resources` 会跳转到 OpenAI 对应页面。

## 配置模型

- `apps/api/.env`：浏览器、路径、OAuth 基础参数和服务端 `ADMIN_TOKEN`。
- SQLite `system_settings`：按 Provider 隔离的邮件、短信、交付、代理、任务流程和调度配置。
- 资源表：按 Provider 隔离的邮箱库存、OAuth 邮箱和短信绑定。

CatchMail 默认 API 为 `https://api.catchmail.io`，自定义域名在 Provider 的邮件设置中维护。配置字段和优先级见 [运行配置](docs/configuration.md)。

SMSCode 接码使用官方 `@smscode/sdk` 的 v2 客户端；在短信设置中选择 `smscode`，并填写 API Token 与产品或目录产品 ID。

## Docker

```bash
cp apps/api/.env.example apps/api/.env
pnpm docker:up
```

ARM64 使用：

```bash
pnpm docker:up:arm
```

镜像内已安装 CloakBrowser 浏览器；`BROWSER_PATH` 默认留空。源码构建、直接拉镜像、卷挂载、健康检查和 noVNC 入口统一见 [Docker 部署](docs/docker.md)。

## 常用命令

| 命令 | 用途 |
| --- | --- |
| `pnpm dev` | 启动 API 开发服务 |
| `pnpm web:dev` | 启动 Vite 前端 |
| `pnpm typecheck` | 后端 TypeScript 检查 |
| `pnpm web:typecheck` | 前端 Vue TypeScript 检查 |
| `pnpm build` | 构建 API |
| `pnpm web:build` | 构建前端 |
| `pnpm test` | API 单元与模块测试 |
| `pnpm test:e2e` | HTTP 端到端测试 |
| `pnpm quality` | 循环依赖与重复代码审计 |
| `pnpm verify` | 类型、构建、测试与 Docker 脚本校验 |
| `pnpm docker:build` | 构建本地生产镜像 |
| `pnpm docker:up` | 构建并启动默认 Compose 环境 |
| `pnpm docker:up:arm` | 构建并启动 ARM64 环境 |
| `pnpm cdp` | 连接真实任务浏览器 |

## 运行时目录

```text
runtime/
├── artifacts/           # 截图、run.json 与现场证据
├── profiles/            # 浏览器用户目录
├── data/data.db         # SQLite 数据库
└── browser/             # 可选外挂浏览器
```

`runtime/artifacts` 与 `runtime/profiles` 各自最多保留 50 个直接子目录。运行目录、数据库、浏览器档案和本地 `.env` 不应提交。

## 文档

- [架构说明](docs/architecture.md)
- [运行配置](docs/configuration.md)
- [Docker 部署](docs/docker.md)
- [测试与校验](docs/testing.md)
- [真实链路与 CDP 调试](docs/cdp-debugging.md)

> [!NOTE]
> 只对你自己控制或明确获授权的系统和账号运行自动化。
