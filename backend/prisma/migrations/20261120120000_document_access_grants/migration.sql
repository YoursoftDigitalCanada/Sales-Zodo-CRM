CREATE TABLE "DocumentAccessGrant" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "canView" BOOLEAN NOT NULL DEFAULT true,
    "canEdit" BOOLEAN NOT NULL DEFAULT false,
    "canDelete" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DocumentAccessGrant_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DocumentAccessGrant_tenantId_employeeId_kind_documentId_key" ON "DocumentAccessGrant"("tenantId", "employeeId", "kind", "documentId");
CREATE INDEX "DocumentAccessGrant_tenantId_kind_documentId_idx" ON "DocumentAccessGrant"("tenantId", "kind", "documentId");
CREATE INDEX "DocumentAccessGrant_tenantId_employeeId_kind_idx" ON "DocumentAccessGrant"("tenantId", "employeeId", "kind");
ALTER TABLE "CustomerSubscription" ADD COLUMN "createdById" TEXT;
CREATE INDEX "CustomerSubscription_tenantId_createdById_idx" ON "CustomerSubscription"("tenantId", "createdById");
