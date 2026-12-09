-- AI Sales Rep channels, fix round 3 (additive only).
ALTER TABLE "AiRepVoiceConnection" ADD COLUMN IF NOT EXISTS "accountNotifiedAt" TIMESTAMP(3);
ALTER TABLE "AiRepVoiceConnection" ADD COLUMN IF NOT EXISTS "pausedAt" TIMESTAMP(3);
ALTER TABLE "AiRepMetaConnection" ADD COLUMN IF NOT EXISTS "phoneNumberIdSavedAt" TIMESTAMP(3);
