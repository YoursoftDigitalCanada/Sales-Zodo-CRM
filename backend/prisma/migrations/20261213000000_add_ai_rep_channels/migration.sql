-- AI Sales Rep channels: Meta WhatsApp (Cloud API) connection per tenant, provider choice, Meta template columns.
-- Additive only: one new table, new columns with defaults.
-- AlterTable
ALTER TABLE "AiRepMessagingConnection" ADD COLUMN IF NOT EXISTS "whatsappProvider" TEXT NOT NULL DEFAULT 'TWILIO';

-- AlterTable
ALTER TABLE "AiRepWhatsAppTemplate" ADD COLUMN IF NOT EXISTS "provider" TEXT NOT NULL DEFAULT 'TWILIO',
ADD COLUMN IF NOT EXISTS "providerStatus" TEXT,
ADD COLUMN IF NOT EXISTS "syncedAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "variableCount" INTEGER;

-- CreateTable
CREATE TABLE IF NOT EXISTS "AiRepMetaConnection" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "wabaId" TEXT NOT NULL,
    "phoneNumberId" TEXT NOT NULL,
    "displayNumber" TEXT,
    "accessTokenEncrypted" TEXT NOT NULL,
    "appSecretEncrypted" TEXT NOT NULL,
    "verifyToken" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NOT_VERIFIED',
    "lastVerifiedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiRepMetaConnection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "AiRepMetaConnection_tenantId_key" ON "AiRepMetaConnection"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ai_rep_meta_phone_number_id_key" ON "AiRepMetaConnection"("phoneNumberId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ai_rep_meta_verify_token_key" ON "AiRepMetaConnection"("verifyToken");

