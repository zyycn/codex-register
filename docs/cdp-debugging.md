# 调试手册

这份文档给新对话接手调试用。先按顺序判断环境，再启动任务，再用 CDP、运行日志和 SMS 平台状态三边对齐。不要只看其中一边下结论。

## 先看这 5 件事

1. 当前目录必须是仓库根目录。

```bash
pwd
```

2. 确认 API 是否活着。

```bash
curl -s http://127.0.0.1:1455/health
```

3. 判断是本地进程还是 Docker。

```bash
docker ps --format '{{.Names}} {{.Status}}' | grep codex-register || true
ps -ef | grep -E 'dist/main|start:dev|nest' | grep -v grep || true
```

4. 看当前是否有任务在跑。

```bash
curl -s 'http://127.0.0.1:1455/api/jobs?status=starting,running' | node -e "let s='';process.stdin.on('data',d=>s+=d);process.stdin.on('end',()=>console.log(JSON.stringify(JSON.parse(s),null,2)))"
```

5. 看最近运行和最新 `runId`。

```bash
curl -s 'http://127.0.0.1:1455/api/runs?limit=5' | node -e "let s='';process.stdin.on('data',d=>s+=d);process.stdin.on('end',()=>console.log(JSON.stringify(JSON.parse(s),null,2)))"
```

如果要确认当前到底用哪个底层浏览器，看配置和最近启动日志：

```bash
grep -E '^(BROWSER_PROFILE|BROWSER_PATH|CLOAKBROWSER_BINARY_PATH)=' apps/api/.env
node - <<'NODE'
const fs = require('fs');
const path = require('path');
const root = 'runtime/artifacts';
const id = fs.readdirSync(root).sort().reverse().find(name => fs.existsSync(path.join(root, name, 'run.json')));
if (!id) process.exit(0);
const run = JSON.parse(fs.readFileSync(path.join(root, id, 'run.json'), 'utf8'));
const launch = (run.logs || []).findLast?.(item => item.message === '浏览器已启动') || (run.logs || []).reverse().find(item => item.message === '浏览器已启动');
console.log(JSON.stringify({ runId: id, browser: run.browser, launch: launch?.meta }, null, 2));
NODE
```

## 启动方式

本地开发启动 API 和前端：

```bash
pnpm dev
pnpm web:dev
```

构建后用 API 托管前端：

```bash
pnpm web:build
pnpm build
pnpm start
```

Docker 启动：

```bash
pnpm docker:up
```

ARM64 Docker：

```bash
pnpm docker:up:arm
```

健康检查：

```bash
curl -s http://127.0.0.1:1455/health
```

常用入口：

- 本地前端开发：`http://127.0.0.1:5173`
- API 和 Docker 前端：`http://127.0.0.1:1455`
- 健康检查：`http://127.0.0.1:1455/health`

## 启动和停止任务

启动 1 轮：

```bash
curl -s -X POST http://127.0.0.1:1455/api/runtime/start \
  -H 'Content-Type: application/json' \
  --data '{"count":1,"intervalMs":0}'
```

启动 6 轮，每轮结束后间隔 10 秒：

```bash
curl -s -X POST http://127.0.0.1:1455/api/runtime/start \
  -H 'Content-Type: application/json' \
  --data '{"count":6,"intervalMs":10000}'
```

停止当前运行：

```bash
curl -s -X POST http://127.0.0.1:1455/api/runtime/stop
```

如果要失败后保留浏览器现场，在 `apps/api/.env` 设置后重启 API：

```env
DEBUG_KEEP_BROWSER_OPEN=true
```

如果要把任务窗口放到真实屏幕内，同时设置：

```env
DEBUG_BROWSER_VISIBLE=true
DEBUG_BROWSER_DISPLAY=
```

`DEBUG_BROWSER_DISPLAY` 只填 `:0` 这类 X display 字符串；不要填 `true`/`false`。Docker 里要看画面仍使用 noVNC 或 CDP，不会弹到宿主机桌面。

调试完建议改回：

```env
DEBUG_KEEP_BROWSER_OPEN=false
DEBUG_BROWSER_VISIBLE=false
```

## CDP 端口

