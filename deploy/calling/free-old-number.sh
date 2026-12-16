#!/usr/bin/env bash
# Takes one phone number away from the old June account in the calling app, the same way the app releases a number itself:
# the record and its calls stay, only the number is given up. The number is not written here because this log is public.
set -euo pipefail
cd /tmp
DIR="$HOME/calling-db-backup"; mkdir -p "$DIR"; chmod 700 "$DIR"
DUMP="$DIR/before-freeing-number-$(date -u +%Y%m%dT%H%M%SZ).dump"
echo '== backup'
(umask 077; sudo -n -u postgres pg_dump --format=custom ai_agent_platform > "$DUMP" < /dev/null)
echo "database copy holds $(pg_restore --list "$DUMP" | grep -c 'TABLE DATA') tables, $(du -h "$DUMP" | cut -f1)"
echo '== free the number'
sudo -n -u postgres psql -X -q -v ON_ERROR_STOP=1 -d ai_agent_platform <<'SQL'
BEGIN;
SET LOCAL lock_timeout = '10s';
DO $$
DECLARE target text; org text; n int; linked_before int; linked_after int; all_before int; all_after int; other_before int; other_after int;
BEGIN
  SELECT count(*), min(p.id), min(p."organizationId") INTO n, target, org
    FROM phone_numbers p JOIN "Organization" o ON o.id = p."organizationId"
   WHERE p."phoneNumber" LIKE '+%73' AND p."deletedAt" IS NULL AND p."twilioAccountSid" IS NULL AND o."externalTenantId" IS NULL;
  IF n <> 1 THEN RAISE EXCEPTION 'expected exactly one matching number, found %', n; END IF;
  SELECT count(*) INTO linked_before FROM calls WHERE "phoneNumberId" = target;
  SELECT count(*) INTO all_before FROM calls;
  SELECT count(*) INTO other_before FROM phone_numbers WHERE status = 'ACTIVE' AND "deletedAt" IS NULL AND id <> target;
  UPDATE phone_numbers SET status = 'INACTIVE', "agentId" = NULL, "deletedAt" = now() AT TIME ZONE 'UTC', "updatedAt" = now() AT TIME ZONE 'UTC',
         "phoneNumber" = "phoneNumber" || '~released~' || id, "twilioSid" = NULL
   WHERE id = target;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'changed % records instead of one', n; END IF;
  SELECT count(*) INTO linked_after FROM calls WHERE "phoneNumberId" = target;
  SELECT count(*) INTO all_after FROM calls;
  SELECT count(*) INTO other_after FROM phone_numbers WHERE status = 'ACTIVE' AND "deletedAt" IS NULL AND id <> target;
  IF linked_before <> linked_after OR all_before <> all_after OR other_before <> other_after THEN RAISE EXCEPTION 'something else changed'; END IF;
  SELECT count(*) INTO n FROM phone_numbers WHERE "phoneNumber" LIKE '+%73';
  IF n <> 0 THEN RAISE EXCEPTION 'the number is still held'; END IF;
  RAISE NOTICE 'number freed; calls kept: % on this number, % in all; other active numbers: %', linked_after, all_after, other_after;
END $$;
COMMIT;
SQL
echo '== service'
curl -sS -m 10 -o /dev/null -w 'calling service answers %{http_code}\n' http://127.0.0.1:4100/api/v1/health/live
echo 'number freed'
