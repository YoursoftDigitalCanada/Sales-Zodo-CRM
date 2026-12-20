import fs from 'fs';
import path from 'path';
import { Prisma } from '@prisma/client';

/** AI Sales Rep Phase 2, task C1: schema and migration for AI calls. */
const backendRoot = path.resolve(__dirname, '../..');
const migrationName = '20261211000000_add_ai_rep_calls';
const sql = fs.readFileSync(path.join(backendRoot, 'prisma/migrations', migrationName, 'migration.sql'), 'utf8');

const model = (name: string) => {
  const m = Prisma.dmmf.datamodel.models.find((x) => x.name === name);
  if (!m) throw new Error(`no model ${name}`);
  return m;
};
const field = (m: string, f: string) => {
  const found = model(m).fields.find((x) => x.name === f);
  if (!found) throw new Error(`${m}.${f} missing`);
  return found;
};

describe('AI Sales Rep calls schema (Phase 2 C1)', () => {
  it('the migration sorts last and is additive and re-runnable', () => {
    const names = fs.readdirSync(path.join(backendRoot, 'prisma/migrations')).filter((n) => /^\d{14}_/.test(n)).sort();
    // Phase 3 (messaging) and the channels migration come after this one.
    expect(names.slice(names.indexOf(migrationName)).filter((n) => n.includes("_ai_rep_"))).toEqual([migrationName, '20261212000000_add_ai_rep_messaging', '20261213000000_add_ai_rep_channels', '20261214000000_add_ai_rep_channels_fix1', '20261215000000_add_ai_rep_channels_fix2', '20261216000000_add_ai_rep_channels_fix3', '20261217000000_add_ai_rep_booking', '20261218000000_add_ai_rep_call_tools', '20261219000000_add_ai_rep_reports', '20261220000000_add_ai_rep_confirm_claim']);
    expect(sql).not.toMatch(/\bDROP\s+(TABLE|COLUMN|INDEX)\b|DELETE\s+FROM|TRUNCATE|RENAME|ALTER\s+COLUMN/i);
    for (const c of sql.match(/CREATE (UNIQUE )?(TABLE|INDEX)[^(;]*/g) || []) expect(c).toMatch(/IF NOT EXISTS/);
    for (const a of sql.match(/ADD COLUMN[^,;]*/g) || []) expect(a).toMatch(/ADD COLUMN IF NOT EXISTS/);
    expect([...new Set([...sql.matchAll(/ALTER TABLE "([^"]+)"/g)].map((m) => m[1]))].sort()).toEqual([
      'AiRepCall',
      'AiRepEnrollment',
      'AiRepSettings',
    ]);
  });

  it('calls are off by default and the calling rules default as designed', () => {
    expect(field('AiRepSettings', 'callsEnabled').default).toBe(false);
    expect(field('AiRepSettings', 'callStart').default).toBe('09:30');
    expect(field('AiRepSettings', 'callEnd').default).toBe('17:30');
    expect(field('AiRepSettings', 'maxCallAttempts').default).toBe(3);
    expect(field('AiRepSettings', 'maxCallsPerDay').default).toBe(50);
    expect(field('AiRepSettings', 'plan').isRequired).toBe(false);
    expect(field('AiRepSettings', 'voiceAgentId').isRequired).toBe(false);
  });

  it('enrollment gets callAttempts and phoneBad with safe defaults', () => {
    expect(field('AiRepEnrollment', 'callAttempts').default).toBe(0);
    expect(field('AiRepEnrollment', 'phoneBad').default).toBe(false);
  });

  it('has the new tables with their unique keys', () => {
    expect(model('AiRepVoiceConnection').uniqueFields).toEqual([]);
    expect(field('AiRepVoiceConnection', 'tenantId').isUnique).toBe(true);
    expect(field('AiRepCall', 'idempotencyKey').isUnique).toBe(true);
    expect(model('AiRepSuppression').uniqueIndexes[0].fields).toEqual(['tenantId', 'channel', 'value']);
    // De-duplicated per tenant: the platform's event id is unique within a tenant, not globally.
    expect(model('AiRepWebhookEvent').primaryKey?.fields).toEqual(['tenantId', 'id']);
  });

  it('keeps secrets only in encrypted-named columns and never in the SQL', () => {
    expect(field('AiRepVoiceConnection', 'apiKeyEncrypted')).toBeTruthy();
    expect(field('AiRepVoiceConnection', 'webhookSecretEncrypted')).toBeTruthy();
    expect(sql).not.toMatch(/postgres(ql)?:\/\/|sk-[A-Za-z0-9]{10,}/i);
  });
});
