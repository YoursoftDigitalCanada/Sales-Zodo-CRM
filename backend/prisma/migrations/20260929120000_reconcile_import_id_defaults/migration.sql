-- Legacy import tables may have been created with database-generated UUIDs.
-- Prisma generates these IDs in the client; remove only the differing defaults.
ALTER TABLE "ImportSession" ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "RawTransaction" ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "UploadedFile" ALTER COLUMN "id" DROP DEFAULT;