- `9222`：真实任务浏览器，主要调试注册/OAuth 页面。
- `9223`：单独 UI 调试浏览器，主要调试控制台前端。
- `6080`：noVNC 接管页面。

Docker 里真实任务浏览器在容器内监听 `19222`，需要先打开宿主机代理：

```bash
docker exec -d codex-register start-codex-cdp-debug run
```

Docker UI 调试浏览器：

```bash
docker exec -d codex-register start-codex-cdp-debug ui
```

Docker noVNC 接管：

```bash
docker exec -d codex-register start-codex-cdp-debug takeover
```

查看 Docker 调试附件状态：

```bash
docker exec codex-register start-codex-cdp-debug status
```

停止 Docker 调试附件：

```bash
docker exec codex-register start-codex-cdp-debug stop all
```

## 用 CDP 看页面

仓库内置 `pnpm cdp`。

等待真实任务浏览器：

```bash
pnpm cdp wait --port=9222 --timeout=30000
```

列出页面：

```bash
pnpm cdp list --port=9222
```

抓页面摘要：

```bash
pnpm cdp snapshot --port=9222
pnpm cdp snapshot --port=9222 --url-match=auth.openai.com
pnpm cdp snapshot --port=9222 --url-match=chatgpt.com
```

截图：

```bash
pnpm cdp screenshot --port=9222 --output=runtime/artifacts/cdp.png --full-page
```

读取 DOM：

```bash
pnpm cdp html --port=9222 --selector='body'
```

执行页面 JS：

```bash
pnpm cdp eval --port=9222 --expr='() => ({ href: location.href, title: document.title, text: document.body.innerText.slice(0, 1000) })'
```

调试前端控制台：

```bash
pnpm cdp launch --port=9223 --url=http://127.0.0.1:5173 --viewport=1440x900
pnpm cdp goto --port=9223 --url=http://127.0.0.1:5173/settings
pnpm cdp snapshot --port=9223
```

## 运行产物怎么看

每一轮都有一个目录：

```text
runtime/artifacts/<runId>/
```

常用文件：

- `run.json`：状态、邮箱、错误、日志、结果。
- `live.png`：运行中的最近截图。
- `*.png`：关键步骤截图。

看最近运行的摘要：

```bash
node - <<'NODE'
const fs = require('fs');
const path = require('path');
const root = 'runtime/artifacts';
const ids = fs.readdirSync(root).sort().slice(-10);
for (const id of ids) {
  const file = path.join(root, id, 'run.json');
  if (!fs.existsSync(file)) continue;
  const run = JSON.parse(fs.readFileSync(file, 'utf8'));
  console.log(JSON.stringify({
    runId: id,
    status: run.status,
    email: run.email,
    finalUrl: run.finalUrl,
    error: run.error,
  }, null, 2));
}
NODE
```

看某一轮最后 30 条日志：

```bash
RUN_ID=2026-05-03_04-26-30-g5xgzx
node - <<'NODE'
const fs = require('fs');
const runId = process.env.RUN_ID;
const run = JSON.parse(fs.readFileSync(`runtime/artifacts/${runId}/run.json`, 'utf8'));
for (const item of (run.logs || []).slice(-30)) {
  console.log(`${item.timestamp || item.t} ${item.level} ${item.message || item.msg} ${item.meta ? JSON.stringify(item.meta) : ''}`);
}
NODE
```

## 任务状态 API

当前运行：

```bash
curl -s 'http://127.0.0.1:1455/api/jobs?status=starting,running' | node -e "let s='';process.stdin.on('data',d=>s+=d);process.stdin.on('end',()=>console.log(JSON.stringify(JSON.parse(s),null,2)))"
```

最近任务：

```bash
curl -s 'http://127.0.0.1:1455/api/jobs?limit=20' | node -e "let s='';process.stdin.on('data',d=>s+=d);process.stdin.on('end',()=>{const jobs=JSON.parse(s); console.log(JSON.stringify(jobs.map(j=>({id:j.id,status:j.status,runId:j.runId,error:j.errorText||j.errorMessage||j.error,finishedAt:j.finishedAt})),null,2));})"
```

首页快照：

