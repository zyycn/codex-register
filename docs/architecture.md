# 可插拔注册平台架构

## 目标

系统按领域边界组织，而不是按 Nest/Vue 技术类型平铺。注册核心通过 registry 和 provider ports 扩展；Provider 是可独立装配的垂直切片；后台管理 controller 只编排服务，不承载浏览器、SQL 或外部 HTTP client 实现。

```text
apps/api/src/
├── app/                 # 启动、HTTP 组装、Nest 根模块
├── administration/      # 管理端 controller、DTO、facade
├── registration/        # 注册领域、用例、运行管线、provider ports
├── providers/           # Grok、OpenAI 及共享资源 provider
├── integrations/        # Sub2API 等外部交付系统
└── platform/            # SQLite、配置、日志、时间与进程设施
```

依赖方向固定为：

```text
app -> administration -> registration/integration application services
app -> providers/integrations/platform -> registration ports
```

- `registration` 运行管线不允许反向依赖具体 provider 实现。
- `administration` controller 只负责 HTTP DTO、校验与用例编排；数据库查询、浏览器流程和外部请求分别封装在服务中。
- provider 可以依赖 registration 暴露的 driver、账号池和凭据库端口，registration 不包含 provider 名称分支。
- concrete adapter 由 Nest module 组合和注入，不在 controller 内自行构造。

## Provider 插件

Provider 通过 `RegistrationProviderPlugin` 注册 manifest、flow driver、可选账号池和凭据库。运行核心通过 `ProviderRegistryService` 动态解析，不包含 provider 名称分支。

Grok 与 OpenAI 都通过各自的 `credentialVault` 保存凭据；通用 `JobsService` 只调用 provider 端口，不直接写 provider 凭据表。

插件使用 Nest `DiscoveryService.createDecorator()` 创建的 `@RegistrationProvider()` 元数据自注册。每个 provider module 只需提供带该装饰器的插件类；组合层的 `ProvidersModule` 导入 `DiscoveryModule` 及各 provider module，`ProviderRegistryService` 在 `onModuleInit` 中通过 `DiscoveryService` 收集并校验 manifest。新增 provider 时增加自己的 module 和插件实现即可，不需要在 registry 或运行管线中追加 provider 名称分支。

当前插件：

- `grok`
  - `oauth-only`
  - `full`
- `openai`
  - `codex-oauth`

新增 DeepSeek 或 GLM 时只增加新的 provider module 和带装饰器的插件实现，并由组合层导入该 module，不修改 registry 或运行管线。

前端采用同样的插件边界：`apps/web/src/app/providers/provider-registry.ts` 通过 `import.meta.glob` 自动发现 `providers/*/plugin.ts`，Provider 自己声明路由、导航和能力。新增 Provider 不需要在通用 layout 或 router 中追加名称分支。

## Grok 垂直切片

```text
providers/grok/
├── domain/              # 账号、凭据、可用性与交付状态
├── application/         # 账号池、就绪检查、交付用例及 ports
├── automation/          # 真实浏览器注册、登录与授权流程
├── infrastructure/
│   ├── oauth/           # xAI PKCE OAuth client
│   ├── persistence/     # Drizzle repository
│   ├── delivery/        # Sub2API mapper/adapter
│   └── readiness/       # 浏览器、邮箱、代理与交付检查
└── presentation/http/   # Provider 自有管理 API
```

Grok 不使用协议注册或协议登录：

```text
OAuth-only:
账号池 -> 指纹浏览器邮箱密码登录 -> Turnstile -> Authorization Code + PKCE consent
       -> 浏览器回调 authorization code -> 后端 code_verifier 兑换 token
       -> Grok 凭据表 -> Sub2API

Full:
邮箱资源 -> 指纹浏览器注册 -> 邮箱验证码 -> Profile/Turnstile -> SSO Cookie
       -> 同一浏览器 Authorization Code + PKCE -> 回调 code 兑换 token
       -> Grok 凭据表 -> Sub2API
```

Grok OAuth 使用 Authorization Code + PKCE，不使用 Device Code 或 token 轮询：服务端生成 `state`、`nonce` 和 `code_verifier`，真实浏览器完成登录、Turnstile 与 consent 后通过 redirect 回调取得 authorization code，后端再以 `grant_type=authorization_code` 和 `code_verifier` 向 xAI token endpoint 兑换 token，并校验回调 state 与 ID token nonce。账号身份验证、挑战和 consent 必须由真实浏览器完成。Grok manifest 的代理策略为 `required`，代理未启用或切换失败时任务不会启动。

## OpenAI 垂直切片

OpenAI 当前只注册 `codex-oauth`。浏览器注册、手机号分支和 Codex OAuth driver 位于 `providers/openai/automation`，凭据持久化由 `OpenAiCredentialVaultService` 实现。ChatGPT Web Session 不属于当前架构，也没有对应 manifest、driver、配置字段或凭据类型。

## 数据库约定

所有表使用 `领域前缀 + 复数实体`，列和索引使用 snake_case。凭据按当前业务要求直接存储，不做字段加密；完整运行轨迹允许读取原始敏感元数据，因此部署边界必须保护数据库、运行目录和管理端 API。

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

Grok 账号将占用状态和凭据状态分离：

- `availability`: `available | claimed | disabled`
- `credentialState`: `login-only | sso-ready | oauth-valid | oauth-expiring | oauth-expired`

## 运行时保留策略

`runtime/artifacts` 与 `runtime/profiles` 各自最多保留 50 个直接子目录。创建当前任务目录后再按修改时间清理最旧目录，并保护当前路径；读取或删除旧目录失败时继续执行，不允许因为保留策略故障中断浏览器任务。

## 测试布局

单元与模块测试必须按相对路径镜像 `src`，文件名追加 `.spec.ts`：

```text
src/providers/grok/infrastructure/oauth/xai-pkce-oauth.client.ts
test/providers/grok/infrastructure/oauth/xai-pkce-oauth.client.spec.ts

src/registration/providers/provider-registry.service.ts
test/registration/providers/provider-registry.service.spec.ts
```

跨模块 HTTP/浏览器验证统一位于 `test/e2e`；`test/architecture` 保存架构边界测试。`test` 根目录不放平铺 spec，架构测试会阻止旧顶层目录、非法跨层 import、测试重新平铺以及 E2E 测试脱离 `test/e2e`。
