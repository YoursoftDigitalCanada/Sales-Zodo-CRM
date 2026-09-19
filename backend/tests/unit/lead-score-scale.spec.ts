jest.mock('../../src/config/database', () => ({
  prisma: { lead: { create: jest.fn(), update: jest.fn(), findFirst: jest.fn() } },
}));

import { prisma } from '../../src/config/database';
import { LeadsRepository } from '../../src/modules/leads/leads.repository';
import { toLeadResponseDto } from '../../src/modules/leads/leads.dto';
import { UpdateLeadSchema } from '@contracts/lead';

const db = prisma as any;
const repository = new LeadsRepository();

describe('lead score scale provenance', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    db.lead.findFirst.mockResolvedValue({ id: 'lead-1', leadScore: 4, leadScoreScale: null });
  });

  it.each([0, 4, 70])('tags newly created manual score %s', async (leadScore) => {
    await repository.create('tenant-1', { firstName: 'Fixture', leadScore } as any);
    expect(db.lead.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ leadScore, leadScoreScale: 100 }) }));
  });

  it.each([0, 4, 70])('tags an explicit manual score update of %s', async (leadScore) => {
    db.lead.findFirst.mockResolvedValue({ id: 'lead-1', leadScore: 8, leadScoreScale: null });
    await repository.update('lead-1', 'tenant-1', { leadScore });
    expect(db.lead.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ leadScore, leadScoreScale: 100 }) }));
  });

  it('does not relabel historical scores during unrelated updates', async () => {
    await repository.update('lead-1', 'tenant-1', { firstName: 'Updated' });
    expect(db.lead.update.mock.calls[0][0].data.leadScore).toBeUndefined();
    expect(db.lead.update.mock.calls[0][0].data.leadScoreScale).toBeUndefined();
  });

  it('does not relabel an unchanged legacy score resubmitted in a full edit payload', async () => {
    await repository.update('lead-1', 'tenant-1', { firstName: 'Updated', leadScore: 4 });
    expect(db.lead.update.mock.calls[0][0].data.leadScore).toBeUndefined();
    expect(db.lead.update.mock.calls[0][0].data.leadScoreScale).toBeUndefined();
  });

  it('preserves a concurrent 65/100 score when a full payload resubmits the unchanged legacy 8', async () => {
    let stored: Record<string, unknown> = { id: 'lead-1', leadScore: 8, leadScoreScale: null };
    db.lead.findFirst.mockResolvedValue({ ...stored });
    db.lead.update.mockImplementationOnce(async ({ data }: { data: Record<string, unknown> }) => {
      // Automatic scoring commits after the repository read, before this update.
      stored = { ...stored, leadScore: 65, leadScoreScale: 100 };
      for (const [key, value] of Object.entries(data)) {
        if (value !== undefined) stored[key] = value;
      }
      return stored;
    });

    const result = await repository.update('lead-1', 'tenant-1', { firstName: 'Updated', leadScore: 8 });

    expect(result).toMatchObject({ firstName: 'Updated', leadScore: 65, leadScoreScale: 100 });
    expect(db.lead.update.mock.calls[0][0].data.leadScore).toBeUndefined();
    expect(db.lead.update.mock.calls[0][0].data.leadScoreScale).toBeUndefined();
  });

  it('clears provenance when a score is explicitly cleared', async () => {
    await repository.update('lead-1', 'tenant-1', { leadScore: null } as any);
    expect(db.lead.update.mock.calls[0][0].data).toMatchObject({ leadScore: null, leadScoreScale: null });
  });

  it('does not accept client-supplied provenance', () => {
    expect(UpdateLeadSchema.parse({ leadScore: 4, leadScoreScale: 10 })).toEqual({ leadScore: 4 });
  });

  it.each([null, 100])('exposes stored scale %s in the response without changing the score', (leadScoreScale) => {
    const result = toLeadResponseDto({ id: 'lead-1', firstName: 'Fixture', lastName: 'Lead', leadScore: 4, leadScoreScale, tags: [] } as any);
    expect(result).toMatchObject({ leadScore: 4, leadScoreScale });
  });
});
