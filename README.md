# codex-register

一个基于 NestJS + Vue + CloakBrowser 的真实站点自动化项目，当前用于 ChatGPT 注册、OAuth 后半段联调、运行可观测与结果持久化。仓库为 `pnpm` monorepo。

## 工程概览

- API：NestJS，固定端口 `1455`
- Web：Vue 3 + Vite + Axios，开发端口 `5173`
- 数据层：Drizzle ORM + SQLite
- 自动化执行：CloakBrowser + Playwright wrapper
- 控制台：登录页 + 运行控制台 + 设置 + 资源库存 + 运行记录
- 调试与联调：MCP + 按需暴露的双调试端口

## 目录

```text
.
├── apps/
│   ├── api/
│   │   ├── .env                 # 本地启动配置
│   │   ├── .env.example         # 启动配置示例
│   │   └── src/
│   │       ├── automation/      # 注册 + OAuth 自动化
│   │       ├── integrations/    # Sub2API 等外部集成
│   │       ├── jobs/            # 批次与任务执行
│   │       ├── runs/            # 运行记录与预览流
│   │       ├── settings/        # 控制台配置写回
│   │       └── database/        # Drizzle schema / service
│   └── web/
│       └── src/
│           ├── components/      # 基础组件与图标
│           ├── router/          # / 与 /console 路由
│           └── views/           # 控制台页面
├── runtime/
│   ├── data/                    # SQLite 数据
│   ├── artifacts/               # 运行截图、现场证据
│   └── profiles/                # 浏览器配置与运行目录
└── docs/
```

## 文档索引

- [快速开始](docs/getting-started.md)
  本地开发、基础启动顺序、常用入口。

- [Docker 运行](docs/docker.md)
  镜像构建、Compose 启动、容器约定与缓存策略。

- [运行配置](docs/configuration.md)
  `.env`、运行时配置、资源库存、配置收口与兼容清理计划。

- [测试与校验](docs/testing.md)
  测试命令、构建命令和验证边界。

- [docs/mcp-debugging.md](docs/mcp-debugging.md)
  真实站点联调与启动手册。看 selector、MCP 端口、容器内外端口映射、按需调试入口、浏览器职责、启动顺序、排障原则时先看这份。

## 约束

本项目只应用于你自己控制或明确获授权的网页自动化流程。
