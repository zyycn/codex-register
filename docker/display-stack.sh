#!/bin/sh

DISPLAY_NUMBER="${DISPLAY:-:99}"
XVFB_SCREEN="${XVFB_SCREEN:-1600x900x24}"
DISPLAY_STACK_VNC_PORT="${DISPLAY_STACK_VNC_PORT:-5900}"
DISPLAY_STACK_NOVNC_PORT="${DISPLAY_STACK_NOVNC_PORT:-6080}"
DISPLAY_STACK_NOVNC_SYSTEM_ROOT="${DISPLAY_STACK_NOVNC_SYSTEM_ROOT:-/usr/share/novnc}"
DISPLAY_STACK_NOVNC_ROOT="${DISPLAY_STACK_NOVNC_ROOT:-}"
DISPLAY_STACK_TAKEOVER_TEMPLATE="${DISPLAY_STACK_TAKEOVER_TEMPLATE:-}"

XVFB_PID=""
OPENBOX_PID=""
X11VNC_PID=""
WEBSOCKIFY_PID=""
DISPLAY_STACK_TMP_ROOT=""

XVFB_WIDTH="${XVFB_SCREEN%x*}"
XVFB_REST="${XVFB_SCREEN#*x}"
XVFB_HEIGHT="${XVFB_REST%x*}"

stop_pid() {
  TARGET_PID="$1"
  if [ -n "$TARGET_PID" ]; then
    kill "$TARGET_PID" 2>/dev/null || true
    wait "$TARGET_PID" 2>/dev/null || true
  fi
}

prepare_novnc_root() {
  if [ -n "$DISPLAY_STACK_NOVNC_ROOT" ]; then
    echo "$DISPLAY_STACK_NOVNC_ROOT"
    return 0
  fi

  if [ -f "$DISPLAY_STACK_NOVNC_SYSTEM_ROOT/codex-takeover.html" ]; then
    echo "$DISPLAY_STACK_NOVNC_SYSTEM_ROOT"
    return 0
  fi

  if [ ! -f "$DISPLAY_STACK_NOVNC_SYSTEM_ROOT/core/rfb.js" ]; then
    echo "noVNC core not found under $DISPLAY_STACK_NOVNC_SYSTEM_ROOT" >&2
    return 1
  fi

  if [ ! -f "$DISPLAY_STACK_TAKEOVER_TEMPLATE" ]; then
    echo "takeover template not found: $DISPLAY_STACK_TAKEOVER_TEMPLATE" >&2
    return 1
  fi

  DISPLAY_STACK_TMP_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/codex-register-novnc.XXXXXX")"
  ln -s "$DISPLAY_STACK_NOVNC_SYSTEM_ROOT/core" "$DISPLAY_STACK_TMP_ROOT/core"
  cp "$DISPLAY_STACK_TAKEOVER_TEMPLATE" "$DISPLAY_STACK_TMP_ROOT/codex-takeover.html"
  echo "$DISPLAY_STACK_TMP_ROOT"
}

start_display_runtime() {
  Xvfb "$DISPLAY_NUMBER" -screen 0 "$XVFB_SCREEN" -nolisten tcp >/tmp/xvfb.log 2>&1 &
  XVFB_PID=$!

  sleep 1

  export DISPLAY="$DISPLAY_NUMBER"
  export XVFB_WIDTH
  export XVFB_HEIGHT

  openbox >/tmp/openbox.log 2>&1 &
  OPENBOX_PID=$!
}

start_display_takeover() {
  NOVNC_WEB_ROOT="$(prepare_novnc_root)"
  sleep 1

  x11vnc \
    -display "$DISPLAY_NUMBER" \
    -forever \
    -shared \
    -nopw \
    -localhost \
    -rfbport "$DISPLAY_STACK_VNC_PORT" \
    >/tmp/x11vnc.log 2>&1 &
  X11VNC_PID=$!

  websockify \
    --web="$NOVNC_WEB_ROOT" \
    "$DISPLAY_STACK_NOVNC_PORT" \
    "127.0.0.1:$DISPLAY_STACK_VNC_PORT" \
    >/tmp/websockify.log 2>&1 &
  WEBSOCKIFY_PID=$!
}

stop_display_runtime() {
  stop_pid "$OPENBOX_PID"
  stop_pid "$XVFB_PID"
}

stop_display_takeover() {
  stop_pid "$WEBSOCKIFY_PID"
  stop_pid "$X11VNC_PID"
  if [ -n "$DISPLAY_STACK_TMP_ROOT" ] && [ -d "$DISPLAY_STACK_TMP_ROOT" ]; then
    rm -rf "$DISPLAY_STACK_TMP_ROOT"
  fi
}

start_display_stack() {
  start_display_runtime
  start_display_takeover
}

stop_display_stack() {
  stop_display_takeover
  stop_display_runtime
}
