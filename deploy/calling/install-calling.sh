#!/usr/bin/env bash
# Installs a built calling app next to the old one, connects the Sales CRM, and undoes its changes if any step fails.
# It deletes no files. The log is public: never print setting values, keys, names or numbers.
set -Eeuo pipefail
umask 077
R=${1:?release folder}; OLD=/var/www/ai-agent-platform
SHARED=/var/www/ai-agent-platform-shared; ENVF=$SHARED/.env
CRM_ENV=/var/www/sales-zodo-crm/backend/.env; NODE=/usr/local/bin/node
NGINX=$(readlink -f /etc/nginx/sites-enabled/agent-zodo.conf); B=$HOME/calling-before-install/$(date -u +%Y%m%dT%H%M%SZ)
S="sudo -n"; CRM_TOUCHED=; NGINX_TOUCHED=; APPS_STARTED=; DONE=
clean_pm2() { env -i HOME="$HOME" USER="$(id -un)" PATH="$PATH" LANG=C.UTF-8 pm2 "$@"; }
undo() {
  local code=$?; [ -z "$DONE" ] || return 0; set +e
  echo "FAILED (code $code); undoing"
  if [ -n "$CRM_TOUCHED" ]; then cat "$B/crm.env" > "$CRM_ENV"; clean_pm2 restart sales-zodo-crm-api >/dev/null && echo 'CRM settings restored'; fi
  if [ -n "$NGINX_TOUCHED" ]; then $S cp "$B/nginx.conf" "$NGINX"; $S nginx -t 2>/dev/null && $S systemctl reload nginx && echo 'web server settings restored'; fi
  if [ -n "$APPS_STARTED" ]; then
    echo '-- calling app messages (filtered)'; pm2 logs zodo-calling-api --nostream --lines 40 --raw 2>/dev/null | sed -E 's/[[:alnum:]._%+-]+@[[:alnum:].-]+/<email>/g; s#[a-z]+://[^ "]+#<address>#g; s/\+?[0-9]{9,}/<number>/g' | cut -c1-240 | tail -25
    clean_pm2 stop zodo-calling-api >/dev/null 2>&1; echo 'new calling app stopped'
  fi
  exit 1
}
trap undo EXIT
val() { sed -nE "s/^$1=//p" "$2" | tail -1 | tr -d '"\r' | tr -d "'"; }
put() { # file key value
  K="$2" V="$3" "$NODE" -e 'const fs=require("fs"),f=process.argv[1],k=process.env.K,v=process.env.V;const l=fs.readFileSync(f,"utf8").split("\n").filter(x=>!x.startsWith(k+"="));while(l.length&&l[l.length-1]==="")l.pop();l.push(k+"="+v,"");fs.writeFileSync(f,l.join("\n"))' "$1"; }

echo '== checks before starting'
[ -f "$R/apps/api/dist/main.js" ] && [ -d "$R/apps/web/.next" ] || { echo 'the build is incomplete'; exit 1; }
[ "$(df -Pk / | awk 'NR==2{print $4}')" -gt 3000000 ] || { echo 'not enough disk'; exit 1; }
[ "$(free -m | awk '/^Mem/{print $7}')" -gt 900 ] || { echo 'not enough memory'; exit 1; }
if ss -ltn 'sport = :4100' | grep -q LISTEN; then echo 'port 4100 is busy'; exit 1; fi

echo '== backup'
mkdir -p "$B" "$HOME/calling-db-backup"; cp -p "$OLD/.env" "$B/platform.env"; cp -p "$CRM_ENV" "$B/crm.env"; $S cat "$NGINX" > "$B/nginx.conf"; cp "$HOME/.pm2/dump.pm2" "$B/dump.pm2"
DUMP="$HOME/calling-db-backup/$(basename "$B").dump"
$S -u postgres pg_dump --format=custom ai_agent_platform > "$DUMP"
TABLES=$(pg_restore --list "$DUMP" | grep -c ' TABLE DATA '); echo "database copy holds $TABLES tables, $(du -h "$DUMP" | cut -f1)"; [ "$TABLES" -gt 50 ]

echo '== settings'
$S install -d -o "$(id -un)" -m 700 "$SHARED"
[ -f "$ENVF" ] || cp "$OLD/.env" "$ENVF"; chmod 600 "$ENVF"
[ -n "$(val CRM_PROVISIONING_SECRET "$ENVF")" ] || put "$ENVF" CRM_PROVISIONING_SECRET "$(openssl rand -hex 32)"
[ -n "$(val EXTERNAL_NUMBER_OTP_SECRET "$ENVF")" ] || put "$ENVF" EXTERNAL_NUMBER_OTP_SECRET "$(openssl rand -hex 32)"
# The old version encrypted with this value when no key was set, so anything already encrypted stays readable.
[ -n "$(val PORTING_ENCRYPTION_KEY "$ENVF")" ] || put "$ENVF" PORTING_ENCRYPTION_KEY "$(val JWT_ACCESS_SECRET "$ENVF")"
# Test stage: each business uses its own Twilio account. The old shared account stays out, so nothing from June can call or answer.
for k in TWILIO_ACCOUNT_SID TWILIO_AUTH_TOKEN TWILIO_API_KEY TWILIO_API_SECRET TWILIO_PHONE_NUMBER; do put "$ENVF" "$k" ""; done
# Small server: fewer database connections and one background job of each kind at a time. Live calls are not limited by these.
put "$ENVF" DATABASE_POOL_MAX 8; put "$ENVF" TRANSCRIPTION_WORKER_CONCURRENCY 1; put "$ENVF" CALL_SUMMARY_WORKER_CONCURRENCY 1
ln -sfn "$ENVF" "$R/.env"
echo 'settings ready'

