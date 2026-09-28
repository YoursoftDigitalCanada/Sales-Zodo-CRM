ALTER TYPE "EmailStatus" ADD VALUE IF NOT EXISTS 'PROCESSING';

ALTER TABLE "Email"
  ADD COLUMN IF NOT EXISTS "claimedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "claimedBy" TEXT,
  ADD COLUMN IF NOT EXISTS "processingStartedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "lastError" TEXT,
  ADD COLUMN IF NOT EXISTS "sendAttempts" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS "Email_processingStartedAt_idx"
  ON "Email"("processingStartedAt");

CREATE INDEX IF NOT EXISTS "Email_status_scheduledFor_processingStartedAt_idx"
  ON "Email"("status", "scheduledFor", "processingStartedAt");
