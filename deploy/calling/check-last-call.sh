#!/usr/bin/env bash
# Read only. What happened to the newest calls in the calling app. No names, numbers, ids, texts or settings: this log is public.
set -uo pipefail
q() { sudo -n -u postgres psql -XAt -d ai_agent_platform -c "set default_transaction_read_only=on" -c "$1" 2>&1 | grep -v '^SET$' | cut -c1-260; }
clean() { sed -E 's/[[:alnum:]._%+-]+@[[:alnum:].-]+/<email>/g; s#(https?|wss?|postgres(ql)?|redis)://[^ "]+#<address>#g; s/\+?[0-9]{7,}/<number>/g; s/[0-9a-f]{8}-[0-9a-f-]{27}/<id>/g; s/\b(AC|CA|MZ|SK|PN)[0-9a-f]{32}\b/<sid>/g; s/sk-[A-Za-z0-9_-]+/<key>/g' | cut -c1-240; }
echo '== newest outbound calls'
q "select to_char(\"createdAt\",'HH24:MI:SS')||' | '||status||' | started '||coalesce(to_char(\"startedAt\",'HH24:MI:SS'),'-')||' | ended '||coalesce(to_char(\"endedAt\",'HH24:MI:SS'),'-')||' | error '||(\"lastError\" is not null) from outbound_calls where \"createdAt\">now()-interval '1 day' order by \"createdAt\" desc limit 6"
echo '== audio connections'
q "select to_char(\"createdAt\",'HH24:MI:SS')||' | '||status||' | connected '||coalesce(to_char(\"connectedAt\",'HH24:MI:SS'),'-')||' | disconnected '||coalesce(to_char(\"disconnectedAt\",'HH24:MI:SS'),'-') from call_sessions where \"createdAt\">now()-interval '1 day' order by \"createdAt\" desc limit 6"
echo '== recordings'
q "select to_char(\"createdAt\",'HH24:MI:SS')||' | '||status||' | '||coalesce(\"durationSeconds\"::text,'-')||' s | '||coalesce(\"fileSizeBytes\"::text,'-')||' bytes' from call_recordings where \"createdAt\">now()-interval '1 day' order by \"createdAt\" desc limit 6"
echo '== transcripts and summaries'
q "select to_char(\"createdAt\",'HH24:MI:SS')||' | '||status from call_transcripts where \"createdAt\">now()-interval '1 day' order by \"createdAt\" desc limit 6"
q "select 'summary made '||to_char(\"createdAt\",'HH24:MI:SS') from call_summaries where \"createdAt\">now()-interval '1 day' order by \"createdAt\" desc limit 6"
echo '== messages to the CRM'
q "select to_char(\"createdAt\",'HH24:MI:SS')||' | '||type||' | '||status||' | attempts '||attempts||' | answer '||coalesce(\"lastStatusCode\"::text,'-') from webhook_deliveries where \"createdAt\">now()-interval '1 day' order by \"createdAt\" desc limit 8"
echo '== settings present'
for k in S3_ENDPOINT S3_BUCKET S3_ACCESS_KEY_ID S3_SECRET_ACCESS_KEY REDIS_URL OPENAI_API_KEY; do if grep -qE "^$k=[\"']?[^\"' ]" /var/www/ai-agent-platform-shared/.env; then echo "$k set"; else echo "$k EMPTY"; fi; done
echo '== web server: call updates received (count by address and answer)'
sudo -n sh -c 'cat /var/log/nginx/*access*.log 2>/dev/null' | grep -E 'webhooks/twilio' | grep -E "$(date -u +%d/%b/%Y)|$(date +%d/%b/%Y)" | awk '{u=$7; sub(/\?.*/,"",u); print u,$9}' | sort | uniq -c
echo '== warnings from the calling service'
pm2 logs zodo-calling-api --nostream --lines 400 --raw 2>/dev/null | grep -iE 'warn|error|fail' | clean | tail -25
pm2 jlist | node -e 'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{const p=JSON.parse(s).find(p=>p.name==="zodo-calling-api");console.log(p.pm2_env.status,"restarts",p.pm2_env.restart_time,Math.round(p.monit.memory/1048576)+" MB")})'
df -h / | tail -1; date -u; echo 'done: nothing was changed'
