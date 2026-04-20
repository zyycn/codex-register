# 快速开始

本文档负责说明本地开发、基础启动顺序和常用入口。

## 环境要求

- Node.js `24`
- `pnpm` `10`
- Docker Desktop 或可用的 Docker Engine

补充说明：

- 根脚本 `pnpm dev`、`pnpm start` 默认通过 `xvfb-run` 启动 API，更适合 Linux 或已安装 Xvfb 的环境。
- 如果本机没有 `xvfb-run`，优先使用 Docker，或者改用 `pnpm dev:visible` / `pnpm start:visible`。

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

- `apps/api/.env` 里的 `BROWSER_PATH` 指向的浏览器文件真实存在
- 运行目录 `runtime/browser`、`runtime/data`、`runtime/artifacts`、`runtime/profiles` 对当前环境可读写

## 本地开发

启动 API：

```bash
pnpm dev
```

如果需要直接看到浏览器窗口：

```bash
pnpm dev:visible
```

启动 Web：

```bash
pnpm web:dev
```

## 常用入口

- `http://127.0.0.1:1455`：API 根地址；只有在构建过前端后才会托管控制台页面
- `http://127.0.0.1:1455/health`：健康检查
- `http://127.0.0.1:1455/api/meta`：构建时间元信息
- `http://127.0.0.1:5173`：前端开发服务器

常见页面：

- `http://127.0.0.1:5173/login`
- `http://127.0.0.1:5173/`
- `http://127.0.0.1:5173/settings`
- `http://127.0.0.1:5173/resources`
- `http://127.0.0.1:5173/accounts`
- `http://127.0.0.1:5173/runs`

## 生产构建

```bash
pnpm --filter web exec vue-tsc --noEmit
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
- [MCP 调试与启动手册](./mcp-debugging.md)
