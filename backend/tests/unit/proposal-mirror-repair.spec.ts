const mockDb = {
  tenant: { findUnique: jest.fn() },
  employee: { findFirst: jest.fn() },
  quote: { findMany: jest.fn(), findFirst: jest.fn() },
  proposal: { findMany: jest.fn(), findFirst: jest.fn(), count: jest.fn() },
  project: { findMany: jest.fn(), findFirst: jest.fn(), count: jest.fn() },
  contract: { findMany: jest.fn(), count: jest.fn() },
  invoice: { findMany: jest.fn(), count: jest.fn() },
  documentMetadata: { findMany: jest.fn(), count: jest.fn() },
  salesReminderSchedule: { findMany: jest.fn() },
  signedContract: { findMany: jest.fn() },
  auditLog: { create: jest.fn() },
  $queryRaw: jest.fn(),
  $transaction: jest.fn(),
};
const mockValidateSalesProposalLinks = jest.fn();
const mockSyncSalesProposal = jest.fn();

jest.mock('../../src/config/database', () => ({ prisma: mockDb }));
jest.mock('../../src/modules/quotes/sales-proposal-compat', () => ({
  validateSalesProposalLinks: mockValidateSalesProposalLinks,
  syncSalesProposal: mockSyncSalesProposal,
}));

import { proposalMirrorRepairService } from '../../src/modules/quotes/proposal-mirror-repair.service';

const quote = (overrides: Record<string, unknown> = {}) => ({
  id: 'quote-1', tenantId: 'tenant-1', quoteNumber: 'QT-001', status: 'SENT',
  clientId: 'client-1', leadId: 'lead-1', createdById: 'employee-1',
  notes: null, terms: null, sentAt: new Date('2026-01-01T00:00:00.000Z'),
  signedAt: null, signedBy: null, signatureData: null, signerIpAddress: null,
  ...overrides,
});

const alignedMirror = (overrides: Record<string, unknown> = {}) => ({
  id: 'proposal-1', proposalNumber: 'PR-QT-001', status: 'SENT',
  clientId: 'client-1', leadId: 'lead-1', contactId: 'contact-1', projectId: 'deal-1',
  sentAt: new Date('2026-01-01T00:00:00.000Z'), signedAt: null,
  signedByName: null, signatureData: null, signerIpAddress: null,
  ...overrides,
});

