ALTER TABLE "Email" ADD COLUMN "openTrackingToken" TEXT;
ALTER TABLE "Email" ADD COLUMN "firstOpenedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "Email_openTrackingToken_key" ON "Email"("openTrackingToken");
