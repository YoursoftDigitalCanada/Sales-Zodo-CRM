const { spawnSync } = require('node:child_process');
const path = require('node:path');

const backupTables = new Set([
  'email_repair_backup_20260527',
  'email_attachment_repair_backup_20260527',
]);

function classifyDiff(sql) {
  const statements = sql
    .split(/\r?\n/)
    .map((line) => line.replace(/--.*$/, ''))
    .join('\n')
    .split(';')
    .map((statement) => statement.trim().replace(/\s+/g, ' '))
    .filter(Boolean);

  if (statements.length === 0) return { allowed: true, preservedTables: [] };

  const preservedTables = new Set();
  for (const statement of statements) {
    const match = /^DROP TABLE "([a-z0-9_]+)"$/.exec(statement);
    if (!match || !backupTables.has(match[1]) || preservedTables.has(match[1])) {
      return { allowed: false, preservedTables: [] };
    }
    preservedTables.add(match[1]);
  }

  return { allowed: true, preservedTables: [...preservedTables].sort() };
}

function verifySchema() {
  const backendRoot = path.resolve(__dirname, '..');
  const prismaCli = require.resolve('prisma/build/index.js');
  const result = spawnSync(process.execPath, [
    prismaCli,
    'migrate', 'diff',
    '--from-schema-datasource', 'prisma/schema.prisma',
    '--to-schema-datamodel', 'prisma/schema.prisma',
    '--script', '--exit-code',
  ], { cwd: backendRoot, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });

  if (result.error) throw result.error;
  if (result.stderr) process.stderr.write(result.stderr);

  const diff = classifyDiff(result.stdout || '');
  if ((result.status === 0 && diff.allowed && diff.preservedTables.length === 0)
    || (result.status === 2 && diff.allowed && diff.preservedTables.length > 0)) {
    if (diff.preservedTables.length) {
      process.stdout.write(`Schema matches Prisma-managed models; preserving historical backup tables: ${diff.preservedTables.join(', ')}\n`);
    } else {
      process.stdout.write('Prisma-managed database schema matches the datamodel.\n');
    }
    return;
  }

  process.stderr.write(`Unexpected Prisma schema drift (exit ${result.status ?? 'unknown'}):\n${result.stdout || '(no diff output)'}\n`);
  process.exitCode = 1;
}

module.exports = { classifyDiff, verifySchema };

if (require.main === module) verifySchema();
