#!/usr/bin/env node
/*
 * Adds the database rule that two BOOKED meetings of one owner can never overlap (AI Sales Rep booking).
 * Safe to run any number of times. Use it when the booking migration ran on a database where the extension btree_gist
 * could not be installed (the migration still succeeded; the application logs a warning at startup):
 *   1. as a database superuser: CREATE EXTENSION IF NOT EXISTS btree_gist;
 *   2. npm run booking:add-overlap-rule
 * Until then double booking is still prevented by the per-owner lock and the check inside it.
 */
const { PrismaClient } = require('@prisma/client');

async function main() {
  const prisma = new PrismaClient();
  try {
    const ext = await prisma.$queryRaw`SELECT 1 AS ok FROM pg_extension WHERE extname = 'btree_gist'`;
    if (ext.length === 0) {
      console.error('btree_gist is not installed. As a database superuser run: CREATE EXTENSION IF NOT EXISTS btree_gist; then run this again.');
      process.exitCode = 2;
      return;
    }
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_rep_meeting_no_overlap') THEN
          ALTER TABLE "AiRepMeeting" ADD CONSTRAINT "ai_rep_meeting_no_overlap"
            EXCLUDE USING gist ("tenantId" WITH =, "ownerUserId" WITH =, tsrange("startsAt", "endsAt") WITH &&)
            WHERE ("status" = 'BOOKED');
        END IF;
        COMMENT ON TABLE "AiRepMeeting" IS 'ai-rep booking: overlap rule installed';
      END $$;`);
    console.log('The meeting overlap rule is in place.');
  } catch (error) {
    console.error('Could not add the rule:', error.message);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

main();
