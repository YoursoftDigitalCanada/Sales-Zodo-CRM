const { classifyDiff } = require('../../scripts/verify-prisma-schema.js');

describe('Prisma schema verification', () => {
  it('accepts an empty diff', () => {
    expect(classifyDiff('-- This is an empty migration.\n')).toEqual({ allowed: true, preservedTables: [] });
  });

  it('preserves only the two known production backup tables', () => {
    expect(classifyDiff('DROP TABLE "email_repair_backup_20260527";\nDROP TABLE "email_attachment_repair_backup_20260527";\n'))
      .toEqual({ allowed: true, preservedTables: ['email_attachment_repair_backup_20260527', 'email_repair_backup_20260527'] });
  });

  it.each([
    'DROP TABLE "Invoice";',
    'DROP TABLE "email_repair_backup_20260527" CASCADE;',
    'DROP TABLE "email_repair_backup_20260527"; DROP TABLE "email_repair_backup_20260527";',
    'DROP TABLE "email_repair_backup_20260527"; ALTER TABLE "Invoice" DROP COLUMN "total";',
    'ALTER TABLE "RawTransaction" ALTER COLUMN "id" DROP DEFAULT;',
  ])('rejects all other schema changes: %s', (sql) => {
    expect(classifyDiff(sql).allowed).toBe(false);
  });
});
