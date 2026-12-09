const eventCreate = jest.fn();
const activityCreate = jest.fn();
const audit = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    aiRepEvent: { create: (...a: unknown[]) => eventCreate(...a) },
    leadActivity: { create: (...a: unknown[]) => activityCreate(...a) },
  },
}));
jest.mock('../../src/modules/ai-agent/agent-audit', () => ({ auditAgentAction: (...a: unknown[]) => audit(...a) }));

import { logEvent } from '../../src/modules/ai-rep/ai-rep.events';

const enrollment = { id: 'e1', tenantId: 't1', leadId: 'l1', ownerUserId: 'u1', ownerEmployeeId: 'emp1' };

beforeEach(() => {
  jest.resetAllMocks();
  eventCreate.mockResolvedValue({ id: 'ev1' });
  activityCreate.mockResolvedValue({ id: 'a1' });
  audit.mockResolvedValue(undefined);
});

describe('logEvent', () => {
  it('writes the event, the timeline entry and the audit entry for a send', async () => {
    const r = await logEvent(enrollment, 'EMAIL_SENT', 'Sent email 1', { channel: 'EMAIL', emailId: 'm1', metadata: { step: 1 } });
    expect(r).toEqual({ id: 'ev1' });
    expect(eventCreate.mock.calls[0][0].data).toMatchObject({
      enrollmentId: 'e1', tenantId: 't1', leadId: 'l1', type: 'EMAIL_SENT', channel: 'EMAIL', summary: 'Sent email 1', emailId: 'm1',
    });
    expect(activityCreate.mock.calls[0][0].data).toMatchObject({ leadId: 'l1', type: 'AI_REP', title: 'Sent email 1' });
    expect(audit).toHaveBeenCalledTimes(1);
    expect(audit.mock.calls[0][0]).toMatchObject({ tenantId: 't1', userId: 'u1', employeeId: 'emp1' });
    expect(audit.mock.calls[0][1]).toMatchObject({ tool: 'ai-rep', entityId: 'l1' });
  });

  it('does not audit events that change nothing', async () => {
    await logEvent(enrollment, 'DRAFT_READY', 'Draft ready');
    expect(eventCreate).toHaveBeenCalled();
    expect(activityCreate).toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it('does not throw when the audit write fails', async () => {
    audit.mockRejectedValue(new Error('audit down'));
    await expect(logEvent(enrollment, 'STOPPED', 'Stopped')).resolves.toEqual({ id: 'ev1' });
    expect(activityCreate).toHaveBeenCalled();
  });
});
