import { advancedCopilotEnabled, requireAdvancedCopilot } from '../../src/modules/copilot/copilot-rollout';

const original = process.env.COPILOT_ADVANCED_TENANTS;
afterEach(() => {
    if (original === undefined) delete process.env.COPILOT_ADVANCED_TENANTS;
    else process.env.COPILOT_ADVANCED_TENANTS = original;
});

it('keeps advanced actions off by default and allows only named tenants', () => {
    delete process.env.COPILOT_ADVANCED_TENANTS;
    expect(advancedCopilotEnabled('tenant-a')).toBe(false);
    process.env.COPILOT_ADVANCED_TENANTS = 'tenant-a, tenant-c';
    expect(advancedCopilotEnabled('tenant-a')).toBe(true);
    expect(advancedCopilotEnabled('tenant-b')).toBe(false);
});

it('rejects an unlisted tenant before advanced route execution', () => {
    process.env.COPILOT_ADVANCED_TENANTS = 'tenant-a';
    const next = jest.fn();
    requireAdvancedCopilot({ context: { tenantId: 'tenant-b' } } as any, {} as any, next);
    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 403 });
});
