#!/bin/sh

DISPLAY_NUMBER="${DISPLAY:-:99}"
XVFB_SCREEN="${XVFB_SCREEN:-1600x1040x24}"
DISPLAY_STACK_VNC_PORT="${DISPLAY_STACK_VNC_PORT:-5900}"
DISPLAY_STACK_NOVNC_PORT="${DISPLAY_STACK_NOVNC_PORT:-6080}"
DISPLAY_STACK_NOVNC_SYSTEM_ROOT="${DISPLAY_STACK_NOVNC_SYSTEM_ROOT:-/usr/share/novnc}"
DISPLAY_STACK_NOVNC_ROOT="${DISPLAY_STACK_NOVNC_ROOT:-}"
DISPLAY_STACK_TAKEOVER_TEMPLATE="${DISPLAY_STACK_TAKEOVER_TEMPLATE:-}"
DISPLAY_STACK_WINDOW_GEOMETRY_FILE="${DISPLAY_STACK_WINDOW_GEOMETRY_FILE:-/tmp/codex-window.json}"

XVFB_PID=""
OPENBOX_PID=""
X11VNC_PID=""
WEBSOCKIFY_PID=""
BROWSER_WINDOW_GUARD_PID=""
DISPLAY_STACK_TMP_ROOT=""

XVFB_WIDTH="${XVFB_SCREEN%%x*}"
XVFB_REST="${XVFB_SCREEN#*x}"
XVFB_HEIGHT="${XVFB_REST%%x*}"
DISPLAY_INDEX="${DISPLAY_NUMBER#:}"
DISPLAY_LOCK_FILE="/tmp/.X${DISPLAY_INDEX}-lock"
DISPLAY_SOCKET_FILE="/tmp/.X11-unix/X${DISPLAY_INDEX}"
BROWSER_WINDOW_SAFE_X=0
BROWSER_WINDOW_SAFE_Y=0
BROWSER_WINDOW_SAFE_BOTTOM_GAP=8

stop_pid() {
  TARGET_PID="$1"
  if [ -n "$TARGET_PID" ]; then
    kill "$TARGET_PID" 2>/dev/null || true
    wait "$TARGET_PID" 2>/dev/null || true
  fi
}

cleanup_stale_display_artifacts() {
  LOCK_PID=""
  if [ -f "$DISPLAY_LOCK_FILE" ]; then
    LOCK_PID="$(tr -cd '0-9' <"$DISPLAY_LOCK_FILE" 2>/dev/null || true)"
  fi

  if [ -n "$LOCK_PID" ] && kill -0 "$LOCK_PID" 2>/dev/null; then
    return 0
  fi

  rm -f "$DISPLAY_LOCK_FILE"
  if [ -S "$DISPLAY_SOCKET_FILE" ]; then
    rm -f "$DISPLAY_SOCKET_FILE"
  fi
}

