# MCP 调试与启动手册

这是一份单一权威文档，负责说明本项目里 API、UI、`9222`、`9223` 和 Codex Chrome DevTools MCP 的启动与联调方式。

如果它和其他文档冲突，涉及浏览器、端口、MCP、真实 DOM、现场排障的部分以这里为准。

## 约定

- API 默认端口：`1455`
- 本地前端开发端口：`5173`
- 宿主机注册链路 MCP：`9222`
- 宿主机 UI 调试 MCP：`9223`
- 容器内运行浏览器 debug target：`19222`
- 容器内 UI 调试浏览器 debug target：`19223`
- `9222` 不是长期复用的浏览器，它只属于当前这次真实任务
- Docker 容器默认不会自动拉起 `9222`、`9223` 和 noVNC 调试附件；需要时再显式启动
- 每次要调试注册链路，都先新起一条运行任务，再直接连 `9222`
- 当前真实运行默认就是 headful；如果你想在任务结束后继续保留浏览器现场，把 `DEBUG_KEEP_BROWSER_OPEN=true` 写进 `apps/api/.env`
- 如果你想“有头但不占桌面”，把 API/worker 放进 `xvfb-run` 里启动，浏览器仍然是 headful，只是画到虚拟显示上
- `9222` 默认只有在真实任务运行时才会出现可用页面，空白页或失联都表示当前这轮不可再用
- 默认情况下，旧任务结束、停止、失败后，原来的 `9222` 视为作废；不要拿它接着调试下一轮
- 系统 Chrome 只允许用于 UI 调试，不允许用于注册自动化

## Codex 侧配置

Codex CLI 读取本机 `~/.codex/config.toml`。当前和本项目相关的 MCP 配置约定是：

- `chrome-devtools` -> `http://127.0.0.1:9223`
- `chrome-devtools-run` -> `http://127.0.0.1:9222`

这意味着：

- 看 UI 时，用 `chrome-devtools`
- 看真实注册链路时，用 `chrome-devtools-run`
- `9222` / `9223` 是宿主机附着入口，不是容器内浏览器自己监听的原始端口
- 如果你改了端口，先改 `~/.codex/config.toml`，再改本手册

## 启动模式

### 模式一：本地开发

1. 启动 API

```bash
pnpm dev
```

如果需要直接看到窗口：

```bash
pnpm dev:visible
```

2. 启动 Web

```bash
pnpm web:dev
```

3. 确认 API 活着

```bash
curl -s http://127.0.0.1:1455/health
```

4. 此时 UI 调试页面入口是：

- `http://127.0.0.1:5173`

### 模式二：Docker 运行

如果你是通过容器跑整套服务：

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build
```

确认服务健康：

```bash
curl -s http://127.0.0.1:1455/health
```

此时 UI 页面入口是：

- `http://127.0.0.1:1455`

容器默认只启动 API 和浏览器运行所需的 X 环境，不会自动启动 MCP 代理或 UI 调试浏览器。需要调试时，再执行：

```bash
docker exec codex-register start-codex-mcp-debug status
docker exec -d codex-register start-codex-mcp-debug run
docker exec -d codex-register start-codex-mcp-debug ui
docker exec -d codex-register start-codex-mcp-debug takeover
```

停止调试附件：

```bash
docker exec codex-register start-codex-mcp-debug stop all
```

命令语义：

- `start-codex-mcp-debug run`：只打开宿主机 `9222 -> 容器内 19222` 代理，真实任务浏览器仍由 runtime 自己启动
- `start-codex-mcp-debug ui`：打开宿主机 `9223 -> 容器内 19223` 代理；如果容器里还没有 UI 调试浏览器，会顺手启动一份
- `start-codex-mcp-debug takeover`：按需启动 `x11vnc + websockify + noVNC`
- `start-codex-mcp-debug status`：显示 `running` / `stopped` / `external`
- `start-codex-mcp-debug stop all`：停止所有由这个脚本启动的调试附件

其中 `external` 表示端口已经被其他非托管进程占用，不表示当前脚本成功接管了这条调试链路。

## 启动 UI 调试浏览器并暴露 `9223`

推荐 CloakBrowser：

本地前端开发模式：

```bash
xvfb-run -a node --input-type=module -e "const cloak=await import('cloakbrowser'); const ctx=await cloak.launchPersistentContext({ userDataDir: '/tmp/codex-mcp-ui', headless: false, viewport: null, args: ['--no-first-run','--no-default-browser-check','--remote-debugging-address=127.0.0.1','--remote-debugging-port=9223'] }); const page=ctx.pages()[0] || await ctx.newPage(); await page.goto('http://127.0.0.1:5173', { waitUntil: 'domcontentloaded' }); setInterval(()=>{}, 1<<30);"
```

