ALTER TABLE "Contract" DROP CONSTRAINT IF EXISTS "Contract_clientId_fkey";
ALTER TABLE "Contract"
  ADD CONSTRAINT "Contract_clientId_fkey"
  FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
