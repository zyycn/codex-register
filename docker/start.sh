#!/bin/sh
set -eu

DISPLAY_NUMBER="${DISPLAY:-:99}"
APP_PID=""

Xvfb "$DISPLAY_NUMBER" -screen 0 1280x1024x24 -nolisten tcp >/tmp/xvfb.log 2>&1 &
XVFB_PID=$!

cleanup() {
  if [ -n "$APP_PID" ]; then
    kill "$APP_PID" 2>/dev/null || true
    wait "$APP_PID" 2>/dev/null || true
  fi
  kill "$XVFB_PID" 2>/dev/null || true
  wait "$XVFB_PID" 2>/dev/null || true
}

forward_signal() {
  if [ -n "$APP_PID" ]; then
    kill -TERM "$APP_PID" 2>/dev/null || true
  fi
}

trap cleanup EXIT
trap forward_signal INT TERM

export DISPLAY="$DISPLAY_NUMBER"

node /app/apps/api/dist/main.js &
APP_PID=$!

wait "$APP_PID"
