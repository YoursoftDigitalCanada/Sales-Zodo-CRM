jest.mock('../../src/config/database', () => ({ prisma: { lead: { findFirst: jest.fn(), findMany: jest.fn() } } }));
jest.mock('../../src/common/access/data-access', () => ({ mergeWhereWithAccess: jest.fn((where, access) => ({ AND: [where, access] })) }));

import { prisma } from '../../src/config/database';
import { executeReadTool, isLeadCreateIntent, isLeadReadIntent, sdkPilotEnabled } from '../../src/modules/copilot/copilot-sdk-pilot.service';
import { CopilotAccess } from '../../src/modules/copilot/copilot-permission.guard';

const allowed = { tenantId: 'tenant-a', require: jest.fn(), leadWhere: jest.fn(() => ({ ownerId: 'user-a' })) } as unknown as CopilotAccess;

describe('Agents SDK read-only lead boundary', () => {
    beforeEach(() => { jest.clearAllMocks(); delete process.env.COPILOT_SDK_TENANTS; });

    it('enables only explicitly listed tenants and only lead-read intents', () => {
        process.env.COPILOT_SDK_TENANTS = 'tenant-b, tenant-a';
        expect(sdkPilotEnabled('tenant-a')).toBe(true);
        expect(sdkPilotEnabled('tenant-c')).toBe(false);
        expect(isLeadReadIntent('show lead details')).toBe(true);
        expect(isLeadReadIntent('create a lead')).toBe(false);
        expect(isLeadReadIntent('show lead then delete it')).toBe(false);
        expect(isLeadCreateIntent('create a lead')).toBe(true);
        expect(isLeadCreateIntent('add new lead')).toBe(true);
        expect(isLeadCreateIntent("don't create a lead")).toBe(false);
        expect(isLeadCreateIntent('create a lead source')).toBe(false);
    });

    it('rechecks access and scopes searches to tenant and record access', async () => {
        (prisma.lead.findMany as jest.Mock).mockResolvedValue([]);
        await executeReadTool('tenant-a', allowed, 'search_leads', { query: 'Acme' });
        expect(allowed.require).toHaveBeenCalledWith('leads', 'view');
        expect(prisma.lead.findMany).toHaveBeenCalledWith(expect.objectContaining({
            where: { AND: [expect.objectContaining({ tenantId: 'tenant-a' }), { ownerId: 'user-a' }] }, take: 10,
        }));
    });

    it('rejects tenant mismatches and unknown tools before any database read', async () => {
        await expect(executeReadTool('tenant-b', allowed, 'search_leads', { query: 'Acme' })).rejects.toThrow('Tenant mismatch');
        await expect(executeReadTool('tenant-a', allowed, 'delete_lead', { id: 'x' })).rejects.toThrow('Unknown tool');
        expect(prisma.lead.findMany).not.toHaveBeenCalled();
        expect(prisma.lead.findFirst).not.toHaveBeenCalled();
    });

    it('stops a tool call when the current lead grant has been revoked', async () => {
        const revoked = { tenantId: 'tenant-a', require: jest.fn(() => { throw new Error('Permission revoked'); }), leadWhere: jest.fn() } as unknown as CopilotAccess;
        await expect(executeReadTool('tenant-a', revoked, 'search_leads', { query: 'Acme' })).rejects.toThrow('Permission revoked');
        expect(prisma.lead.findMany).not.toHaveBeenCalled();
    });
});
