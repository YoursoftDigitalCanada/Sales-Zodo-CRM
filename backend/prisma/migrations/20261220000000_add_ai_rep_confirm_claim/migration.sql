-- Meeting confirmations: a claim (confirmedAt) is kept apart from "really sent" (confirmSentAt), so a failed or interrupted send can be retried.
ALTER TABLE "AiRepMeeting" ADD COLUMN IF NOT EXISTS "confirmSentAt" TIMESTAMP(3);
ALTER TABLE "AiRepMeeting" ADD COLUMN IF NOT EXISTS "confirmAttempts" INTEGER NOT NULL DEFAULT 0;
-- Every confirmation recorded before this change counts as sent.
UPDATE "AiRepMeeting" SET "confirmSentAt" = "confirmedAt" WHERE "confirmedAt" IS NOT NULL AND "confirmSentAt" IS NULL;
