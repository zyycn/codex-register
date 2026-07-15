# codex-register

基于 NestJS、Vue 3、Tailwind CSS 4 与 CloakBrowser 的真实浏览器自动化工作台。当前提供 Grok 全链路与 OAuth、OpenAI Codex OAuth，并将账号、凭据、运行轨迹和交付状态统一持久化到 SQLite。

## 当前能力

- Grok `full`：邮箱注册、验证码、Turnstile、SSO、xAI Authorization Code + PKCE、凭据入库与 Sub2API 交付。
- Grok `oauth-only`：从账号池领取现有账号，在真实指纹浏览器中登录并完成 PKCE 授权。
- OpenAI `codex-oauth`：真实浏览器注册与 Codex OAuth refresh token 获取。
- 管理工作台：运行总览、浏览器画面、运行轨迹、资源库存、Grok 账号池、凭据交付、运行配置。
- Provider 插件：后端通过 Nest Discovery 注册，前端通过 Vite `import.meta.glob` 自动发现；新增 DeepSeek、GLM 等 Provider 不需要改注册核心。
- 运行保护：`runtime/artifacts` 与 `runtime/profiles` 各自最多保留 50 个目录，清理失败不会中断当前任务。

> [!IMPORTANT]
> 本项目按当前业务要求直接保存凭据，不做字段加密；完整运行轨迹也可以展示手机号、Token 和原始元数据。请只部署在可信环境中，并严格限制 `runtime/`、SQLite 数据库和管理端的访问权限。

## 架构

```text
apps/api/src/
├── app/                 # 启动、HTTP 组装与根模块
├── administration/      # 后台管理 API 与 DTO
├── registration/        # 注册领域、任务、运行管线与 Provider ports
├── providers/           # Grok / OpenAI 自包含垂直切片
├── integrations/        # Sub2API、节点代理等外部系统
└── platform/            # SQLite、配置、日志、时间与运行时设施

apps/web/src/
├── app/providers/       # 前端 Provider 插件注册表
├── providers/           # Grok / OpenAI 页面、API 与用例状态
├── components/          # 通用 UI、页面、表单、反馈与过程组件
├── views/               # 后台通用页面
├── router/              # 路由组装
└── stores/              # Pinia 状态
```

后端依赖方向固定为 `app -> administration/registration -> provider ports`；具体浏览器、凭据库和交付适配器由 Provider module 注入。测试目录按 `src` 相对路径镜像，跨模块测试集中在 `apps/api/test/e2e` 与 `apps/api/test/architecture`。

完整边界、Provider 扩展方式和数据库约定见 [架构说明](docs/architecture.md)。

## 快速开始

环境要求：

- Node.js 24
- pnpm 11
- Linux 图形环境、Xvfb 或 Docker

复制配置并安装依赖：

```bash
cp apps/api/.env.example apps/api/.env
pnpm install
```

默认使用 CloakBrowser 自带的 stealth Chromium；只有明确需要外挂浏览器时才配置 `BROWSER_PATH`。

分别启动 API 与前端：

```bash
pnpm dev
pnpm web:dev
```

- Web：`http://127.0.0.1:5174`
- API：`http://127.0.0.1:1455`
- 健康检查：`http://127.0.0.1:1455/health`

执行过 `pnpm web:build` 后，API 也会在 `http://127.0.0.1:1455` 托管前端产物。

## 工作台入口

- `/`：运行总览、浏览器画面、日志与最近运行
- `/providers/grok/full`：Grok 注册并授权
- `/providers/grok/oauth`：Grok 账号授权
- `/providers/grok/accounts`：Grok 账号池
- `/providers/grok/delivery`：Grok 凭据交付
- `/providers/openai/codex-oauth`：OpenAI Codex OAuth
- `/resources`：注册邮箱、OAuth 邮箱与恢复队列
- `/settings`：邮件、短信、交付、节点代理与定时任务
- `/runs`：运行档案与完整轨迹

## 常用命令

| 命令 | 用途 |
| --- | --- |
| `pnpm dev` | 启动 NestJS API 开发服务 |
| `pnpm web:dev` | 启动 Vite 前端，端口 5174 |
| `pnpm typecheck` | 后端 TypeScript 检查 |
| `pnpm web:typecheck` | 前端 Vue TypeScript 检查 |
| `pnpm build` | 构建 API |
| `pnpm web:build` | 构建前端 |
| `pnpm test` | API 单元与模块测试 |
| `pnpm test:e2e` | HTTP 端到端测试 |
| `pnpm quality` | 循环依赖与重复代码审计 |
| `pnpm verify` | 类型检查、构建、测试与 Docker 脚本测试 |
| `pnpm cdp` | 连接运行中的真实浏览器 |
| `pnpm docker:up` | 启动默认 Docker 环境 |
| `pnpm docker:up:arm` | 启动 ARM64 Docker 环境 |

## 运行时数据

```text
runtime/
├── artifacts/           # 最多 50 个运行目录；截图、run.json 与现场证据
├── profiles/            # 最多 50 个浏览器用户目录
├── data/data.db         # SQLite 数据库
└── browser/             # 可选外挂浏览器
```

运行目录、数据库、浏览器档案和本地 `.env` 都不应提交。调试时可在 `apps/api/.env` 设置：

```env
DEBUG_KEEP_BROWSER_OPEN=true
DEBUG_BROWSER_VISIBLE=true
```

调试完成后应恢复为 `false`。CDP、Cloudflare/Turnstile 现场接管与运行产物定位见 [调试手册](docs/cdp-debugging.md)。

## 配置与鉴权

- 启动配置来自 `apps/api/.env`。
- 可动态修改的运行配置保存在 SQLite `system_settings`。
- `ADMIN_TOKEN` 为空时适合本机开发；配置后所有 `/api/*` 请求必须携带 Bearer Token。
- Grok manifest 要求节点代理可用；OpenAI Codex 的代理策略为可选。

详细字段见 [运行配置](docs/configuration.md)。

## 文档

- [快速开始](docs/getting-started.md)
- [架构说明](docs/architecture.md)
- [运行配置](docs/configuration.md)
- [测试与校验](docs/testing.md)
- [CDP 调试手册](docs/cdp-debugging.md)
- [Docker 运行](docs/docker.md)
- [Docker Hub 镜像](docs/dockerhub.md)

> [!NOTE]
> 本项目只应用于你自己控制或明确获授权的系统和账号。
