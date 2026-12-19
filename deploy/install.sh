#!/usr/bin/env bash
# Install or update GymDesk on this server. Safe to run again: it only updates the gym app.
# It does not change Node.js, nginx, or any other pm2 app (ReelStack keeps running as it is).
#
#   curl -fsSL https://raw.githubusercontent.com/AnkitkumarRandon/gym-saas/main/deploy/install.sh | bash
set -euo pipefail

APP_DIR=${APP_DIR:-/var/www/gym-saas}
DATA_DIR=${DATA_DIR:-/var/lib/gym-saas}
REPO=${REPO:-https://github.com/AnkitkumarRandon/gym-saas.git}
PM2_NAME=gym-saas

say() { printf '\n==> %s\n' "$*"; }

# 1. Node.js 22.13 or newer is needed (built-in SQLite). Node is never upgraded here, because ReelStack uses it too.
if ! command -v node >/dev/null; then echo "Node.js is not installed. Install Node 22 LTS first."; exit 1; fi
NODE_V=$(node -p 'process.versions.node')
if ! node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=13)?0:1)'; then
  echo "Node $NODE_V is too old: GymDesk needs Node 22.13 or newer. Nothing was changed."; exit 1
fi
command -v git >/dev/null || { say "Installing git"; apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq git; }
command -v pm2 >/dev/null || { say "Installing pm2"; npm install -g pm2 --no-audit --no-fund; }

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
      if node -e "const s=require('net').createServer();s.once('error',()=>process.exit(1));s.listen($p,'0.0.0.0',()=>s.close(()=>process.exit(0)))"; then PORT=$p; break; fi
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
if pm2 describe "$PM2_NAME" >/dev/null 2>&1; then
  say "Restarting $PM2_NAME"
  pm2 restart "$PM2_NAME" --update-env
else
  say "Starting $PM2_NAME"
  pm2 start npm --name "$PM2_NAME" --cwd "$APP_DIR" -- start
fi
pm2 save >/dev/null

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
