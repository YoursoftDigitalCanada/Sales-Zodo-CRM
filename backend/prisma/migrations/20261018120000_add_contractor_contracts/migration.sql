CREATE TYPE "ContractKind" AS ENUM ('SALES', 'CONTRACTOR');

ALTER TABLE "Contract"
  ADD COLUMN "kind" "ContractKind" NOT NULL DEFAULT 'SALES',
  ALTER COLUMN "clientId" DROP NOT NULL;

ALTER TABLE "Contract" DROP CONSTRAINT IF EXISTS "Contract_clientId_fkey";
ALTER TABLE "Contract"
  ADD CONSTRAINT "Contract_clientId_fkey"
  FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Contract"
  ADD CONSTRAINT "Contract_counterparty_check"
  CHECK (
    ("kind" = 'SALES' AND "clientId" IS NOT NULL)
    OR ("kind" = 'CONTRACTOR' AND "clientId" IS NULL AND "contactId" IS NOT NULL AND "quoteId" IS NULL AND "projectId" IS NULL)
  );

CREATE INDEX "Contract_kind_idx" ON "Contract"("kind");
