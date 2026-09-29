ALTER TABLE "InvoicePayment"
    ADD COLUMN IF NOT EXISTS "idempotencyKey" UUID,
    ADD COLUMN IF NOT EXISTS "requestFingerprint" VARCHAR(64);

CREATE UNIQUE INDEX IF NOT EXISTS "InvoicePayment_tenantId_idempotencyKey_key"
    ON "InvoicePayment"("tenantId", "idempotencyKey");
