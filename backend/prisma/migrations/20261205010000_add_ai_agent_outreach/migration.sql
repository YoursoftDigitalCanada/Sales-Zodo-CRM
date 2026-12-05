-- AI agent: follow-up sequences and the do-not-email list.
CREATE TABLE IF NOT EXISTS "AiFollowUpSequence" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "recipientEmail" TEXT NOT NULL,
    "createdByEmployeeId" TEXT,
    "mailboxOwnerUserId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "stopReason" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stoppedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AiFollowUpSequence_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ai_followup_seq_tenant_status_idx" ON "AiFollowUpSequence"("tenantId", "status");
CREATE INDEX IF NOT EXISTS "ai_followup_seq_tenant_lead_idx" ON "AiFollowUpSequence"("tenantId", "leadId");
CREATE INDEX IF NOT EXISTS "ai_followup_seq_tenant_email_idx" ON "AiFollowUpSequence"("tenantId", "recipientEmail");

CREATE TABLE IF NOT EXISTS "AiFollowUpStep" (
    "id" TEXT NOT NULL,
    "sequenceId" TEXT NOT NULL,
    "stepNumber" INTEGER NOT NULL,
    "emailId" TEXT NOT NULL,
    "scheduledFor" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AiFollowUpStep_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AiFollowUpStep_sequenceId_fkey" FOREIGN KEY ("sequenceId") REFERENCES "AiFollowUpSequence"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "AiFollowUpStep_emailId_key" ON "AiFollowUpStep"("emailId");
CREATE INDEX IF NOT EXISTS "ai_followup_step_sequence_idx" ON "AiFollowUpStep"("sequenceId");

CREATE TABLE IF NOT EXISTS "EmailSuppression" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "source" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EmailSuppression_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "email_suppression_tenant_email_key" ON "EmailSuppression"("tenantId", "email");
