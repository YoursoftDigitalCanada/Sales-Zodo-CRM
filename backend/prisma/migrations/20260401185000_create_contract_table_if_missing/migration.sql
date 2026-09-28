-- Contract existed in long-lived databases before it was represented by a
-- checked-in migration. Create the base table for clean installations; later
-- migrations add newer optional relationships.
DO $$
BEGIN
  CREATE TYPE "ContractStatus" AS ENUM ('DRAFT', 'SENT', 'ACTIVE', 'COMPLETED', 'CANCELLED', 'EXPIRED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "Contract" (
  "id" TEXT NOT NULL,
  "contractNumber" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "status" "ContractStatus" NOT NULL DEFAULT 'DRAFT',
  "clientId" TEXT NOT NULL,
  "quoteId" TEXT,
  "projectId" TEXT,
  "value" DECIMAL(15,2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'CAD',
  "startDate" TIMESTAMP(3) NOT NULL,
  "endDate" TIMESTAMP(3) NOT NULL,
  "signedAt" TIMESTAMP(3),
  "terms" TEXT,
  "notes" TEXT,
  "createdById" TEXT,
  "tenantId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "Contract_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Contract_clientId_fkey"
    FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Contract_quoteId_fkey"
    FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "Contract_projectId_fkey"
    FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "Contract_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "Contract_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "Contract_tenantId_contractNumber_key"
ON "Contract"("tenantId", "contractNumber");
CREATE INDEX IF NOT EXISTS "Contract_tenantId_idx" ON "Contract"("tenantId");
CREATE INDEX IF NOT EXISTS "Contract_status_idx" ON "Contract"("status");
CREATE INDEX IF NOT EXISTS "Contract_clientId_idx" ON "Contract"("clientId");
CREATE INDEX IF NOT EXISTS "Contract_quoteId_idx" ON "Contract"("quoteId");
CREATE INDEX IF NOT EXISTS "Contract_projectId_idx" ON "Contract"("projectId");
CREATE INDEX IF NOT EXISTS "Contract_startDate_idx" ON "Contract"("startDate");
CREATE INDEX IF NOT EXISTS "Contract_endDate_idx" ON "Contract"("endDate");
