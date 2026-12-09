-- AI Sales Rep Phase 4 part C: the Results tab (additive only).
ALTER TABLE "AiRepSettings" ADD COLUMN IF NOT EXISTS "reportSettings" JSONB;
CREATE INDEX IF NOT EXISTS "ai_rep_meeting_enrollment_idx" ON "AiRepMeeting"("tenantId", "enrollmentId");
