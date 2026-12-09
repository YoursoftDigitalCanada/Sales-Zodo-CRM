-- AlterTable
ALTER TABLE "AiRepEnrollment" ADD COLUMN IF NOT EXISTS "callAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "phoneBad" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "planStep" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "AiRepSettings" ADD COLUMN IF NOT EXISTS "callDays" JSONB NOT NULL DEFAULT '[1,2,3,4,5]',
ADD COLUMN IF NOT EXISTS "callEnd" TEXT NOT NULL DEFAULT '17:30',
ADD COLUMN IF NOT EXISTS "callStart" TEXT NOT NULL DEFAULT '09:30',
ADD COLUMN IF NOT EXISTS "callsEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "maxCallAttempts" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN IF NOT EXISTS "maxCallsPerDay" INTEGER NOT NULL DEFAULT 50,
ADD COLUMN IF NOT EXISTS "plan" JSONB,
ADD COLUMN IF NOT EXISTS "voiceAgentId" TEXT;

-- CreateTable
CREATE TABLE IF NOT EXISTS "AiRepVoiceConnection" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "baseUrl" TEXT NOT NULL,
    "apiKeyEncrypted" TEXT NOT NULL,
    "webhookSecretEncrypted" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "failureCount" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "lastOkAt" TIMESTAMP(3),
    "lastHealthCheckAt" TIMESTAMP(3),
    "pausedNotifiedAt" TIMESTAMP(3),
    "resumedNotifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiRepVoiceConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "AiRepCall" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "idempotencyKey" TEXT NOT NULL,
    "platformCallId" TEXT,
    "toNumber" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DIALING',
    "salesOutcome" TEXT,
    "callbackAt" TIMESTAMP(3),
    "durationSeconds" INTEGER,
    "summary" TEXT,
    "nextAction" TEXT,
    "sentiment" TEXT,
    "transcript" JSONB,
    "hasRecording" BOOLEAN NOT NULL DEFAULT false,
    "resultHandledAt" TIMESTAMP(3),
    "startUnconfirmed" BOOLEAN NOT NULL DEFAULT false,
    "closedByTimeout" BOOLEAN NOT NULL DEFAULT false,
    "unknownStarts" INTEGER NOT NULL DEFAULT 0,
    "transcriptShortened" BOOLEAN NOT NULL DEFAULT false,
    "salesCallId" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiRepCall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "AiRepSuppression" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "source" TEXT,
    "platformNotifiedAt" TIMESTAMP(3),
    "platformAttempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiRepSuppression_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "AiRepWebhookEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiRepWebhookEvent_pkey" PRIMARY KEY ("tenantId","id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "AiRepVoiceConnection_tenantId_key" ON "AiRepVoiceConnection"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "AiRepCall_idempotencyKey_key" ON "AiRepCall"("idempotencyKey");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ai_rep_call_lead_idx" ON "AiRepCall"("tenantId", "leadId", "startedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ai_rep_call_enrollment_idx" ON "AiRepCall"("enrollmentId", "startedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ai_rep_call_tenant_idx" ON "AiRepCall"("tenantId", "startedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ai_rep_call_status_idx" ON "AiRepCall"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ai_rep_suppression_tenant_channel_value_key" ON "AiRepSuppression"("tenantId", "channel", "value");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ai_rep_webhook_event_tenant_idx" ON "AiRepWebhookEvent"("tenantId", "receivedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ai_rep_webhook_event_received_idx" ON "AiRepWebhookEvent"("receivedAt");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AiRepCall_enrollmentId_fkey') THEN
    ALTER TABLE "AiRepCall" ADD CONSTRAINT "AiRepCall_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "AiRepEnrollment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;


-- CreateIndex
CREATE INDEX IF NOT EXISTS "ai_rep_suppression_pending_idx" ON "AiRepSuppression"("reason", "platformNotifiedAt");

-- AddForeignKey (lets the calls list filter by the lead's access in one query)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AiRepCall_leadId_fkey') THEN
    ALTER TABLE "AiRepCall" ADD CONSTRAINT "AiRepCall_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
