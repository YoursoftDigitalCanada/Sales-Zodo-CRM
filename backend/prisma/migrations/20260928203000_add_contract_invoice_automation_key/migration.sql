ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "automationKey" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "Invoice_tenantId_automationKey_key"
    ON "Invoice"("tenantId", "automationKey");