describe('historical Quote/Proposal mirror repair', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDb.tenant.findUnique.mockResolvedValue({ id: 'tenant-1', settings: { enabledModules: ['sales-crm'] } });
    mockDb.employee.findFirst.mockResolvedValue({ id: 'employee-1' });
    mockDb.quote.findMany.mockResolvedValue([]);
    mockDb.quote.findFirst.mockResolvedValue(quote());
    mockDb.proposal.findMany.mockResolvedValue([]);
    mockDb.proposal.findFirst.mockResolvedValue(null);
    mockDb.project.findMany.mockResolvedValue([]);
    mockDb.project.findFirst.mockResolvedValue(null);
    mockDb.contract.findMany.mockResolvedValue([]);
    mockDb.invoice.findMany.mockResolvedValue([]);
    mockDb.documentMetadata.findMany.mockResolvedValue([]);
    for (const model of ['proposal', 'project', 'contract', 'invoice', 'documentMetadata'] as const) {
      mockDb[model].count.mockResolvedValue(0);
    }
    mockDb.salesReminderSchedule.findMany.mockResolvedValue([]);
    mockDb.signedContract.findMany.mockResolvedValue([]);
    mockDb.auditLog.create.mockResolvedValue({ id: 'audit-1' });
    mockDb.$queryRaw.mockResolvedValue([{ id: 'quote-1' }]);
    mockDb.$transaction.mockImplementation(async (work) => work(mockDb));
    mockValidateSalesProposalLinks.mockResolvedValue({ deal: null, clientId: 'client-1', leadId: 'lead-1', contactId: null });
    mockSyncSalesProposal.mockResolvedValue({ id: 'proposal-1' });
  });

  it('marks a valid missing mirror CREATE and scopes every relationship lookup to the tenant', async () => {
    const finding = await proposalMirrorRepairService.inspect('tenant-1', quote() as any, mockDb as any);

    expect(finding).toMatchObject({
      quoteId: 'quote-1', disposition: 'CREATE', reasons: [],
      related: { dealIds: [], contractIds: [], invoiceIds: [], documentIds: [], reminderIds: [] },
    });
    for (const model of ['proposal', 'project', 'contract', 'invoice', 'documentMetadata', 'salesReminderSchedule', 'signedContract'] as const) {
      expect(mockDb[model].findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ tenantId: 'tenant-1' }),
      }));
    }
    expect(mockValidateSalesProposalLinks).toHaveBeenCalledWith('tenant-1', expect.any(Object), undefined, mockDb);
  });

  it('accepts a mirror-linked Deal without a reverse Quote link', async () => {
    mockDb.proposal.findMany.mockResolvedValue([alignedMirror()]);
    mockDb.project.findFirst.mockResolvedValue({
      id: 'deal-1', quoteId: null, clientId: 'client-1', leadId: 'lead-1',
      contactId: 'contact-1', deletedAt: null,
    });
    mockValidateSalesProposalLinks.mockResolvedValue({ clientId: 'client-1', leadId: 'lead-1' });

    const finding = await proposalMirrorRepairService.inspect('tenant-1', quote() as any, mockDb as any);

    expect(finding).toMatchObject({ disposition: 'ALIGNED', reasons: [], related: { dealIds: ['deal-1'] } });
    expect(mockDb.project.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'deal-1', tenantId: 'tenant-1' },
    }));
  });

  it('reviews foreign or conflicting mirror Deal links and lifecycle evidence', async () => {
    mockDb.proposal.findMany.mockResolvedValue([alignedMirror({
      projectId: 'foreign-deal', signedAt: new Date('2026-01-02T00:00:00.000Z'),
    })]);
    const finding = await proposalMirrorRepairService.inspect('tenant-1', quote() as any, mockDb as any);
    expect(finding).toMatchObject({ disposition: 'REVIEW', related: { dealIds: [] } });
    expect(finding.reasons).toEqual(expect.arrayContaining(['MIRROR_DEAL_NOT_IN_TENANT', 'SIGNATURE_DRIFT']));

    mockDb.project.findFirst.mockResolvedValue({
      id: 'foreign-deal', quoteId: 'another-quote', clientId: 'client-1', leadId: 'lead-1',
      contactId: 'contact-1', deletedAt: null,
    });
    const conflicting = await proposalMirrorRepairService.inspect('tenant-1', quote() as any, mockDb as any);
    expect(conflicting.reasons).toContain('MIRROR_DEAL_QUOTE_MISMATCH');
  });

  it('reviews a Deal that would silently replace missing Quote ownership', async () => {
    mockDb.project.findMany.mockResolvedValue([{
      id: 'deal-1', quoteId: 'quote-1', clientId: 'client-1', leadId: 'lead-1',
      contactId: 'contact-1', deletedAt: null,
    }]);
    const finding = await proposalMirrorRepairService.inspect('tenant-1', quote({ clientId: null }) as any, mockDb as any);
    expect(finding).toMatchObject({ disposition: 'REVIEW' });
    expect(finding.reasons).toContain('DEAL_CLIENT_MISMATCH');
    expect(mockSyncSalesProposal).not.toHaveBeenCalled();
  });

  it('fails closed on duplicate mirrors and conflicting downstream relationships', async () => {
    mockDb.proposal.findMany.mockResolvedValue([
      alignedMirror(), alignedMirror({ id: 'proposal-2', proposalNumber: 'PR-QT-001-2' }),
    ]);
    mockDb.project.findMany.mockResolvedValue([{ id: 'deal-1', clientId: 'client-1', leadId: 'lead-1', contactId: 'contact-1', deletedAt: null }]);
    mockDb.contract.findMany.mockResolvedValue([{ id: 'contract-1', clientId: 'other-client', contactId: null, projectId: 'other-deal' }]);
    mockDb.invoice.findMany.mockResolvedValue([{ id: 'invoice-1', clientId: 'other-client', contactId: null, projectId: 'other-deal', contractId: 'other-contract' }]);
    mockDb.documentMetadata.findMany.mockResolvedValue([{
      id: 'document-1', linkedEntityType: 'Proposal', linkedEntityId: 'quote-1',
      file: { tenantId: 'other-tenant', quoteId: 'wrong-quote', projectId: 'other-deal', clientId: 'other-client', deletedAt: null },
      category: { tenantId: 'other-tenant' },
    }]);
    mockDb.salesReminderSchedule.findMany.mockResolvedValue([{
      id: 'reminder-1', entityType: 'Quote', entityId: 'quote-1', reminderType: 'proposal.followup',
      channel: 'EMAIL', status: 'SCHEDULED', payload: { quoteId: 'different-quote' },
    }]);
    mockDb.signedContract.findMany.mockResolvedValue([{
      id: 'signed-1', proposalId: 'quote-1', clientId: 'other-client', leadId: 'lead-1',
    }]);

    const finding = await proposalMirrorRepairService.inspect('tenant-1', quote() as any, mockDb as any);

    expect(finding.disposition).toBe('REVIEW');
    expect(finding.reasons).toEqual(expect.arrayContaining([
      'DUPLICATE_MIRRORS', 'CONTRACT_CLIENT_MISMATCH', 'CONTRACT_DEAL_MISMATCH',
      'INVOICE_CLIENT_MISMATCH', 'INVOICE_CONTRACT_MISMATCH',
      'MISLINKED_PROPOSAL_DOCUMENT', 'CROSS_TENANT_DOCUMENT_FILE',
      'CROSS_TENANT_DOCUMENT_CATEGORY', 'DOCUMENT_QUOTE_MISMATCH', 'DOCUMENT_DEAL_MISMATCH',
      'ACTIVE_LEGACY_QUOTE_REMINDER', 'REMINDER_QUOTE_PAYLOAD_MISMATCH',
      'MISLINKED_SIGNED_CONTRACT',
    ]));
    expect(finding.related).toMatchObject({
      contractIds: ['contract-1'], invoiceIds: ['invoice-1'],
      documentIds: ['document-1'], reminderIds: ['reminder-1'], signedContractIds: ['signed-1'],
    });
    expect(mockValidateSalesProposalLinks).not.toHaveBeenCalled();
  });

  it('reports a foreign or invalid link rather than backfilling it', async () => {
    mockValidateSalesProposalLinks.mockRejectedValue(new Error('cross-tenant client'));
    const finding = await proposalMirrorRepairService.inspect('tenant-1', quote() as any, mockDb as any);
    expect(finding).toMatchObject({ disposition: 'REVIEW', reasons: ['INVALID_OR_CROSS_TENANT_LINK'] });
  });

  it('refuses to mirror a Quote created by an employee outside the tenant', async () => {
    mockDb.employee.findFirst.mockResolvedValueOnce(null);
    const finding = await proposalMirrorRepairService.inspect('tenant-1', quote() as any, mockDb as any);
    expect(finding).toMatchObject({ disposition: 'REVIEW', reasons: ['CROSS_TENANT_QUOTE_CREATOR'] });
    expect(mockDb.employee.findFirst).toHaveBeenCalledWith({
      where: { id: 'employee-1', tenantId: 'tenant-1' }, select: { id: true },
    });
  });

  it('reports cross-tenant child references without revealing foreign row IDs', async () => {
    mockDb.invoice.count.mockResolvedValue(1);
    const finding = await proposalMirrorRepairService.inspect('tenant-1', quote() as any, mockDb as any);
    expect(finding.disposition).toBe('REVIEW');
    expect(finding.reasons).toContain('CROSS_TENANT_QUOTE_REFERENCE');
    expect(finding.related.invoiceIds).toEqual([]);
    expect(mockDb.invoice.count).toHaveBeenCalledWith({
      where: { quoteId: 'quote-1', tenantId: { not: 'tenant-1' } },
    });
  });

  it('rejects roofing-enabled tenants and inventories orphan mirrors without changing data', async () => {
    mockDb.tenant.findUnique.mockResolvedValueOnce({ id: 'tenant-1', settings: { enabledModules: ['roof-estimator'] } });
    await expect(proposalMirrorRepairService.scan('tenant-1')).rejects.toThrow('Sales CRM tenants only');

    mockDb.proposal.findMany.mockResolvedValueOnce([{ id: 'orphan-1', quoteId: 'foreign-quote', proposalNumber: 'PR-001' }]);
    const findings = await proposalMirrorRepairService.scan('tenant-1');
    expect(findings).toEqual([expect.objectContaining({
      quoteId: 'foreign-quote', proposalIds: ['orphan-1'], disposition: 'REVIEW',
      reasons: ['ORPHANED_OR_CROSS_TENANT_PROPOSAL'],
    })]);
    expect(mockDb.quote.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: 'tenant-1' } }));
    expect(mockDb.auditLog.create).not.toHaveBeenCalled();
  });

  it('requires a tenant operator and the exact reviewed dry-run hash', async () => {
    const finding = await proposalMirrorRepairService.inspect('tenant-1', quote() as any, mockDb as any);
    const scanSpy = jest.spyOn(proposalMirrorRepairService, 'scan').mockResolvedValue([finding]);
    try {
      await expect(proposalMirrorRepairService.apply('tenant-1', '0'.repeat(64), 'operator-1'))
        .rejects.toThrow('dry-run report changed');
      mockDb.employee.findFirst.mockResolvedValueOnce(null);
      await expect(proposalMirrorRepairService.apply('tenant-1', proposalMirrorRepairService.reportHash('tenant-1', [finding]), 'other-operator'))
        .rejects.toThrow('tenant admin operator');
      expect(mockDb.employee.findFirst).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ tenantId: 'tenant-1', userId: 'operator-1', isActive: true }),
      }));
      expect(mockDb.$transaction).not.toHaveBeenCalled();
    } finally { scanSpy.mockRestore(); }
  });

  it('creates only a missing mirror in a Quote-locked transaction and records the reviewed hash', async () => {
    const finding = await proposalMirrorRepairService.inspect('tenant-1', quote() as any, mockDb as any);
    const scanSpy = jest.spyOn(proposalMirrorRepairService, 'scan').mockResolvedValue([finding]);
    const hash = proposalMirrorRepairService.reportHash('tenant-1', [finding]);
    try {
      const result = await proposalMirrorRepairService.apply('tenant-1', hash, 'operator-1');
      expect(result.created).toBe(1);
      expect(mockDb.quote.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'quote-1', tenantId: 'tenant-1' } }));
      expect(mockSyncSalesProposal).toHaveBeenCalledWith(mockDb, expect.objectContaining({ tenantId: 'tenant-1', quoteId: 'quote-1' }));
      expect(mockDb.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({
          tenantId: 'tenant-1', userId: 'operator-1', entityId: 'proposal-1',
          newValues: expect.objectContaining({ reviewedReportHash: hash, repair: 'missing-mirror' }),
        }),
      }));
    } finally { scanSpy.mockRestore(); }
  });

  it('does not write again after a fresh audit sees the repaired mirror', async () => {
    mockDb.proposal.findMany.mockResolvedValue([alignedMirror({ contactId: null, projectId: null })]);
    const finding = await proposalMirrorRepairService.inspect('tenant-1', quote() as any, mockDb as any);
    expect(finding.disposition).toBe('ALIGNED');
    const scanSpy = jest.spyOn(proposalMirrorRepairService, 'scan').mockResolvedValue([finding]);
    try {
      const result = await proposalMirrorRepairService.apply(
        'tenant-1', proposalMirrorRepairService.reportHash('tenant-1', [finding]), 'operator-1',
      );
      expect(result.created).toBe(0);
      expect(mockDb.$transaction).not.toHaveBeenCalled();
      expect(mockSyncSalesProposal).not.toHaveBeenCalled();
      expect(mockDb.auditLog.create).not.toHaveBeenCalled();
    } finally { scanSpy.mockRestore(); }
  });
});
