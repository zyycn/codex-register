#!/bin/sh
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname "$0")" && pwd)"
DISPLAY_STACK_SCRIPT="/app/docker/display-stack.sh"
API_DIR="/app/apps/api"

if [ ! -f "$DISPLAY_STACK_SCRIPT" ]; then
  DISPLAY_STACK_SCRIPT="$SCRIPT_DIR/display-stack.sh"
fi

if [ ! -d "$API_DIR" ]; then
  API_DIR="$SCRIPT_DIR/../apps/api"
fi

. "$DISPLAY_STACK_SCRIPT"

COMMAND="${1:-status}"
TARGET="${2:-all}"
PID_DIR="${CDP_DEBUG_PID_DIR:-/tmp/codex-register-cdp-debug}"
RUN_DEBUG_PROXY_PORT="${RUN_DEBUG_PROXY_PORT:-9222}"
RUN_DEBUG_TARGET_PORT="${RUN_DEBUG_TARGET_PORT:-19222}"
UI_DEBUG_PROXY_PORT="${UI_DEBUG_PROXY_PORT:-9223}"
UI_DEBUG_PORT="${UI_DEBUG_PORT:-19223}"
UI_DEBUG_URL="${UI_DEBUG_URL:-http://127.0.0.1:1455}"

RUN_DEBUG_PROXY_PID=""
UI_DEBUG_PROXY_PID=""
UI_DEBUG_PID=""
ACTIVE_MODE=""

mkdir -p "$PID_DIR"

usage() {
  cat <<EOF
Usage:
  start-codex-cdp-debug run
  start-codex-cdp-debug ui
  start-codex-cdp-debug takeover
  start-codex-cdp-debug status
  start-codex-cdp-debug stop [run|ui|takeover|all]
EOF
}

pid_file() {
  echo "$PID_DIR/$1.pid"
}

child_pid_key() {
  echo "$1-$2"
}

read_pid() {
  FILE="$(pid_file "$1")"
  if [ -f "$FILE" ]; then
    cat "$FILE"
  fi
}

write_pid() {
  printf "%s" "$2" >"$(pid_file "$1")"
}

clear_pid() {
  rm -f "$(pid_file "$1")"
}

read_child_pid() {
  read_pid "$(child_pid_key "$1" "$2")"
}

write_child_pid() {
  write_pid "$(child_pid_key "$1" "$2")" "$3"
}

clear_child_pid() {
  clear_pid "$(child_pid_key "$1" "$2")"
}

is_pid_running() {
  [ -n "$1" ] && kill -0 "$1" 2>/dev/null
}

is_tcp_listening() {
  PORT="$1" node --input-type=module -e "import net from 'node:net'; const port = Number(process.env.PORT || 0); const socket = net.createConnection({ host: '127.0.0.1', port }); const done = (code) => { socket.removeAllListeners(); socket.destroy(); process.exit(code); }; socket.setTimeout(300); socket.once('connect', () => done(0)); socket.once('error', () => done(1)); socket.once('timeout', () => done(1));"
}

spawn_tcp_proxy() {
  LISTEN_PORT="$1"
  TARGET_PORT="$2"
  LOG_FILE="$3"

  node --input-type=module -e "import net from 'node:net'; const listenPort=${LISTEN_PORT}; const targetPort=${TARGET_PORT}; net.createServer((client) => { const upstream = net.createConnection({ host: '127.0.0.1', port: targetPort }); client.pipe(upstream); upstream.pipe(client); const close = () => { client.destroy(); upstream.destroy(); }; client.on('error', close); upstream.on('error', close); }).listen(listenPort, '0.0.0.0'); setInterval(() => {}, 1 << 30);" >"${LOG_FILE}" 2>&1 &
  echo $!
}

ensure_available() {
  MODE="$1"
  PORT="$2"
  EXISTING_PID="$(read_pid "$MODE")"
  if is_pid_running "$EXISTING_PID"; then
    echo "$MODE debug already running (pid $EXISTING_PID)"
    exit 0
  fi
  clear_pid "$MODE"
  if is_tcp_listening "$PORT"; then
    echo "port $PORT already in use, cannot start $MODE debug" >&2
    exit 1
  fi
}

cleanup_active_mode() {
  case "$ACTIVE_MODE" in
    run)
      stop_pid "$RUN_DEBUG_PROXY_PID"
      clear_child_pid "run" "proxy"
      ;;
    ui)
      stop_pid "$UI_DEBUG_PID"
      stop_pid "$UI_DEBUG_PROXY_PID"
      clear_child_pid "ui" "browser"
      clear_child_pid "ui" "proxy"
      ;;
    takeover)
      stop_display_takeover
      ;;
    *)
      ;;
  esac

  if [ -n "$ACTIVE_MODE" ]; then
    clear_pid "$ACTIVE_MODE"
  fi
}

handle_stop_signal() {
  cleanup_active_mode
  exit 0
}

wait_forever() {
  while :; do
    case "$ACTIVE_MODE" in
      run)
        is_pid_running "$RUN_DEBUG_PROXY_PID" || exit 1
        ;;
      ui)
        is_pid_running "$UI_DEBUG_PROXY_PID" || exit 1
        if [ -n "$UI_DEBUG_PID" ]; then
          is_pid_running "$UI_DEBUG_PID" || exit 1
        fi
        ;;
      takeover)
        is_pid_running "$X11VNC_PID" || exit 1
        is_pid_running "$WEBSOCKIFY_PID" || exit 1
        ;;
      *)
        ;;
    esac
    sleep 1
  done
}

