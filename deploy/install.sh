#!/usr/bin/env bash
# Install or update GymDesk on this server. Safe to run again: it only updates the gym app.
# It does not change the server's Node.js, nginx, or any other pm2 app (ReelStack keeps running as it is).
#
#   curl -fsSL https://raw.githubusercontent.com/AnkitkumarRandon/gym-saas/main/deploy/install.sh | bash
set -euo pipefail

APP_DIR=${APP_DIR:-/var/www/gym-saas}
DATA_DIR=${DATA_DIR:-/var/lib/gym-saas}
REPO=${REPO:-https://github.com/AnkitkumarRandon/gym-saas.git}
PM2_NAME=gym-saas

say() { printf '\n==> %s\n' "$*"; }

# 1. Node.js 22.13 or newer is needed (built-in SQLite). The server's own Node is never changed, because ReelStack
#    uses it. If it is older, a private Node 22 is downloaded to /opt/gym-saas-node and used for this app only.
node_ok() { "$1" -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=13)?0:1)' 2>/dev/null; }
NODE_DIR=/opt/gym-saas-node
if [ -z "${FORCE_PRIVATE_NODE:-}" ] && command -v node >/dev/null && node_ok "$(command -v node)"; then
  NODE_BIN=$(command -v node)
else
  if [ ! -x "$NODE_DIR/bin/node" ] || ! node_ok "$NODE_DIR/bin/node"; then
    case "$(uname -m)" in x86_64) ARCH=x64 ;; aarch64|arm64) ARCH=arm64 ;; *) echo "Unsupported CPU: $(uname -m)"; exit 1 ;; esac
    say "Server Node is $(node -v 2>/dev/null || echo missing); downloading a private Node 22 for GymDesk only"
    BASE=https://nodejs.org/dist/latest-v22.x
    TMP=$(mktemp -d)
    curl -fsSL "$BASE/SHASUMS256.txt" -o "$TMP/SHASUMS256.txt"
    FILE=$(grep -oE "node-v22\.[0-9]+\.[0-9]+-linux-$ARCH\.tar\.xz" "$TMP/SHASUMS256.txt" | head -1)
    curl -fsSL "$BASE/$FILE" -o "$TMP/$FILE"
    (cd "$TMP" && grep " $FILE\$" SHASUMS256.txt | sha256sum -c -) || { echo "Node download failed its checksum. Nothing was changed."; exit 1; }
    rm -rf "$NODE_DIR" && mkdir -p "$NODE_DIR"
    tar -xJf "$TMP/$FILE" -C "$NODE_DIR" --strip-components=1
    rm -rf "$TMP"
  fi
  NODE_BIN=$NODE_DIR/bin/node
fi
# npm and the app's install steps use this Node; nothing outside this script sees the change.
# pm2 keeps running on the server's own Node (SYS_PATH), so ReelStack's pm2 is untouched.
SYS_PATH=$PATH
pm2s() { PATH="$SYS_PATH" pm2 "$@"; }
export PATH="$(dirname "$NODE_BIN"):$PATH"
echo "Using Node $("$NODE_BIN" -v) at $NODE_BIN"
command -v git >/dev/null || { say "Installing git"; apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq git; }
if ! PATH="$SYS_PATH" command -v pm2 >/dev/null; then
  say "Installing pm2"; npm install -g pm2 --no-audit --no-fund
  pm2s() { pm2 "$@"; }
fi

# 2. Get or update the code.
if [ -d "$APP_DIR/.git" ]; then
  say "Updating code in $APP_DIR"
  git -C "$APP_DIR" fetch --depth 1 origin main
  git -C "$APP_DIR" reset --hard origin/main
else
  say "Downloading code to $APP_DIR"
  mkdir -p "$(dirname "$APP_DIR")"
  git clone --depth 1 "$REPO" "$APP_DIR"
fi
cd "$APP_DIR"

say "Installing packages"
npm ci --omit=dev --no-audit --no-fund

# 3. Settings (.env is created once and then left alone).
mkdir -p "$DATA_DIR"
if [ ! -f .env ]; then
  PORT=${PORT:-}
  if [ -z "$PORT" ]; then
    for p in $(seq 3100 3199); do
      if "$NODE_BIN" -e "const s=require('net').createServer();s.once('error',()=>process.exit(1));s.listen($p,'0.0.0.0',()=>s.close(()=>process.exit(0)))"; then PORT=$p; break; fi
    done
  fi
  say "Creating .env (port $PORT, data in $DATA_DIR)"
  cat > .env <<ENV
PORT=$PORT
HOST=0.0.0.0
DATA_DIR=$DATA_DIR
SESSION_SECRET=$(openssl rand -hex 32)
COOKIE_SECURE=false
TRUST_PROXY=false
PHOTO_MAX_PX=800
PHOTO_QUALITY=72
REMINDER_HOUR_IST=9
REMINDERS=on
WHATSAPP_PROVIDER=dryrun
ENV
  chmod 600 .env
fi
PORT=$(grep -E '^PORT=' .env | cut -d= -f2)

# 4. Open the port if the ufw firewall is on.
if command -v ufw >/dev/null && ufw status | grep -q 'Status: active'; then
  ufw allow "$PORT"/tcp >/dev/null && echo "Firewall: port $PORT opened"
fi

# 5. Start or restart only the gym app.
# The app runs on $NODE_BIN; pm2 itself and other pm2 apps keep the server's Node.
if pm2s describe "$PM2_NAME" >/dev/null 2>&1; then
  say "Restarting $PM2_NAME"
  pm2s delete "$PM2_NAME" >/dev/null
fi
say "Starting $PM2_NAME"
pm2s start "$APP_DIR/src/server.js" --name "$PM2_NAME" --cwd "$APP_DIR" \
  --interpreter "$NODE_BIN" --node-args="--disable-warning=ExperimentalWarning"
pm2s save >/dev/null

# 6. Check it answers.
for i in $(seq 1 15); do
  if curl -fsS "http://127.0.0.1:$PORT/healthz" >/dev/null 2>&1; then
    IP=$(hostname -I | awk '{print $1}')
    say "GymDesk is running: http://$IP:$PORT"
    exit 0
  fi
  sleep 2
done
echo "GymDesk did not start. See: pm2 logs $PM2_NAME --lines 50"
exit 1
