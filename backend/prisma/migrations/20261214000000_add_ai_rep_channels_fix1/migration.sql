-- AI Sales Rep channels, fix round 1 (additive only).
-- Which provider carried a message, so a send that was in flight during a provider switch is reconciled at the right one.
ALTER TABLE "AiRepMessage" ADD COLUMN IF NOT EXISTS "provider" TEXT NOT NULL DEFAULT 'TWILIO';
-- Webhooks refused for a wrong signature, per Meta number, so the owner is told the app secret is probably wrong.
ALTER TABLE "AiRepMetaConnection" ADD COLUMN IF NOT EXISTS "signatureRefusedAt" TIMESTAMP(3);
ALTER TABLE "AiRepMetaConnection" ADD COLUMN IF NOT EXISTS "signatureRefusedCount" INTEGER NOT NULL DEFAULT 0;
-- The greeting name chosen when AI calling was turned on, so Reconnect keeps it.
ALTER TABLE "AiRepSettings" ADD COLUMN IF NOT EXISTS "callGreeting" TEXT;
