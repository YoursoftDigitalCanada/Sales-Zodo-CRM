-- Invoice payment reminders and recurring invoices. Additive only: existing invoices keep
-- reminders on (sendReminder = true) and are not recurring.
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "sendReminder" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "isRecurring" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "recurringFrequency" TEXT;
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "nextRecurringAt" TIMESTAMP(3);
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "recurringParentId" TEXT;

CREATE INDEX IF NOT EXISTS "Invoice_isRecurring_nextRecurringAt_idx" ON "Invoice"("isRecurring", "nextRecurringAt");
CREATE INDEX IF NOT EXISTS "Invoice_recurringParentId_idx" ON "Invoice"("recurringParentId");
