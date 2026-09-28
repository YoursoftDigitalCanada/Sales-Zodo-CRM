const mockPrisma = {
  project: { findMany: jest.fn() },
  employee: { findMany: jest.fn() },
};

jest.mock('../../src/config/database', () => ({ prisma: mockPrisma }));

import { reportsService } from '../../src/modules/reports/reports.service';
import { reportQuerySchema } from '../../src/modules/reports/reports.validators';

describe('QA-20260928-agent5 reports safeguards', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.project.findMany.mockResolvedValue([]);
    mockPrisma.employee.findMany.mockResolvedValue([]);
  });

  it('filters and buckets won revenue by the recognized close-date precedence', async () => {
    mockPrisma.project.findMany.mockResolvedValueOnce([{
      contractValue: 1250,
      completedAt: null,
      closedDate: new Date('2026-06-15T12:00:00.000Z'),
      actualEndDate: null,
      createdAt: new Date('2025-12-01T12:00:00.000Z'),
    }]);

    const result = await reportsService.getRevenueOverTime('tenant-a', {
      dateFrom: '2026-06-01',
      dateTo: '2026-06-30',
      granularity: 'month',
    });

    expect(mockPrisma.project.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        tenantId: 'tenant-a',
        OR: expect.arrayContaining([
          expect.objectContaining({ completedAt: null, closedDate: expect.any(Object) }),
        ]),
      }),
    }));
    expect(result).toEqual([{ period: '2026-06', revenue: 1250, count: 1 }]);
  });

  it('neutralizes spreadsheet formulas in exported text cells', async () => {
    mockPrisma.project.findMany.mockResolvedValueOnce([{
      status: 'COMPLETED',
      contractValue: 500,
      salesRepId: 'rep-a',
    }]);
    mockPrisma.employee.findMany.mockResolvedValueOnce([{
      id: 'rep-a',
      user: { firstName: '=HYPERLINK("https://example.invalid")', lastName: 'User' },
    }]);

    const csv = await reportsService.exportCsv('tenant-a', { reportType: 'sales' });

    expect(csv).toContain(`"'=HYPERLINK(""https://example.invalid"") User"`);
    expect(csv).not.toContain('\n=HYPERLINK');
  });

  it('rejects invalid report dates and identifiers before they reach Prisma', () => {
    expect(reportQuerySchema.safeParse({ query: { dateFrom: 'not-a-date' } }).success).toBe(false);
    expect(reportQuerySchema.safeParse({ query: { salesRepId: 'not-a-uuid' } }).success).toBe(false);
    expect(reportQuerySchema.safeParse({ query: { dateFrom: '2026-07-02', dateTo: '2026-07-01' } }).success).toBe(false);
  });
});
