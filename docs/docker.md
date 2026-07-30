# Docker 部署

本页同时覆盖仓库源码构建、Compose、直接拉取镜像、ARM64 和调试入口。镜像由 API 托管构建后的 Vue 控制台。

## 镜像内容

`docker/Dockerfile` 使用多阶段构建：

1. Node 24 + pnpm 11.13.0 安装锁定依赖。
2. 独立构建 Web 与 API。
3. `pnpm deploy --prod` 生成 API 生产依赖，并加载 `better-sqlite3` 验证原生模块。
4. 安装 CloakBrowser 浏览器和 Chromium 运行库。
5. 只复制 API 运行时、Web `dist`、浏览器缓存和调试脚本到最终镜像。

镜像自带 `/health` 健康检查。容器内只启动一套 Xvfb，任务浏览器、窗口守护和 noVNC 使用同一个 display。

## Compose 启动

```bash
cp apps/api/.env.example apps/api/.env
pnpm docker:up
```

`docker/up.mjs` 会先检查 `.env`，并创建：

```text
runtime/browser
runtime/data
runtime/artifacts
runtime/profiles
runtime/ca-certificates
```

本机网络若由受信任的 HTTPS 检查根证书签发流量，脚本会自动挂载
`/usr/local/share/ca-certificates/mitm-ca.crt` 并通过 `NODE_EXTRA_CA_CERTS` 注入 Node。
其他部署环境可显式指定证书，或传空值禁用自动发现：

```bash
DOCKER_EXTRA_CA_CERT_PATH=/path/to/organization-root-ca.crt pnpm docker:up
DOCKER_EXTRA_CA_CERT_PATH= pnpm docker:up
```

证书仅复制到被 Git 忽略的 `runtime/`，不会写入镜像。

查看状态：

```bash
docker compose ps
docker logs -f codex-register
curl -fsS http://127.0.0.1:1455/health
```

停止：

```bash
docker compose down
```

## 仅构建镜像

```bash
pnpm docker:build
```

等价命令：

```bash
docker build -f docker/Dockerfile -t codex-register:local .
```

可覆盖构建源：

```bash
DOCKER_NODE_IMAGE=hub.rat.dev/library/node:24-bookworm-slim \
DOCKER_PNPM_VERSION=11.13.0 \
pnpm docker:up
```

`docker/Dockerfile.dockerignore` 会排除 Git、依赖、构建输出、coverage 和 `runtime/`。

## 浏览器选择

默认配置：

```env
BROWSER_PROFILE=default
BROWSER_PATH=
```

镜像构建时已执行 `cloakbrowser install`，因此默认部署不需要下载或挂载 AppImage。`runtime/browser` 只用于明确指定的外挂浏览器：

```env
BROWSER_PROFILE=fingerprint-chromium
BROWSER_PATH=./runtime/browser/your-browser
```

外挂文件必须与宿主架构一致，并能在容器 `/app/runtime/browser` 中读取。普通浏览器二进制仍需具备执行权限；没有执行位的 `.AppImage` 会自动复制到可写的 `USER_DATA_DIR_BASE/.browser-executables` 后启动，不会修改只读挂载中的原文件。路径不存在时服务直接失败，不会回退。

## ARM64

```bash
pnpm docker:up:arm
```

该命令叠加 `docker-compose.arm.yml`，设置 `platform=linux/arm64`，并强制使用 CloakBrowser 内置浏览器：

```env
BROWSER_PROFILE=default
BROWSER_PATH=
CLOAKBROWSER_BINARY_PATH=
```

在 x86 主机交叉构建 ARM64 会显著变慢；生产发布优先使用原生 ARM64 runner 或 Buildx 多架构 builder。

## 直接拉取镜像

准备配置和目录：

```bash
cp apps/api/.env.example codex-register.env
mkdir -p runtime/browser runtime/data runtime/artifacts runtime/profiles
```

启动：

```bash
docker run -d \
  --name codex-register \
  --init \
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

相对运行路径按容器 `/app` 解析。首次启动后仍需在 OpenAI / Grok 工作区分别配置邮件、交付和可选代理。

## 数据卷

| 宿主机 | 容器 | 用途 |
| --- | --- | --- |
| `runtime/browser` | `/app/runtime/browser` | 可选外挂浏览器，只读 |
| `runtime/data` | `/app/runtime/data` | SQLite 数据库 |
| `runtime/artifacts` | `/app/runtime/artifacts` | 截图与 run.json |
| `runtime/profiles` | `/app/runtime/profiles` | 浏览器用户目录 |

升级镜像前至少备份 `runtime/data`。不要在容器运行时直接复制 SQLite 主文件而忽略 WAL；应先停止容器或使用 SQLite backup API。

## 端口与调试

- `1455`：API 与控制台。
- `6080`：noVNC 接管。
- `9222`：真实任务浏览器 CDP 代理。
- `9223`：控制台调试浏览器 CDP 代理。

调试附件默认不启动。按需执行：

```bash
docker exec -d codex-register start-codex-cdp-debug run
docker exec -d codex-register start-codex-cdp-debug ui
docker exec -d codex-register start-codex-cdp-debug takeover
docker exec codex-register start-codex-cdp-debug status
```

停止调试附件：

```bash
docker exec codex-register start-codex-cdp-debug stop all
```

noVNC 地址：`http://127.0.0.1:6080/codex-takeover.html?path=websockify`。

## 发布镜像

```bash
DOCKER_IMAGE=zyyzzz/codex-register \
DOCKER_TAG=v0.1.0 \
pnpm docker:publish
```

发布脚本构建本地镜像，并推送 `latest` 和显式 tag；未设置 `DOCKER_TAG` 时使用当前 Git short SHA。

## 部署检查

```bash
docker compose config
docker inspect --format '{{json .State.Health}}' codex-register
curl -fsS http://127.0.0.1:1455/health
curl -I http://127.0.0.1:1455/providers/openai/codex-oauth
```

节点代理连接宿主机 Clash/Mihomo 时，可以在页面填写 loopback 控制地址；容器运行时会将其改写为 `host.docker.internal`。
