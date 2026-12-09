jest.mock('../../src/config', () => ({
  config: {
    demoLeadIntegration: {
      ownerEmail: 'admin@zodo.ca',
      signingPublicKeyBase64: 'test-public-key',
    },
  },
}));

jest.mock('../../src/config/database', () => ({
  prisma: {
    user: { findUnique: jest.fn() },
    employee: { findFirst: jest.fn() },
    lead: { findFirst: jest.fn(), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
  },
}));

jest.mock('../../src/modules/leads/leads.service', () => ({
  leadsService: {
    create: jest.fn(),
    update: jest.fn(),
  },
}));

jest.mock('../../src/common/utils/logger', () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

import crypto from 'crypto';
import { prisma } from '../../src/config/database';
import { leadsService } from '../../src/modules/leads/leads.service';
import { DemoLeadsIntegrationService } from '../../src/modules/integrations/demo-leads.service';
import { verifyDemoLeadSignature } from '../../src/modules/integrations/demo-leads.signature';
import type { DemoLeadSyncInput } from '../../src/modules/integrations/demo-leads.validators';

const database = prisma as jest.Mocked<typeof prisma>;
const leads = leadsService as jest.Mocked<typeof leadsService>;

const baseInput = (overrides: Partial<DemoLeadSyncInput> = {}): DemoLeadSyncInput => ({
  requestId: '11111111-1111-4111-8111-111111111111',
  firstName: 'Avery',
  lastName: 'Contractor',
  email: 'avery@example.com',
  phone: '+14165550100',
  companyName: 'Avery Roofing',
  role: 'owner-founder',
  teamSize: '6-15',
  crmInterest: 'roofing',
  source: 'google',
  notes: 'Show estimating and job workflows.',
  timezone: 'America/Toronto',
  requestStatus: 'NEW',
  scheduledStart: null,
  scheduledEnd: null,
  meetingLocation: null,
  marketingConsent: false,
  smsConsent: true,
  whatsappConsent: false,
  sourcePage: 'https://www.zodo.ca/book-demo/',
  utmSource: 'google',
  utmMedium: 'paid-search',
  utmCampaign: 'roofing-launch',
  ...overrides,
});

describe('DemoLeadsIntegrationService', () => {
  const service = new DemoLeadsIntegrationService();

  beforeEach(() => {
    jest.clearAllMocks();
    (database.user.findUnique as jest.Mock).mockResolvedValue({
      id: 'user-1',
      tenantId: 'tenant-sales',
      status: 'ACTIVE',
    });
    (database.employee.findFirst as jest.Mock).mockResolvedValue({ id: 'employee-admin' });
    (database.lead.findFirst as jest.Mock).mockResolvedValue(null);
    leads.create.mockResolvedValue({ id: 'lead-1' } as never);
    leads.update.mockResolvedValue({ id: 'lead-1' } as never);
  });

  it('creates an assigned lead in the configured account tenant', async () => {
    const result = await service.sync(baseInput());

    expect(database.user.findUnique).toHaveBeenCalledWith({
      where: { email: 'admin@zodo.ca' },
      select: { id: true, tenantId: true, status: true },
    });
    expect(leads.create).toHaveBeenCalledWith(
      'tenant-sales',
      expect.objectContaining({
        firstName: 'Avery',
        lastName: 'Contractor',
        email: 'avery@example.com',
        organization: 'Avery Roofing',
        companyName: 'Avery Roofing',
        companySize: '6-15',
        productInterest: 'Roofing CRM',
        assignedToId: 'employee-admin',
        status: 'NEW',
        temperature: 'WARM',
        notes: expect.stringContaining('[ZODO_DEMO_REQUEST:11111111-1111-4111-8111-111111111111:START]'),
      }),
      'employee-admin',
      expect.objectContaining({ formOrigin: 'zodo-book-demo' }),
      { skipDuplicateCheck: true },
    );
    expect(result).toEqual({ leadId: 'lead-1', tenantId: 'tenant-sales', created: true });
    // The form's SMS box (ticked) becomes recorded consent on the lead; the WhatsApp box (empty) records nothing.
    expect(database.lead.updateMany).toHaveBeenCalledTimes(1);
    expect(database.lead.updateMany).toHaveBeenCalledWith({
      where: { id: 'lead-1', tenantId: 'tenant-sales', smsConsent: false },
      data: expect.objectContaining({ smsConsent: true, smsConsentSource: 'web form (demo request)' }),
    });
  });

  it('updates the same lead after scheduling without changing sales ownership or status', async () => {
    (database.lead.findFirst as jest.Mock).mockResolvedValue({
      id: 'lead-1',
      notes: 'Sales owner note',
    });
    const input = baseInput({
      requestStatus: 'SCHEDULED',
      scheduledStart: '2026-09-08T13:30:00.000Z',
      scheduledEnd: '2026-09-08T14:00:00.000Z',
      meetingLocation: 'Online video call',
    });

    const result = await service.sync(input);

    const updateData = leads.update.mock.calls[0][2];
    expect(updateData).not.toHaveProperty('status');
    expect(updateData).not.toHaveProperty('temperature');
    expect(updateData).not.toHaveProperty('assignedToId');
    expect(updateData).toEqual(expect.objectContaining({
      nextStep: 'Attend scheduled product demo',
      followUpDateTime: '2026-09-08T13:30:00.000Z',
      notes: expect.stringContaining('Sales owner note'),
    }));
    expect((updateData.notes as string).match(/ZODO_DEMO_REQUEST:11111111-1111-4111-8111-111111111111:START/g)).toHaveLength(1);
    expect(result).toEqual({ leadId: 'lead-1', tenantId: 'tenant-sales', created: false });
  });

  it('retains request markers for idempotent updates while preserving sales notes', async () => {
    await service.sync(baseInput());
    const originalNotes = leads.create.mock.calls[0][1].notes;
    (database.lead.findFirst as jest.Mock).mockResolvedValue({ id: 'lead-1', notes: `Sales note\n\n${originalNotes}` });
    await service.sync(baseInput({ notes: 'Updated demo topics' }));
    const updated = String(leads.update.mock.calls[0][2].notes);
    expect(updated).toContain('Sales note');
    expect(updated).toContain('Updated demo topics');
    expect(updated).not.toContain('Show estimating and job workflows.');
    expect(updated.match(/:START\]/g)).toHaveLength(1);
    expect(updated.match(/:END\]/g)).toHaveLength(1);
    expect(leads.create).toHaveBeenCalledTimes(1);
  });
});

describe('verifyDemoLeadSignature', () => {
  it('accepts an authentic fresh payload and rejects tampering or replay', () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
    const body = baseInput();
    const now = Date.parse('2026-09-05T00:00:00.000Z');
    const timestamp = String(Math.floor(now / 1000));
    const signature = crypto.sign(
      null,
      Buffer.from(`${timestamp}.${JSON.stringify(body)}`),
      privateKey,
    ).toString('base64');
    const publicKeyBase64 = Buffer.from(publicKey.export({ type: 'spki', format: 'pem' })).toString('base64');

    expect(verifyDemoLeadSignature(body, timestamp, signature, publicKeyBase64, now)).toBe(true);
    expect(verifyDemoLeadSignature({ ...body, email: 'tampered@example.com' }, timestamp, signature, publicKeyBase64, now)).toBe(false);
    expect(verifyDemoLeadSignature(body, timestamp, signature, publicKeyBase64, now + 6 * 60 * 1000)).toBe(false);
  });
});
