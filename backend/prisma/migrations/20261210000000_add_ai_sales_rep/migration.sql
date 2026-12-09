-- AlterTable
ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "doNotContact" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "timezone" TEXT;

-- CreateTable
CREATE TABLE IF NOT EXISTS "AiRepSettings" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "mode" TEXT NOT NULL DEFAULT 'APPROVE_FIRST',
    "autoAssignNewLeads" BOOLEAN NOT NULL DEFAULT false,
    "knowledge" JSONB NOT NULL DEFAULT '{}',
    "emailSteps" INTEGER NOT NULL DEFAULT 4,
    "stepGapDays" JSONB NOT NULL DEFAULT '[0,3,7,12]',
    "quietStart" TEXT NOT NULL DEFAULT '09:00',
    "quietEnd" TEXT NOT NULL DEFAULT '18:00',
    "sendDays" JSONB NOT NULL DEFAULT '[1,2,3,4,5]',
    "maxPerLeadPerDay" INTEGER NOT NULL DEFAULT 1,
    "maxPerTenantPerDay" INTEGER NOT NULL DEFAULT 100,
    "allowPersonalEmails" BOOLEAN NOT NULL DEFAULT false,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiRepSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "AiRepEnrollment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "ownerUserId" TEXT NOT NULL,
    "ownerEmployeeId" TEXT,
    "enrolledByUserId" TEXT,
    "product" TEXT,
    "productReason" TEXT,
    "step" INTEGER NOT NULL DEFAULT 0,
    "nextActionType" TEXT,
    "nextActionAt" TIMESTAMP(3),
    "lastActionAt" TIMESTAMP(3),
    "lastInboundAt" TIMESTAMP(3),
    "pendingDraft" JSONB,
    "outcome" TEXT,
    "stopReason" TEXT,
    "failureCount" INTEGER NOT NULL DEFAULT 0,
    "leaseUntil" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiRepEnrollment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "AiRepEvent" (
    "id" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "channel" TEXT,
    "summary" TEXT NOT NULL,
    "metadata" JSONB,
    "emailId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiRepEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "AiRepSettings_tenantId_key" ON "AiRepSettings"("tenantId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ai_rep_enrollment_due_idx" ON "AiRepEnrollment"("status", "nextActionAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ai_rep_enrollment_tenant_status_idx" ON "AiRepEnrollment"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ai_rep_enrollment_tenant_lead_key" ON "AiRepEnrollment"("tenantId", "leadId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ai_rep_event_enrollment_idx" ON "AiRepEvent"("enrollmentId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ai_rep_event_tenant_idx" ON "AiRepEvent"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ai_rep_event_lead_idx" ON "AiRepEvent"("tenantId", "leadId");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AiRepEvent_enrollmentId_fkey') THEN
    ALTER TABLE "AiRepEvent" ADD CONSTRAINT "AiRepEvent_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "AiRepEnrollment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

