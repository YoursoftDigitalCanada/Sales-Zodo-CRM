-- AI Sales Rep channels, fix round 2 (additive only).
-- The last time a correctly signed Meta webhook arrived for a number (written only after the signature verified).
ALTER TABLE "AiRepMetaConnection" ADD COLUMN IF NOT EXISTS "lastVerifiedWebhookAt" TIMESTAMP(3);
-- This CRM received keys from the calling platform for the business: only then may lost keys be re-issued automatically.
ALTER TABLE "AiRepSettings" ADD COLUMN IF NOT EXISTS "callingProvisionedAt" TIMESTAMP(3);
