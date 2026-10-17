ALTER TABLE "Contract"
  ADD COLUMN "signingTokenHash" TEXT,
  ADD COLUMN "signingTokenEncrypted" TEXT,
  ADD COLUMN "signingRecipientEmail" TEXT,
  ADD COLUMN "signingExpiresAt" TIMESTAMP(3),
  ADD COLUMN "signingEmailSentAt" TIMESTAMP(3),
  ADD COLUMN "signingStatus" TEXT,
  ADD COLUMN "signingProcessingAt" TIMESTAMP(3),
  ADD COLUMN "signingSnapshot" JSONB,
  ADD COLUMN "sentFileId" TEXT,
  ADD COLUMN "signerName" TEXT,
  ADD COLUMN "signingConsentAt" TIMESTAMP(3),
  ADD COLUMN "signerIpHash" TEXT,
  ADD COLUMN "signerUserAgent" TEXT,
  ADD COLUMN "signedFileId" TEXT,
  ADD COLUMN "signedPdfChecksum" TEXT;

CREATE UNIQUE INDEX "Contract_signingTokenHash_key" ON "Contract"("signingTokenHash");
