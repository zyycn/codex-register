# CDP 调试与启动手册

本文档是浏览器调试链路的单一说明。项目调试全面使用 Chrome DevTools Protocol（CDP）。

## 端口约定

- `1455`：API 与构建后的控制台入口。
- `5173`：本地 Vite 前端开发入口。
- `9222`：宿主机真实任务浏览器 CDP 入口。
- `9223`：宿主机 UI 调试浏览器 CDP 入口。
- `19222`：Docker 容器内真实任务浏览器 CDP 目标端口。
- `19223`：Docker 容器内 UI 调试浏览器 CDP 目标端口。
- `6080`：noVNC 浏览器接管入口。

本地直接运行时，真实任务浏览器通常直接监听 `9222`。Docker 模式下，API 进程内的真实任务浏览器监听 `19222`，宿主机通过 `start-codex-cdp-debug run` 代理到 `9222`。

## 调试链路是否正确

### 本地开发链路

1. `pnpm dev` 启动 API。
2. API 读取 `DEBUG_PORT`，默认 `9222`。
3. 真实任务启动后，CloakBrowser 带 `--remote-debugging-port=9222`。
4. `pnpm cdp status --port=9222` 应能看到 `/json/version` 和页面列表。

### Docker 运行链路

1. `docker/start.sh` 启动 X 环境。
2. `docker/start.sh` 设置 `DEBUG_PORT=$RUN_DEBUG_TARGET_PORT`，默认 `19222`。
3. 真实任务浏览器监听容器内 `127.0.0.1:19222`。
4. `start-codex-cdp-debug run` 启动 TCP 代理：宿主机 `9222 -> 容器内 19222`。
5. 宿主机执行 `pnpm cdp status --port=9222` 应能看到真实任务浏览器。

### UI 调试链路

1. 本地可直接用 `pnpm cdp launch --port=9223 --url=http://127.0.0.1:5173` 启动 UI 调试浏览器。
2. Docker 模式用 `docker exec -d codex-register start-codex-cdp-debug ui`。
3. 容器内 UI 调试浏览器监听 `19223`，宿主机通过 `9223` 访问。

### noVNC 接管链路

1. 前端点击“接管”会调用 `POST /api/dashboard/takeover/start`。
2. 后端查找 `CDP_DEBUG_SCRIPT`、`/usr/local/bin/start-codex-cdp-debug` 或 `docker/cdp-debug.sh`。
3. 后端执行 `start-codex-cdp-debug takeover`。
4. 脚本启动 `x11vnc + websockify + noVNC`。
5. 前端打开 `http://<host>:6080/codex-takeover.html?path=websockify`。

## 本地启动

启动 API：

```bash
pnpm dev
```

普通本地开发仍建议走 `pnpm dev`，任务浏览器会开在 Xvfb 虚拟屏幕里，不会弹到真实桌面。

如果需要直接使用当前 DISPLAY：

```bash
pnpm dev:visible
```

普通任务仍会被移到屏幕外；`payload.debug=true` 的任务才会放到屏幕内用于接管。

如果 API 仍跑在 Xvfb，但你想让 debug 任务切到另一个真实 display，可设置：

```bash
DEBUG_BROWSER_DISPLAY=:0 pnpm dev
```

启动 Web：

```bash
pnpm web:dev
```

健康检查：

```bash
curl -s http://127.0.0.1:1455/health
```

## Docker 调试附件

容器默认只启动 API 和浏览器运行所需的 X 环境，不常驻 CDP 代理和 noVNC。需要时按需启动：

```bash
docker exec codex-register start-codex-cdp-debug status
docker exec -d codex-register start-codex-cdp-debug run
docker exec -d codex-register start-codex-cdp-debug ui
docker exec -d codex-register start-codex-cdp-debug takeover
```

停止：

```bash
docker exec codex-register start-codex-cdp-debug stop all
```

命令语义：

- `run`：代理宿主机 `9222` 到容器内 `19222`；真实任务浏览器仍由 API runtime 按需启动。
- `ui`：代理宿主机 `9223` 到容器内 `19223`；如果 UI 调试浏览器不存在，会启动一份。
- `takeover`：启动 noVNC 接管链路。
- `status`：输出 `run`、`ui`、`takeover` 的状态。
- `stop all`：停止脚本托管的调试附件。

`external` 表示端口已被其他进程占用，不代表当前脚本已经接管。

## `pnpm cdp` 工具

仓库内置 `scripts/cdp-browser.mjs`，用于直接连 CDP 端口观测和操作页面。

查看帮助：

```bash
pnpm cdp help
```

等待端口可用：

```bash
pnpm cdp wait --port=9222 --timeout=30000
```

查看浏览器和页面：

```bash
pnpm cdp status --port=9222
pnpm cdp list --port=9222
```

抓页面摘要：

```bash
pnpm cdp snapshot --port=9222
pnpm cdp snapshot --port=9222 --url-match=chatgpt.com
```