default_window_geometry() {
  printf '0 0 %s %s\n' "$XVFB_WIDTH" "$XVFB_HEIGHT"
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

write_window_geometry_file() {
  LEFT="$1"
  TOP="$2"
  WIDTH="$3"
  HEIGHT="$4"

  TMP_FILE="${DISPLAY_STACK_WINDOW_GEOMETRY_FILE}.tmp"
  printf '{"x":%s,"y":%s,"width":%s,"height":%s,"screenWidth":%s,"screenHeight":%s}\n' \
    "$LEFT" \
    "$TOP" \
    "$WIDTH" \
    "$HEIGHT" \
    "$XVFB_WIDTH" \
    "$XVFB_HEIGHT" >"$TMP_FILE"
  mv "$TMP_FILE" "$DISPLAY_STACK_WINDOW_GEOMETRY_FILE"
}

write_default_window_geometry_file() {
  set -- $(default_window_geometry)
  write_window_geometry_file "$1" "$2" "$3" "$4"
}

read_window_geometry() {
  WINDOW_ID="$1"
  GEOMETRY="$(xdotool getwindowgeometry --shell "$WINDOW_ID" 2>/dev/null || true)"
  if [ -z "$GEOMETRY" ]; then
    return 1
  fi

  unset X Y WIDTH HEIGHT
  eval "$GEOMETRY"
  if [ -z "${X:-}" ] || [ -z "${Y:-}" ] || [ -z "${WIDTH:-}" ] || [ -z "${HEIGHT:-}" ]; then
    return 1
  fi

  return 0
}

resolve_target_window_size() {
  TARGET_WIDTH="$1"
  TARGET_HEIGHT="$2"
  MAX_VISIBLE_HEIGHT=$((XVFB_HEIGHT - BROWSER_WINDOW_SAFE_BOTTOM_GAP))
  if [ "$MAX_VISIBLE_HEIGHT" -lt 720 ]; then
    MAX_VISIBLE_HEIGHT=720
  fi

  if [ "$TARGET_WIDTH" -gt "$XVFB_WIDTH" ]; then
    TARGET_WIDTH="$XVFB_WIDTH"
  fi
  if [ "$TARGET_HEIGHT" -gt "$MAX_VISIBLE_HEIGHT" ]; then
    TARGET_HEIGHT="$MAX_VISIBLE_HEIGHT"
  fi

  printf '%s %s\n' "$TARGET_WIDTH" "$TARGET_HEIGHT"
}

start_browser_window_guard() {
  if ! command -v xdotool >/dev/null 2>&1; then
    return 0
  fi

  (
    export DISPLAY="$DISPLAY_NUMBER"
    write_default_window_geometry_file

    while true; do
      WINDOW_WRITTEN=0
      for WINDOW_ID in $(xdotool search --onlyvisible --class 'chromium|chrome|cloakbrowser' 2>/dev/null || true); do
        if ! read_window_geometry "$WINDOW_ID"; then
          continue
        fi

        set -- $(resolve_target_window_size "$WIDTH" "$HEIGHT")
        TARGET_WIDTH="$1"
        TARGET_HEIGHT="$2"

        if [ "$X" -ne "$BROWSER_WINDOW_SAFE_X" ] \
          || [ "$Y" -ne "$BROWSER_WINDOW_SAFE_Y" ] \
          || [ "$WIDTH" -ne "$TARGET_WIDTH" ] \
          || [ "$HEIGHT" -ne "$TARGET_HEIGHT" ]; then
          xdotool windowmove "$WINDOW_ID" "$BROWSER_WINDOW_SAFE_X" "$BROWSER_WINDOW_SAFE_Y" 2>/dev/null || true
          xdotool windowsize "$WINDOW_ID" "$TARGET_WIDTH" "$TARGET_HEIGHT" 2>/dev/null || true
          read_window_geometry "$WINDOW_ID" || :
        fi

        write_window_geometry_file "${X:-0}" "${Y:-0}" "${WIDTH:-$TARGET_WIDTH}" "${HEIGHT:-$TARGET_HEIGHT}"
        WINDOW_WRITTEN=1
        break
      done

      if [ "$WINDOW_WRITTEN" -eq 0 ]; then
        write_default_window_geometry_file
      fi

      sleep 1
    done
  ) >/tmp/browser-window-guard.log 2>&1 &
  BROWSER_WINDOW_GUARD_PID=$!
}

start_display_runtime() {
  cleanup_stale_display_artifacts
  Xvfb "$DISPLAY_NUMBER" -screen 0 "$XVFB_SCREEN" -nolisten tcp >/tmp/xvfb.log 2>&1 &
  XVFB_PID=$!

  sleep 1

  export DISPLAY="$DISPLAY_NUMBER"
  export XVFB_WIDTH
  export XVFB_HEIGHT

  openbox >/tmp/openbox.log 2>&1 &
  OPENBOX_PID=$!

  start_browser_window_guard
}

start_display_takeover() {
  NOVNC_WEB_ROOT="$(prepare_novnc_root)"
  ln -sf "$DISPLAY_STACK_WINDOW_GEOMETRY_FILE" "$NOVNC_WEB_ROOT/codex-window.json"
  sleep 1

  x11vnc \
    -display "$DISPLAY_NUMBER" \
    -forever \
    -shared \
    -nopw \
    -localhost \
    -xrandr newfbsize \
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
  stop_pid "$BROWSER_WINDOW_GUARD_PID"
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
