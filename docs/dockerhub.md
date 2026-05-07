# Docker Hub 镜像说明

适用于“直接拉镜像启动”，不是“在仓库里本地构建”。

## 重要说明

默认 x86_64 外挂浏览器模式不会内置以下浏览器二进制：

`./runtime/browser/ungoogled-chromium-144.0.7559.132-1-x86_64.AppImage`

原因很简单：

- 镜像默认走外挂浏览器目录
- 容器启动时会把宿主机的 `runtime/browser` 挂载到容器内 `/app/runtime/browser`
- 如果 `BROWSER_PATH` 指向的文件不存在，服务会直接报错，不会静默回退

ARM64 部署不要使用这个 x86_64 AppImage。ARM64 应将 `BROWSER_PATH` 留空，使用镜像内 `cloakbrowser install` 安装的内置浏览器。

当前默认下载源：

- GitHub Releases 页面：
  `https://github.com/ungoogled-software/ungoogled-chromium-portablelinux/releases/tag/144.0.7559.132-1`
- 直链：
  `https://github.com/ungoogled-software/ungoogled-chromium-portablelinux/releases/download/144.0.7559.132-1/ungoogled-chromium-144.0.7559.132-1-x86_64.AppImage`

当前默认 SHA256：

`01632d054589af444a850816b84abba3f9269e9053ddfd9967bcf4ba2d28988f`

## 启动前准备

先准备宿主机目录：

```bash
mkdir -p runtime/browser runtime/data runtime/artifacts runtime/profiles
```

下载浏览器二进制并赋权：

```bash
curl -L \
  -o runtime/browser/ungoogled-chromium-144.0.7559.132-1-x86_64.AppImage \
  https://github.com/ungoogled-software/ungoogled-chromium-portablelinux/releases/download/144.0.7559.132-1/ungoogled-chromium-144.0.7559.132-1-x86_64.AppImage

chmod +x runtime/browser/ungoogled-chromium-144.0.7559.132-1-x86_64.AppImage
```

可选校验：

```bash
sha256sum runtime/browser/ungoogled-chromium-144.0.7559.132-1-x86_64.AppImage
```

## 最小 env 文件

保存为 `codex-register.env`：

```env
BROWSER_PROFILE=default
BROWSER_PATH=./runtime/browser/ungoogled-chromium-144.0.7559.132-1-x86_64.AppImage

LOCALE=zh-CN
ACCEPT_LANGUAGE=zh-CN,zh;q=0.9,en;q=0.8
FINGERPRINT_RANDOM=true
FINGERPRINT_SEED=

SLOW_MO=0
BROWSER_HUMANIZE=true
BROWSER_HUMAN_PRESET=careful
BROWSER_STEALTH_ARGS=true

START_URL=https://chatgpt.com
NAVIGATION_TIMEOUT_MS=30000
FLOW_DELAY_MS=120
DEBUG_KEEP_BROWSER_OPEN=false
DEBUG_BROWSER_VISIBLE=false
DEBUG_BROWSER_DISPLAY=
DEBUG_PORT=9222

ARTIFACTS_DIR=./runtime/artifacts
USER_DATA_DIR_BASE=./runtime/profiles
DATABASE_PATH=./runtime/data/data.db

OAUTH_ISSUER=https://auth.openai.com
OAUTH_CLIENT_ID=app_EMoamEEZ73f0CkXaXp7hrann
OAUTH_REDIRECT_URI=http://localhost:1455/auth/callback
OAUTH_SCOPE=openid profile email offline_access
OAUTH_CONSENT_PATH_FRAGMENT=/sign-in-with-chatgpt/codex/consent

SMS_PROVIDER=none
HERO_SMS_API_KEY=
HERO_SMS_BASE_URL=https://hero-sms.com/stubs/handler_api.php
HERO_SMS_SERVICE=dr
HERO_SMS_COUNTRY=182
HERO_SMS_MIN_PRICE=0
HERO_SMS_MAX_PRICE=0.3
HERO_SMS_POLL_ATTEMPTS=48
HERO_SMS_POLL_INTERVAL_MS=5000
SMS_POOL_API_KEY=
SMS_POOL_BASE_URL=https://api.smspool.net
SMS_POOL_SERVICE=671
SMS_POOL_COUNTRY=1
SMS_POOL_POOL=
SMS_POOL_MAX_PRICE=0.3
SMS_POOL_PRICING_OPTION=1
SMS_POOL_POLL_ATTEMPTS=120
SMS_POOL_POLL_INTERVAL_MS=4000
```