如果要调 Docker 里的控制台：

```bash
docker exec -d codex-register start-codex-mcp-debug ui
```

如果你需要 noVNC 接管当前容器里的真实浏览器窗口：

```bash
docker exec -d codex-register start-codex-mcp-debug takeover
```

确认 `9223` 可连：

```bash
curl -s http://127.0.0.1:9223/json/version
```

## 触发真实注册链路，让 worker 自己起 `9222`

当前后端接口已经没有 `/api/settings/worker`。调试注册链路的最短方式是直接启动一轮 runtime：

```bash
curl -s -X POST http://127.0.0.1:1455/api/runtime/start \
  -H 'Content-Type: application/json' \
  -d '{"count":1,"concurrency":1,"intervalMs":0}'
```

如果你是在 Docker 容器里调试，先显式启动 `9222` 代理：

```bash
docker exec -d codex-register start-codex-mcp-debug run
```

这里的关系要分清：

- 容器内真实浏览器监听 `19222`
- 宿主机 MCP 连接 `9222`
- `start-codex-mcp-debug run` 只负责把两者桥起来

等待 `9222`：

```bash
for i in {1..20}; do
  curl -s http://127.0.0.1:9222/json/version && break
  sleep 0.5
done
```

如果需要停止当前运行：

```bash
curl -s -X POST http://127.0.0.1:1455/api/runtime/stop
```

如果你希望运行结束后还能继续附着同一个浏览器现场，先把 `apps/api/.env` 里的以下配置打开，再重启 API：

```env
DEBUG_KEEP_BROWSER_OPEN=true
```

## 怎么连 MCP

- 连接 UI：`http://127.0.0.1:9223`
- 连接注册链路：`http://127.0.0.1:9222`
- 连接注册链路前，先确认当前这轮任务真的已经启动
- 如果 `9222` 还没出现，或者已经是旧 run 的页面，先重新起一条运行任务
- 默认情况下 `9222` 一旦结束就不要复用，下一轮直接等新任务拉起新的 `9222`

最先执行这三个命令：

- `list_pages`
- `select_page`
- `take_snapshot`

如果 `9222` 里只看到 `about:blank`，通常表示没有活跃任务，或者任务已经结束；这时要新起任务，不要继续沿用旧连接。

## 现场判断

- `GET /api/dashboard/snapshot` 可以一次性看 worker、active jobs、runs、stats、logs
- `GET /api/jobs?status=starting,running` 应该能看到活跃任务
- `GET /api/runs?limit=5` 里应能看到 `browserJson.debugPort`
- 本地直跑时这个值通常就是 `9222`
- Docker 模式下这个值会是容器内端口 `19222`，宿主机 MCP 仍然连 `9222`
- 运行截图和 `run.json` 在 `runtime/artifacts/<runId>/`

常见问题只看这几个点：

1. `9222` 没起来
- 看是不是已经触发了 `POST /api/runtime/start`
- 看 `GET /api/dashboard/snapshot` 里的 `jobs` 和 `runs`
- 看 API 是否还活着

2. `9223` 没起来
- 看 UI 页面地址是不是用对了：本地开发 `5173`，Docker 模式 `1455`
- Docker 模式先执行 `docker exec -d codex-register start-codex-mcp-debug ui`
- 看 UI 浏览器进程是否存在
- 看端口是否被别的进程占用

3. 页面看起来不对
- 先 `list_pages`
- 再 `select_page`
- 再 `take_snapshot`
- 最后读 `run.json` 和截图

4. selector 漂移
- 先看真实 DOM，再改 selector
- 对应代码在 `apps/api/src/automation/signup-flow.ts`、`apps/api/src/automation/oauth-flow.ts`、`apps/api/src/automation/browser.utils.ts`

## 代码位置

- 浏览器启动与 CDP 端口：`apps/api/src/automation/browser.utils.ts`
- worker 轮询：`apps/api/src/jobs/job-worker.service.ts`
- runtime 启停入口：`apps/api/src/jobs/jobs.controller.ts`
- dashboard 聚合快照与 SSE：`apps/api/src/dashboard/dashboard.controller.ts`
- 注册 / OAuth 流程：`apps/api/src/automation/signup-flow.ts`、`apps/api/src/automation/oauth-flow.ts`

## 结论

`9222` 是注册链路，`9223` 是 UI 调试。容器默认不常驻这些调试附件，只在你显式执行 `start-codex-mcp-debug` 时启动，这样主启动成本最低，MCP 仍然能附着到真实浏览器实例。 
