#!/usr/bin/env bash
# يشغّل الحاسوب الافتراضي كاملاً داخل الحاوية: شاشة، مدير نوافذ، طرفية، VNC، ثم الخادم.
# الرمز: يُقرأ من NEXUS_ENGINE_TOKEN، وإن غاب يُولَّد مرة واحدة ويُحفظ في /app/.engine_token
# ويُطبع في سطر JSON واحد عند الجهوزية. الحارس لا يعمل مفتوحاً أبداً.
set -u

# دعم PORT=7860 bash start.sh و bash start.sh --port 7860
PORT="${PORT:-7860}"
while [ $# -gt 0 ]; do
  case "$1" in
    --port) PORT="${2:-7860}"; shift 2 ;;
    --port=*) PORT="${1#*=}"; shift ;;
    *) shift ;;
  esac
done
export PORT
export DISPLAY="${DISPLAY:-:99}"
export NOVNC_DIR="${NOVNC_DIR:-/usr/share/novnc}"

TOKEN_FILE="${ENGINE_TOKEN_FILE:-/app/.engine_token}"
if [ -z "${NEXUS_ENGINE_TOKEN:-}" ]; then
  if [ -s "$TOKEN_FILE" ]; then
    NEXUS_ENGINE_TOKEN="$(tr -d '\r\n' < "$TOKEN_FILE")"
  else
    NEXUS_ENGINE_TOKEN="$(head -c 24 /dev/urandom | base64 | tr -dc 'a-zA-Z0-9' | head -c 32)"
    mkdir -p "$(dirname "$TOKEN_FILE")" 2>/dev/null
    printf '%s' "$NEXUS_ENGINE_TOKEN" > "$TOKEN_FILE" 2>/dev/null || true
  fi
fi
if [ -z "${NEXUS_ENGINE_TOKEN:-}" ]; then
  echo '{"ready":false,"error":"TOKEN_REQUIRED"}'
  exit 1
fi
export NEXUS_ENGINE_TOKEN

mkdir -p /tmp/.X11-unix
pgrep -f "Xvf[b] :99" >/dev/null || { Xvfb :99 -screen 0 1280x800x24 -nolisten tcp >/tmp/xvfb.log 2>&1 & }
sleep 2
pgrep -f "openbo[x]" >/dev/null || { openbox >/tmp/openbox.log 2>&1 & }
sleep 1
pgrep -f "xter[m]" >/dev/null || { xterm -geometry 92x26+40+70 -bg '#0b1020' -fg '#eaf0ff' -fs 13 -e bash -i >/tmp/xterm.log 2>&1 & }
sleep 1

VNC_PASSWORD="${VNC_PASSWORD:-$(head -c 9 /dev/urandom | base64 | tr -dc 'a-zA-Z0-9' | head -c 9)}"
echo "$VNC_PASSWORD" >/tmp/vnc_password
x11vnc -storepasswd "$VNC_PASSWORD" /tmp/x11vnc.pass >/dev/null 2>&1
pgrep -f "x11vn[c]" >/dev/null || { x11vnc -display :99 -rfbauth /tmp/x11vnc.pass -rfbport 5900 -localhost -forever -shared -noxdamage -quiet >/tmp/x11vnc.log 2>&1 & }
sleep 2
export VNC_PASSWORD

# سطر الجهوزية الذي يقرأه المالك من السجل
printf '{"ready":true,"port":%s,"health":"/health","engine":"/engine/%s","token":"%s"}\n' "$PORT" "$NEXUS_ENGINE_TOKEN" "$NEXUS_ENGINE_TOKEN"

exec node server.mjs
