ALTER TABLE "Contract"
  ADD COLUMN "declinedAt" TIMESTAMP(3),
  ADD COLUMN "declinedByRole" TEXT,
  ADD COLUMN "declinedByEmail" TEXT,
  ADD COLUMN "declinedByUserId" TEXT,
  ADD COLUMN "declineReason" TEXT;