ARM64 最小浏览器配置改为：

```env
BROWSER_PROFILE=default
BROWSER_PATH=
CLOAKBROWSER_BINARY_PATH=
```

说明：

- 上面的相对路径是按容器内 `/app` 解析的
- 因为下面会把宿主机 `./runtime/...` 挂到容器内 `/app/runtime/...`
- 这份最小 `env` 只保证服务本身能启动，不会自动补齐邮箱资源和集成设置
- 如果需要自动处理 OAuth `add-phone`，把 `SMS_PROVIDER` 设为 `herosms` 或 `sms-pool` 并补齐对应 API key；否则遇到手机号验证会按终态失败记录

首次启动后，还需要补两类运行时配置，注册链路才真的可用：

- `Settings -> Integrations`
  - 至少补齐 `mailApiBase`、`mailAdminEmail`、`mailAdminPassword`、`mailDomain`
- `Resources -> Mailboxes`
  - 至少导入可用邮箱资源，否则任务没有邮箱可取

对应接口：

- `GET/PUT /api/settings/integrations`
- `GET/POST /api/resources/mailboxes`

## docker run 启动

```bash
docker run -d \
  --name codex-register \
  --restart unless-stopped \
  --env-file ./codex-register.env \
  --add-host host.docker.internal:host-gateway \
  -e TZ=Asia/Shanghai \
  -p 127.0.0.1:1455:1455 \
  -p 127.0.0.1:6080:6080 \
  -p 127.0.0.1:9222:9222 \
  -p 127.0.0.1:9223:9223 \
  -v "$(pwd)/runtime/browser:/app/runtime/browser:ro" \
  -v "$(pwd)/runtime/data:/app/runtime/data" \
  -v "$(pwd)/runtime/artifacts:/app/runtime/artifacts" \
  -v "$(pwd)/runtime/profiles:/app/runtime/profiles" \
  zyyzzz/codex-register:latest
```

## docker compose 启动

```yaml
services:
  app:
    image: zyyzzz/codex-register:latest
    container_name: codex-register
    restart: unless-stopped
    env_file:
      - ./codex-register.env
    environment:
      TZ: Asia/Shanghai
    extra_hosts:
      - "host.docker.internal:host-gateway"
    ports:
      - "127.0.0.1:1455:1455"
      - "127.0.0.1:6080:6080"
      - "127.0.0.1:9222:9222"
      - "127.0.0.1:9223:9223"
    volumes:
      - ./runtime/browser:/app/runtime/browser:ro
      - ./runtime/data:/app/runtime/data
      - ./runtime/artifacts:/app/runtime/artifacts
      - ./runtime/profiles:/app/runtime/profiles
```

节点代理连接宿主机 Clash Verge/Mihomo 时，页面里可以继续填 `http://127.0.0.1:9090`；容器内会自动改连 `host.docker.internal:9090`。

启动：

```bash
docker compose up -d
```

## 常用检查

查看容器状态：

```bash
docker ps
```

查看日志：

```bash
docker logs -f codex-register
```

健康检查：

```bash
curl http://127.0.0.1:1455/health
```

首次启动后确认运行时配置是否仍为空：

```bash
curl http://127.0.0.1:1455/api/settings/integrations
curl http://127.0.0.1:1455/api/resources/mailboxes
```

## 调试入口

镜像默认不会主动拉起调试附件。

按需启动：

```bash
docker exec -d codex-register start-codex-cdp-debug run
docker exec -d codex-register start-codex-cdp-debug ui
docker exec -d codex-register start-codex-cdp-debug takeover
```

停止全部调试附件：

```bash
docker exec codex-register start-codex-cdp-debug stop all
```

## 端口说明

- `1455`：API 与构建后的控制台入口
- `6080`：noVNC takeover
- `9222`：真实任务浏览器 CDP 入口
- `9223`：UI 调试浏览器 CDP 入口
