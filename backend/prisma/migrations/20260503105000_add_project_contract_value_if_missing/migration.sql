-- Preserve the legacy project value used by the subsequent deal backfill.
ALTER TABLE "Project"
ADD COLUMN IF NOT EXISTS "contractValue" DECIMAL(12,2),
ADD COLUMN IF NOT EXISTS "estimatedEndDate" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "actualEndDate" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "leadId" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Project_leadId_fkey'
  ) THEN
    ALTER TABLE "Project"
      ADD CONSTRAINT "Project_leadId_fkey"
      FOREIGN KEY ("leadId") REFERENCES "Lead"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "Project_leadId_idx" ON "Project"("leadId");

ALTER TYPE "ProjectStatus" ADD VALUE IF NOT EXISTS 'DRAFT';
ALTER TYPE "ProjectStatus" ADD VALUE IF NOT EXISTS 'PENDING';
ALTER TYPE "ProjectStatus" ADD VALUE IF NOT EXISTS 'APPROVED';
ALTER TYPE "ProjectStatus" ADD VALUE IF NOT EXISTS 'SCHEDULED';
ALTER TYPE "ProjectStatus" ADD VALUE IF NOT EXISTS 'IN_PROGRESS';
ALTER TYPE "ProjectStatus" ADD VALUE IF NOT EXISTS 'WARRANTY_WORK';