截图：

```bash
pnpm cdp screenshot --port=9222 --output=runtime/artifacts/current.png --full-page
```

启动一份 UI 调试浏览器：

```bash
pnpm cdp launch --port=9223 --url=http://127.0.0.1:5173 --viewport=1440x900
```

打开页面：

```bash
pnpm cdp goto --port=9223 --url=http://127.0.0.1:5173/settings
```

操作页面：

```bash
pnpm cdp click --port=9223 --selector='button'
pnpm cdp fill --port=9223 --selector='input[type=password]' --text='secret'
pnpm cdp type --port=9223 --selector='input' --text='hello'
pnpm cdp press --port=9223 --key=Enter
pnpm cdp wait-for --port=9223 --selector='main'
```

读取 DOM 或布局指标：

```bash
pnpm cdp html --port=9223 --selector='body'
pnpm cdp metrics --port=9223
pnpm cdp eval --port=9223 --expr='() => location.href'
```

选择页面：

- `--page=0`：按 `/json/list` 的页面索引选择。
- `--url-match=...`：按 URL 片段选择。
- `--title-match=...`：按标题片段选择。

## 调试真实注册链路

启动一轮任务：

```bash
curl -s -X POST http://127.0.0.1:1455/api/runtime/start \
  -H 'Content-Type: application/json' \
  -d '{"count":1,"intervalMs":0}'
```

Docker 模式先打开 `9222` 代理：

```bash
docker exec -d codex-register start-codex-cdp-debug run
```

等待真实任务浏览器：

```bash
pnpm cdp wait --port=9222 --timeout=30000
pnpm cdp snapshot --port=9222
```

停止当前运行：

```bash
curl -s -X POST http://127.0.0.1:1455/api/runtime/stop
```

如果希望运行结束后保留浏览器现场，设置：

```env
DEBUG_KEEP_BROWSER_OPEN=true
```

然后重启 API。默认情况下任务结束、失败或停止后，旧 `9222` 页面都不应继续复用。

## 现场判断

核心 API：

- `GET /api/dashboard/snapshot`：worker、active jobs、runs、stats、logs。
- `GET /api/jobs?status=starting,running`：当前活跃任务。
- `GET /api/runs?limit=5`：最近运行，含 `browserJson.debugPort`。

运行产物：

- `runtime/artifacts/<runId>/run.json`
- `runtime/artifacts/<runId>/live.png`
- `runtime/artifacts/<runId>/*.png`

常见判断：

1. `9222` 不通
- 本地：确认任务已经启动，并查看 `GET /api/jobs?status=starting,running`。
- Docker：先执行 `docker exec -d codex-register start-codex-cdp-debug run`。
- 查看 `GET /api/runs?limit=5` 的 `browserJson.debugPort`。

2. `9223` 不通
- 本地：用 `pnpm cdp launch --port=9223 --url=http://127.0.0.1:5173`。
- Docker：用 `docker exec -d codex-register start-codex-cdp-debug ui`。
- 检查端口占用和 `start-codex-cdp-debug status`。

3. noVNC 接管不可用
- 检查 `POST /api/dashboard/takeover/start` 返回。
- 检查 `docker exec codex-register start-codex-cdp-debug status`。
- 确认 `6080` 没被占用。

4. 页面状态不确定
- 先 `pnpm cdp list --port=9222`。
- 再 `pnpm cdp snapshot --port=9222 --page=0`。
- 必要时 `pnpm cdp screenshot --port=9222 --full-page`。
- 最后读 `run.json` 和 live screenshot。

5. selector 漂移
- 先用 `pnpm cdp html` 或 `pnpm cdp snapshot` 看真实 DOM。
- 再改 `apps/api/src/automation/signup-flow.ts` 或 `apps/api/src/automation/oauth-flow.ts`。

## 代码位置

- CDP 工具：`scripts/cdp-browser.mjs`
- 浏览器启动与 CDP 端口：`apps/api/src/automation/browser.utils.ts`
- runtime 启停入口：`apps/api/src/jobs/jobs.controller.ts`
- worker 轮询：`apps/api/src/jobs/job-worker.service.ts`
- dashboard 快照、SSE、takeover 启动：`apps/api/src/dashboard/dashboard.controller.ts`
- Docker CDP 代理与 noVNC：`docker/cdp-debug.sh`、`docker/display-stack.sh`
- 注册 / OAuth 流程：`apps/api/src/automation/signup-flow.ts`、`apps/api/src/automation/oauth-flow.ts`

## 原则

- `9222` 只代表当前真实任务浏览器，不跨任务复用。
- `9223` 只用于控制台 UI 调试。
- Docker 容器内目标端口是 `19222` / `19223`，宿主机入口是 `9222` / `9223`。
- 需要人工接管时用 noVNC `6080`，需要程序化观测和操作时用 `pnpm cdp`。
