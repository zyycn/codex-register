#!/bin/sh
set -eu

. "/app/docker/display-stack.sh"

APP_PID=""
RUN_DEBUG_TARGET_PORT="${RUN_DEBUG_TARGET_PORT:-19222}"

cleanup() {
  stop_pid "$APP_PID"
  stop_display_runtime
}

forward_signal() {
  if [ -n "$APP_PID" ]; then
    kill -TERM "$APP_PID" 2>/dev/null || true
  fi
}

trap cleanup EXIT
trap forward_signal INT TERM

start_display_runtime

export DEBUG_BROWSER_VISIBLE=true
export DEBUG_BROWSER_DISPLAY="${DEBUG_BROWSER_DISPLAY:-$DISPLAY}"
export DEBUG_PORT="$RUN_DEBUG_TARGET_PORT"
if [ -z "${BROWSER_PATH:-}" ]; then
  unset CLOAKBROWSER_BINARY_PATH
fi

node /app/apps/api/dist/app/main.js &
APP_PID=$!

wait "$APP_PID"
