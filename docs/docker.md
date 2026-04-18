# Docker 运行

本文档负责说明镜像构建、Compose 启动和容器相关约定。

## 基础启动

```bash
cp apps/api/.env.example apps/api/.env
pnpm docker:up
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
- noVNC 接管入口默认暴露在 `http://127.0.0.1:6080/codex-takeover.html?path=websockify`
- Compose 没有锁定 `platform`，会按宿主原生架构构建
- 容器默认时区为 `Asia/Shanghai`

## 外挂浏览器目录

当前 Docker 方案不把额外浏览器二进制打进镜像，而是走外挂目录：

- 宿主机目录：`./runtime/browser`
- 容器目录：`/app/runtime/browser`

如果使用：

```env
BROWSER_PROFILE=fingerprint-chromium
BROWSER_PATH=./runtime/browser/your-browser
```

则容器启动时必须能在外挂目录里看到对应浏览器文件；否则后端会直接报错，不会静默回退到 CloakBrowser 默认下载浏览器。

## 浏览器接管

容器启动时会额外拉起：

- `x11vnc`
- `websockify`
- `noVNC` 静态页面

这样可以直接在浏览器里查看并接管当前 Xvfb 显示器上的真实浏览器窗口，不需要再通过 MCP 或本地图形界面进入容器。

## 缓存说明

当前 Docker 构建已做以下缓存优化：

- `runtime/` 已排除出 build context
- `pnpm fetch` 和 `pnpm install --offline` 分层
- `pnpm store` 与 `pnpm cache` 使用 BuildKit cache mount
- `api deploy` 复用同一套 pnpm cache
