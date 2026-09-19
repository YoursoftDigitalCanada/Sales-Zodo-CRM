-- No default or backfill: historical score provenance is unknown.
ALTER TABLE "Lead" ADD COLUMN "leadScoreScale" INTEGER;
