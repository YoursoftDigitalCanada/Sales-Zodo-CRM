#!/usr/bin/env bash
# Read only. Which kind of account holds each phone number in the calling app. Only the last two digits are shown: this log is public.
set -uo pipefail
q() { sudo -n -u postgres psql -XAt -d ai_agent_platform -c "$1" 2>&1 | cut -c1-220; }
echo '== phone numbers'
q "select 'ends '||right(split_part(p.\"phoneNumber\",'~',1),2)||' | '||p.status||' | removed '||(p.\"deletedAt\" is not null)||' | shared account '||(p.\"twilioAccountSid\" is null)||' | CRM business '||(o.\"externalTenantId\" is not null)||' | account '||o.status||' | added '||p.\"createdAt\"::date||' | last call '||coalesce((select max(c.\"createdAt\")::date::text from calls c where c.\"organizationId\"=o.id),'never')||' | calls '||(select count(*) from calls c where c.\"organizationId\"=o.id) from phone_numbers p left join \"Organization\" o on o.id=p.\"organizationId\""
echo '== businesses set up from the CRM'; q "select count(*)||' '||coalesce(string_agg(status::text,','),'') from \"Organization\" where \"externalTenantId\" is not null"
echo '== service'; pm2 jlist | node -e 'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{const p=JSON.parse(s).find(p=>p.name==="zodo-calling-api");console.log(p.pm2_env.status,"restarts",p.pm2_env.restart_time,Math.round(p.monit.memory/1048576)+" MB")})'; free -m | head -2
echo 'done: nothing was changed'
