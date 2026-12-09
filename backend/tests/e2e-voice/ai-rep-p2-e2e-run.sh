#!/usr/bin/env bash
# One command for the cross-system end-to-end run (task C7). Local only: throwaway databases, Redis db 11,
# a mocked telephony provider, mocked models and storage. See README.md.
#
#   backend/tests/e2e-voice/ai-rep-p2-e2e-run.sh            # run, then drop the throwaway databases and flush Redis db 11
#   KEEP_DBS=1 backend/tests/e2e-voice/ai-rep-p2-e2e-run.sh # keep them (re-runs reuse and migrate them)
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
BACKEND="$(cd "$HERE/../.." && pwd)"
PLATFORM="${AI_REP_P2_E2E_PLATFORM_REPO:-$(cd "$BACKEND/../../ai-agent-platform" && pwd)}"
PGUSER_NAME="${PGUSER:-$(whoami)}"
CRM_DB=zodo_p2_e2e_crm
PLATFORM_DB=zodo_p2_e2e_platform
REDIS_DB=11
PSQL=(psql -h localhost -U "$PGUSER_NAME" -v ON_ERROR_STOP=1 -q)

cleanup() {
  if [ "${KEEP_DBS:-0}" != "1" ]; then
    "${PSQL[@]}" -d postgres -c "drop database if exists $CRM_DB" -c "drop database if exists $PLATFORM_DB" || true
  fi
  redis-cli -n "$REDIS_DB" flushdb >/dev/null || true # only this db number
}
trap cleanup EXIT

[ "$(redis-cli -n "$REDIS_DB" dbsize)" = "0" ] || echo "note: redis db $REDIS_DB is not empty; it will be flushed (it is this run's own db number)"

for db in $CRM_DB $PLATFORM_DB; do
  "${PSQL[@]}" -d postgres -tc "select 1 from pg_database where datname='$db'" | grep -q 1 || "${PSQL[@]}" -d postgres -c "create database $db"
done
"${PSQL[@]}" -d $PLATFORM_DB -c "create extension if not exists vector"

export DATABASE_URL="postgresql://$PGUSER_NAME@localhost:5432/$CRM_DB?schema=public"
export AI_REP_P2_E2E_PLATFORM_DATABASE_URL="postgresql://$PGUSER_NAME@localhost:5432/$PLATFORM_DB?schema=public"
export AI_REP_P2_E2E=1
export AI_REP_P2_E2E_PLATFORM_DIR="$PLATFORM/apps/api"

( cd "$BACKEND" && npx prisma migrate deploy >/dev/null )
# The platform's migration history does not apply to an empty database (see the report, "platform migrations"),
# so its schema is pushed from schema.prisma instead.
( cd "$PLATFORM/apps/api" && DATABASE_URL="$AI_REP_P2_E2E_PLATFORM_DATABASE_URL" npx prisma db push --config ../../prisma.config.ts >/dev/null )

cd "$BACKEND"
npx jest tests/e2e-voice --runInBand "$@"
