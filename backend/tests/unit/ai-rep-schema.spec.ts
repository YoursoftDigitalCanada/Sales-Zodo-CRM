import fs from 'fs';
import path from 'path';
import { Prisma } from '@prisma/client';

/**
 * QA: AI Sales Rep, Phase 1 Task 1 (schema and migration).
 * Static checks of schema.prisma, the migration SQL and the generated client
 * against the data model in docs/ai-sales-rep/PHASE_1_FOUNDATION_EMAIL.md.
 */

const backendRoot = path.resolve(__dirname, '../..');
const migrationsRoot = path.join(backendRoot, 'prisma/migrations');
const migrationName = '20261210000000_add_ai_sales_rep';
const migrationPath = path.join(migrationsRoot, migrationName, 'migration.sql');
const schemaPath = path.join(backendRoot, 'prisma/schema.prisma');

const schema = fs.readFileSync(schemaPath, 'utf8');
const sql = fs.existsSync(migrationPath) ? fs.readFileSync(migrationPath, 'utf8') : '';

function modelBlock(name: string): string {
  const match = new RegExp(`^model ${name} \\{([\\s\\S]*?)^\\}`, 'm').exec(schema);
  if (!match) throw new Error(`model ${name} not found`);
  return match[1];
}

function dmmfModel(name: string) {
  const model = Prisma.dmmf.datamodel.models.find((m) => m.name === name);
  if (!model) throw new Error(`generated client has no model ${name}`);
  return model;
}

function field(model: string, name: string) {
  const f = dmmfModel(model).fields.find((x) => x.name === name);
  if (!f) throw new Error(`${model}.${name} missing from generated client`);
  return f;
}

function sqlStatements(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/--.*$/, ''))
    .join('\n')
    .split(';')
    .map((s) => s.trim().replace(/\s+/g, ' '))
    .filter(Boolean);
}

