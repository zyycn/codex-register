# 快速开始

本文档负责说明本地开发、基础启动顺序和常用入口。

## 环境要求

- Node.js `24`
- `pnpm` `11`
- Docker Desktop 或可用的 Docker Engine

补充说明：

- 根脚本 `pnpm dev`、`pnpm start` 会委托 API 子脚本读取 `apps/api/.env`；`DEBUG_BROWSER_VISIBLE=true` 时直接使用当前 `DISPLAY`，否则自动通过 `xvfb-run` 启动。
- 窗口是否放屏幕内只由 `apps/api/.env` 的 `DEBUG_BROWSER_VISIBLE` 控制。

## 安装依赖

```bash
pnpm install
```

## 初始化配置

复制后端环境变量示例：

```bash
cp apps/api/.env.example apps/api/.env
```

启动前至少确认两件事：

- 如果配置了 `BROWSER_PATH`，确认它指向的浏览器文件真实存在；留空则使用 CloakBrowser 内置浏览器
- 运行目录 `runtime/browser`、`runtime/data`、`runtime/artifacts`、`runtime/profiles` 对当前环境可读写

## 本地开发

启动 API：

```bash
pnpm dev
```

启动 Web：

```bash
pnpm web:dev
```

## 常用入口

- `http://127.0.0.1:1455`：API 根地址；只有在构建过前端后才会托管控制台页面
- `http://127.0.0.1:1455/health`：健康检查
- `http://127.0.0.1:1455/api/meta`：构建时间元信息
- `http://127.0.0.1:5174`：前端开发服务器

常见页面：

- `http://127.0.0.1:5174/login`
- `http://127.0.0.1:5174/`
- `http://127.0.0.1:5174/providers/grok/full`
- `http://127.0.0.1:5174/providers/grok/oauth`
- `http://127.0.0.1:5174/providers/grok/accounts`
- `http://127.0.0.1:5174/providers/openai/codex-oauth`
- `http://127.0.0.1:5174/settings`
- `http://127.0.0.1:5174/resources`
- `http://127.0.0.1:5174/runs`

## 新对话接手调试

先打开 [调试手册](./cdp-debugging.md)，不要从零猜流程。最短路径是：

1. 确认 API：`curl -s http://127.0.0.1:1455/health`
2. 看当前任务：`GET /api/jobs?status=starting,running`
3. 启动一轮：`POST /api/runtime/start`
4. 连接页面：`pnpm cdp wait --port=9222 --timeout=30000`
5. 看现场：`pnpm cdp snapshot --port=9222`
6. 查产物：`runtime/artifacts/<runId>/run.json`
7. 涉及短信时，同时查 SMS 平台和本地 `resource_sms_bindings`

## 生产构建

```bash
pnpm web:typecheck
pnpm web:build
pnpm build
pnpm start
```

说明：

- `pnpm web:build` 后，API 才能在 `http://127.0.0.1:1455/` 托管构建后的控制台。
- 如果本地只跑 `pnpm dev` 而没有前端构建产物，访问 `1455/` 会返回 `UI build not found`，这是当前设计。

## 相关文档

- [Docker 运行](./docker.md)
- [运行配置](./configuration.md)
- [测试与校验](./testing.md)
- [调试手册](./cdp-debugging.md)
