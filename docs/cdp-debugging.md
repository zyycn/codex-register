# 真实链路与 CDP 调试

浏览器自动化问题必须同时对齐运行事件、页面现场和外部资源状态。不要只根据控制台提示增加重试。

## 开始前

确认 API、运行方式和活动任务：

```bash
curl -fsS http://127.0.0.1:1455/health
docker compose ps 2>/dev/null || true
ps -ef | rg 'dist/app/main|nest start|run-api'
curl -s 'http://127.0.0.1:1455/api/jobs?status=starting,running'
```

设置了 `ADMIN_TOKEN` 时，所有 `/api/*` 请求都要增加：

```bash
-H "Authorization: Bearer $ADMIN_TOKEN"
```

不要把令牌、邮箱密码、验证码和 credential payload 写进调试文档或提交记录。

## 启动真实任务

OpenAI：

```bash
curl -sS -X POST http://127.0.0.1:1455/api/jobs \
  -H 'Content-Type: application/json' \
  --data '{"providerId":"openai","providerFlow":"codex-oauth"}'
```

Grok 注册并授权：

```bash
curl -sS -X POST http://127.0.0.1:1455/api/jobs \
  -H 'Content-Type: application/json' \
  --data '{"providerId":"grok","providerFlow":"full"}'
```

Grok 仅授权：

```bash
curl -sS -X POST http://127.0.0.1:1455/api/jobs \
  -H 'Content-Type: application/json' \
  --data '{"providerId":"grok","providerFlow":"oauth-only"}'
```

先查询对应 Provider 设置，确认邮件、短信、Agent Identity、交付和代理配置与本轮目标一致：

```bash
curl -sS http://127.0.0.1:1455/api/providers/openai/settings/integrations
curl -sS http://127.0.0.1:1455/api/providers/grok/settings/integrations
```

停止活动任务：

```bash
curl -sS -X POST http://127.0.0.1:1455/api/jobs/stop
```

## 查询运行证据

根据 job 查询 `runId`：

```bash
curl -sS http://127.0.0.1:1455/api/jobs/<jobId>
```

查询运行详情和日志：

```bash
curl -sS http://127.0.0.1:1455/api/runs/<runId>
curl -sS http://127.0.0.1:1455/api/runs/<runId>/logs
curl -sS http://127.0.0.1:1455/api/runs/<runId>/events
```

本地运行产物：

```text
runtime/artifacts/<runId>/
├── run.json
├── live.png
├── 01-opened.png
├── 99-error.png
└── 其他步骤截图
```

`run.json` 是当前任务的落盘快照，数据库 `registration_run_events` 是工作台查询来源。先按 `runId` 对齐，不要混用不同任务的截图和日志。

## 调试步骤重试

步骤日志会记录内部名称，例如：

- `open-signup-modal`
- `fill-email`
- `submit-email`
- `fill-verification-code`
- `submit-verification-code`

排查“步骤执行失败，准备重试”时至少核对：

1. 开始到失败是否正好等满 `NAVIGATION_TIMEOUT_MS`。
2. 失败截图中目标控件是否真实可见。
3. selector 是否仍存在，还是只有按钮文本/ARIA 信息。
4. 点击后 URL、表单状态或 modal 是否已经变化。
5. 重试是否刷新页面并破坏了已经完成的状态。

修复 DOM 漂移时优先增加明确、受限的可见元素识别；不要用整个页面任意文本点击，也不要单纯放大超时。

## CDP

本地任务浏览器默认使用 `9222`：

```bash
pnpm cdp wait --port=9222 --timeout=30000
pnpm cdp snapshot --port=9222
```

列出页面和执行检查：

```bash
pnpm cdp list --port=9222
pnpm cdp eval --port=9222 --expr '({url: location.href, title: document.title, text: document.body.innerText.slice(0, 1000)})'
```

需要失败后保留浏览器时，在 `apps/api/.env` 设置并重启 API：

```env
DEBUG_KEEP_BROWSER_OPEN=true
```

调试结束恢复为 `false`，避免 profile 和浏览器进程长期占用。

## Docker 调试

容器默认只运行 API、Xvfb 和窗口管理器。按需暴露调试附件：

```bash
docker exec -d codex-register start-codex-cdp-debug run
docker exec -d codex-register start-codex-cdp-debug ui
docker exec -d codex-register start-codex-cdp-debug takeover
docker exec codex-register start-codex-cdp-debug status
```

- 宿主机 `9222` -> 容器任务浏览器 `19222`。
- 宿主机 `9223` -> 容器 UI 调试浏览器 `19223`。
- noVNC：`http://127.0.0.1:6080/codex-takeover.html?path=websockify`。

容器内强制 `DEBUG_BROWSER_VISIBLE=true` 并指向内部 Xvfb，这不表示窗口会出现在宿主机桌面。

## CatchMail 对照

列邮件：

```bash
curl 'https://api.catchmail.io/api/v1/mailbox?address=<mailbox>'
```

取单封邮件：

```bash
curl 'https://api.catchmail.io/api/v1/message/<id>?mailbox=<mailbox>'
```

对照 `开始等待 CatchMail 验证码`、`CatchMail 收件箱已拉取` 和 `已收到 CatchMail 验证码`。邮件列表存在但详情短暂不可读时，provider 会有限次数重试；不要把旧邮件当作当前任务验证码。

## SMS 对照

短信问题先按 `activationId` 对齐本地 `resource_sms_bindings` 与平台订单。关键判断：

- 平台 active 订单是否仍存在。
- 当前订单是否已经有 code。
- 本地绑定状态是否为 pending、completed、cancelled 或 cooldown。
- 同一号码是否达到 `SMS_MAX_SUCCESSFUL_TOKEN_BINDINGS`。

`/sms/check` 的历史验证码不能证明订单仍 active；平台 active 接口和本地当前 `activationId` 才是同一轮证据。手工购买新号码会消耗余额，未获确认不要调用 getNumber 类接口。

## 常见问题

### `9222` 无法连接

确认任务处于 `starting` / `running`，并检查 `DEBUG_PORT`。Docker 还需要先启动 `start-codex-cdp-debug run`。

### 页面卡住但日志仍在跑

查看 `live.png` 和 CDP 页面文本，再检查当前动作是否在等待网络响应、验证码或稳定跳转。不要仅根据画面静止判定死锁。

### OpenAI 返回 `registration_disallowed`

这是 OpenAI `createStatus=400` 的上游注册拒绝。应记录页面正文和响应 code，并将它与前面已经通过的入口、邮箱和验证码阶段分开，不要重试伪装成入口故障。

### 邮箱验证码一直未到

对齐任务邮箱、邮件 provider、请求时间和收件箱最新邮件。确认是平台没发送、provider 没读到，还是本地过滤了旧邮件。

### Docker 任务浏览器不在 noVNC 中

确认镜像已包含当前 `docker/start.sh`，容器环境中的 `DEBUG_BROWSER_DISPLAY` 指向 Xvfb display，并重建/重建容器。只在宿主机完成 TypeScript 构建不会更新运行中的容器。

## 验收闭环

1. 保存失败 run ID、日志和截图。
2. 从真实现场确认根因。
3. 先补定向测试并修复。
4. 使用新代码创建全新任务。
5. 确认目标步骤真实通过且不再触发原重试。
6. 继续观察到本轮结束，并单独记录后续外部阻断。
