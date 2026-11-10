jest.mock('../../src/config/database', () => ({ prisma: { $transaction: jest.fn() } }));
jest.mock('../../src/common/utils/logger', () => ({ logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() } }));
jest.mock('../../src/common/services/activity-logger.service', () => ({ activityLogger: { log: jest.fn() } }));

import { prisma } from '../../src/config/database';
import { LeadsService } from '../../src/modules/leads/leads.service';

describe('new lead sales records', () => {
  const lead = { id: 'lead-1', firstName: 'Demo', lastName: 'Roofing', companyName: 'Demo Roofing', email: 'demo@example.com', phone: '+14165550100' };
  const tx = {
    client: { findFirst: jest.fn(), create: jest.fn() },
    contact: { findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn(), update: jest.fn() },
    task: { findFirst: jest.fn(), create: jest.fn() },
    lead: { update: jest.fn() },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (prisma.$transaction as jest.Mock).mockImplementation((callback) => callback(tx));
    tx.client.findFirst.mockResolvedValue({ id: 'company-1' });
    tx.contact.findMany.mockResolvedValue([]);
    tx.contact.create.mockResolvedValue({ id: 'new-contact' });
    tx.contact.update.mockResolvedValue({ id: 'matching-contact' });
    tx.task.findFirst.mockResolvedValue({ id: 'task-1' });
  });

  it.each([null, { id: 'existing-primary' }])('preserves the account primary when it is %s', async (primary) => {
    tx.contact.findFirst.mockResolvedValue(primary);
    await (new LeadsService() as any).ensureLeadSalesRecords('tenant-1', lead, undefined, { logPreparation: false });
    expect(tx.contact.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      companyId: 'company-1', contactName: 'Demo Roofing', email: lead.email, isPrimaryContact: !primary,
    }) });
    expect(tx.contact.update).not.toHaveBeenCalled();
    expect(tx.lead.update).toHaveBeenCalledWith({ where: { id: 'lead-1' }, data: { convertedToClientId: 'company-1', convertedToContactId: 'new-contact' } });
  });

  it('reuses the matching lead contact without promoting it over an existing primary', async () => {
    tx.contact.findMany.mockResolvedValue([{ id: 'matching-contact', companyId: 'company-1', isPrimaryContact: false }]);
    tx.contact.findFirst.mockResolvedValue({ id: 'existing-primary' });
    await (new LeadsService() as any).ensureLeadSalesRecords('tenant-1', lead, undefined, { logPreparation: false });
    expect(tx.contact.update).toHaveBeenCalledWith({ where: { id: 'matching-contact' }, data: expect.objectContaining({ isPrimaryContact: false }) });
    expect(tx.contact.create).not.toHaveBeenCalled();
  });

  it('prepares an account and task for a company-only lead without inventing a contact', async () => {
    tx.client.findFirst.mockResolvedValue(null);
    tx.client.create.mockResolvedValue({ id: 'company-1' });
    const companyLead = { id: 'lead-2', firstName: 'Example Roofing', lastName: '', companyName: 'Example Roofing', email: '', phone: '6045551212' };
    await (new LeadsService() as any).ensureLeadSalesRecords('tenant-1', companyLead, undefined, { logPreparation: false });
    expect(tx.client.create).toHaveBeenCalledWith({ data: expect.objectContaining({ contactName: null, companyName: 'Example Roofing' }) });
    expect(tx.contact.findMany).not.toHaveBeenCalled();
    expect(tx.contact.create).not.toHaveBeenCalled();
    expect(tx.lead.update).toHaveBeenCalledWith({ where: { id: 'lead-2' }, data: { convertedToClientId: 'company-1', convertedToContactId: null } });
  });
});
