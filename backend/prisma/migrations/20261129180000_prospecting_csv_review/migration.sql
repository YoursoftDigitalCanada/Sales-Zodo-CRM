CREATE TABLE "ProspectingRun" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "campaignId" TEXT NOT NULL,
  "actorEmployeeId" TEXT NOT NULL,
  "sourceType" TEXT NOT NULL DEFAULT 'CSV',
  "fileHash" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'COMPLETED',
  "acceptedCount" INTEGER NOT NULL DEFAULT 0,
  "rejectedCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProspectingRun_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProspectingRun_status_check" CHECK ("status" IN ('COMPLETED','FAILED'))
);
CREATE UNIQUE INDEX "ProspectingRun_id_tenantId_key" ON "ProspectingRun"("id", "tenantId");
CREATE UNIQUE INDEX "ProspectingRun_tenantId_idempotencyKey_key" ON "ProspectingRun"("tenantId", "idempotencyKey");
CREATE INDEX "ProspectingRun_tenantId_campaignId_createdAt_idx" ON "ProspectingRun"("tenantId", "campaignId", "createdAt");
ALTER TABLE "ProspectingRun" ADD CONSTRAINT "ProspectingRun_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProspectingRun" ADD CONSTRAINT "ProspectingRun_campaignId_tenantId_fkey" FOREIGN KEY ("campaignId", "tenantId") REFERENCES "ProspectingCampaign"("id", "tenantId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProspectingCandidate" ADD COLUMN "runId" TEXT;
ALTER TABLE "ProspectingCandidate" ADD COLUMN "sourceRecordKey" TEXT;
ALTER TABLE "ProspectingCandidate" ADD COLUMN "phone" TEXT;
ALTER TABLE "ProspectingCandidate" ADD COLUMN "proposedFields" JSONB;
ALTER TABLE "ProspectingCandidate" ADD COLUMN "duplicateLeadId" TEXT;
ALTER TABLE "ProspectingCandidate" ADD COLUMN "duplicateEntityType" TEXT;
ALTER TABLE "ProspectingCandidate" ADD COLUMN "duplicateEntityId" TEXT;
ALTER TABLE "ProspectingCandidate" ADD COLUMN "createdLeadId" TEXT;
ALTER TABLE "ProspectingCandidate" ADD COLUMN "createdById" TEXT;
ALTER TABLE "ProspectingCandidate" ADD COLUMN "leadCreatedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "ProspectingCandidate_tenantId_campaignId_sourceRecordKey_key" ON "ProspectingCandidate"("tenantId", "campaignId", "sourceRecordKey");
CREATE INDEX "ProspectingCandidate_tenantId_createdLeadId_idx" ON "ProspectingCandidate"("tenantId", "createdLeadId");
ALTER TABLE "ProspectingCandidate" ADD CONSTRAINT "ProspectingCandidate_runId_tenantId_fkey" FOREIGN KEY ("runId", "tenantId") REFERENCES "ProspectingRun"("id", "tenantId") ON DELETE RESTRICT ON UPDATE CASCADE;