```bash
curl -s 'http://127.0.0.1:1455/api/dashboard/snapshot' | node -e "let s='';process.stdin.on('data',d=>s+=d);process.stdin.on('end',()=>console.log(JSON.stringify(JSON.parse(s),null,2)))"
```

最近运行：

```bash
curl -s 'http://127.0.0.1:1455/api/runs?limit=5' | node -e "let s='';process.stdin.on('data',d=>s+=d);process.stdin.on('end',()=>console.log(JSON.stringify(JSON.parse(s),null,2)))"
```

## SMSPool 对照

SMSPool 调试必须同时看本地日志和平台状态。

真实跑任务时，先看运行日志里的 `SMSPool 验证码状态对账`。这条日志会同时记录本地轮询和 SMSPool 平台状态：

- `activationId`：本轮程序正在等的 SMSPool order id。
- `checkStatus` / `checkCodePresent`：`/sms/check` 的状态和是否解析到验证码。
- `activeFound` / `activeStatus` / `activeCodePresent` / `activeTimeLeft`：`/request/active` 是否还有同一个 order、平台 active 状态、是否有码和剩余时间。
- 如果本地一直显示等待，但 `activeFound=true`、`activeStatus=completed`、`activeCodePresent=true`，说明平台已有验证码，本地不该继续盲等；立刻保留 run 日志、CDP 页面和下面两条 API 输出。
- 如果 `checkCodePresent=true` 但 `activeFound=false`，通常只是历史验证码，不能当作当前 active 号码可用。
- 如果 `activeFound=false` 且本地仍在等待同一 `activationId`，优先查本地状态机、取消/归档、冷却恢复路径。

查当前 active 订单：

