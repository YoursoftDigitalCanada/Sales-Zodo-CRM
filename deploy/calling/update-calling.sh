#!/usr/bin/env bash
# Moves the calling service to a new build and gives it working recording storage. Goes back to the old build if any step fails.
# It deletes nothing and does not touch the Sales CRM or the web server. The log is public: never print setting values, names or numbers.
set -Eeuo pipefail
umask 077
R=${1:?release folder}; SHARED=/var/www/ai-agent-platform-shared; ENVF=$SHARED/.env; CONF=$SHARED/apps.config.cjs
CRM_ENV=/var/www/sales-zodo-crm/backend/.env; NODE=/usr/local/bin/node
B=$HOME/calling-before-update/$(date -u +%Y%m%dT%H%M%SZ); SWITCHED=; DONE=
clean_pm2() { env -i HOME="$HOME" USER="$(id -un)" PATH="$PATH" LANG=C.UTF-8 pm2 "$@"; }
filter() { sed -E 's/[[:alnum:]._%+-]+@[[:alnum:].-]+/<email>/g; s#[a-z]+://[^ "]+#<address>#g; s/\+?[0-9]{7,}/<number>/g; s/[0-9a-f]{8}-[0-9a-f-]{27}/<id>/g; s/(sk|AC|CA|SK)[-_A-Za-z0-9]{20,}/<key>/g' | cut -c1-240; }
healthy() { curl -fsS --retry 30 --retry-all-errors --retry-delay 2 --max-time 5 -o /dev/null http://127.0.0.1:4100/api/v1/health/live 2>/dev/null; }
undo() {
  local code=$?; [ -z "$DONE" ] || return 0; set +e
  echo "FAILED (code $code); going back"
  [ -f "$B/platform.env" ] && cat "$B/platform.env" > "$ENVF"
  if [ -n "$SWITCHED" ]; then
    pm2 logs zodo-calling-api --nostream --lines 40 --raw 2>/dev/null | filter | tail -25
    cp "$B/apps.config.cjs" "$CONF"; clean_pm2 delete zodo-calling-api >/dev/null 2>&1; clean_pm2 start "$CONF" >/dev/null; healthy && echo 'the old build answers again'; clean_pm2 save >/dev/null
  fi
  exit 1
}
trap undo EXIT
val() { sed -nE "s/^$1=//p" "$2" | tail -1 | tr -d '"\r' | tr -d "'"; }
put() { K="$2" V="$3" "$NODE" -e 'const fs=require("fs"),f=process.argv[1],k=process.env.K,v=process.env.V;const l=fs.readFileSync(f,"utf8").split("\n").filter(x=>!x.startsWith(k+"="));while(l.length&&l[l.length-1]==="")l.pop();l.push(k+"="+v,"");fs.writeFileSync(f,l.join("\n"))' "$1"; }
q() { sudo -n -u postgres psql -XAt -d ai_agent_platform -c "$1"; }

echo '== checks before starting'
[ -f "$R/apps/api/dist/main.js" ] || { echo 'the build is incomplete'; exit 1; }
[ "$(df -Pk / | awk 'NR==2{print $4}')" -gt 2000000 ] || { echo 'not enough disk'; exit 1; }
healthy; grep -q "cwd: '" "$CONF"
LIVE="select count(*) from call_sessions where \"disconnectedAt\" is null and \"createdAt\">now()-interval '1 hour'"
for i in $(seq 20); do [ "$(q "$LIVE")" = 0 ] && break; [ "$i" = 20 ] && { echo 'a call is still running; try again later'; exit 1; }; sleep 15; done
echo 'no call is running'
for i in $(seq 24); do [ "$(q "select count(*) from call_transcripts where status='PROCESSING' and \"updatedAt\">now()-interval '10 minutes'")" = 0 ] && break; sleep 10; done; echo 'no transcript is being written'
mkdir -p "$B"; cp -p "$ENVF" "$B/platform.env"; cp -p "$CONF" "$B/apps.config.cjs"

echo '== recording storage'
for k in ENDPOINT BUCKET ACCESS_KEY_ID SECRET_ACCESS_KEY; do v=$(val "RECORDING_S3_$k" "$CRM_ENV"); [ -n "$v" ] || { echo "storage setting $k is missing"; exit 1; }; put "$ENVF" "S3_$k" "$v"; done
region=$(val RECORDING_S3_REGION "$CRM_ENV"); put "$ENVF" S3_REGION "${region:-us-east-1}"
ln -sfn "$ENVF" "$R/.env"
(cd "$R/apps/api" && "$NODE" --env-file="$ENVF" - <<'J'
const fs = require('fs'), os = require('os'), path = require('path');
const { S3StorageProvider } = require('./dist/modules/storage/s3-storage.provider.js');
const e = process.env, settings = { 'storage.region': e.S3_REGION, 'storage.endpoint': e.S3_ENDPOINT, 'storage.bucket': e.S3_BUCKET, 'storage.accessKeyId': e.S3_ACCESS_KEY_ID, 'storage.secretAccessKey': e.S3_SECRET_ACCESS_KEY };
(async () => {
  const store = new S3StorageProvider({ get: (k) => settings[k] }), file = path.join(os.tmpdir(), `storage-check-${process.pid}`), size = 9 * 1024 * 1024, key = `organizations/storage-check/${Date.now()}.wav`;
  fs.writeFileSync(file, Buffer.alloc(size, 7));
  try {
    await store.upload({ key, body: fs.createReadStream(file), contentType: 'audio/wav', contentLength: size });
    const back = await store.download(key); if (back.body.length !== size || back.body[size - 1] !== 7) throw new Error('read back differs');
    await store.delete(key); console.log('a 9 MB test file was stored, read back and removed');
  } finally { fs.rmSync(file, { force: true }); }
})().catch((error) => { console.log('storage check failed:', error.name, error.$metadata?.httpStatusCode ?? ''); process.exit(1); });
J
)

echo '== switch to the new build'
(cd "$R" && "$NODE" node_modules/prisma/build/index.js migrate status --config prisma.config.ts > "$B/status.txt" 2>&1); grep -qi 'up to date' "$B/status.txt"; echo 'the database needs no change'
SWITCHED=1; sed -i -E "s#cwd: '[^']*'#cwd: '$R/apps/api'#" "$CONF"
clean_pm2 delete zodo-calling-api >/dev/null; clean_pm2 start "$CONF" >/dev/null; healthy; echo 'the new build answers'
X=https://agent-api.zodo.ca/api/v1/provisioning/crm/tenants/install-check/voice
v=$(curl -s -m 15 -X PUT -H 'Content-Type: application/json' -d '{"voice":"cedar"}' -H @<(echo "Authorization: Bearer $(val CRM_PROVISIONING_SECRET "$CRM_ENV")") "$X" | grep -oE 'TENANT_NOT_FOUND' | head -1 || true)
w=$(curl -s -m 15 -o /dev/null -w '%{http_code}' -X PUT -H 'Content-Type: application/json' -d '{"voice":"cedar"}' -H 'Authorization: Bearer wrong' "$X")
echo "voice setting: the CRM key answers ${v:-nothing}, a wrong key $w"; [ "$v" = TENANT_NOT_FOUND ]; [ "$w" = 401 ]
a=$(curl -sk -m 8 -o /dev/null -w '%{http_code}' --http1.1 -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' https://agent-api.zodo.ca/ws/twilio-media || true); echo "live audio address answers $a"; [ "$a" = 403 ]
sleep 45
pm2 jlist | "$NODE" -e 'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{let bad=0;for(const p of JSON.parse(s)){const e=p.pm2_env;console.log(p.name,e.status,"restarts",e.restart_time,Math.round(p.monit.memory/1048576)+" MB");if(p.name==="zodo-calling-api"&&(e.status!=="online"||e.restart_time>0))bad=1}process.exit(bad)})'
pm2 save >/dev/null; DONE=1; echo 'updated'

echo '== transcripts that could not be made before'
(cd "$R/apps/api" && "$NODE" --env-file="$ENVF" - <<'J'
const { Queue } = require('bullmq');
const { TRANSCRIPTION_QUEUE_NAME } = require('./dist/modules/transcription/transcription.types.js');
(async () => {
  const q = new Queue(TRANSCRIPTION_QUEUE_NAME, { connection: { url: process.env.REDIS_URL, maxRetriesPerRequest: null } });
  const failed = await q.getFailed(0, 20), waiting = await q.getDelayed(0, 20);
  for (const j of failed) await j.retry('failed').catch(() => undefined);
  for (const j of waiting) await j.promote().catch(() => undefined);
  console.log('tried again:', failed.length + waiting.length); process.exit(0);
})().catch((e) => { console.log('could not try again:', e.name); process.exit(0); });
J
) || true
sleep 60
q "select 'call '||to_char(o.\"createdAt\",'HH24:MI')||' | '||o.status||' | '||coalesce(o.\"durationSeconds\"::text,'-')||' s | recording '||coalesce((select r.status::text from call_recordings r where r.\"callId\"=o.\"callId\" limit 1),'-')||' | transcript '||coalesce((select t.status::text from call_transcripts t where t.\"callId\"=o.\"callId\" limit 1),'-')||' | summary '||(exists(select 1 from call_summaries s where s.\"callId\"=o.\"callId\")) from outbound_calls o order by o.\"createdAt\" desc limit 4" || true
q "select 'message to the CRM '||to_char(\"createdAt\",'HH24:MI:SS')||' | '||type||' | '||status||' | answer '||coalesce(\"lastStatusCode\"::text,'-') from webhook_deliveries order by \"createdAt\" desc limit 6" || true
pm2 logs zodo-calling-api --nostream --lines 80 --raw 2>/dev/null | grep -E '"level":(40|50|60)' | grep -v Billing | filter | tail -10 || true
df -h / | tail -1; echo finished