echo '== database update'
cd "$R"
"$NODE" node_modules/prisma/build/index.js migrate deploy --config prisma.config.ts 2>&1 | grep -E 'migrations? found|Applying|applied|No pending|rror' | cut -c1-200
"$NODE" node_modules/prisma/build/index.js migrate status --config prisma.config.ts > "$B/status.txt" 2>&1; grep -qi 'up to date' "$B/status.txt"; echo 'database is up to date'

echo '== start'
cat > "$SHARED/apps.config.cjs" <<C
module.exports = { apps: [
  { name: 'zodo-calling-api', cwd: '$R/apps/api', script: 'dist/main.js', interpreter: '$NODE', node_args: '--env-file=$ENVF --max-old-space-size=448', max_memory_restart: '700M', env: { NODE_ENV: 'production' }, kill_timeout: 15000 },
] };
C
clean_pm2 delete zodo-calling-api zodo-calling-web >/dev/null 2>&1 || true  # the entries the stopped first attempt left
APPS_STARTED=1; clean_pm2 start "$SHARED/apps.config.cjs" >/dev/null
curl -fsS --retry 30 --retry-all-errors --retry-delay 2 --max-time 5 -o /dev/null http://127.0.0.1:4100/api/v1/health/live 2>/dev/null; echo 'calling service answers'

echo '== live audio'
cp "$B/nginx.conf" "$B/nginx.new"; "$NODE" "$HOME/.calling-install/add-live-audio.cjs" "$B/nginx.new"
NGINX_TOUCHED=1; $S cp "$B/nginx.new" "$NGINX"; $S nginx -t 2>/dev/null; $S systemctl reload nginx; sleep 2
ws() { curl -sk -m 8 -o /dev/null -w '%{http_code}' --http1.1 -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' "$1" || true; }
a=$(ws http://127.0.0.1:4100/ws/twilio-media); b=$(ws https://agent-api.zodo.ca/ws/twilio-media); echo "audio address answers $a directly and $b through the web server"
[ "$a" = "$b" ]; [ "$a" != 404 ]; [ "$a" != 000 ]

echo '== connect the Sales CRM'
CRM_TOUCHED=1; put "$CRM_ENV" AI_VOICE_PLATFORM_URL https://agent-api.zodo.ca; put "$CRM_ENV" CRM_PROVISIONING_SECRET "$(val CRM_PROVISIONING_SECRET "$ENVF")"
clean_pm2 restart sales-zodo-crm-api >/dev/null
curl -fsS --retry 30 --retry-all-errors --retry-delay 2 --max-time 10 https://salesapi.zodo.ca/api/health 2>/dev/null | grep -q '"healthy"'; echo 'Sales CRM is healthy after its restart'
X=https://agent-api.zodo.ca/api/v1/provisioning/crm/tenants/install-check
c1=$(curl -s -m 15 -o /dev/null -w '%{http_code}' -H 'Authorization: Bearer wrong' "$X")
c2=$(curl -s -m 15 -H @<(echo "Authorization: Bearer $(val CRM_PROVISIONING_SECRET "$CRM_ENV")") "$X" | grep -oE 'TENANT_NOT_FOUND' | head -1 || true)
echo "wrong key answers $c1; the CRM key answers ${c2:-nothing}"; [ "$c1" = 401 ]; [ "$c2" = TENANT_NOT_FOUND ]

echo '== steady for 45 seconds'; sleep 45
pm2 jlist | "$NODE" -e 'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{let bad=0;for(const p of JSON.parse(s)){const e=p.pm2_env;console.log(p.name,e.status,"restarts",e.restart_time,Math.round(p.monit.memory/1048576)+" MB");if(/zodo-calling/.test(p.name)&&(e.status!=="online"||e.restart_time>0))bad=1;if(!/^ai-agent-platform/.test(p.name)&&e.status!=="online")bad=1}process.exit(bad)})'
pm2 save >/dev/null
echo 'swap pages in/out over 10 seconds:'; vmstat 5 3 | tail -2 | awk '{print $7,$8}'
DONE=1; free -h | head -3; df -h / | tail -1
echo "old version left in $OLD; copies of the old settings are kept on the server"; echo 'installed'
