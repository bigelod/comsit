#!/usr/bin/env bash
# comsit server deploy helper.
# Run on the server from the live app directory after uploading updated files:
#   cd /opt/comsit && bash deploy.sh
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="${1:-$SCRIPT_DIR}"
cd "$APP_DIR"

echo "== comsit deploy in $APP_DIR =="

# 1. Verify the runtime bundle is present.
REQUIRED_FILES="
server.js
package.json
package-lock.json
server/app.js
server/config.js
server/log.js
server/rooms.js
server/ice.js
public/index.html
public/app.js
public/ui.js
public/media.js
public/audio.js
public/styles.css
shared/constants.js
shared/validation.js
shared/avatar.js
shared/localStore.js
shared/copy.js
shared/protocol.js
shared/quality.js
shared/stateFormat.js
"
for f in $REQUIRED_FILES; do
  if [ ! -f "$f" ]; then
    echo "ERROR: missing $APP_DIR/$f — upload the full bundle first." >&2
    exit 1
  fi
done

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found in PATH." >&2; exit 1; }
command -v npm >/dev/null 2>&1 || { echo "ERROR: npm not found in PATH." >&2; exit 1; }
command -v pm2 >/dev/null 2>&1 || { echo "ERROR: pm2 not found in PATH." >&2; exit 1; }

# 2. Install production dependencies.
echo "-- npm install --production"
npm install --production

# 3. Build TURN environment from coturn's config (secret + realm) so the app
#    keeps working over restrictive networks. Override by exporting TURN_URLS /
#    TURN_SECRET / TURN_TTL before running this script if needed.
TURN_CONF="/etc/turnserver.conf"
REALM=""
if [ -f "$TURN_CONF" ]; then
  REALM="$(grep -E '^[[:space:]]*realm=' "$TURN_CONF" | tail -n 1 | sed 's/^[^=]*=//' || true)"
  if [ -z "${TURN_SECRET:-}" ]; then
    TURN_SECRET="$(grep -E '^[[:space:]]*static-auth-secret=' "$TURN_CONF" | tail -n 1 | sed 's/^[^=]*=//' || true)"
  fi
fi

if [ -z "${TURN_URLS:-}" ] && [ -n "$REALM" ]; then
  TURN_URLS="turn:${REALM}:3478?transport=udp,turn:${REALM}:3478?transport=tcp,turns:${REALM}:5349?transport=tcp"
fi
TURN_TTL="${TURN_TTL:-3600}"
BIND_HOST="${BIND_HOST:-127.0.0.1}"
PORT="${PORT:-3000}"

if [ -z "${TURN_SECRET:-}" ] || [ -z "${TURN_URLS:-}" ]; then
  echo "WARNING: TURN config not found in $TURN_CONF; restarting without TURN credentials." >&2
fi

# 4. Restart the supervised process with the current environment.
export HOST="$BIND_HOST"
export PORT="$PORT"
export TURN_TTL
if [ -n "${TURN_URLS:-}" ]; then export TURN_URLS; fi
if [ -n "${TURN_SECRET:-}" ]; then export TURN_SECRET; fi

if pm2 describe comsit >/dev/null 2>&1; then
  echo "-- pm2 restart comsit --update-env"
  pm2 restart comsit --update-env
else
  echo "-- pm2 start server.js --name comsit"
  pm2 start server.js --name comsit
fi
pm2 save

# 5. Verify the local app endpoints.
echo "-- waiting for health check"
HEALTH=""
i=0
while [ "$i" -lt 10 ]; do
  i=$((i + 1))
  if HEALTH="$(curl -fsS "http://$BIND_HOST:$PORT/health" 2>/dev/null)"; then
    break
  fi
  HEALTH=""
  sleep 1
done

if [ -z "$HEALTH" ]; then
  echo "ERROR: health check failed; recent logs:" >&2
  pm2 logs comsit --lines 30 --nostream || true
  exit 1
fi

echo "Health: $HEALTH"
if [ -n "${TURN_URLS:-}" ] && [ -n "${TURN_SECRET:-}" ]; then
  echo "TURN environment configured (credentials issued in WebSocket room replies)"
else
  echo "WARNING: TURN environment is incomplete" >&2
fi

echo "== deploy complete =="
pm2 status
