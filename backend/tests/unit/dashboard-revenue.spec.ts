const mockPrisma = {
  invoicePayment: {
    groupBy: jest.fn(),
    findMany: jest.fn(),
  },
};
const mockInvoicesService = { getMany: jest.fn() };

jest.mock('../../src/config/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/modules/invoices/invoices.service', () => ({ invoicesService: mockInvoicesService }));

import { dashboardService } from '../../src/modules/dashboard/dashboard.service';
import { PERMISSIONS } from '../../src/common/constants/permissions';

const onlyInvoices = {
  includeLeads: false,
  includeInvoices: true,
  includeProjects: false,
  includeClients: false,
  includeTasks: false,
  includeQuotes: false,
  includeInspections: false,
};

describe('dashboard collected revenue', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers().setSystemTime(new Date('2026-09-28T12:00:00.000Z'));
    mockInvoicesService.getMany.mockResolvedValue({
      data: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false },
    });
    mockPrisma.invoicePayment.groupBy.mockResolvedValue([
      { status: 'SUCCESSFUL', _sum: { amount: 5000, refundAmount: 0 } },
      { status: 'PARTIALLY_REFUNDED', _sum: { amount: 1200, refundAmount: 200 } },
      { status: 'REFUNDED', _sum: { amount: 300, refundAmount: 300 } },
      { status: 'FAILED', _sum: { amount: 500, refundAmount: 0 } },
      { status: 'VOIDED', _sum: { amount: 700, refundAmount: 0 } },
    ]);
    mockPrisma.invoicePayment.findMany.mockResolvedValue([
      { status: 'SUCCESSFUL', amount: 5000, refundAmount: 0, paymentDate: new Date('2026-09-27T12:00:00.000Z'), refundedAt: null },
      { status: 'PARTIALLY_REFUNDED', amount: 1200, refundAmount: 200, paymentDate: new Date('2026-09-17T12:00:00.000Z'), refundedAt: new Date('2026-09-26T12:00:00.000Z') },
      { status: 'REFUNDED', amount: 300, refundAmount: 300, paymentDate: new Date('2026-09-17T12:00:00.000Z'), refundedAt: new Date('2026-09-25T12:00:00.000Z') },
      { status: 'FAILED', amount: 500, refundAmount: 0, paymentDate: new Date('2026-09-27T12:00:00.000Z'), refundedAt: null },
      { status: 'VOIDED', amount: 700, refundAmount: 0, paymentDate: new Date('2026-09-27T12:00:00.000Z'), refundedAt: null },
    ]);
  });

  afterEach(() => jest.useRealTimers());

  it('counts partial receipts and subtracts refunds without counting failed or voided payments', async () => {
    const summary = await dashboardService.getSummary({
      tenantId: 'tenant-a',
      permissions: [PERMISSIONS.INVOICES_VIEW, PERMISSIONS.PAYMENTS_VIEW],
      enabledModules: ['invoices', 'payments'],
      includes: onlyInvoices,
    });

    expect(summary).toMatchObject({
      revenueCollected: 6000,
      revenueCurrentPeriod: 4500,
      revenuePreviousPeriod: 1500,
      totalEarnings: 6000,
      revenueAvailable: true,
    });
    expect(mockPrisma.invoicePayment.groupBy).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: 'tenant-a', invoiceId: { not: null } },
    }));
    expect(mockPrisma.invoicePayment.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-a', invoiceId: { not: null } }),
    }));
  });

  it('does not query payments for a user without invoice viewing permission', async () => {
    const summary = await dashboardService.getSummary({ tenantId: 'tenant-b', permissions: [], enabledModules: ['invoices', 'payments'], includes: onlyInvoices });
    expect(summary.revenueAvailable).toBe(false);
    expect(mockPrisma.invoicePayment.groupBy).not.toHaveBeenCalled();
    expect(mockPrisma.invoicePayment.findMany).not.toHaveBeenCalled();
  });

  it('signals a failed financial query instead of treating it as real zero revenue', async () => {
    mockPrisma.invoicePayment.groupBy.mockRejectedValueOnce(new Error('database unavailable'));
    const summary = await dashboardService.getSummary({
      tenantId: 'tenant-a', permissions: [PERMISSIONS.INVOICES_VIEW, PERMISSIONS.PAYMENTS_VIEW], enabledModules: ['invoices', 'payments'], includes: onlyInvoices,
    });
    expect(summary.revenueAvailable).toBe(false);
  });

  it('does not query payment totals when Payments is disabled or denied', async () => {
    const withoutModule = await dashboardService.getSummary({
      tenantId: 'tenant-a',
      permissions: [PERMISSIONS.INVOICES_VIEW, PERMISSIONS.PAYMENTS_VIEW],
      enabledModules: ['invoices'],
      includes: onlyInvoices,
    });
    expect(withoutModule.revenueAvailable).toBe(false);
    expect(mockPrisma.invoicePayment.groupBy).not.toHaveBeenCalled();

    const withoutPermission = await dashboardService.getSummary({
      tenantId: 'tenant-a',
      permissions: [PERMISSIONS.INVOICES_VIEW],
      enabledModules: ['invoices', 'payments'],
      includes: onlyInvoices,
    });
    expect(withoutPermission.revenueAvailable).toBe(false);
    expect(mockPrisma.invoicePayment.groupBy).not.toHaveBeenCalled();
  });
});
