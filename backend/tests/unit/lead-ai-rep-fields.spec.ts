import { UpdateLeadSchema } from '@contracts/lead';
import { toLeadResponseDto } from '../../src/modules/leads/leads.dto';

describe('lead update schema: AI Sales Rep fields', () => {
  it('accepts a valid IANA time zone and the do-not-contact flag', () => {
    const parsed = UpdateLeadSchema.parse({ timezone: 'America/Toronto', doNotContact: true });
    expect(parsed.timezone).toBe('America/Toronto');
    expect(parsed.doNotContact).toBe(true);
  });

  it('accepts null to clear the time zone and an empty update', () => {
    expect(UpdateLeadSchema.parse({ timezone: null }).timezone).toBeNull();
    expect(UpdateLeadSchema.parse({})).toEqual({});
  });

  it('rejects an invalid time zone and a non-boolean flag', () => {
    expect(UpdateLeadSchema.safeParse({ timezone: 'Mars/Olympus' }).success).toBe(false);
    expect(UpdateLeadSchema.safeParse({ doNotContact: 'yes' }).success).toBe(false);
  });

  it('still accepts the existing fields', () => {
    expect(UpdateLeadSchema.safeParse({ firstName: 'Ada', status: 'NEW' }).success).toBe(true);
  });

  it('returns both fields in the lead response', () => {
    const dto = toLeadResponseDto({ id: 'l1', tenantId: 't1', firstName: 'Ada', timezone: 'Europe/London', doNotContact: true } as any);
    expect(dto.timezone).toBe('Europe/London');
    expect(dto.doNotContact).toBe(true);
    const bare = toLeadResponseDto({ id: 'l2', tenantId: 't1', firstName: 'Bo' } as any);
    expect(bare.timezone).toBeNull();
    expect(bare.doNotContact).toBe(false);
  });
});
