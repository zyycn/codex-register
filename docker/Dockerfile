ARG NODE_IMAGE=node:24-bookworm-slim
ARG PNPM_VERSION=11.13.0
FROM ${NODE_IMAGE} AS base

ARG APT_MIRROR=mirrors.tuna.tsinghua.edu.cn
ARG NPM_REGISTRY=https://registry.npmmirror.com

ENV NPM_CONFIG_REGISTRY=$NPM_REGISTRY
ENV LANG=C.UTF-8
ENV LC_ALL=C.UTF-8
ENV TZ=Asia/Shanghai

RUN set -eux; \
  if [ -f /etc/apt/sources.list.d/debian.sources ]; then \
    sed -i "s|http://deb.debian.org/debian|http://${APT_MIRROR}/debian|g; s|http://security.debian.org/debian-security|http://${APT_MIRROR}/debian-security|g" /etc/apt/sources.list.d/debian.sources; \
  fi; \
  if [ -f /etc/apt/sources.list ]; then \
    sed -i "s|http://deb.debian.org/debian|http://${APT_MIRROR}/debian|g; s|http://security.debian.org/debian-security|http://${APT_MIRROR}/debian-security|g" /etc/apt/sources.list; \
  fi; \
  apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    tzdata \
  && ln -snf /usr/share/zoneinfo/$TZ /etc/localtime \
  && echo $TZ >/etc/timezone \
  && rm -rf /var/lib/apt/lists/*

FROM base AS builder-base

ARG PNPM_VERSION

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
ENV XDG_CACHE_HOME=/pnpm/cache

RUN apt-get update && apt-get install -y --no-install-recommends \
  g++ \
  make \
  python3 \
  && rm -rf /var/lib/apt/lists/*

RUN npm install -g "pnpm@${PNPM_VERSION}" --registry="$NPM_CONFIG_REGISTRY"

WORKDIR /app

COPY pnpm-lock.yaml pnpm-workspace.yaml ./

RUN --mount=type=cache,target=/pnpm/store \
  --mount=type=cache,target=/pnpm/cache \
  pnpm fetch --frozen-lockfile

COPY package.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json

RUN --mount=type=cache,target=/pnpm/store \
  --mount=type=cache,target=/pnpm/cache \
  pnpm install --frozen-lockfile --offline

RUN pnpm --filter api exec cloakbrowser install

FROM base AS runtime-base

RUN apt-get update && apt-get install -y --no-install-recommends \
  fonts-liberation \
  fonts-noto-cjk \
  fonts-noto-color-emoji \
  libasound2 \
  libatk-bridge2.0-0 \
  libatk1.0-0 \
  libcups2 \
  libdbus-1-3 \
  libdrm2 \
  libgbm1 \
  libglib2.0-0 \
  libgtk-3-0 \
  libnspr4 \
  libnss3 \
  libu2f-udev \
  libx11-6 \
  libx11-xcb1 \
  libxcb1 \
  libxcomposite1 \
  libxdamage1 \
  libxext6 \
  libxfixes3 \
  libxkbcommon0 \
  libxrandr2 \
  libxrender1 \
  libxshmfence1 \
  libxss1 \
  libxtst6 \
    novnc \
    openbox \
    websockify \
    xauth \
    xdotool \
    x11vnc \
    xdg-utils \
    xvfb \
  && rm -rf /var/lib/apt/lists/*

FROM builder-base AS web-build

COPY apps/web /app/apps/web

RUN pnpm --filter web build

FROM builder-base AS api-build

COPY apps/api /app/apps/api

RUN --mount=type=cache,target=/pnpm/store \
  --mount=type=cache,target=/pnpm/cache \
  pnpm --filter api build \
  && rm -rf /tmp/api-runtime \
  && pnpm --filter api deploy --legacy --prod /tmp/api-runtime \
  && cd /tmp/api-runtime \
  && node -e "require('better-sqlite3')"

FROM runtime-base AS runtime

WORKDIR /app

COPY --from=api-build /tmp/api-runtime /app/apps/api
COPY --from=web-build /app/apps/web/dist /app/apps/web/dist
COPY --from=builder-base /root/.cloakbrowser /root/.cloakbrowser
COPY docker/display-stack.sh /app/docker/display-stack.sh
COPY docker/cdp-debug.sh /usr/local/bin/start-codex-cdp-debug
COPY docker/start.sh /usr/local/bin/start-codex-register
COPY docker/novnc/codex-takeover.html /usr/share/novnc/codex-takeover.html

RUN chmod +x /usr/local/bin/start-codex-register /usr/local/bin/start-codex-cdp-debug /app/docker/display-stack.sh \
  && mkdir -p /app/runtime/browser /app/runtime/data /app/runtime/artifacts /app/runtime/profiles

ARG APP_BUILD_TIME=""

ENV NODE_ENV=production
ENV APP_BUILD_TIME=$APP_BUILD_TIME

EXPOSE 1455 6080 9222 9223

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:1455/health').then((response) => { if (!response.ok) process.exit(1); }).catch(() => process.exit(1))"

CMD ["start-codex-register"]
