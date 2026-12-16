#!/usr/bin/env bash
# Read only. Everything that decides whether the calling app can be switched on safely. This log is public: no values that identify people or open anything.
set -uo pipefail
S="sudo -n"; P=/var/www/ai-agent-platform; E=$P/.env
val() { $S sed -nE "s/^$1=//p" $E | tail -1 | tr -d '"'"'"'\r'; }
echo '== ports and addresses'; for k in API_PORT API_HOST APP_URL NEXT_PUBLIC_APP_URL NEXT_PUBLIC_API_URL VOICE_WEBHOOK_BASE_URL API_CORS_ORIGINS OPENAI_REALTIME_MODEL NODE_ENV; do echo "$k=$(val $k)"; done
echo "redis database index: $(val REDIS_URL | sed -E 's#.*/([0-9]*)$#\1#; s#.*@.*#0#; s#redis:.*#0#')"
echo "database host: $(val DATABASE_URL | sed -E 's#.*@([^:/]+).*/([^?]+).*#\1 \2#')"
echo '== how the app manager starts it'
pm2 jlist | node -e 'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{for(const p of JSON.parse(s).filter(p=>/ai-agent/.test(p.name))){const e=p.pm2_env;console.log(p.name,e.pm_exec_path,JSON.stringify(e.args),e.exec_interpreter,e.pm_cwd,"env names:",Object.keys(e.env||{}).filter(k=>/^(PORT|API_|APP_|DATABASE|REDIS|TWILIO|OPENAI|NEXT|NODE_ENV|JWT|S3)/.test(k)).join(","))}})'
echo '== web server'; for f in $($S grep -lE 'agent(-api)?\.zodo\.ca' /etc/nginx/sites-enabled/*); do echo "-- $f"; $S grep -vE '^\s*#' $f | grep -E 'server_name|listen|location|proxy_pass|Upgrade|Connection|timeout|return' ; done
echo '== is each web port free'; for p in 3000 3005 4000 4005 4100 4540 4541; do ss -ltn "sport = :$p" | grep -q LISTEN && echo "$p busy" || echo "$p free"; done
q() { $S -u postgres psql -XAt -d ai_agent_platform -c "$1" 2>&1 | cut -c1-200; }
echo '== waiting work in the old database'
q "select 'organisations '||status||' '||count(*) from \"Organization\" group by status"
q "select 'campaigns '||status||' '||count(*) from campaigns group by status"
q "select 'follow-ups '||status||' '||count(*)||' oldest due '||coalesce(min(\"scheduledFor\")::date::text,'-') from automation_executions group by status"
q "select 'outbound calls '||status||' '||count(*) from outbound_calls group by status"
q "select 'phone numbers '||status||' '||count(*) from phone_numbers group by status"
q "select 'sms queue '||status||' '||count(*) from sms_queue group by status"
q "select 'failed database updates '||count(*) from _prisma_migrations where finished_at is null and rolled_back_at is null"
echo '== waiting work in redis'
R=$(val REDIS_URL); for n in outbound-campaigns follow-up-automations sms-communications stripe-billing central-usage analytics-aggregation; do echo "$n waiting $(redis-cli -u "$R" --no-auth-warning llen bull:$n:wait 2>/dev/null) delayed $(redis-cli -u "$R" --no-auth-warning zcard bull:$n:delayed 2>/dev/null) active $(redis-cli -u "$R" --no-auth-warning llen bull:$n:active 2>/dev/null)"; done
echo '== are the saved keys accepted (status only)'
echo "OpenAI models: $(curl -s -m 15 -o /dev/null -w '%{http_code}' -H @<(echo "Authorization: Bearer $(val OPENAI_API_KEY)") https://api.openai.com/v1/models)"
echo "OpenAI voice model: $(curl -s -m 15 -o /dev/null -w '%{http_code}' -H @<(echo "Authorization: Bearer $(val OPENAI_API_KEY)") https://api.openai.com/v1/models/$(val OPENAI_REALTIME_MODEL))"
echo "Twilio account: $(curl -s -m 15 -K <(echo "user = \"$(val TWILIO_ACCOUNT_SID):$(val TWILIO_AUTH_TOKEN)\"") "https://api.twilio.com/2010-04-01/Accounts/$(val TWILIO_ACCOUNT_SID).json" | grep -oE '"(status|type)": *("[a-zA-Z]+"|[0-9]+)' | tr '\n' ' ')"
echo '== system'; . /etc/os-release; echo "$PRETTY_NAME $(uname -m)"; ls -d /opt/node* ; id -un | sed 's/.*/ran as the deploy user/'
echo 'done: nothing was changed'
