import fs from 'fs';
import path from 'path';
import { Prisma } from '@prisma/client';

/** AI Sales Rep channels: the additive migration for Meta WhatsApp. */
const backendRoot = path.resolve(__dirname, '../..');
const migrationName = '20261213000000_add_ai_rep_channels';
const sql = fs.readFileSync(path.join(backendRoot, 'prisma/migrations', migrationName, 'migration.sql'), 'utf8');
const model = (name: string) => {
  const m = Prisma.dmmf.datamodel.models.find((x) => x.name === name);
  if (!m) throw new Error(`no model ${name}`);
  return m;
};

describe('AI Sales Rep channels schema', () => {
  it('is a new, last, additive and re-runnable migration', () => {
    const names = fs.readdirSync(path.join(backendRoot, 'prisma/migrations')).filter((n) => /^\d{14}_/.test(n)).sort();
    expect(names.filter((n) => n > migrationName && n.includes("_ai_rep_"))).toEqual(['20261214000000_add_ai_rep_channels_fix1', '20261215000000_add_ai_rep_channels_fix2', '20261216000000_add_ai_rep_channels_fix3', '20261217000000_add_ai_rep_booking', '20261218000000_add_ai_rep_call_tools', '20261219000000_add_ai_rep_reports', '20261220000000_add_ai_rep_confirm_claim']); // only the round-1 fix migration comes after
    expect(sql).not.toMatch(/\bDROP\s+(TABLE|COLUMN|INDEX)\b|DELETE\s+FROM|TRUNCATE|RENAME|ALTER\s+COLUMN/i);
    for (const c of sql.match(/CREATE (UNIQUE )?(TABLE|INDEX)[^(;]*/g) || []) expect(c).toMatch(/IF NOT EXISTS/);
    for (const a of sql.match(/ADD COLUMN[^,;]*/g) || []) expect(a).toMatch(/ADD COLUMN IF NOT EXISTS/);
  });

  it('the Meta connection is one per tenant, with a phone number id and a verify token that belong to one tenant only', () => {
    const m = model('AiRepMetaConnection');
    const names = m.fields.map((f) => f.name);
    for (const f of ['tenantId', 'wabaId', 'phoneNumberId', 'displayNumber', 'accessTokenEncrypted', 'appSecretEncrypted', 'verifyToken', 'status', 'lastVerifiedAt', 'lastError']) expect(names).toContain(f);
    expect(m.fields.find((f) => f.name === 'tenantId')?.isUnique).toBe(true);
    expect(m.uniqueFields.map((u) => u.join(','))).toEqual(expect.arrayContaining(['phoneNumberId', 'verifyToken']));
  });

  it('the fix-round-1 migration is additive and re-runnable, and adds provider on messages, the refused-signature note and the greeting', () => {
    const fix = fs.readFileSync(path.join(backendRoot, 'prisma/migrations/20261214000000_add_ai_rep_channels_fix1/migration.sql'), 'utf8');
    expect(fix).not.toMatch(/\bDROP\b|DELETE\s+FROM|TRUNCATE|RENAME|ALTER\s+COLUMN/i);
    for (const a of fix.match(/ADD COLUMN[^,;]*/g) || []) expect(a).toMatch(/ADD COLUMN IF NOT EXISTS/);
    expect(model('AiRepMessage').fields.find((f) => f.name === 'provider')?.default).toBe('TWILIO');
    expect(model('AiRepMetaConnection').fields.map((f) => f.name)).toEqual(expect.arrayContaining(['signatureRefusedAt', 'signatureRefusedCount']));
    expect(model('AiRepSettings').fields.map((f) => f.name)).toContain('callGreeting');
    const fix2 = fs.readFileSync(path.join(backendRoot, 'prisma/migrations/20261215000000_add_ai_rep_channels_fix2/migration.sql'), 'utf8');
    expect(fix2).not.toMatch(/\bDROP\b|DELETE\s+FROM|TRUNCATE|RENAME|ALTER\s+COLUMN/i);
    for (const a of fix2.match(/ADD COLUMN[^,;]*/g) || []) expect(a).toMatch(/ADD COLUMN IF NOT EXISTS/);
    expect(model('AiRepMetaConnection').fields.map((f) => f.name)).toContain('lastVerifiedWebhookAt');
    expect(model('AiRepSettings').fields.map((f) => f.name)).toContain('callingProvisionedAt');
  });

  it('the provider and template columns have safe defaults', () => {
    expect(model('AiRepMessagingConnection').fields.find((f) => f.name === 'whatsappProvider')?.default).toBe('TWILIO');
    const t = model('AiRepWhatsAppTemplate');
    expect(t.fields.find((f) => f.name === 'provider')?.default).toBe('TWILIO');
    for (const f of ['providerStatus', 'variableCount', 'syncedAt']) expect(t.fields.find((x) => x.name === f)?.isRequired).toBe(false);
  });
});
