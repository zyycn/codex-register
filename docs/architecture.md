# 可插拔注册平台架构

系统按领域边界组织，而不是按 Nest/Vue 技术类型平铺。注册核心只依赖 Provider ports，具体浏览器流程、账号池、凭据库和交付适配器由 Provider module 组合。

## 目录边界

```text
apps/api/src/
├── app/             # Nest 启动、HTTP 组装与根模块
├── administration/  # 管理 API、DTO 和管理用例
├── registration/    # 任务、运行管线、资源和 Provider ports
├── providers/       # Grok / OpenAI 垂直切片
├── integrations/    # Sub2API、节点代理等外部系统
└── platform/        # SQLite、配置、日志、时间与运行时设施

apps/web/src/
├── app/providers/   # 前端 Provider registry
├── providers/       # Provider 页面、API 和状态
├── components/      # 通用页面、表单、反馈和过程组件
├── views/           # 通用总览、登录和兼容页面
├── router/          # 路由组装
└── stores/          # Pinia 状态
```

依赖方向固定为：

```text
app -> administration -> registration / integrations
app -> providers / integrations / platform -> registration ports
```

- controller 只负责 HTTP DTO、校验和用例编排。
- `registration` 不包含 Grok 或 OpenAI 的实现分支。
- Provider module 负责注入 driver、credential vault、账号池和 readiness adapter。
- SQL、浏览器和外部 HTTP 请求不直接出现在 controller 中。

## Provider 注册

后端使用 `@RegistrationProvider()` 和 Nest `DiscoveryService` 自动收集插件；前端使用 `apps/web/src/app/providers/provider-registry.ts` 的 `import.meta.glob` 自动发现插件。

Provider manifest 需要声明：

- `id`、默认 flow 和 flow 列表。
- credential kind 与导出格式。
- 是否提供账号池、凭据库和浏览器自动化。
- 代理策略和其他能力。

增加 Provider 时，应增加自己的 module、plugin、driver、页面和测试，不在通用任务管线中追加 Provider 名称判断。

当前 Provider：

| Provider | Flow | 凭据 |
| --- | --- | --- |
| Grok | `full`、`oauth-only` | xAI PKCE OAuth |
| OpenAI | `codex-oauth` | Codex OAuth 或 Agent Identity |

## 运行管线

```text
创建 job
  -> 解析 provider / flow
  -> 创建 run 与资源身份
  -> 获取邮箱、短信和节点代理资源
  -> 启动真实浏览器 session
  -> 执行 Provider source-flow
  -> 保存 credential snapshot
  -> 独立执行 Sub2API / CPR delivery
  -> 写入 run、delivery 和运行事件
```

每个阶段通过 `registration/automation/run` 的 stage contract 传递结构化结果。失败时保留 `runtime/artifacts/<runId>` 和数据库运行事件，便于从实际现场继续排查。

## Grok 垂直切片

```text
providers/grok/
├── domain/              # 账号、凭据、可用性和交付状态
├── application/         # 账号池、readiness、交付用例和 ports
├── automation/          # 真实浏览器注册、登录和授权
├── infrastructure/     # OAuth、Drizzle、Sub2API、readiness adapter
└── presentation/       # Provider 管理 API
```

- `full` 从邮箱资源注册账号，再在同一浏览器完成 xAI PKCE OAuth。
- `oauth-only` 从 Grok 账号池领取账号，登录后完成授权。
- Grok 的 manifest 代理策略为 `optional`；配置节点代理时会执行节点健康检查和切换，但没有代理时不会被通用 registry 拒绝。

## OpenAI 垂直切片

OpenAI 只注册 `codex-oauth` flow。邮箱优先和手机号优先是同一 flow 的注册场景，场景由运行时设置选择。

凭据模式由 `agentIdentityEnabled` 控制：

- 关闭：保存 Codex OAuth refresh token 等 OAuth snapshot。
- 开启：注册结束后获取 ChatGPT session，并保存 Agent Identity snapshot。

两种 snapshot 都进入 OpenAI credential vault；Sub2API 与 CPR adapter 根据 credential kind 选择 OAuth 或 Agent Identity 文档。Grok credential vault 中的 xAI OAuth snapshot 也可通过独立的 Provider scoped CPR 配置交付。

CPR 使用统一的 `/api/admin/accounts/import` 管理接口。交付前先读取账号目录中的 `configRevision`，请求显式携带 `provider=xai|openai`；OpenAI 文档再按 OAuth 与 Agent Identity 分型。revision 冲突时重新读取后重试，避免并发任务覆盖其他管理端变更。

## 运行时配置与隔离

启动环境变量由 `apps/api/.env` 提供默认值。邮件、短信、交付、节点代理、Provider flow、Agent Identity 和调度配置写入 SQLite `system_settings`，并以 Provider scope 隔离。

任务创建时的 `providerId` / `providerFlow` 优先于默认配置。旧的 `/settings`、`/resources` 路由只作为 OpenAI 工作区兼容跳转，不代表配置是全局共享的。

## 数据库约定

表名使用领域前缀和复数实体，列和索引使用 snake_case。主要表：

```text
system_settings
registration_batches
registration_jobs
registration_runs
registration_run_events
resource_mailboxes
resource_oauth_mailboxes
resource_sms_bindings
openai_accounts
openai_oauth_credentials
openai_agent_identities
openai_credential_deliveries
grok_accounts
grok_login_credentials
grok_sso_credentials
grok_oauth_credentials
grok_account_imports
grok_account_runs
grok_credential_deliveries
integration_sub2api_disabled_accounts
```

凭据字段按业务要求直接存储，不做字段加密；数据库和 `runtime/` 必须只允许受信任的管理端访问。

## 资源保留

`runtime/artifacts` 和 `runtime/profiles` 各自最多保留 50 个直接子目录。创建当前任务目录后再清理最旧目录，并始终保护当前任务。旧目录读写失败不会中断当前浏览器任务。

## 测试边界

单元和模块测试按 `src` 相对路径镜像到 `apps/api/test`。跨模块 HTTP 测试放在 `test/e2e`，架构边界测试放在 `test/architecture`。真实浏览器链路、CDP 接管、邮箱和 SMS 对照验证见 [调试手册](./cdp-debugging.md)。
