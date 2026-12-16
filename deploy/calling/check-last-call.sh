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
q "select to_char(\"updatedAt\",'HH24:MI:SS')||' | '||status||' | words '||coalesce(\"wordCount\"::text,'-')||' | '||coalesce(left(\"failureReason\",200),'') from call_transcripts where \"createdAt\">now()-interval '1 day' order by \"createdAt\" desc limit 6" | clean
q "select 'lines said '||count(*)||' | '||m.\"senderType\" from \"Message\" m where m.\"createdAt\">now()-interval '3 hours' group by m.\"senderType\"" | clean
echo '== messages to the CRM'
q "select to_char(\"createdAt\",'HH24:MI:SS')||' | '||type||' | '||status||' | attempts '||attempts||' | answer '||coalesce(\"lastStatusCode\"::text,'-') from webhook_deliveries where \"createdAt\">now()-interval '1 day' order by \"createdAt\" desc limit 8"
echo '== settings present'
for k in S3_ENDPOINT S3_BUCKET S3_ACCESS_KEY_ID S3_SECRET_ACCESS_KEY REDIS_URL OPENAI_API_KEY; do if grep -qE "^$k=[\"']?[^\"' ]" /var/www/ai-agent-platform-shared/.env; then echo "$k set"; else echo "$k EMPTY"; fi; done
echo '== why recordings failed'
q "select to_char(\"createdAt\",'HH24:MI:SS')||' | '||action||' | '||coalesce(metadata->>'reason','') from \"AuditEvent\" where action in ('recording.failed','recording.uploaded','recording.completed','transcript.failed') and \"createdAt\">now()-interval '1 day' order by \"createdAt\" desc limit 12" | clean
q "select 'table '||tablename from pg_tables where tablename ilike '%audit%'"
echo '== recording files still on the server (size and time only)'
find /tmp /var/tmp -maxdepth 3 -path '*ai-agent-platform-recordings/*' -type f -printf '%s bytes %TH:%TM %f\n' 2>/dev/null | sed -E 's/[0-9a-f]{8}-[0-9a-f-]{27}/<id>/g' | tail -10
echo '== kind of storage'; grep -E '^S3_(ENDPOINT|REGION)=' /var/www/ai-agent-platform-shared/.env | sed -E 's#https?://##; s/=.*\.([a-z0-9-]+\.[a-z]+).*/ ends with \1/'
df -h / | tail -1; date -u; echo 'done: nothing was changed'
