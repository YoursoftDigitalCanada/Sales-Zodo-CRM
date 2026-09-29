import fs from 'fs';
import path from 'path';

describe('accounting import migration order', () => {
  const migrationsRoot = path.resolve(__dirname, '../../prisma/migrations');

  it('creates accounting import tables before migrations that alter them', () => {
    const migrationNames = fs.readdirSync(migrationsRoot).sort();
    const preparation = '20260610190000_prepare_accounting_import_tables';
    const accountingEngine = '20260611000000_add_ai_accounting_engine';

    expect(migrationNames).toContain(preparation);
    expect(migrationNames.indexOf(preparation)).toBeLessThan(migrationNames.indexOf(accountingEngine));

    const sql = fs.readFileSync(path.join(migrationsRoot, preparation, 'migration.sql'), 'utf8');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "ImportSession"');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "UploadedFile"');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "RawTransaction"');
  });

  it('keeps schema changes in migrations instead of mutating the database at request time', () => {
    const servicePath = path.resolve(
      __dirname,
      '../../src/modules/accounting-engine/ledger/bookkeeping.service.ts'
    );
    const serviceSource = fs.readFileSync(servicePath, 'utf8');

    expect(serviceSource).not.toContain('$executeRawUnsafe');
    expect(serviceSource).not.toContain('ensureSchemaUpToDate');
  });

  it('removes only historical import ID defaults after the accounting migrations', () => {
    const migrationNames = fs.readdirSync(migrationsRoot).sort();
    const reconciliation = '20260929120000_reconcile_import_id_defaults';
    expect(migrationNames.indexOf(reconciliation)).toBeGreaterThan(
      migrationNames.indexOf('20260928190000_reconcile_historical_schema'),
    );

    const sql = fs.readFileSync(path.join(migrationsRoot, reconciliation, 'migration.sql'), 'utf8');
    for (const table of ['ImportSession', 'RawTransaction', 'UploadedFile']) {
      expect(sql).toContain(`ALTER TABLE "${table}" ALTER COLUMN "id" DROP DEFAULT;`);
    }
    expect(sql).not.toMatch(/\b(?:DROP TABLE|DELETE FROM|TRUNCATE)\b/);
  });
});
