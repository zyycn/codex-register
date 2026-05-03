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

前端类型检查：

```bash
pnpm --filter web exec vue-tsc --noEmit
```

前端构建：

```bash
pnpm web:build
```

后端构建：

```bash
pnpm build
```

本地冒烟检查：

```bash
curl -s http://127.0.0.1:1455/health
curl -s http://127.0.0.1:1455/api/meta
```

## 说明

- 文档、配置或启动方式有调整时，至少建议补跑后端类型检查、前端类型检查和一次构建
- 本地自动化测试不能替代真实站点联调
- Cloudflare、人机验证、DOM 漂移、OAuth 分支变化，仍然需要现场验证
- 浏览器联调、CDP 端口、真实注册链路和 SMS 对照调试，统一看 [调试手册](./cdp-debugging.md)
