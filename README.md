# codex-register

一个基于 NestJS + Vue 3 + CloakBrowser 的真实站点自动化项目，当前用于 ChatGPT 注册、OAuth 回调联调、运行可观测和结果持久化。仓库为 `pnpm` monorepo。

## 工程概览

- API：NestJS，固定端口 `1455`
- Web：Vue 3 + Vite，开发端口 `5173`
- 数据层：Drizzle ORM + SQLite
- 自动化执行：CloakBrowser + Playwright wrapper
- 控制台：登录页、运行总览、设置、资源库存、账号列表、运行记录
- 调试与联调：CDP + 按需暴露的 `9222` / `9223` 调试入口

## 快速开始

1. 复制后端配置：

```bash
cp apps/api/.env.example apps/api/.env
```

2. x86_64 默认使用 `apps/api/.env` 里的 `BROWSER_PATH` 外挂浏览器；ARM64 可用 `pnpm docker:up:arm` 走 CloakBrowser 内置浏览器，无需准备 x86_64 AppImage。

3. 安装依赖：

```bash
pnpm install
```

4. 启动本地开发：

```bash
pnpm dev
pnpm web:dev
```

说明：

- `pnpm dev` 和 `pnpm start` 默认走 `xvfb-run`，本地开发不会把任务浏览器弹到真实桌面。
- 如果 API 直接跑在真实桌面 DISPLAY 上，普通任务窗口会被移到屏幕外；只有 `payload.debug=true` 的任务会放到屏幕内用于接管。
- 本地开发时前端入口是 `http://127.0.0.1:5173`，API 在 `http://127.0.0.1:1455`。
- SMS 接码相关环境变量见 `apps/api/.env.example` 和 [运行配置](docs/configuration.md) 的 `SMS 接码` 小节；默认 `SMS_PROVIDER=none`。
- `http://127.0.0.1:1455/` 只有在执行过 `pnpm web:build` 或使用 Docker 镜像后，才会由 API 托管构建后的控制台页面；未构建时会返回 `UI build not found`。

5. 如果你希望直接跑整套容器环境：

```bash
pnpm docker:up
```

补充：

- 默认 `pnpm docker:up` 仍按 x86_64 外挂浏览器模式工作，需要先把浏览器文件放到宿主机 `runtime/browser/` 并赋予执行权限。
- ARM64 使用 `pnpm docker:up:arm`，会清空 `BROWSER_PATH` 并使用 CloakBrowser 安装到镜像内的内置浏览器。
- 具体下载命令、SHA256 和 GitHub 链接见 [Docker 运行](docs/docker.md)

## 常用命令

| 命令 | 说明 |
| --- | --- |
| `pnpm dev` | 使用 `xvfb-run` 启动 API 开发服务 |
| `pnpm dev:visible` | 直接使用当前 DISPLAY 启动 API；普通任务仍移到屏幕外，debug 任务可见 |
| `pnpm web:dev` | 启动 Vite 前端开发服务器 |
| `pnpm build` | 构建 API |
| `pnpm web:build` | 构建前端静态资源 |
| `pnpm start` | 使用 `xvfb-run` 启动构建后的 API |
| `pnpm start:visible` | 直接使用当前 DISPLAY 启动构建后的 API；普通任务仍移到屏幕外，debug 任务可见 |
| `pnpm typecheck` | 后端 TypeScript 检查 |
| `pnpm --filter web exec vue-tsc --noEmit` | 前端 TypeScript 检查 |
| `pnpm test` | API 单元测试 |
| `pnpm test:e2e` | API 端到端测试 |
| `pnpm docker:up` | 构建并启动默认生产 Docker 环境 |
| `pnpm docker:up:arm` | 构建并启动 ARM64 Docker 环境，浏览器走 CloakBrowser 内置二进制 |
| `pnpm docker:publish` | 构建本地镜像并推送到 Docker Hub，默认推 `zyyzzz/codex-register:{latest,<git-sha>}` |

