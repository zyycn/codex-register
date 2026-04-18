#!/bin/sh
set -eu

. "/app/docker/display-stack.sh"

APP_PID=""
UI_DEBUG_PID=""
RUN_DEBUG_PROXY_PID=""
UI_DEBUG_PROXY_PID=""
UI_DEBUG_PORT="19223"
UI_DEBUG_URL="${UI_DEBUG_URL:-http://127.0.0.1:1455}"
RUN_DEBUG_TARGET_PORT="19222"

spawn_tcp_proxy() {
  LISTEN_PORT="$1"
  TARGET_PORT="$2"
  LOG_FILE="$3"

  node --input-type=module -e "import net from 'node:net'; const listenPort=${LISTEN_PORT}; const targetPort=${TARGET_PORT}; net.createServer((client) => { const upstream = net.createConnection({ host: '127.0.0.1', port: targetPort }); client.pipe(upstream); upstream.pipe(client); const close = () => { client.destroy(); upstream.destroy(); }; client.on('error', close); upstream.on('error', close); }).listen(listenPort, '0.0.0.0'); setInterval(() => {}, 1 << 30);" >"${LOG_FILE}" 2>&1 &
  echo $!
}

start_display_stack

RUN_DEBUG_PROXY_PID="$(spawn_tcp_proxy 9222 "$RUN_DEBUG_TARGET_PORT" /tmp/run-debug-proxy.log)"
UI_DEBUG_PROXY_PID="$(spawn_tcp_proxy 9223 "$UI_DEBUG_PORT" /tmp/ui-debug-proxy.log)"

(
  cd /app/apps/api
  node --input-type=module -e "const cloak=await import('cloakbrowser'); const ctx=await cloak.launchPersistentContext({ userDataDir: '/tmp/codex-mcp-ui', headless: true, viewport: { width: 1400, height: 820 }, args: ['--no-first-run','--no-default-browser-check','--remote-debugging-address=127.0.0.1','--remote-debugging-port=${UI_DEBUG_PORT}'], launchOptions: { env: { ...process.env, WAYLAND_DISPLAY: '', XDG_SESSION_TYPE: 'x11', GDK_BACKEND: 'x11', QT_QPA_PLATFORM: 'xcb', MOZ_ENABLE_WAYLAND: '0' } } }); const page=ctx.pages()[0] || await ctx.newPage(); const url='${UI_DEBUG_URL}'; for (let i = 0; i < 30; i += 1) { try { await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 2000 }); break; } catch (error) { await new Promise((resolve) => setTimeout(resolve, 1000)); } } setInterval(() => {}, 1 << 30);"
) >/tmp/ui-debug-browser.log 2>&1 &
UI_DEBUG_PID=$!

cleanup() {
  stop_pid "$APP_PID"
  stop_pid "$UI_DEBUG_PID"
  stop_pid "$UI_DEBUG_PROXY_PID"
  stop_pid "$RUN_DEBUG_PROXY_PID"
  stop_display_stack
}

forward_signal() {
  if [ -n "$APP_PID" ]; then
    kill -TERM "$APP_PID" 2>/dev/null || true
  fi
}

trap cleanup EXIT
trap forward_signal INT TERM

export DEBUG_PORT="$RUN_DEBUG_TARGET_PORT"

node /app/apps/api/dist/main.js &
APP_PID=$!

wait "$APP_PID"
