ALTER TABLE "Contract" ADD COLUMN "design" JSONB;

CREATE TABLE "ContractTemplate" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "kind" "ContractKind" NOT NULL DEFAULT 'SALES',
  "description" TEXT,
  "design" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ContractTemplate_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ContractTemplate_id_tenantId_key" ON "ContractTemplate"("id", "tenantId");
CREATE UNIQUE INDEX "ContractTemplate_tenantId_name_key" ON "ContractTemplate"("tenantId", "name");
CREATE INDEX "ContractTemplate_tenantId_idx" ON "ContractTemplate"("tenantId");

ALTER TABLE "ContractTemplate" ADD CONSTRAINT "ContractTemplate_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
