const { repairDemoLeadContact } = require('../../scripts/repair-demo-lead-contact');

describe('single website demo contact repair', () => {
  const lead = { id: 'lead-1', tenantId: 'tenant-1', notes: 'Source: ZODO website demo request', email: 'demo@example.test',
    firstName: 'Demo', lastName: 'Roofing', convertedToContactId: 'wrong', convertedToClientId: 'company',
    convertedToContact: { id: 'wrong', tenantId: 'tenant-1', email: 'other@example.test' }, convertedToClient: { id: 'company', tenantId: 'tenant-1' } };
  let tx: any, db: any;
  beforeEach(() => {
    tx = {
      lead: { findUnique: jest.fn().mockResolvedValue(lead), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      contact: { findMany: jest.fn().mockResolvedValue([]), create: jest.fn().mockResolvedValue({ id: 'correct' }) },
      project: { findMany: jest.fn().mockResolvedValue([]), update: jest.fn() },
      contactDeal: { findFirst: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
      leadActivity: { create: jest.fn() },
    };
    db = { $transaction: jest.fn((work: any) => work(tx)) };
  });
  it('is dry-run by default and never changes records', async () => {
    await expect(repairDemoLeadContact(db, 'lead-1')).resolves.toMatchObject({ status: 'dry-run', wouldCreateContact: true });
    expect(tx.contact.create).not.toHaveBeenCalled(); expect(tx.lead.updateMany).not.toHaveBeenCalled();
  });
  it('links a new exact-identity contact with an audit trail, without editing the old person', async () => {
    await expect(repairDemoLeadContact(db, 'lead-1', true)).resolves.toMatchObject({ status: 'repaired', contactId: 'correct' });
    expect(tx.contact.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ email: lead.email, tenantId: lead.tenantId, isPrimaryContact: false }) }));
    expect(tx.lead.updateMany).toHaveBeenCalledWith({ where: { id: 'lead-1', tenantId: 'tenant-1', convertedToContactId: 'wrong' }, data: { convertedToContactId: 'correct' } });
    expect(tx.leadActivity.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ metadata: expect.objectContaining({ before: expect.objectContaining({ contactId: 'wrong' }), afterContactId: 'correct' }) }) }));
  });
  it('does not touch a lead whose contact is already correct', async () => {
    tx.lead.findUnique.mockResolvedValue({ ...lead, convertedToContact: { ...lead.convertedToContact, email: lead.email } });
    await expect(repairDemoLeadContact(db, 'lead-1', true)).resolves.toMatchObject({ status: 'already-correct' });
    expect(tx.lead.updateMany).not.toHaveBeenCalled();
  });
  it('rejects cross-tenant records and ambiguous identities', async () => {
    tx.lead.findUnique.mockResolvedValueOnce({ ...lead, convertedToContact: { ...lead.convertedToContact, tenantId: 'other' } });
    await expect(repairDemoLeadContact(db, 'lead-1', true)).rejects.toThrow('Tenant mismatch');
    tx.contact.findMany.mockResolvedValue([{ id: 'one' }, { id: 'two' }]);
    await expect(repairDemoLeadContact(db, 'lead-1', true)).rejects.toThrow('Ambiguous');
    expect(tx.lead.updateMany).not.toHaveBeenCalled();
  });
  it('repairs only deals directly linked to this lead and records prior associations', async () => {
    tx.project.findMany.mockResolvedValue([{ id: 'deal-1', contactId: 'wrong' }]);
    tx.contactDeal.findFirst.mockResolvedValue({ id: 'link-1' });
    await repairDemoLeadContact(db, 'lead-1', true);
    expect(tx.project.findMany).toHaveBeenCalledWith({ where: { tenantId: 'tenant-1', leadId: 'lead-1', contactId: 'wrong' }, select: { id: true, contactId: true } });
    expect(tx.contactDeal.update).toHaveBeenCalledWith({ where: { id: 'link-1' }, data: { contactId: 'correct' } });
  });
});
