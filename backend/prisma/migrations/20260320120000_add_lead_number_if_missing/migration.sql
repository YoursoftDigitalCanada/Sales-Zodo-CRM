-- Fresh databases created from the historical migration chain did not have
-- Lead.leadNumber, although long-lived databases received it via schema sync.
ALTER TABLE "Lead"
ADD COLUMN IF NOT EXISTS "leadNumber" TEXT;
