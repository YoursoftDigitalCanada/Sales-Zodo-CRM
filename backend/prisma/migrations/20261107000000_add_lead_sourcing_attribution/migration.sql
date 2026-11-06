ALTER TABLE "Lead"
  ADD COLUMN "leadOwnerType" TEXT NOT NULL DEFAULT 'UNCLASSIFIED',
  ADD COLUMN "leadOwnerEmployeeId" TEXT;

ALTER TABLE "Lead"
  ADD CONSTRAINT "Lead_leadOwnerEmployeeId_fkey"
  FOREIGN KEY ("leadOwnerEmployeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Lead"
  ADD CONSTRAINT "Lead_leadOwnerType_check"
  CHECK ("leadOwnerType" IN ('COMPANY', 'EMPLOYEE', 'UNCLASSIFIED'));

CREATE INDEX "Lead_tenantId_leadOwnerType_leadOwnerEmployeeId_idx"
  ON "Lead"("tenantId", "leadOwnerType", "leadOwnerEmployeeId");

ALTER TABLE "Project"
  ADD COLUMN "leadOwnerType" TEXT,
  ADD COLUMN "leadOwnerEmployeeId" TEXT;
