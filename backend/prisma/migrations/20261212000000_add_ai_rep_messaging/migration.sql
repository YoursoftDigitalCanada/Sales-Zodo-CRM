-- AI Sales Rep, Phase 3: WhatsApp and SMS (messaging connection, templates, messages, consent columns, settings).
-- Additive only: new tables, new columns with defaults.

-- AlterTable
ALTER TABLE "AiRepEnrollment" ADD COLUMN IF NOT EXISTS "messageDueAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "ai_rep_enrollment_message_due_idx" ON "AiRepEnrollment"("messageDueAt");

-- AlterTable
ALTER TABLE "AiRepSettings" ADD COLUMN IF NOT EXISTS "maxMessagesPerDay" INTEGER NOT NULL DEFAULT 200,
ADD COLUMN IF NOT EXISTS "maxMessagesPerLeadPerDay" INTEGER NOT NULL DEFAULT 2,
ADD COLUMN IF NOT EXISTS "messageEnd" TEXT NOT NULL DEFAULT '19:00',
ADD COLUMN IF NOT EXISTS "messageStart" TEXT NOT NULL DEFAULT '09:00',
ADD COLUMN IF NOT EXISTS "requireMessagingConsent" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN IF NOT EXISTS "smsEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "smsIndiaDltConfirmed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "whatsappEnabled" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "smsConsent" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "smsConsentAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "smsConsentSource" TEXT,
ADD COLUMN IF NOT EXISTS "whatsappConsent" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "whatsappConsentAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "whatsappConsentSource" TEXT;

-- CreateTable
CREATE TABLE IF NOT EXISTS "AiRepMessagingConnection" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "accountSid" TEXT,
    "authTokenEncrypted" TEXT,
    "smsFrom" TEXT,
    "whatsappFrom" TEXT,
    "messagingServiceSid" TEXT,
    "smsFailureCount" INTEGER NOT NULL DEFAULT 0,
    "whatsappFailureCount" INTEGER NOT NULL DEFAULT 0,
    "smsTransientCount" INTEGER NOT NULL DEFAULT 0,
    "smsTransientSince" TIMESTAMP(3),
    "whatsappTransientCount" INTEGER NOT NULL DEFAULT 0,
    "whatsappTransientSince" TIMESTAMP(3),
    "lastError" TEXT,
    "lastOkAt" TIMESTAMP(3),
    "lastHealthCheckAt" TIMESTAMP(3),
    "smsPausedNotifiedAt" TIMESTAMP(3),
    "smsResumedNotifiedAt" TIMESTAMP(3),
    "whatsappPausedNotifiedAt" TIMESTAMP(3),
    "whatsappResumedNotifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiRepMessagingConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "AiRepWhatsAppTemplate" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contentSid" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'en',
    "variables" JSONB NOT NULL DEFAULT '[]',
    "preview" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiRepWhatsAppTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "AiRepMessage" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "leadId" TEXT,
    "enrollmentId" TEXT,
    "channel" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "sentBy" TEXT NOT NULL DEFAULT 'AI',
    "kind" TEXT,
    "body" TEXT NOT NULL,
    "templateId" TEXT,
    "providerSid" TEXT,
    "idempotencyKey" TEXT,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "errorCode" TEXT,
    "fromNumber" TEXT NOT NULL,
    "toNumber" TEXT NOT NULL,
    "startUnconfirmed" BOOLEAN NOT NULL DEFAULT false,
    "answerAfter" TIMESTAMP(3),
    "handledAt" TIMESTAMP(3),
    "sentByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiRepMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "AiRepMessagingConnection_tenantId_key" ON "AiRepMessagingConnection"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ai_rep_messaging_sms_from_key" ON "AiRepMessagingConnection"("smsFrom");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ai_rep_messaging_whatsapp_from_key" ON "AiRepMessagingConnection"("whatsappFrom");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ai_rep_messaging_service_sid_key" ON "AiRepMessagingConnection"("messagingServiceSid");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ai_rep_wa_template_purpose_idx" ON "AiRepWhatsAppTemplate"("tenantId", "purpose", "active");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ai_rep_wa_template_tenant_sid_key" ON "AiRepWhatsAppTemplate"("tenantId", "contentSid");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "AiRepMessage_idempotencyKey_key" ON "AiRepMessage"("idempotencyKey");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ai_rep_message_lead_idx" ON "AiRepMessage"("tenantId", "leadId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ai_rep_message_tenant_dir_idx" ON "AiRepMessage"("tenantId", "direction", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ai_rep_message_status_idx" ON "AiRepMessage"("tenantId", "status", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ai_rep_message_tenant_idx" ON "AiRepMessage"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ai_rep_message_tenant_sid_key" ON "AiRepMessage"("tenantId", "providerSid");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AiRepMessage_leadId_fkey') THEN
    ALTER TABLE "AiRepMessage" ADD CONSTRAINT "AiRepMessage_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

