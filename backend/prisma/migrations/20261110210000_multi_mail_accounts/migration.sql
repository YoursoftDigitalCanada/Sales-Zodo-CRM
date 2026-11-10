CREATE TABLE "MailAccount" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "displayName" TEXT,
    "smtp" JSONB NOT NULL DEFAULT '{}',
    "imap" JSONB NOT NULL DEFAULT '{}',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MailAccount_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MailAccount_ownerUserId_address_key" ON "MailAccount"("ownerUserId", "address");
CREATE INDEX "MailAccount_tenantId_ownerUserId_isActive_idx" ON "MailAccount"("tenantId", "ownerUserId", "isActive");
ALTER TABLE "MailAccount" ADD CONSTRAINT "MailAccount_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MailAccount" ADD CONSTRAINT "MailAccount_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Email" ADD COLUMN "mailAccountId" TEXT;

-- Give every existing personal mailbox (including message-only mailboxes) a stable account.
INSERT INTO "MailAccount" ("id", "tenantId", "ownerUserId", "address", "displayName", "smtp", "imap", "isDefault", "isActive", "updatedAt")
SELECT gen_random_uuid()::text,
       u."tenantId",
       u."id",
       lower(coalesce(nullif(trim(u.preferences #>> '{letterBoxMailbox,smtp,senderEmail}'), ''), u.email)),
       nullif(trim(u.preferences #>> '{letterBoxMailbox,smtp,senderName}'), ''),
       coalesce(u.preferences #> '{letterBoxMailbox,smtp}', '{}'::jsonb),
       coalesce(u.preferences #> '{letterBoxMailbox,imap}', '{}'::jsonb),
       true,
       true,
       CURRENT_TIMESTAMP
FROM "User" u
WHERE u."tenantId" IS NOT NULL
  AND ((u.preferences ? 'letterBoxMailbox') OR EXISTS (
    SELECT 1 FROM "Email" e WHERE e."mailboxOwnerUserId" = u."id"
  ));

UPDATE "Email" e
SET "mailAccountId" = a.id
FROM "MailAccount" a
WHERE e."mailboxOwnerUserId" = a."ownerUserId" AND e."tenantId" = a."tenantId";

DROP INDEX IF EXISTS "Email_tenantId_mailboxOwnerUserId_messageId_key";
CREATE UNIQUE INDEX "Email_tenantId_mailAccountId_messageId_key" ON "Email"("tenantId", "mailAccountId", "messageId");
CREATE INDEX "Email_tenantId_mailAccountId_idx" ON "Email"("tenantId", "mailAccountId");
ALTER TABLE "Email" ADD CONSTRAINT "Email_mailAccountId_fkey" FOREIGN KEY ("mailAccountId") REFERENCES "MailAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;
