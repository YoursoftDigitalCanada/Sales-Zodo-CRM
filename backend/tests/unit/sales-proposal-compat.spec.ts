const mockPrisma = {
  project: { findFirst: jest.fn() },
  client: { findFirst: jest.fn() },
  lead: { findFirst: jest.fn() },
  contact: { findFirst: jest.fn() },
  contactDeal: { findFirst: jest.fn() },
};

jest.mock('../../src/config/database', () => ({ prisma: mockPrisma }));

import { syncSalesProposal, validateSalesProposalLinks } from '../../src/modules/quotes/sales-proposal-compat';

describe('Sales proposal compatibility', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('rejects a deal from another tenant before persisting a link', async () => {
    mockPrisma.project.findFirst.mockResolvedValue(null);

    await expect(validateSalesProposalLinks('tenant-1', { dealId: 'other-deal' }))
      .rejects.toThrow('Deal not found for this workspace');
    expect(mockPrisma.project.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'other-deal', tenantId: 'tenant-1', deletedAt: null },
    }));
  });

  it('rejects a mismatched organization even when the deal exists', async () => {
    mockPrisma.project.findFirst.mockResolvedValue({
      id: 'deal-1', name: 'CRM rollout', clientId: 'client-1', leadId: null, contactId: null,
    });

    await expect(validateSalesProposalLinks('tenant-1', { dealId: 'deal-1', clientId: 'client-2' }))
      .rejects.toThrow('organization does not belong to the selected deal');
  });

  it('carries the deal organization, lead, and primary contact into a proposal', async () => {
    mockPrisma.project.findFirst.mockResolvedValue({
      id: 'deal-1', name: 'CRM rollout', clientId: 'client-1', leadId: 'lead-1', contactId: 'contact-1',
    });
    mockPrisma.client.findFirst.mockResolvedValue({ id: 'client-1' });
    mockPrisma.lead.findFirst.mockResolvedValue({ id: 'lead-1' });
    mockPrisma.contact.findFirst.mockResolvedValue({ id: 'contact-1', companyId: 'client-1' });

    await expect(validateSalesProposalLinks('tenant-1', { dealId: 'deal-1' })).resolves.toEqual({
      deal: expect.objectContaining({ id: 'deal-1' }),
      clientId: 'client-1', leadId: 'lead-1', contactId: 'contact-1',
    });
    expect(mockPrisma.contact.findFirst).toHaveBeenCalledWith({
      where: { id: 'contact-1', tenantId: 'tenant-1' },
      select: { id: true, companyId: true },
    });
  });

  it('rejects a cross-tenant contact and a contact from a different organization', async () => {
    mockPrisma.project.findFirst.mockResolvedValue({
      id: 'deal-1', name: 'CRM rollout', clientId: 'client-1', leadId: null, contactId: null,
    });
    mockPrisma.client.findFirst.mockResolvedValue({ id: 'client-1' });
    mockPrisma.contact.findFirst.mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'contact-2', companyId: 'client-2' });

    await expect(validateSalesProposalLinks('tenant-1', { dealId: 'deal-1', contactId: 'contact-2' }))
      .rejects.toThrow('Contact not found for this workspace');
    await expect(validateSalesProposalLinks('tenant-1', { dealId: 'deal-1', contactId: 'contact-2' }))
      .rejects.toThrow('contact does not belong to the selected organization');
  });

  it('requires a standalone contact to be linked to the selected deal', async () => {
    mockPrisma.project.findFirst.mockResolvedValue({
      id: 'deal-1', name: 'CRM rollout', clientId: 'client-1', leadId: null, contactId: null,
    });
    mockPrisma.client.findFirst.mockResolvedValue({ id: 'client-1' });
    mockPrisma.contact.findFirst.mockResolvedValue({ id: 'contact-2', companyId: null });
    mockPrisma.contactDeal.findFirst.mockResolvedValue(null);

    await expect(validateSalesProposalLinks('tenant-1', { dealId: 'deal-1', contactId: 'contact-2' }))
      .rejects.toThrow('contact does not belong to the selected deal');
    expect(mockPrisma.contactDeal.findFirst).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-1', dealId: 'deal-1', contactId: 'contact-2' },
      select: { id: true },
    });
  });

  it('creates one canonical Proposal for repeated sync of the same tenant Quote', async () => {
    let saved: any = null;
    const db = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'quote-1' }]),
      proposal: {
        findMany: jest.fn().mockImplementation(async () => saved ? [saved] : []),
        create: jest.fn().mockImplementation(async ({ data }: any) => {
          saved = { id: 'proposal-1', ...data };
          return saved;
        }),
        update: jest.fn().mockImplementation(async ({ data }: any) => {
          saved = { ...saved, ...data };
          return saved;
        }),
      },
    };
    const input = {
      tenantId: 'tenant-1', quoteId: 'quote-1', quoteNumber: 'QT-00001',
      quoteStatus: 'DRAFT' as const, clientId: 'client-1', leadId: null,
      dealId: 'deal-1', title: 'CRM rollout',
    };

    await syncSalesProposal(db as any, input);
    await syncSalesProposal(db as any, input);

    expect(db.proposal.create).toHaveBeenCalledTimes(1);
    expect(db.proposal.update).toHaveBeenCalledTimes(1);
    expect(saved).toEqual(expect.objectContaining({
      tenantId: 'tenant-1', quoteId: 'quote-1', projectId: 'deal-1', scopeOfWork: 'CRM rollout',
    }));
  });

  it('stops a live sync when historical mirrors are duplicated', async () => {
    const db = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'quote-1' }]),
      proposal: {
        findMany: jest.fn().mockResolvedValue([{ id: 'proposal-a' }, { id: 'proposal-b' }]),
        create: jest.fn(),
        update: jest.fn(),
      },
    };

    await expect(syncSalesProposal(db as any, {
      tenantId: 'tenant-1', quoteId: 'quote-1', quoteNumber: 'QT-1',
      quoteStatus: 'DRAFT', clientId: null, leadId: null,
    })).rejects.toThrow('Multiple Proposal mirrors');
    expect(db.proposal.create).not.toHaveBeenCalled();
    expect(db.proposal.update).not.toHaveBeenCalled();
  });
});
