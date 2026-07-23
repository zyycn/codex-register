# 测试与校验

测试分为静态检查、单元/模块测试、HTTP e2e、Docker 部署验证和真实浏览器链路。前四类不能替代真实站点验证。

## 常用命令

```bash
pnpm typecheck
pnpm web:typecheck
pnpm build
pnpm web:build
pnpm test
pnpm test:e2e
```

完整仓库校验：

```bash
pnpm verify
```

`verify` 包含前后端类型检查、构建、API 测试、e2e 和 Docker 调试脚本测试。

## 定向测试

后端测试位于 `apps/api/test`，按 `src` 相对路径组织。例如：

```bash
pnpm --filter api test -- test/providers/openai/automation/shared/signup-flow.spec.ts --runInBand
pnpm --filter api test -- test/registration/automation/mail/catchmail.provider.spec.ts --runInBand
pnpm --filter api test -- test/integrations/sub2api/sub2api.service.spec.ts --runInBand
```

路由、鉴权、数据库 schema 或持久化行为变化时必须运行 `pnpm test:e2e`。

## 架构质量

```bash
pnpm quality
```

该命令检查前后端循环依赖，并将源代码重复率限制在 1.5% 以内。Provider 入口由 Nest Discovery 和 Vite glob 动态发现，不能仅根据静态 orphan 结果删除。

## Docker 验证

脚本测试：

```bash
pnpm docker:test
```

生产镜像：

```bash
docker compose config
pnpm docker:build
```

容器启动后检查：

```bash
docker run --rm --entrypoint node codex-register:local -e "require('better-sqlite3')"
curl -fsS http://127.0.0.1:1455/health
```

Dockerfile、lockfile、Node/pnpm 版本、浏览器依赖或启动脚本变化时，必须实际构建镜像，不能只运行 TypeScript 测试。

## 文档检查

删除或重命名文档后检查引用：

```bash
rg -n 'docs/[^ )]+\.md|\./[^ )]+\.md' README.md docs
```

同时运行 `git diff --check`，避免尾随空格和冲突标记。

## 真实链路验收

真实浏览器问题需要用新代码创建新任务，并记录：

- job ID 与 run ID。
- 目标步骤的开始、成功或失败时间。
- 当前 URL、错误码和关键截图。
- 邮件/SMS 平台状态与本地运行事件是否一致。

例如“打开注册入口”问题，只有真实页面从 `open-signup-modal` 进入邮箱或后续状态且不再触发 30 秒重试，才能判定修复。若后续步骤被上游明确拒绝，应将已通过阶段和新的上游阻断分别记录。

Cloudflare、DOM 漂移、OAuth 分支、邮箱投递和 SMS 库存都依赖外部状态。具体方法见 [真实链路与 CDP 调试](./cdp-debugging.md)。
