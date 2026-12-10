#!/usr/bin/env bash
# يعيد تشغيل سطح المكتب داخل الجلسة نفسها: مدير نوافذ، طرفية، وشريط مهام.
set -u
export DISPLAY="${DISPLAY:-:99}"
pgrep -f "openbo[x]" >/dev/null || { setsid openbox >/tmp/openbox.log 2>&1 & }
pgrep -f "xter[m]" >/dev/null || { setsid xterm -geometry 92x26+40+70 -bg '#0b1020' -fg '#eaf0ff' -fs 13 -e bash -i >/tmp/xterm.log 2>&1 & }
sleep 1
xdotool search --onlyvisible --name "bash" >/dev/null 2>&1 && echo "desktop restarted"
