-- Required by the SaaS lead-field data backfill on clean databases.
ALTER TABLE "Lead"
ADD COLUMN IF NOT EXISTS "workTimeline" TEXT,
ADD COLUMN IF NOT EXISTS "serviceType" TEXT;
