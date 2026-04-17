# 快速开始

本文档负责说明本地开发、基础启动顺序和常用入口。

## 环境要求

- Node.js `24`
- `pnpm`
- Linux / macOS / Windows + Docker Desktop

## 安装依赖

```bash
pnpm install
```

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

- `http://127.0.0.1:1455`：控制台
- `http://127.0.0.1:1455/health`：健康检查
- `http://127.0.0.1:5173`：前端开发服务器

## 生产构建

```bash
pnpm web:build
pnpm build
pnpm start
```

## 相关文档

- [Docker 运行](./docker.md)
- [运行配置](./configuration.md)
- [测试与校验](./testing.md)
- [MCP 调试与启动手册](./mcp-debugging.md)
