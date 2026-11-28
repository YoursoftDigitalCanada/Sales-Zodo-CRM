CREATE TABLE "ProspectingCampaign" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "ownerEmployeeId" TEXT NOT NULL,
  "criteria" JSONB NOT NULL,
  "contextSnapshot" JSONB NOT NULL,
  "maxCandidates" INTEGER NOT NULL,
  "maxPaidLookups" INTEGER NOT NULL,
  "maxCredits" DECIMAL(10,1) NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProspectingCampaign_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProspectingCampaign_status_check" CHECK ("status" IN ('DRAFT', 'ARCHIVED')),
  CONSTRAINT "ProspectingCampaign_limits_check" CHECK ("maxCandidates" BETWEEN 1 AND 200 AND "maxPaidLookups" BETWEEN 0 AND "maxCandidates" AND "maxCredits" BETWEEN 0 AND 10000)
);
CREATE UNIQUE INDEX "ProspectingCampaign_tenantId_idempotencyKey_key" ON "ProspectingCampaign"("tenantId", "idempotencyKey");
CREATE UNIQUE INDEX "ProspectingCampaign_id_tenantId_key" ON "ProspectingCampaign"("id", "tenantId");
CREATE INDEX "ProspectingCampaign_tenantId_createdAt_idx" ON "ProspectingCampaign"("tenantId", "createdAt");
ALTER TABLE "ProspectingCampaign" ADD CONSTRAINT "ProspectingCampaign_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE TABLE "ProspectingCandidate" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "campaignId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "company" TEXT NOT NULL,
  "email" TEXT,
  "reason" TEXT NOT NULL,
  "sourceUrl" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "reviewedById" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProspectingCandidate_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProspectingCandidate_status_check" CHECK ("status" IN ('PENDING', 'APPROVED', 'REJECTED', 'DUPLICATE'))
);
CREATE INDEX "ProspectingCandidate_tenantId_campaignId_status_idx" ON "ProspectingCandidate"("tenantId", "campaignId", "status");
ALTER TABLE "ProspectingCandidate" ADD CONSTRAINT "ProspectingCandidate_campaignId_tenantId_fkey" FOREIGN KEY ("campaignId", "tenantId") REFERENCES "ProspectingCampaign"("id", "tenantId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProspectingCandidate" ADD CONSTRAINT "ProspectingCandidate_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE TABLE "ProspectingProviderCredential" (
  "tenantId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "apiKeyEncrypted" TEXT NOT NULL,
  "verifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProspectingProviderCredential_pkey" PRIMARY KEY ("tenantId")
);
ALTER TABLE "ProspectingProviderCredential" ADD CONSTRAINT "ProspectingProviderCredential_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
