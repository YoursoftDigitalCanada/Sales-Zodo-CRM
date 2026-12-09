/**
 * QA (Phase 4 round 2): the btree_gist migration paths and `npm run booking:add-overlap-rule`.
 * A second throwaway database is cut from the test database's own schema; a role that is NOT a superuser and cannot create
 * extensions runs `prisma migrate deploy` (the extension is missing), then the script (exit code 2 until the extension is
 * installed, a clear failure while overlapping rows exist, idempotent success afterwards).
 * Runs only when AI_REP_QA_DATABASE_URL equals DATABASE_URL (a THROWAWAY database).
 */
import { execFileSync, spawnSync } from 'child_process';
import path from 'path';
import { dbEnabled } from './ai-rep-p4-helpers';

const d = dbEnabled() ? describe : describe.skip;
const BACKEND = path.join(__dirname, '../..');
const ROLE = 'p4qa_noext';
const MIGRATION = '20261217000000_add_ai_rep_booking';

d('QA P4 R2: btree_gist migration paths and the add-overlap-rule script', () => {
  jest.setTimeout(240_000);
  const base = new URL(String(process.env.DATABASE_URL));
  const mainDb = base.pathname.slice(1);
  const side = `${mainDb}_noext`.slice(0, 60);
  const urlFor = (db: string, user = decodeURIComponent(base.username), password = decodeURIComponent(base.password), schema = false) => {
    const u = new URL(base.toString());
    u.username = user;
    u.password = password;
    u.pathname = `/${db}`;
    u.search = schema ? '?schema=public' : '';
    return u.toString();
  };
  const admin = (db: string, sql: string) => execFileSync('psql', [urlFor(db), '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', sql], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const limitedUrl = (schema = false) => urlFor(side, ROLE, 'p4qa', schema);
  const runNode = (args: string[], url: string) => spawnSync('node', args, { cwd: BACKEND, env: { ...process.env, DATABASE_URL: url }, encoding: 'utf8', timeout: 120_000 });
  const ruleInstalled = () => admin(side, `SELECT count(*) FROM pg_constraint WHERE conname = 'ai_rep_meeting_no_overlap'`) === '1';
  const extensionInstalled = () => admin(side, `SELECT count(*) FROM pg_extension WHERE extname = 'btree_gist'`) === '1';

  beforeAll(() => {
    try { admin('postgres', `DROP DATABASE IF EXISTS "${side}" WITH (FORCE)`); } catch { /* none */ }
    admin('postgres', `DROP ROLE IF EXISTS ${ROLE}`).toString();
  });
  afterAll(() => {
    try { admin(side, `DROP OWNED BY ${ROLE}`); } catch { /* database gone */ }
    try { admin('postgres', `DROP DATABASE IF EXISTS "${side}" WITH (FORCE)`); } catch { /* ignore */ }
    try { admin('postgres', `DROP ROLE IF EXISTS ${ROLE}`); } catch { /* ignore */ }
  });

  it('a role that cannot install btree_gist still gets a successful migration (no rule, no extension), and the script exits 2 until the extension exists', () => {
    admin('postgres', `CREATE DATABASE "${side}"`);
    // The test database's own schema and its migration history, without its data.
    const dump = execFileSync('pg_dump', ['--schema-only', '--no-owner', urlFor(mainDb)], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    execFileSync('psql', [urlFor(side), '-v', 'ON_ERROR_STOP=0', '-q'], { input: dump, stdio: ['pipe', 'ignore', 'ignore'] });
    const history = execFileSync('pg_dump', ['--data-only', '--no-owner', '-t', '_prisma_migrations', urlFor(mainDb)], { encoding: 'utf8' });
    execFileSync('psql', [urlFor(side), '-v', 'ON_ERROR_STOP=1', '-q'], { input: history, stdio: ['pipe', 'ignore', 'pipe'] });
    // Put the database back to "before the booking migration, without the extension".
    admin(side, `ALTER TABLE "AiRepMeeting" DROP CONSTRAINT IF EXISTS "ai_rep_meeting_no_overlap"`);
    admin(side, `DROP EXTENSION IF EXISTS btree_gist`);
    admin(side, `DELETE FROM _prisma_migrations WHERE migration_name = '${MIGRATION}'`);
    admin('postgres', `CREATE ROLE ${ROLE} LOGIN PASSWORD 'p4qa' NOSUPERUSER NOCREATEDB NOCREATEROLE`);
    admin('postgres', `GRANT CONNECT ON DATABASE "${side}" TO ${ROLE}`);
    admin(side, `GRANT ALL ON SCHEMA public TO ${ROLE}`);
    admin(side, `DO $$ DECLARE r record; BEGIN
      FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP EXECUTE format('ALTER TABLE public.%I OWNER TO ${ROLE}', r.tablename); END LOOP;
      FOR r IN SELECT sequencename FROM pg_sequences WHERE schemaname = 'public' LOOP EXECUTE format('ALTER SEQUENCE public.%I OWNER TO ${ROLE}', r.sequencename); END LOOP;
      FOR r IN SELECT t.typname FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public' AND t.typtype = 'e' LOOP EXECUTE format('ALTER TYPE public.%I OWNER TO ${ROLE}', r.typname); END LOOP;
    END $$`);
    expect(extensionInstalled()).toBe(false);
    expect(ruleInstalled()).toBe(false);

    // Path 2: the migration runs through `prisma migrate deploy` as the limited role.
    const deploy = spawnSync('npx', ['prisma', 'migrate', 'deploy'], { cwd: BACKEND, env: { ...process.env, DATABASE_URL: limitedUrl(true) }, encoding: 'utf8', timeout: 180_000 });
    expect({ status: deploy.status, out: `${deploy.stdout}${deploy.stderr}`.slice(-600) }).toMatchObject({ status: 0 });
    expect(admin(side, `SELECT count(*) FROM _prisma_migrations WHERE migration_name = '${MIGRATION}' AND finished_at IS NOT NULL AND rolled_back_at IS NULL`)).toBe('1');
    expect(admin(side, `SELECT count(*) FROM information_schema.tables WHERE table_name IN ('AiRepMeeting', 'AiRepAvailability', 'AiRepNoticeCap')`)).toBe('3');
    expect(extensionInstalled()).toBe(false);
    expect(ruleInstalled()).toBe(false);

    // The script says what to do and exits 2 (not 0, not a crash), and changes nothing.
    const script = runNode(['scripts/add-booking-overlap-rule.js'], limitedUrl(true));
    expect(script.status).toBe(2);
    expect(script.stderr).toMatch(/btree_gist is not installed/);
    expect(ruleInstalled()).toBe(false);
  });

  it('the start-up warning sees the missing rule in that database, once', async () => {
    const { PrismaClient } = require('@prisma/client'); // eslint-disable-line @typescript-eslint/no-var-requires
    const overlap = require('../../src/modules/ai-rep/booking/overlap-rule'); // eslint-disable-line @typescript-eslint/no-var-requires
    const client = new PrismaClient({ datasources: { db: { url: limitedUrl(true) } } });
    try {
      const warn = jest.fn();
      overlap.resetOverlapWarningForTests();
      expect(await overlap.warnIfOverlapRuleMissing(client, { warn })).toBe('missing');
      expect(await overlap.warnIfOverlapRuleMissing(client, { warn })).toBe('missing');
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      await client.$disconnect();
      overlap.resetOverlapWarningForTests();
    }
  });

  it('adding the rule later: with overlapping rows it fails clearly (exit 1) and changes nothing; once they are fixed it succeeds, and again and again (exit 0)', () => {
    const row = (suffix: string, start: string, end: string) =>
      `INSERT INTO "AiRepMeeting" (id, "tenantId", "ownerUserId", "startsAt", "endsAt", status, source, "guestName", "manageToken", "updatedAt") VALUES ('qa-r2-${suffix}', 'tenant-x', 'user-x', '${start}', '${end}', 'BOOKED', 'LINK', 'G', 'tok-${suffix}', now())`;
    admin(side, row('a', '2027-01-05 15:00', '2027-01-05 15:30'));
    admin(side, row('b', '2027-01-05 15:15', '2027-01-05 15:45')); // overlaps a
    admin(side, 'CREATE EXTENSION IF NOT EXISTS btree_gist'); // the administrator installs it
    const failed = runNode(['scripts/add-booking-overlap-rule.js'], limitedUrl(true));
    expect(failed.status).toBe(1);
    expect(failed.stderr).toMatch(/Could not add the rule/);
    expect(ruleInstalled()).toBe(false);
    expect(admin(side, `SELECT count(*) FROM "AiRepMeeting" WHERE id LIKE 'qa-r2-%'`)).toBe('2'); // nothing was changed or deleted
    admin(side, `UPDATE "AiRepMeeting" SET status = 'CANCELLED' WHERE id = 'qa-r2-b'`);
    for (let i = 0; i < 3; i++) {
      const ok = runNode(['scripts/add-booking-overlap-rule.js'], limitedUrl(true));
      expect({ run: i, status: ok.status, err: ok.stderr.slice(0, 200) }).toMatchObject({ run: i, status: 0 });
      expect(ok.stdout).toMatch(/overlap rule is in place/i);
    }
    expect(ruleInstalled()).toBe(true);
    // And the rule now holds in that database: re-booking the cancelled overlapping row is refused by the database.
    expect(() => admin(side, `UPDATE "AiRepMeeting" SET status = 'BOOKED' WHERE id = 'qa-r2-b'`)).toThrow(/ai_rep_meeting_no_overlap|conflicting key/);
  });

  it('the script on the test database itself (the rule is already there) is a no-op success', () => {
    const r = runNode(['scripts/add-booking-overlap-rule.js'], urlFor(mainDb, undefined, undefined, true));
    expect(r.status).toBe(0);
    expect(admin(mainDb, `SELECT count(*) FROM pg_constraint WHERE conname = 'ai_rep_meeting_no_overlap'`)).toBe('1');
  });
});
