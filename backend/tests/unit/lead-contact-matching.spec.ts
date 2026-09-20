import { findLeadContact } from '../../src/modules/leads/lead-contact-matching';

describe('lead contact identity matching', () => {
  const tx = { contact: { findFirst: jest.fn(), findMany: jest.fn() } };
  const lead = { firstName: 'Demo', lastName: 'Roofing', email: 'demo@example.com', phone: '+14165550100' };

  beforeEach(() => {
    jest.clearAllMocks();
    tx.contact.findFirst.mockResolvedValue(null);
    tx.contact.findMany.mockResolvedValue([]);
  });

  it('does not match a different person by shared phone when the lead has an email', async () => {
    await expect(findLeadContact(tx as any, 'tenant-1', 'company-1', lead)).resolves.toBeNull();
    expect(tx.contact.findMany).toHaveBeenCalledWith({
      where: { AND: [
        { tenantId: 'tenant-1', OR: [{ companyId: 'company-1' }, { companyId: null }] },
        { email: { equals: 'demo@example.com', mode: 'insensitive' } },
      ] }, take: 2,
    });
    expect(JSON.stringify(tx.contact.findMany.mock.calls[0][0])).not.toContain('officePhone');
  });

  it('reuses only a unique matching identity', async () => {
    tx.contact.findMany.mockResolvedValue([{ id: 'correct-contact' }]);
    await expect(findLeadContact(tx as any, 'tenant-1', 'company-1', lead)).resolves.toMatchObject({ id: 'correct-contact' });
    tx.contact.findMany.mockResolvedValue([{ id: 'one' }, { id: 'two' }]);
    await expect(findLeadContact(tx as any, 'tenant-1', 'company-1', lead)).resolves.toBeNull();
  });

  it('requires both name and phone when no email exists', async () => {
    await findLeadContact(tx as any, 'tenant-1', 'company-1', { ...lead, email: '' });
    expect(tx.contact.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { AND: [
        { tenantId: 'tenant-1', OR: [{ companyId: 'company-1' }, { companyId: null }] },
        { contactName: { equals: 'Demo Roofing', mode: 'insensitive' }, OR: [{ mobilePhone: lead.phone }, { officePhone: lead.phone }] },
      ] },
    }));
  });

  it('does not automatically reuse a name-only or phone-only match', async () => {
    await expect(findLeadContact(tx as any, 'tenant-1', 'company-1', { firstName: 'Demo' })).resolves.toBeNull();
    await expect(findLeadContact(tx as any, 'tenant-1', 'company-1', { phone: lead.phone })).resolves.toBeNull();
    expect(tx.contact.findMany).not.toHaveBeenCalled();
  });

  it('keeps explicit links tenant/account scoped and never moves another company contact', async () => {
    tx.contact.findFirst.mockResolvedValue({ id: 'linked-contact', email: lead.email });
    await expect(findLeadContact(tx as any, 'tenant-1', 'company-1', { ...lead, convertedToContactId: 'linked-contact' })).resolves.toMatchObject({ id: 'linked-contact' });
    expect(tx.contact.findFirst).toHaveBeenCalledWith({ where: {
      id: 'linked-contact', tenantId: 'tenant-1', OR: [{ companyId: 'company-1' }, { companyId: null }],
    } });
    expect(tx.contact.findMany).not.toHaveBeenCalled();
  });

  it('does not preserve a legacy link to a different email identity', async () => {
    tx.contact.findFirst.mockResolvedValue({ id: 'wrong-person', email: 'other@example.com' });
    tx.contact.findMany.mockResolvedValue([{ id: 'correct-person', email: lead.email }]);
    await expect(findLeadContact(tx as any, 'tenant-1', 'company-1', { ...lead, convertedToContactId: 'wrong-person' }))
      .resolves.toMatchObject({ id: 'correct-person' });
  });
});
