-- A plan change waits for payment (NEW-017). Additive only: existing subscriptions have no
-- pending change and keep their current plan and modules.
ALTER TABLE "Subscription" ADD COLUMN IF NOT EXISTS "pendingPlanType" TEXT;
ALTER TABLE "Subscription" ADD COLUMN IF NOT EXISTS "pendingBillingCycle" TEXT;
ALTER TABLE "Subscription" ADD COLUMN IF NOT EXISTS "pendingRequestedAt" TIMESTAMP(3);