```bash
SMS_POOL_API_KEY='填你的 key'
node - <<'NODE'
const key = process.env.SMS_POOL_API_KEY;
async function post(path, body) {
  const r = await fetch(`https://api.smspool.net${path}`, { method: 'POST', body: new URLSearchParams(body) });
  const t = await r.text();
  try { return JSON.parse(t); } catch { return t; }
}
(async () => {
  console.log(JSON.stringify(await post('/request/active', { key }), null, 2));
})();
NODE
```

查指定订单验证码：

```bash
pnpm smspool:status --orderid=填activationId
```

这个脚本会读取 `apps/api/.env` 里的 `SMS_POOL_API_KEY` / `SMS_POOL_BASE_URL`，同时输出 `/request/active` 和 `/sms/check` 的原始响应，以及 `activeFound`、`activeStatus`、`activeCode`、`checkStatus`、`checkCode` 摘要。

判断规则：

- `/request/active` 为空：平台没有 active order，通常表示订单已归档/释放。
- `/request/active` 有 `status=completed` 且 `code` 存在：平台已有验证码，本地应很快出现“短信验证码已获取”。
- `/request/active` 是 `resend`：刚触发重发，继续看是否转 `completed`。
- `/sms/check` 能查到历史验证码，不代表订单还 active；是否 active 以 `/request/active` 为准。

本地数据库看 SMS 复用次数：

```bash
node - <<'NODE'
const Database = require('./apps/api/node_modules/better-sqlite3');
const db = new Database('runtime/data/data.db', { readonly: true });
const rows = db.prepare(`
  select activation_id activationId, phone_number phoneNumber,
    count(*) total,
    sum(case when status='completed' then 1 else 0 end) success,
    group_concat(status || ':' || token_present) statuses,
    max(updated_at) lastUpdatedAt
  from sms_activation_bindings
  group by activation_id, phone_number
  order by max(updated_at) desc
  limit 12
`).all();
console.log(JSON.stringify(rows, null, 2));
db.close();
NODE
```

## HeroSMS 对照

HeroSMS 主要看本地日志里的：

- `HeroSMS getNumberV2`
- `NO_NUMBERS`
- `setStatus`
- `activationId`
- `operator`
- `price`

配置入口见 [运行配置](./configuration.md) 的 `SMS 接码` 小节。指定运营商时，价格过滤和购买都应带同一个运营商参数。

## 邮箱池对照

看邮箱池状态：

```bash
node - <<'NODE'
const Database = require('./apps/api/node_modules/better-sqlite3');
const db = new Database('runtime/data/data.db', { readonly: true });
const rows = db.prepare(`
  select email,status,note,cooldown_until cooldownUntil,last_used_at lastUsedAt,updated_at updatedAt
  from mailbox_pool_entries
  order by updated_at desc
  limit 20
`).all();
console.log(JSON.stringify(rows, null, 2));
db.close();
NODE
```

常见判断：

- `active`：可被后续任务抽取。
- `used`：已成功使用，不会再次作为新邮箱注入。
- `disabled`：被风控、验证码超时、不可用等原因停用。
- `cooldown_until` 未过期：暂时不会被注入。

如果 about-you 返回 `user_already_exists`，它是邮箱已经在 OpenAI 侧存在，不是姓名重复。当前逻辑会按已有账号继续 OAuth。

## 常见问题

### 9222 连不上

1. 确认任务正在 `starting` 或 `running`。
2. Docker 模式先执行：

```bash
docker exec -d codex-register start-codex-cdp-debug run
```

3. 等端口：

```bash
pnpm cdp wait --port=9222 --timeout=30000
```

4. 仍不通就看最近 `run.json` 里的 `browser.debugPort` 和浏览器启动日志。

### 页面卡住但日志还在跑

1. `pnpm cdp snapshot --port=9222`
2. `pnpm cdp screenshot --port=9222 --output=runtime/artifacts/stuck.png --full-page`
3. 看 `runtime/artifacts/<runId>/run.json` 最后 30 条日志。
4. 如果是 SMS 阶段，同时查 SMSPool `/request/active` 和 `/sms/check`。

### about-you 复选框问题

先看页面是否有“我同意以下所有各项”。有的话逻辑应该先勾选，再走原来的提交按钮。

调试命令：

```bash
pnpm cdp snapshot --port=9222 --url-match=about-you
pnpm cdp html --port=9222 --url-match=about-you --selector='body'
```

相关代码：

- `apps/api/src/automation/oauth-flow.ts`
- `apps/api/src/automation/signup-flow.ts`

### about-you 返回 user_already_exists

这不是用户名重复。服务端返回的是：

```json
{
  "error": {
    "message": "An account already exists for this email address.",
    "code": "user_already_exists"
  }
}
```

含义是邮箱在 OpenAI 侧已有账号。当前逻辑应继续 OAuth，而不是本轮失败。

### 平台有短信验证码，本地没拿到

1. 从日志找 `activationId`。
2. 先找最近一条 `SMSPool 验证码状态对账`，确认 `checkCodePresent` 和 `activeCodePresent`。
3. 查 SMSPool `/request/active`。
4. 查 SMSPool `/sms/check`。
5. 对照本地日志是否有“短信验证码已获取”。
6. 如果平台 `completed` 且本地长期轮询，重点看 `apps/api/src/automation/sms/sms-pool.ts` 的验证码边界判断、重发前快照和旧码过滤。
7. 如果 `SMSPool 验证码状态对账` 已经显示 `activeCodePresent=true`，但流程没有继续，优先查验证码提交页面、CDP DOM 和 `waitForVerificationCode` 返回后的调用链。

### 3 次复用后没有释放

1. 查 `sms_activation_bindings` 是否同一 `activationId` 有 `success=3`。
2. 查 SMSPool `/request/active` 是否还包含该 order。
3. 如果 `/request/active` 为空，只是 `/sms/check` 能查历史码，这是正常历史查询，不代表 active。

### Docker 任务无法启动

1. `docker logs -f codex-register`
2. `curl -s http://127.0.0.1:1455/health`
3. 检查 `BROWSER_PATH` 对应文件是否在宿主机 `runtime/browser` 里存在且可执行。
4. ARM64 不要用 x86_64 AppImage，使用 `pnpm docker:up:arm`。

## 调试闭环

每次排查至少留下这些结论：

- `runId`
- 当前页面 URL 和页面摘要
- 最近 20-30 条运行日志
- 如果涉及 SMS：activationId、平台 `/request/active`、平台 `/sms/check`
- 如果涉及邮箱：邮箱池状态
- 判断是页面问题、接口问题、平台状态问题，还是本地状态机问题
- 改完后跑过的测试命令