describe('AI Sales Rep schema (Task 1)', () => {
  describe('migration folder', () => {
    it('exists with the exact name from the phase doc', () => {
      expect(fs.existsSync(migrationPath)).toBe(true);
    });

    it('sorts after every earlier timestamped migration', () => {
      const names = fs.readdirSync(migrationsRoot).filter((n) => /^\d{14}_/.test(n)).sort();
      // Later AI Sales Rep migrations (Phase 2 calls, Phase 3 messaging, channels) sort after this one.
      expect(names.filter((n) => n > migrationName && n.includes("_ai_rep_"))).toEqual(['20261211000000_add_ai_rep_calls', '20261212000000_add_ai_rep_messaging', '20261213000000_add_ai_rep_channels', '20261214000000_add_ai_rep_channels_fix1', '20261215000000_add_ai_rep_channels_fix2', '20261216000000_add_ai_rep_channels_fix3', '20261217000000_add_ai_rep_booking', '20261218000000_add_ai_rep_call_tools', '20261219000000_add_ai_rep_reports', '20261220000000_add_ai_rep_confirm_claim']);
    });

    it('is purely additive: no DROP, DELETE, TRUNCATE, RENAME, or column type change', () => {
      for (const statement of sqlStatements(sql)) {
        expect(statement).not.toMatch(/\bDROP\s+(TABLE|COLUMN|INDEX|CONSTRAINT)\b/i);
        expect(statement).not.toMatch(/\b(DELETE\s+FROM|TRUNCATE|RENAME)\b/i);
        expect(statement).not.toMatch(/ALTER\s+COLUMN/i);
        expect(statement).not.toMatch(/\bUPDATE\s+"/i);
      }
    });

    it('guards every CREATE and ADD COLUMN with IF NOT EXISTS (safe to re-run)', () => {
      const creates = sql.match(/CREATE (UNIQUE )?(TABLE|INDEX)[^(;]*/g) || [];
      expect(creates.length).toBeGreaterThanOrEqual(10);
      for (const c of creates) expect(c).toMatch(/IF NOT EXISTS/);
      const addCols = sql.match(/ADD COLUMN[^,;]*/g) || [];
      expect(addCols.length).toBe(2);
      for (const a of addCols) expect(a).toMatch(/ADD COLUMN IF NOT EXISTS/);
      // the foreign key is wrapped so a second run does not fail
      expect(sql).toMatch(/IF NOT EXISTS \(SELECT 1 FROM pg_constraint WHERE conname = 'AiRepEvent_enrollmentId_fkey'\)/);
    });

    it('does not touch any existing table other than Lead', () => {
      const altered = [...sql.matchAll(/ALTER TABLE "([^"]+)"/g)].map((m) => m[1]);
      expect([...new Set(altered)].sort()).toEqual(['AiRepEvent', 'Lead']);
    });

    it('adds the Lead columns without rewriting data (nullable / defaulted)', () => {
      expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS "doNotContact" BOOLEAN NOT NULL DEFAULT false/);
      expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS "timezone" TEXT(?! NOT NULL)/);
    });

    it('creates every index name from the design', () => {
      for (const idx of [
        'AiRepSettings_tenantId_key',
        'ai_rep_enrollment_due_idx',
        'ai_rep_enrollment_tenant_status_idx',
        'ai_rep_enrollment_tenant_lead_key',
        'ai_rep_event_enrollment_idx',
        'ai_rep_event_tenant_idx',
        'ai_rep_event_lead_idx',
      ]) {
        expect(sql).toContain(`"${idx}"`);
      }
      expect(sql).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS "ai_rep_enrollment_tenant_lead_key" ON "AiRepEnrollment"\("tenantId", "leadId"\)/);
      expect(sql).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS "AiRepSettings_tenantId_key" ON "AiRepSettings"\("tenantId"\)/);
    });

    it('contains no secrets or environment-specific values', () => {
      expect(sql).not.toMatch(/postgres(ql)?:\/\//i);
      expect(sql).not.toMatch(/sk-[A-Za-z0-9]{10,}/);
      expect(sql).not.toMatch(/zodo\.ca/i);
    });
  });

  describe('schema.prisma', () => {
    it('places the new models after AiFollowUpStep', () => {
      const step = schema.indexOf('model AiFollowUpStep {');
      for (const m of ['AiRepSettings', 'AiRepEnrollment', 'AiRepEvent']) {
        expect(schema.indexOf(`model ${m} {`)).toBeGreaterThan(step);
      }
    });

    it('uses explicit index names with map: on every @@index / @@unique of the new models', () => {
      for (const m of ['AiRepEnrollment', 'AiRepEvent']) {
        const lines = modelBlock(m).split('\n').filter((l) => /@@(index|unique)/.test(l));
        expect(lines.length).toBeGreaterThan(0);
        for (const l of lines) expect(l).toMatch(/map: "ai_rep_/);
      }
    });

    it('keeps every pre-existing Lead field (nothing removed or renamed)', () => {
      const lead = modelBlock('Lead');
      for (const f of ['firstName', 'lastName', 'tenantId', 'email', 'phone', 'deviceType', 'browserType', 'confirmedName']) {
        expect(lead).toMatch(new RegExp(`^\\s+${f}\\s`, 'm'));
      }
    });
  });

  describe('generated client matches the design', () => {
    it('AiRepSettings: feature is OFF by default and safe defaults are set', () => {
      expect(field('AiRepSettings', 'enabled').default).toBe(false);
      expect(field('AiRepSettings', 'paused').default).toBe(false);
      expect(field('AiRepSettings', 'autoAssignNewLeads').default).toBe(false);
      expect(field('AiRepSettings', 'allowPersonalEmails').default).toBe(false);
      expect(field('AiRepSettings', 'mode').default).toBe('APPROVE_FIRST');
      expect(field('AiRepSettings', 'knowledge').default).toBe('{}');
      expect(field('AiRepSettings', 'emailSteps').default).toBe(4);
      expect(field('AiRepSettings', 'stepGapDays').default).toBe('[0,3,7,12]');
      expect(field('AiRepSettings', 'quietStart').default).toBe('09:00');
      expect(field('AiRepSettings', 'quietEnd').default).toBe('18:00');
      expect(field('AiRepSettings', 'sendDays').default).toBe('[1,2,3,4,5]');
      expect(field('AiRepSettings', 'maxPerLeadPerDay').default).toBe(1);
      expect(field('AiRepSettings', 'maxPerTenantPerDay').default).toBe(100);
      expect(field('AiRepSettings', 'tenantId').isUnique).toBe(true);
      expect(field('AiRepSettings', 'updatedByUserId').isRequired).toBe(false);
      expect(field('AiRepSettings', 'updatedAt').isUpdatedAt).toBe(true);
    });

    it('AiRepSettings default stepGapDays has one entry per default emailStep, starting at 0, ascending', () => {
      const gaps = JSON.parse(String(field('AiRepSettings', 'stepGapDays').default));
      expect(gaps).toHaveLength(Number(field('AiRepSettings', 'emailSteps').default));
      expect(gaps[0]).toBe(0);
      for (let i = 1; i < gaps.length; i += 1) expect(gaps[i]).toBeGreaterThan(gaps[i - 1]);
    });

    it('AiRepEnrollment: fields, defaults, optionality', () => {
      const required = ['id', 'tenantId', 'leadId', 'status', 'ownerUserId', 'step', 'failureCount', 'startedAt', 'createdAt', 'updatedAt'];
      const optional = ['ownerEmployeeId', 'enrolledByUserId', 'product', 'productReason', 'nextActionType', 'nextActionAt',
        'lastActionAt', 'lastInboundAt', 'pendingDraft', 'outcome', 'stopReason', 'leaseUntil', 'endedAt'];
      for (const f of required) expect(field('AiRepEnrollment', f).isRequired).toBe(true);
      for (const f of optional) expect(field('AiRepEnrollment', f).isRequired).toBe(false);
      expect(field('AiRepEnrollment', 'status').default).toBe('ACTIVE');
      expect(field('AiRepEnrollment', 'step').default).toBe(0);
      expect(field('AiRepEnrollment', 'failureCount').default).toBe(0);
      expect(field('AiRepEnrollment', 'pendingDraft').type).toBe('Json');
      expect(field('AiRepEnrollment', 'leaseUntil').type).toBe('DateTime');
      expect(dmmfModel('AiRepEnrollment').uniqueFields).toEqual([['tenantId', 'leadId']]);
    });

    it('AiRepEvent: cascades on enrollment delete and has the design fields', () => {
      const rel = field('AiRepEvent', 'enrollment');
      expect(rel.relationOnDelete).toBe('Cascade');
      expect(rel.relationFromFields).toEqual(['enrollmentId']);
      for (const f of ['enrollmentId', 'tenantId', 'leadId', 'type', 'summary', 'createdAt']) {
        expect(field('AiRepEvent', f).isRequired).toBe(true);
      }
      for (const f of ['channel', 'metadata', 'emailId']) expect(field('AiRepEvent', f).isRequired).toBe(false);
    });

    it('Lead: timezone optional, doNotContact defaults false', () => {
      expect(field('Lead', 'timezone').isRequired).toBe(false);
      expect(field('Lead', 'timezone').type).toBe('String');
      expect(field('Lead', 'doNotContact').default).toBe(false);
      expect(field('Lead', 'doNotContact').isRequired).toBe(true);
    });

    it('every new model carries tenantId (tenant isolation is possible on every query)', () => {
      for (const m of ['AiRepSettings', 'AiRepEnrollment', 'AiRepEvent']) {
        expect(field(m, 'tenantId').isRequired).toBe(true);
      }
    });
  });
});
