-- A contract may only reference an active file from its own tenant. Locking the
-- file serializes evidence attachment with trash/permanent-delete operations.
CREATE FUNCTION contract_evidence_validate_file() RETURNS trigger AS $$
BEGIN
  IF NEW."sentFileId" IS NOT NULL THEN
    PERFORM 1 FROM "File"
      WHERE "id" = NEW."sentFileId"
        AND "tenantId" = NEW."tenantId"
        AND "deletedAt" IS NULL
      FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Sent contract file is missing, deleted, or belongs to another tenant'
        USING ERRCODE = '23503';
    END IF;
  END IF;

  IF NEW."signedFileId" IS NOT NULL THEN
    PERFORM 1 FROM "File"
      WHERE "id" = NEW."signedFileId"
        AND "tenantId" = NEW."tenantId"
        AND "deletedAt" IS NULL
      FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Signed contract file is missing, deleted, or belongs to another tenant'
        USING ERRCODE = '23503';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER contract_evidence_validate_file_trigger
  BEFORE INSERT OR UPDATE OF "sentFileId", "signedFileId", "tenantId"
  ON "Contract"
  FOR EACH ROW EXECUTE FUNCTION contract_evidence_validate_file();

CREATE FUNCTION contract_evidence_prevent_file_delete() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (
      SELECT 1 FROM "Contract"
      WHERE "tenantId" = OLD."tenantId"
        AND ("sentFileId" = OLD."id" OR "signedFileId" = OLD."id")
    ) THEN
      RAISE EXCEPTION 'Sent or signed contract evidence cannot be deleted'
        USING ERRCODE = '23503';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD."deletedAt" IS NULL AND NEW."deletedAt" IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM "Contract"
      WHERE "tenantId" = OLD."tenantId"
        AND ("sentFileId" = OLD."id" OR "signedFileId" = OLD."id")
    ) THEN
      RAISE EXCEPTION 'Sent or signed contract evidence cannot be deleted'
        USING ERRCODE = '23503';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER contract_evidence_prevent_file_trash_trigger
  BEFORE UPDATE OF "deletedAt" ON "File"
  FOR EACH ROW EXECUTE FUNCTION contract_evidence_prevent_file_delete();

CREATE TRIGGER contract_evidence_prevent_file_delete_trigger
  BEFORE DELETE ON "File"
  FOR EACH ROW EXECUTE FUNCTION contract_evidence_prevent_file_delete();