## 主要入口

本地开发模式：

- `http://127.0.0.1:5173`：前端控制台
- `http://127.0.0.1:1455/health`：健康检查
- `http://127.0.0.1:1455/api/meta`：构建元数据

构建产物或 Docker 模式：

- `http://127.0.0.1:1455`：API 托管的前端控制台
- `http://127.0.0.1:1455/health`：健康检查
- `http://127.0.0.1:1455/api/meta`：构建元数据

前端页面路由：

- `/login`
- `/`
- `/settings`
- `/resources`
- `/accounts`
- `/runs`

常用 API：

- `GET /health`
- `GET /api/dashboard/snapshot`
- `GET /api/dashboard/stream`
- `POST /api/runtime/start`
- `POST /api/runtime/stop`
- `GET /api/settings/integrations`
- `GET /api/settings/schedule`
- `GET /api/resources/mailboxes`
- `GET /api/accounts`
- `GET /api/runs`

## 目录

```text
.
├── apps/
│   ├── api/
│   │   ├── .env                 # 本地启动配置
│   │   ├── .env.example         # 启动配置示例
│   │   └── src/
│   │       ├── accounts/        # 账号列表与 Sub2API 上传
│   │       ├── auth/            # OAuth 回调页
│   │       ├── automation/      # 注册 + OAuth 自动化
│   │       ├── dashboard/       # 运行总览与 SSE
│   │       ├── integrations/    # Sub2API 等外部集成
│   │       ├── jobs/            # 批次与任务执行
│   │       ├── resources/       # 邮箱库存
│   │       ├── runs/            # 运行记录与预览流
│   │       ├── settings/        # 控制台配置写回
│   │       └── database/        # Drizzle schema / service
│   └── web/
│       └── src/
│           ├── api/             # 前端 API 封装
│           ├── components/      # 基础组件与图标
│           ├── router/          # /login、/、/settings、/resources、/accounts、/runs
│           ├── stores/          # Pinia 状态
│           └── views/           # 控制台页面
├── runtime/
│   ├── artifacts/               # 运行截图、现场证据、run.json
│   ├── browser/                 # 外挂浏览器目录
│   ├── data/                    # SQLite 数据
│   └── profiles/                # 浏览器配置与运行目录
└── docs/
```

## 运行时目录

- `runtime/data/data.db`：SQLite 数据库
- `runtime/artifacts/<runId>/`：运行截图、日志、`run.json`
- `runtime/profiles/`：浏览器用户目录
- `runtime/browser/`：外挂浏览器目录，`BROWSER_PATH` 默认从这里取值

## 鉴权说明

- `ADMIN_TOKEN` 未配置时，后端 API 放行，登录页输入任意非空令牌即可进入，适合本地内网开发。
- `ADMIN_TOKEN` 配置后，后端要求所有 `/api/*` 请求携带 `Authorization: Bearer <ADMIN_TOKEN>`。
- 前端登录页会先请求 `/api/auth/verify` 校验令牌，校验通过后才把令牌保存到浏览器本地。

## 文档索引

- [快速开始](docs/getting-started.md)：本地开发、基础启动顺序、常用入口。
- [Docker 运行](docs/docker.md)：镜像构建、Compose 启动、容器约定与缓存策略。
- [Docker Hub 镜像说明](docs/dockerhub.md)：直接基于现成镜像启动，含外挂浏览器下载、`docker run` / `docker compose` 示例。
- [运行配置](docs/configuration.md)：`.env`、运行时配置、资源库存和配置入口。
- [测试与校验](docs/testing.md)：测试命令、构建命令和验证边界。
- [CDP 调试与启动手册](docs/cdp-debugging.md)：真实站点联调、CDP 端口、按需调试入口和排障原则。

## 约束

本项目只应用于你自己控制或明确获授权的网页自动化流程。
