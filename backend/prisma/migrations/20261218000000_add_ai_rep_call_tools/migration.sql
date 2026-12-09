-- AI Sales Rep Phase 4 part B: the AI looks things up during a call (additive only).
-- The meeting times offered during one call, and an index so a tool request finds its call without scanning.

ALTER TABLE "AiRepCall" ADD COLUMN IF NOT EXISTS "offeredSlots" JSONB;

CREATE INDEX IF NOT EXISTS "ai_rep_call_platform_idx" ON "AiRepCall"("tenantId", "platformCallId");
