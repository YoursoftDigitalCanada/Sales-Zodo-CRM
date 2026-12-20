import fs from 'fs';
import path from 'path';
import { Prisma } from '@prisma/client';

/** AI Sales Rep Phase 3, task M1: schema and migration for WhatsApp and SMS. */
const backendRoot = path.resolve(__dirname, '../..');
const migrationName = '20261212000000_add_ai_rep_messaging';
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

describe('AI Sales Rep messaging schema (Phase 3 M1)', () => {
  it('the migration sorts last and is additive and re-runnable', () => {
    const names = fs.readdirSync(path.join(backendRoot, 'prisma/migrations')).filter((n) => /^\d{14}_/.test(n)).sort();
    // The channels migration (Meta WhatsApp) is the only one after this.
    expect(names.slice(names.indexOf(migrationName)).filter((n) => n.includes("_ai_rep_"))).toEqual([migrationName, '20261213000000_add_ai_rep_channels', '20261214000000_add_ai_rep_channels_fix1', '20261215000000_add_ai_rep_channels_fix2', '20261216000000_add_ai_rep_channels_fix3', '20261217000000_add_ai_rep_booking', '20261218000000_add_ai_rep_call_tools', '20261219000000_add_ai_rep_reports', '20261220000000_add_ai_rep_confirm_claim']);
    expect(sql).not.toMatch(/\bDROP\s+(TABLE|COLUMN|INDEX)\b|DELETE\s+FROM|TRUNCATE|RENAME|ALTER\s+COLUMN/i);
    for (const c of sql.match(/CREATE (UNIQUE )?(TABLE|INDEX)[^(;]*/g) || []) expect(c).toMatch(/IF NOT EXISTS/);
    for (const a of sql.match(/ADD COLUMN[^,;]*/g) || []) expect(a).toMatch(/ADD COLUMN IF NOT EXISTS/);
    expect([...new Set([...sql.matchAll(/ALTER TABLE "([^"]+)"/g)].map((m) => m[1]))].sort()).toEqual([
      'AiRepEnrollment',
      'AiRepMessage',
      'AiRepSettings',
      'Lead',
    ]);
  });

  it('everything is off by default and consent is required', () => {
    expect(field('AiRepSettings', 'smsEnabled').default).toBe(false);
    expect(field('AiRepSettings', 'whatsappEnabled').default).toBe(false);
    expect(field('AiRepSettings', 'smsIndiaDltConfirmed').default).toBe(false);
    expect(field('AiRepSettings', 'requireMessagingConsent').default).toBe(true);
    expect(field('AiRepSettings', 'messageStart').default).toBe('09:00');
    expect(field('AiRepSettings', 'messageEnd').default).toBe('19:00');
    expect(field('AiRepSettings', 'maxMessagesPerLeadPerDay').default).toBe(2);
    expect(field('AiRepSettings', 'maxMessagesPerDay').default).toBe(200);
    expect(field('Lead', 'smsConsent').default).toBe(false);
    expect(field('Lead', 'whatsappConsent').default).toBe(false);
    expect(field('Lead', 'smsConsentAt').isRequired).toBe(false);
    expect(field('Lead', 'whatsappConsentSource').isRequired).toBe(false);
    expect(field('AiRepEnrollment', 'messageDueAt').isRequired).toBe(false);
  });

  it('the connection keeps the token only encrypted and each sender number belongs to one tenant', () => {
    const names = model('AiRepMessagingConnection').fields.map((f) => f.name);
    expect(names).toContain('authTokenEncrypted');
    expect(names).not.toContain('authToken');
    expect(sql).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS "ai_rep_messaging_sms_from_key"/);
    expect(sql).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS "ai_rep_messaging_whatsapp_from_key"/);
  });

  it('a message is unique per tenant and provider id, and an outbound attempt has a unique key', () => {
    expect(sql).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS "ai_rep_message_tenant_sid_key" ON "AiRepMessage"\("tenantId", "providerSid"\)/);
    expect(field('AiRepMessage', 'idempotencyKey').isUnique).toBe(true);
    expect(field('AiRepMessage', 'providerSid').isRequired).toBe(false);
    expect(field('AiRepMessage', 'leadId').isRequired).toBe(false);
  });
});
