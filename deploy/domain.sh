#!/usr/bin/env bash
# Put GymDesk on its own domain with HTTPS:
#   curl -fsSL https://raw.githubusercontent.com/AnkitkumarRandon/gym-saas/main/deploy/domain.sh | bash -s gym.example.in
#
# It adds ONE new nginx site for that domain (other sites, such as ReelStack's, are not changed), gets a free
# Let's Encrypt certificate with certbot, and switches the app to https on that domain. Safe to run again.
set -euo pipefail

DOMAIN=${1:-}
APP_DIR=${APP_DIR:-/var/www/gym-saas}
ENV_FILE=$APP_DIR/.env
say() { printf '\n==> %s\n' "$*"; }
ask() { local a; read -r -p "$1" a </dev/tty; printf '%s' "$a"; }

[ "$(id -u)" = 0 ] || { echo "Run this as root."; exit 1; }
[[ "$DOMAIN" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] || { echo "Usage: ... | bash -s your.domain.in"; exit 1; }
[ -f "$ENV_FILE" ] || { echo "GymDesk is not installed in $APP_DIR yet. Run deploy/install.sh first."; exit 1; }
command -v nginx >/dev/null || { echo "nginx is not installed on this server."; exit 1; }
PORT=$(grep -E '^PORT=' "$ENV_FILE" | cut -d= -f2)
[ -n "$PORT" ] || { echo "No PORT in $ENV_FILE"; exit 1; }

# 1. The domain must already point at this server.
SERVER_IP=$(curl -fsS -4 --max-time 5 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')
DNS_IP=$(getent ahostsv4 "$DOMAIN" | awk 'NR==1{print $1}' || true)
if [ "$DNS_IP" != "$SERVER_IP" ]; then
  echo "$DOMAIN points to '${DNS_IP:-nothing}', but this server is $SERVER_IP."
  echo "Wait a few minutes for DNS to update and run this again. Nothing was changed."
  exit 1
fi
echo "$DOMAIN points to this server ($SERVER_IP)."

# 2. One new nginx site, in the same place the server already keeps its sites.
if [ -d /etc/nginx/sites-available ] && [ -d /etc/nginx/sites-enabled ]; then
  SITE=/etc/nginx/sites-available/gym-saas
  LINK=/etc/nginx/sites-enabled/gym-saas
else
  SITE=/etc/nginx/conf.d/gym-saas.conf
  LINK=""
fi
if grep -RqsE "server_name[^;]*\b${DOMAIN//./\\.}\b" /etc/nginx/ --exclude="$(basename "$SITE")"; then
  echo "Another nginx site already uses $DOMAIN. Nothing was changed."; exit 1
fi
say "Writing nginx site $SITE (proxy to port $PORT)"
NEW_SITE=0
[ -f "$SITE" ] || NEW_SITE=1
cp -p "$SITE" "$SITE.bak" 2>/dev/null || true
cat > "$SITE" <<NGINX
# GymDesk ($DOMAIN). Written by gym-saas deploy/domain.sh; certbot adds the HTTPS part below.
server {
    listen 80;
    listen [::]:80;
    server_name $DOMAIN;

    client_max_body_size 15m;

    location / {
        proxy_pass http://127.0.0.1:$PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 60s;
    }
}
NGINX
[ -n "$LINK" ] && ln -sf "$SITE" "$LINK"
if ! nginx -t 2>/tmp/gym-nginx-test.log; then
  cat /tmp/gym-nginx-test.log
  echo "nginx rejected the new site, so it was removed again. Your other sites are unchanged."
  if [ "$NEW_SITE" = 1 ]; then rm -f "$SITE" ${LINK:+"$LINK"}; else mv "$SITE.bak" "$SITE"; fi
  exit 1
fi
rm -f "$SITE.bak"
systemctl reload nginx

# 3. HTTPS certificate from Let's Encrypt.
if ! command -v certbot >/dev/null; then
  say "Installing certbot"
  apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq certbot python3-certbot-nginx
fi
if certbot certificates 2>/dev/null | grep -q "Domains: .*\b$DOMAIN\b"; then
  say "A certificate for $DOMAIN already exists; making sure nginx uses it"
  certbot --nginx -d "$DOMAIN" --non-interactive --reinstall --redirect
else
  echo
  echo "Let's Encrypt gives free HTTPS certificates. To get one you must agree to its Subscriber Agreement:"
  echo "  https://letsencrypt.org/repository/"
  AGREE=$(ask "Type yes to agree and continue: ")
  [ "$AGREE" = "yes" ] || { echo "Stopped. The site works on http://$DOMAIN until you run this again."; exit 1; }
  EMAIL=$(ask "Email for certificate expiry notices (Enter to skip): ")
  if [ -n "$EMAIL" ]; then MAILOPT=(-m "$EMAIL"); else MAILOPT=(--register-unsafely-without-email); fi
  certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos "${MAILOPT[@]}" --redirect
fi

# 4. App settings for https on this domain. The app then listens only on localhost (reached through nginx).
setenv() {
  if grep -qE "^$1=" "$ENV_FILE"; then sed -i "s|^$1=.*|$1=$2|" "$ENV_FILE"; else echo "$1=$2" >> "$ENV_FILE"; fi
}
say "Updating $ENV_FILE"
setenv APP_URL "https://$DOMAIN"
setenv COOKIE_SECURE true
setenv TRUST_PROXY true
setenv HOST 127.0.0.1
pm2 restart gym-saas >/dev/null && pm2 save >/dev/null

# 5. Check.
for i in $(seq 1 15); do
  if curl -fsS --max-time 5 "https://$DOMAIN/healthz" >/dev/null 2>&1; then
    say "GymDesk is live: https://$DOMAIN"
    echo "(The old http://$SERVER_IP:$PORT address no longer opens the app; use the domain.)"
    exit 0
  fi
  sleep 2
done
echo "The certificate is set up, but https://$DOMAIN did not answer yet. Check: pm2 logs gym-saas --lines 30"
exit 1
