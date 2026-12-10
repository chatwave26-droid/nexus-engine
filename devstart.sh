#!/usr/bin/env bash
# مؤقت للتشخيص: يشغّل المحرّك ثم ينشر سجل التشخيص في المستودع (بعد حجب الرمز).
exec > /tmp/devstart.log 2>&1
cd /app || exit 1
setsid bash start.sh --port 7860 > /tmp/nexus-engine.log 2>&1 < /dev/null &
sleep 45
{
  echo "=== whoami ==="; id; pwd
  echo "=== /app ==="; ls -la /app 2>&1 | head -20
  echo "=== node ==="; node -v 2>&1; command -v node
  echo "=== token env ==="; [ -n "${NEXUS_ENGINE_TOKEN:-}" ] && echo present || echo missing
  echo "=== engine log ==="; cat /tmp/nexus-engine.log 2>&1
  echo "=== xvfb log ==="; tail -5 /tmp/xvfb.log 2>&1
  echo "=== procs ==="; ps aux 2>&1 | grep -E "node|Xvfb|x11vnc|openbox" | grep -v grep | head -10
  echo "=== listening ==="; (ss -ltn 2>/dev/null || netstat -ltn 2>/dev/null) | head -10
  echo "=== devstart boot ==="; cat /tmp/devstart.log 2>/dev/null | head -20
} > /workspaces/nexus-engine/engine.log 2>&1
sed -i -E 's/[A-Za-z0-9]{28,}/REDACTED/g' /workspaces/nexus-engine/engine.log
cd /workspaces/nexus-engine || exit 0
git add -A engine.log
git -c user.email=bot@nexus -c user.name=nexus commit -qm "debug: engine log" || true
git push -q origin HEAD:master || true
sleep infinity
