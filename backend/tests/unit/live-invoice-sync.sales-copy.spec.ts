jest.mock('../../src/config/database', () => ({ prisma: {} }));

import { LiveInvoiceSyncService } from '../../src/modules/projects/live-invoice-sync.service';

describe('legacy project invoice fallback copy', () => {
  const service = new LiveInvoiceSyncService() as any;

  it('uses generic Sales CRM-safe fallback line and note copy', () => {
    const project = {
      name: 'QA-20260928-agent3-software-deal',
      projectNumber: 'DL-2026-001',
      description: null,
      contractValue: 2500,
      quote: null,
      client: null,
      projectMaterials: [],
      projectLaborEntries: [],
      projectExpenses: [],
    };

    const lineItems = service.buildLineItems(project, 0);
    const notes = service.buildNotes(project);

    expect(lineItems).toEqual([expect.objectContaining({
      description: 'Services for QA-20260928-agent3-software-deal',
      amount: 2500,
    })]);
    expect(notes).toBe('Generated from deal DL-2026-001.');
    expect(`${lineItems[0].description} ${notes}`).not.toMatch(/roof|roofing|inspection|claim|job site/i);
  });
});
