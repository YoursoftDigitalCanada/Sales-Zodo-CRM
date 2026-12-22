jest.mock('../../src/config/database', () => ({
  prisma: { lead: { create: jest.fn(), update: jest.fn(), findFirst: jest.fn() } },
}));

import { prisma } from '../../src/config/database';
import { LeadsRepository } from '../../src/modules/leads/leads.repository';

const db = prisma as any;
const repository = new LeadsRepository();

describe('lead mobile number (NEW-047)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    db.lead.findFirst.mockResolvedValue({ id: 'lead-1', phone: '4165550100', mobileNo: '6475550199' });
  });

  it('keeps a mobile number that differs from the phone on create', async () => {
    await repository.create('tenant-1', { firstName: 'Sam', phone: '4165550100', mobileNo: '6475550199' } as any);
    expect(db.lead.create.mock.calls[0][0].data).toEqual(expect.objectContaining({ phone: '4165550100', mobileNo: '6475550199' }));
  });

  it('falls back to the phone when no mobile is given on create', async () => {
    await repository.create('tenant-1', { firstName: 'Sam', phone: '4165550100' } as any);
    expect(db.lead.create.mock.calls[0][0].data.mobileNo).toBe('4165550100');
  });

  it('saves a different mobile number on update', async () => {
    await repository.update('lead-1', 'tenant-1', { phone: '4165550100', mobileNo: '6475550123' });
    expect(db.lead.update.mock.calls[0][0].data).toEqual(expect.objectContaining({ phone: '4165550100', mobileNo: '6475550123' }));
  });

  it('does not overwrite the mobile number when only the phone changes', async () => {
    await repository.update('lead-1', 'tenant-1', { phone: '4165550111' });
    expect(db.lead.update.mock.calls[0][0].data.phone).toBe('4165550111');
    expect(db.lead.update.mock.calls[0][0].data.mobileNo).toBeUndefined();
  });

  it('falls back to the phone when the mobile is cleared', async () => {
    await repository.update('lead-1', 'tenant-1', { phone: '4165550100', mobileNo: null as unknown as string });
    expect(db.lead.update.mock.calls[0][0].data.mobileNo).toBe('4165550100');
  });
});
