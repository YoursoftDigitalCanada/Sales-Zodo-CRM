-- Proposal and signed-contract storage existed in long-lived databases before
-- it was captured in migrations. Bootstrap the original shape so the next
-- migration can safely add Sales CRM relationships.
DO $$
BEGIN
  CREATE TYPE "ProposalStatus" AS ENUM ('DRAFT', 'GENERATED', 'SENT', 'VIEWED', 'ACCEPTED', 'DECLINED', 'EXPIRED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "Proposal" (
  "id" TEXT NOT NULL,
  "proposalNumber" TEXT NOT NULL,
  "status" "ProposalStatus" NOT NULL DEFAULT 'DRAFT',
  "leadId" TEXT NOT NULL,
  "quoteId" TEXT NOT NULL,
  "roofEstimateId" TEXT,
  "customMessageToClient" TEXT,
  "coverPageHtml" TEXT,
  "scopeOfWork" TEXT,
  "termsAndConditions" TEXT,
  "pdfUrl" TEXT,
  "pdfGeneratedAt" TIMESTAMP(3),
  "publicToken" TEXT,
  "signedAt" TIMESTAMP(3),
  "signedByName" TEXT,
  "signatureData" TEXT,
  "initials" TEXT,
  "signerIpAddress" TEXT,
  "lastViewedAt" TIMESTAMP(3),
  "viewCount" INTEGER NOT NULL DEFAULT 0,
  "deliveryMethod" TEXT,
  "tenantId" TEXT NOT NULL,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "sentAt" TIMESTAMP(3),

  CONSTRAINT "Proposal_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Proposal_leadId_fkey"
    FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Proposal_quoteId_fkey"
    FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Proposal_roofEstimateId_fkey"
    FOREIGN KEY ("roofEstimateId") REFERENCES "RoofEstimate"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "Proposal_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Proposal_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "Proposal_publicToken_key" ON "Proposal"("publicToken");
CREATE UNIQUE INDEX IF NOT EXISTS "Proposal_tenantId_proposalNumber_key"
ON "Proposal"("tenantId", "proposalNumber");
CREATE INDEX IF NOT EXISTS "Proposal_tenantId_idx" ON "Proposal"("tenantId");
CREATE INDEX IF NOT EXISTS "Proposal_leadId_idx" ON "Proposal"("leadId");
CREATE INDEX IF NOT EXISTS "Proposal_quoteId_idx" ON "Proposal"("quoteId");
CREATE INDEX IF NOT EXISTS "Proposal_status_idx" ON "Proposal"("status");

CREATE TABLE IF NOT EXISTS "SignedContract" (
  "id" TEXT NOT NULL,
  "proposalId" TEXT NOT NULL,
  "leadId" TEXT NOT NULL,
  "clientId" TEXT,
  "fullLegalName" TEXT NOT NULL,
  "signatureImage" TEXT NOT NULL,
  "initials" TEXT NOT NULL,
  "dateSigned" TIMESTAMP(3) NOT NULL,
  "ipAddress" TEXT NOT NULL,
  "signedPdfUrl" TEXT,
  "tenantId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "SignedContract_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SignedContract_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "SignedContract_proposalId_idx" ON "SignedContract"("proposalId");
CREATE INDEX IF NOT EXISTS "SignedContract_tenantId_idx" ON "SignedContract"("tenantId");
