# 测试与校验

本文档负责说明常用测试命令和验证边界。

## 常用命令

单元测试：

```bash
pnpm test
```

e2e：

```bash
pnpm test:e2e
```

类型检查：

```bash
pnpm typecheck
```

前端构建：

```bash
pnpm web:build
```

后端构建：

```bash
pnpm build
```

## 说明

- 本地测试不能替代真实站点联调
- Cloudflare、人机验证、DOM 漂移、OAuth 分支变化，仍然需要现场验证
- 浏览器联调、MCP 端口和真实注册链路调试，统一看 [MCP 调试与启动手册](./mcp-debugging.md)
