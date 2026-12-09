// QA for AI Sales Rep Phase 1 Task 12: edge cases of the two new lead fields in
// UpdateLeadSchema, and that the AI assistant's own lead update tool cannot touch
// the do-not-contact flag or the time zone.
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/config/database', () => ({ prisma: {} }));

import { CreateLeadSchema, UpdateLeadSchema } from '@contracts/lead';
import { toLeadResponseDto } from '../../src/modules/leads/leads.dto';
import { toolByName } from '../../src/modules/ai-agent/agent-tools';

describe('UpdateLeadSchema timezone edges', () => {
  it.each(['UTC', 'Etc/GMT+5', 'America/Argentina/Buenos_Aires', 'Asia/Kolkata', 'Pacific/Chatham'])('accepts %s', (tz) => {
    expect(UpdateLeadSchema.parse({ timezone: tz }).timezone).toBe(tz);
  });

  it('trims surrounding spaces', () => {
    expect(UpdateLeadSchema.parse({ timezone: '  Europe/London ' }).timezone).toBe('Europe/London');
  });

  it.each(['', '   ', 'Mars/Olympus', 'America/Toronto\n', 'x'.repeat(65), '../../etc/passwd', '<script>'])('never yields an empty or unknown zone for %j', (tz) => {
    const r = UpdateLeadSchema.safeParse({ timezone: tz });
    if (r.success) {
      // Only acceptable if it came out as a real zone after trimming.
      expect(r.data.timezone).toBeTruthy();
      expect(() => new Intl.DateTimeFormat('en-US', { timeZone: r.data.timezone as string })).not.toThrow();
    } else {
      expect(r.success).toBe(false);
    }
  });

  it('rejects non-string zones and non-boolean flags', () => {
    for (const body of [{ timezone: 5 }, { timezone: {} }, { doNotContact: 'true' }, { doNotContact: 0 }, { doNotContact: null }]) {
      expect(UpdateLeadSchema.safeParse(body).success).toBe(false);
    }
  });

  it('accepts false for the flag (switching do-not-contact off)', () => {
    expect(UpdateLeadSchema.parse({ doNotContact: false }).doNotContact).toBe(false);
  });

  it('leaves both fields out when they are not sent (no accidental reset)', () => {
    const parsed = UpdateLeadSchema.parse({ firstName: 'Ada' });
    expect('timezone' in parsed).toBe(false);
    expect('doNotContact' in parsed).toBe(false);
  });

  it('create is unchanged: the two fields are not part of CreateLeadSchema', () => {
    const shape = (CreateLeadSchema as any).shape ?? {};
    expect('doNotContact' in shape).toBe(false);
    expect('timezone' in shape).toBe(false);
  });
});

describe('lead response', () => {
  it('turns undefined/null flags into false and keeps a stored zone', () => {
    expect(toLeadResponseDto({ id: 'l', tenantId: 't', firstName: 'A', doNotContact: null } as any).doNotContact).toBe(false);
    expect(toLeadResponseDto({ id: 'l', tenantId: 't', firstName: 'A', timezone: 'UTC' } as any).timezone).toBe('UTC');
  });
});

describe('AI assistant update_lead tool', () => {
  const tool = toolByName.get('update_lead')!;

  it('exists', () => {
    expect(tool).toBeDefined();
  });

  it('cannot clear or set do-not-contact or the time zone', () => {
    const leadId = '11111111-1111-4111-8111-111111111111';
    expect(tool.schema.safeParse({ leadId, doNotContact: false }).success).toBe(false);
    expect(tool.schema.safeParse({ leadId, timezone: 'UTC' }).success).toBe(false);
  });
});
