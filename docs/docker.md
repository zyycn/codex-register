# Docker 运行

本文档负责说明镜像构建、Compose 启动和容器相关约定。

## 基础启动

```bash
cp apps/api/.env.example apps/api/.env
pnpm docker:up
```

但这条命令有一个前提：宿主机必须先准备好 `BROWSER_PATH` 指向的外挂浏览器文件。当前默认值是：

```env
BROWSER_PATH=./runtime/browser/ungoogled-chromium-144.0.7559.132-1-x86_64.AppImage
```

这个文件不在 Docker 镜像里，容器只会把宿主机的 `./runtime/browser` 挂载到容器内 `/app/runtime/browser`。

推荐的完整启动顺序：

```bash
cp apps/api/.env.example apps/api/.env
mkdir -p runtime/browser runtime/data runtime/artifacts runtime/profiles
curl -L \
  -o runtime/browser/ungoogled-chromium-144.0.7559.132-1-x86_64.AppImage \
  https://github.com/ungoogled-software/ungoogled-chromium-portablelinux/releases/download/144.0.7559.132-1/ungoogled-chromium-144.0.7559.132-1-x86_64.AppImage
chmod +x runtime/browser/ungoogled-chromium-144.0.7559.132-1-x86_64.AppImage
pnpm docker:up
```

如果你想先校验下载结果，再启动容器：

```bash
sha256sum runtime/browser/ungoogled-chromium-144.0.7559.132-1-x86_64.AppImage
```

当前仓库默认对应的 SHA256 应为：

```text
01632d054589af444a850816b84abba3f9269e9053ddfd9967bcf4ba2d28988f
```

## 开发环境启动

如果要继续复用宿主机 `runtime/*` 目录：

```bash
cp apps/api/.env.example apps/api/.env
pnpm docker:up:dev
```

脚本统一走 `docker/up.mjs`，并自动注入当前构建时间：

```bash
pnpm docker:up
pnpm docker:up:dev
```

## 常用命令

查看容器状态：

```bash
docker ps
```

查看日志：

```bash
docker logs -f codex-register
```

验证页面和静态资源：

```bash
curl -I http://127.0.0.1:1455/settings
curl -I http://127.0.0.1:1455/assets/index-XKyRymim.js
```

## 约定

- API 同时托管构建后的 Web 静态资源
- Dockerfile 位于 `docker/Dockerfile`
- Docker 忽略规则位于 `docker/Dockerfile.dockerignore`
- 默认 Compose 使用仓库根目录下的 `runtime/browser`、`runtime/data`、`runtime/artifacts`、`runtime/profiles`
- 容器默认只启动 API 和浏览器运行所需的 X 环境，不会自动拉起 `9222`、`9223`、`6080` 对应的调试附件
- 需要时再显式执行 `docker exec -d codex-register start-codex-mcp-debug run|ui|takeover`
- 宿主机 `9222` / `9223` 只是 MCP 附着入口；容器内真实浏览器分别使用 `19222` / `19223`
- noVNC 接管入口只会在 `start-codex-mcp-debug takeover` 后暴露在 `http://127.0.0.1:6080/codex-takeover.html?path=websockify`
- Compose 没有锁定 `platform`，会按宿主原生架构构建
- 容器默认时区为 `Asia/Shanghai`

## 外挂浏览器目录

当前 Docker 方案不把额外浏览器二进制打进镜像，而是走外挂目录：

- 宿主机目录：`./runtime/browser`
- 容器目录：`/app/runtime/browser`
- 默认文件名：`./runtime/browser/ungoogled-chromium-144.0.7559.132-1-x86_64.AppImage`

如果使用：

```env
BROWSER_PROFILE=fingerprint-chromium
BROWSER_PATH=./runtime/browser/ungoogled-chromium-144.0.7559.132-1-x86_64.AppImage
```

则容器启动时必须能在外挂目录里看到对应浏览器文件；否则后端会直接报错，不会静默回退到 CloakBrowser 默认下载浏览器。

对应下载源：

- GitHub Releases 页面：
  `https://github.com/ungoogled-software/ungoogled-chromium-portablelinux/releases/tag/144.0.7559.132-1`
- 当前仓库默认使用的直链：
  `https://github.com/ungoogled-software/ungoogled-chromium-portablelinux/releases/download/144.0.7559.132-1/ungoogled-chromium-144.0.7559.132-1-x86_64.AppImage`

如果你改了 `BROWSER_PATH`，记得同时保证：

- 宿主机文件路径真实存在
- 文件具备执行权限
- Compose 挂载后的容器内路径与 `.env` 中写法一致

## 按需调试入口

容器镜像里提供了一个独立命令：

```bash
docker exec codex-register start-codex-mcp-debug status
```

需要哪条调试链路，就只启动哪条：

```bash
docker exec -d codex-register start-codex-mcp-debug run
docker exec -d codex-register start-codex-mcp-debug ui
docker exec -d codex-register start-codex-mcp-debug takeover
```

停止全部调试附件：

```bash
docker exec codex-register start-codex-mcp-debug stop all
```

补充说明：

- `run` 只负责暴露真实任务浏览器的 MCP 代理；浏览器本身还是由 API runtime 按需启动
- `ui` 会在需要时启动单独的 UI 调试浏览器，并暴露给 `chrome-devtools`
- `status` 出现 `external` 说明端口被其他进程占用，先排掉占口再继续调试

## 缓存说明

当前 Docker 构建已做以下缓存优化：

- `runtime/` 已排除出 build context
- `pnpm fetch` 和 `pnpm install --offline` 分层
- `pnpm store` 与 `pnpm cache` 使用 BuildKit cache mount
- `api deploy` 复用同一套 pnpm cache
