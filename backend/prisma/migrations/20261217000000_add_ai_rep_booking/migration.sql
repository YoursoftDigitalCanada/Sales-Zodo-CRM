-- AI Sales Rep Phase 4 part A: meeting booking (additive only).
-- New columns, two new tables, and one database rule: two BOOKED meetings of the same owner can never overlap.

ALTER TABLE "AiRepEnrollment" ADD COLUMN IF NOT EXISTS "bookingAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "AiRepEnrollment" ADD COLUMN IF NOT EXISTS "offerChannel" TEXT;
ALTER TABLE "AiRepEnrollment" ADD COLUMN IF NOT EXISTS "offeredSlots" JSONB;

ALTER TABLE "AiRepSettings" ADD COLUMN IF NOT EXISTS "bookingEnabled" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "AiRepAvailability" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "workingDays" JSONB NOT NULL DEFAULT '[1,2,3,4,5]',
    "startTime" TEXT NOT NULL DEFAULT '09:00',
    "endTime" TEXT NOT NULL DEFAULT '17:00',
    "meetingMinutes" INTEGER NOT NULL DEFAULT 30,
    "bufferMinutes" INTEGER NOT NULL DEFAULT 15,
    "minNoticeHours" INTEGER NOT NULL DEFAULT 4,
    "maxDaysAhead" INTEGER NOT NULL DEFAULT 14,
    "meetingTitle" TEXT NOT NULL DEFAULT 'Intro call',
    "bookingToken" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiRepAvailability_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AiRepMeeting" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "ownerEmployeeId" TEXT,
    "leadId" TEXT,
    "enrollmentId" TEXT,
    "calendarEventId" TEXT,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'BOOKED',
    "source" TEXT NOT NULL,
    "channel" TEXT,
    "guestName" TEXT NOT NULL,
    "guestEmail" TEXT,
    "guestPhone" TEXT,
    "guestTimezone" TEXT,
    "note" TEXT,
    "manageToken" TEXT NOT NULL,
    "confirmedAt" TIMESTAMP(3),
    "reminder24SentAt" TIMESTAMP(3),
    "reminder1SentAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelledBy" TEXT,
    "rescheduledCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiRepMeeting_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ai_rep_availability_tenant_user_key" ON "AiRepAvailability"("tenantId", "userId");
CREATE UNIQUE INDEX IF NOT EXISTS "ai_rep_availability_token_key" ON "AiRepAvailability"("bookingToken");
CREATE INDEX IF NOT EXISTS "ai_rep_meeting_owner_idx" ON "AiRepMeeting"("tenantId", "ownerUserId", "startsAt");
CREATE INDEX IF NOT EXISTS "ai_rep_meeting_lead_idx" ON "AiRepMeeting"("tenantId", "leadId", "startsAt");
CREATE INDEX IF NOT EXISTS "ai_rep_meeting_due_idx" ON "AiRepMeeting"("status", "startsAt");
CREATE UNIQUE INDEX IF NOT EXISTS "ai_rep_meeting_manage_token_key" ON "AiRepMeeting"("manageToken");

-- The double-booking guarantee. Prisma does not model exclusion constraints, so this lives only in the migration (it is
-- ignored by the schema comparison). Times are stored in UTC, so a plain timestamp range is exact. btree_gist lets a
-- text column take part in the constraint (a trusted extension on PostgreSQL 13 and later).
-- The extension may be missing for a role that cannot install it. Then the migration still succeeds without the rule: the
-- advisory lock and the re-check inside it still prevent double booking, the state is written on the table as a comment, and
-- the application logs one warning at startup. Install btree_gist as a superuser, then run `npm run booking:add-overlap-rule`.
DO $$
BEGIN
    BEGIN
        CREATE EXTENSION IF NOT EXISTS btree_gist;
    EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'ai-rep booking: btree_gist could not be installed (%). The database overlap rule is NOT installed.', SQLERRM;
    END;
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'btree_gist') THEN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_rep_meeting_no_overlap') THEN
            ALTER TABLE "AiRepMeeting"
                ADD CONSTRAINT "ai_rep_meeting_no_overlap"
                EXCLUDE USING gist ("tenantId" WITH =, "ownerUserId" WITH =, tsrange("startsAt", "endsAt") WITH &&)
                WHERE ("status" = 'BOOKED');
        END IF;
        COMMENT ON TABLE "AiRepMeeting" IS 'ai-rep booking: overlap rule installed';
    ELSE
        COMMENT ON TABLE "AiRepMeeting" IS 'ai-rep booking: overlap rule MISSING (btree_gist not installed); run npm run booking:add-overlap-rule';
    END IF;
END $$;

-- Daily counters that cap the messages sent about meetings (per recipient address and per booking link).
CREATE TABLE IF NOT EXISTS "AiRepNoticeCap" (
    "tenantId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiRepNoticeCap_pkey" PRIMARY KEY ("tenantId", "scope", "key", "day")
);
