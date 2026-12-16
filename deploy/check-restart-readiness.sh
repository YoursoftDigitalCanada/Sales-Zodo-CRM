#!/usr/bin/env bash
# Read only. Server size, and what the installed calling app has. Setting names only, never values.
set -uo pipefail
S="sudo -n"; P=/var/www/ai-agent-platform
echo '== machine'; uptime; nproc; free -h; df -h / | tail -1
pm2 jlist | node -e 'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{for(const p of JSON.parse(s))console.log(p.name,p.pm2_env.status,p.pm2_env.pm_cwd,p.pm2_env.restart_time)})'
echo '== calling app'; ls -la $P | awk '{print $1,$3,$6,$7,$8,$9}'; $S git -C $P log -2 --format='%h %cd %s' --date=short 2>&1 | head -3
for d in apps/api/dist apps/web/.next node_modules; do [ -e $P/$d ] && echo "has $d" || echo "missing $d"; done
/usr/local/bin/node -v; pnpm -v; echo '== settings present (names only)'
for f in $($S find $P -maxdepth 4 -name '.env*' -not -path '*/node_modules/*' -type f); do echo "-- $f"; $S awk -F= '/^[A-Z0-9_]+=/{v=substr($0,index($0,"=")+1); gsub(/["\047 ]/,"",v); printf "%s:%s  ",$1,(v==""?"EMPTY":(tolower(v)~/change|replace|your|example|placeholder|xxx/?"PLACEHOLDER":"set"))}' $f; echo; done
echo '== CRM side'; for k in AI_VOICE_PLATFORM_URL CRM_PROVISIONING_SECRET; do $S grep -qE "^$k=.+" /var/www/sales-zodo-crm/backend/.env && echo "$k set" || echo "$k missing"; done
echo '== calling database'; $S -u postgres psql -XAt -d ai_agent_platform -c "select 'migrations applied: '||count(*)||', newest '||max(migration_name) from _prisma_migrations where finished_at is not null" -c "select relname||': '||n_live_tup from pg_stat_user_tables where n_live_tup>0 order by n_live_tup desc limit 25" 2>&1 | cut -c1-160
echo '== web addresses'; $S grep -rhE 'server_name|proxy_pass' /etc/nginx/sites-enabled 2>/dev/null | grep -A2 agent | sort -u
echo 'done: nothing was changed'