start_run_mode() {
  ensure_available "run" "$RUN_DEBUG_PROXY_PORT"
  ACTIVE_MODE="run"
  write_pid "$ACTIVE_MODE" "$$"
  trap cleanup_active_mode EXIT
  trap handle_stop_signal INT TERM
  RUN_DEBUG_PROXY_PID="$(spawn_tcp_proxy "$RUN_DEBUG_PROXY_PORT" "$RUN_DEBUG_TARGET_PORT" /tmp/run-debug-proxy.log)"
  write_child_pid "run" "proxy" "$RUN_DEBUG_PROXY_PID"
  wait_forever
}

start_ui_mode() {
  ensure_available "ui" "$UI_DEBUG_PROXY_PORT"
  ACTIVE_MODE="ui"
  write_pid "$ACTIVE_MODE" "$$"
  trap cleanup_active_mode EXIT
  trap handle_stop_signal INT TERM
  UI_DEBUG_PROXY_PID="$(spawn_tcp_proxy "$UI_DEBUG_PROXY_PORT" "$UI_DEBUG_PORT" /tmp/ui-debug-proxy.log)"
  write_child_pid "ui" "proxy" "$UI_DEBUG_PROXY_PID"

  if ! is_tcp_listening "$UI_DEBUG_PORT"; then
    (
      cd "$API_DIR"
      UI_DEBUG_PORT="$UI_DEBUG_PORT" UI_DEBUG_URL="$UI_DEBUG_URL" node --input-type=module -e "const url = process.env.UI_DEBUG_URL || 'http://127.0.0.1:1455'; const debugPort = process.env.UI_DEBUG_PORT || '19223'; const cloak = await import('cloakbrowser'); const ctx = await cloak.launchPersistentContext({ userDataDir: '/tmp/codex-cdp-ui', headless: true, viewport: { width: 1400, height: 820 }, args: ['--no-first-run', '--no-default-browser-check', '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=' + debugPort], launchOptions: { env: { ...process.env, WAYLAND_DISPLAY: '', XDG_SESSION_TYPE: 'x11', GDK_BACKEND: 'x11', QT_QPA_PLATFORM: 'xcb', MOZ_ENABLE_WAYLAND: '0' } } }); const page = ctx.pages()[0] || await ctx.newPage(); for (let attempt = 0; attempt < 30; attempt += 1) { try { await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 2000 }); break; } catch { await new Promise((resolve) => setTimeout(resolve, 1000)); } } setInterval(() => {}, 1 << 30);"
    ) >/tmp/ui-debug-browser.log 2>&1 &
    UI_DEBUG_PID=$!
    write_child_pid "ui" "browser" "$UI_DEBUG_PID"
  fi

  wait_forever
}

start_takeover_mode() {
  ensure_available "takeover" "$DISPLAY_STACK_NOVNC_PORT"
  if is_tcp_listening "$DISPLAY_STACK_VNC_PORT"; then
    echo "port $DISPLAY_STACK_VNC_PORT already in use, cannot start takeover debug" >&2
    exit 1
  fi
  ACTIVE_MODE="takeover"
  write_pid "$ACTIVE_MODE" "$$"
  trap cleanup_active_mode EXIT
  trap handle_stop_signal INT TERM
  start_display_takeover
  wait_forever
}

show_status() {
  for MODE in run ui takeover; do
    PID="$(read_pid "$MODE")"
    case "$MODE" in
      run)
        PORT="$RUN_DEBUG_PROXY_PORT"
        ;;
      ui)
        PORT="$UI_DEBUG_PROXY_PORT"
        ;;
      takeover)
        PORT="$DISPLAY_STACK_NOVNC_PORT"
        ;;
    esac
    if is_pid_running "$PID"; then
      if is_tcp_listening "$PORT"; then
        echo "$MODE: running (pid $PID, port $PORT)"
      else
        echo "$MODE: degraded (pid $PID, port $PORT unavailable)"
      fi
    elif is_tcp_listening "$PORT"; then
      echo "$MODE: external (port $PORT in use)"
    else
      echo "$MODE: stopped"
    fi
  done
}

stop_mode() {
  MODE="$1"
  PID="$(read_pid "$MODE")"
  case "$MODE" in
    run)
      stop_pid "$(read_child_pid "$MODE" "proxy")"
      clear_child_pid "$MODE" "proxy"
      ;;
    ui)
      stop_pid "$(read_child_pid "$MODE" "browser")"
      stop_pid "$(read_child_pid "$MODE" "proxy")"
      clear_child_pid "$MODE" "browser"
      clear_child_pid "$MODE" "proxy"
      ;;
    *)
      ;;
  esac
  if ! is_pid_running "$PID"; then
    clear_pid "$MODE"
    echo "$MODE: stopped"
    return 0
  fi

  kill -TERM "$PID" 2>/dev/null || true
  ATTEMPT=0
  while is_pid_running "$PID" && [ "$ATTEMPT" -lt 50 ]; do
    sleep 0.1
    ATTEMPT=$((ATTEMPT + 1))
  done
  if is_pid_running "$PID"; then
    kill -KILL "$PID" 2>/dev/null || true
  fi
  clear_pid "$MODE"
  echo "$MODE: stopped"
}

case "$COMMAND" in
  run)
    start_run_mode
    ;;
  ui)
    start_ui_mode
    ;;
  takeover)
    start_takeover_mode
    ;;
  status)
    show_status
    ;;
  stop)
    case "$TARGET" in
      run|ui|takeover)
        stop_mode "$TARGET"
        ;;
      all)
        stop_mode "run"
        stop_mode "ui"
        stop_mode "takeover"
        ;;
      *)
        usage >&2
        exit 1
        ;;
    esac
    ;;
  help|-h|--help)
    usage
    ;;
  *)
    usage >&2
    exit 1
    ;;
esac
