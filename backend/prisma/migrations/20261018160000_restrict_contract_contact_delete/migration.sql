ALTER TABLE "Contract" DROP CONSTRAINT IF EXISTS "Contract_contactId_fkey";
ALTER TABLE "Contract"
  ADD CONSTRAINT "Contract_contactId_fkey"
  FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
