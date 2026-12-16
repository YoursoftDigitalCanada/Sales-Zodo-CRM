// QA edge cases for the AI Rep events / timeline helper (Phase 1 Task 4).
const eventCreate = jest.fn();
const activityCreate = jest.fn();
const audit = jest.fn();
const logError = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    aiRepEvent: { create: (...a: unknown[]) => eventCreate(...a) },
    leadActivity: { create: (...a: unknown[]) => activityCreate(...a) },
  },
}));
jest.mock('../../src/modules/ai-agent/agent-audit', () => ({ auditAgentAction: (...a: unknown[]) => audit(...a) }));
jest.mock('../../src/common/utils/logger', () => ({
  logger: { error: (...a: unknown[]) => logError(...a), warn: jest.fn(), info: jest.fn(), debug: jest.fn() },
}));

import { logEvent } from '../../src/modules/ai-rep/ai-rep.events';
import { EVENT_TYPES, AiRepEventType } from '../../src/modules/ai-rep/ai-rep.types';

const enrollment = { id: 'e1', tenantId: 't1', leadId: 'l1', ownerUserId: 'u1', ownerEmployeeId: 'emp1' };

const AUDITED: AiRepEventType[] = [
  'ENROLLED', 'DRAFT_APPROVED', 'EMAIL_SENT', 'AUTO_REPLIED', 'CALL_STARTED', 'CALL_FINISHED', 'DO_NOT_CALL', 'HANDOVER',
  'PAUSED', 'RESUMED', 'STOPPED', 'COMPLETED', 'TAKEN_OVER', 'MESSAGE_SENT', 'OPT_OUT', 'OPT_IN',
  'MEETING_OFFERED', 'MEETING_BOOKED', 'MEETING_CANCELLED', 'MEETING_RESCHEDULED', 'MEETING_REMINDER',
];
const NOT_AUDITED: AiRepEventType[] = ['PRODUCT_CHOSEN', 'DECIDED', 'DETAILS_FOUND', 'DRAFT_READY', 'REPLY_RECEIVED', 'SKIPPED', 'ERROR', 'RESCHEDULED', 'MESSAGE_RECEIVED', 'MESSAGE_FAILED', 'CALL_TOOL', 'CALL_FOLLOW_UP'];

beforeEach(() => {
  jest.resetAllMocks();
  eventCreate.mockResolvedValue({ id: 'ev1' });
  activityCreate.mockResolvedValue({ id: 'a1' });
  audit.mockResolvedValue(undefined);
});

describe('logEvent (QA)', () => {
  it('classifies every known event type as audited or not', () => {
    expect([...AUDITED, ...NOT_AUDITED].sort()).toEqual([...EVENT_TYPES].sort());
  });

  it.each(AUDITED)('audits %s exactly once with tool ai-rep on the lead', async (type) => {
    await logEvent(enrollment, type, `did ${type}`);
    expect(eventCreate).toHaveBeenCalledTimes(1);
    expect(activityCreate).toHaveBeenCalledTimes(1);
    expect(audit).toHaveBeenCalledTimes(1);
    const [actor, entry] = audit.mock.calls[0];
    expect(actor).toMatchObject({ tenantId: 't1', userId: 'u1' });
    expect(entry).toMatchObject({
      tool: 'ai-rep', entityType: 'Lead', entityId: 'l1', description: `did ${type}`,
      details: { eventType: type, enrollmentId: 'e1' },
    });
  });

  it.each(NOT_AUDITED)('does not audit %s but still writes event and timeline', async (type) => {
    await logEvent(enrollment, type, `saw ${type}`);
    expect(eventCreate).toHaveBeenCalledTimes(1);
    expect(activityCreate).toHaveBeenCalledTimes(1);
    expect(audit).not.toHaveBeenCalled();
  });

  it('writes the event with the enrollment tenant, and the timeline entry on the enrollment lead', async () => {
    await logEvent({ ...enrollment, tenantId: 'tenant-B', leadId: 'lead-B' }, 'EMAIL_SENT', 'x');
    expect(eventCreate.mock.calls[0][0].data).toMatchObject({ tenantId: 'tenant-B', leadId: 'lead-B', enrollmentId: 'e1' });
    expect(activityCreate.mock.calls[0][0].data.leadId).toBe('lead-B');
    expect(audit.mock.calls[0][0].tenantId).toBe('tenant-B');
  });

  it('defaults channel, emailId to null and metadata to undefined when no extra is given', async () => {
    await logEvent(enrollment, 'DRAFT_READY', 'Draft ready');
    const data = eventCreate.mock.calls[0][0].data;
    expect(data.channel).toBeNull();
    expect(data.emailId).toBeNull();
    expect(data.metadata).toBeUndefined();
    expect(activityCreate.mock.calls[0][0].data.metadata).toEqual({ eventType: 'DRAFT_READY', enrollmentId: 'e1' });
  });

  it('copies extra metadata into the event row and the timeline metadata', async () => {
    await logEvent(enrollment, 'EMAIL_SENT', 'Sent', { metadata: { step: 2, subject: 'Hi' } });
    expect(eventCreate.mock.calls[0][0].data.metadata).toEqual({ step: 2, subject: 'Hi' });
    expect(activityCreate.mock.calls[0][0].data.metadata).toMatchObject({ eventType: 'EMAIL_SENT', enrollmentId: 'e1', step: 2, subject: 'Hi' });
  });

  it('keeps the real eventType and enrollmentId on the timeline even if extra metadata uses those keys', async () => {
    await logEvent(enrollment, 'REPLY_RECEIVED', 'Reply', { metadata: { eventType: 'EMAIL_SENT', enrollmentId: 'other-enrollment' } });
    const meta = activityCreate.mock.calls[0][0].data.metadata;
    expect(meta.eventType).toBe('REPLY_RECEIVED');
    expect(meta.enrollmentId).toBe('e1');
  });

  it('does not throw when ownerEmployeeId is missing or null', async () => {
    await expect(logEvent({ id: 'e1', tenantId: 't1', leadId: 'l1', ownerUserId: 'u1' }, 'PAUSED', 'p')).resolves.toEqual({ id: 'ev1' });
    await expect(logEvent({ ...enrollment, ownerEmployeeId: null }, 'PAUSED', 'p')).resolves.toEqual({ id: 'ev1' });
    expect(audit).toHaveBeenCalledTimes(2);
  });

  it('passes a huge summary through untruncated to the event and timeline', async () => {
    const big = 'a'.repeat(100_000);
    await logEvent(enrollment, 'EMAIL_SENT', big);
    expect(eventCreate.mock.calls[0][0].data.summary).toBe(big);
    expect(activityCreate.mock.calls[0][0].data.title).toBe(big);
  });

  it('accepts an empty summary', async () => {
    await expect(logEvent(enrollment, 'SKIPPED', '')).resolves.toEqual({ id: 'ev1' });
    expect(activityCreate.mock.calls[0][0].data.title).toBe('');
  });

  it('does not throw when the audit throws synchronously, and logs only the message', async () => {
    audit.mockImplementation(() => { throw new Error('boom sync'); });
    await expect(logEvent(enrollment, 'EMAIL_SENT', 'Sent')).resolves.toEqual({ id: 'ev1' });
    expect(logError).toHaveBeenCalledTimes(1);
    const meta = logError.mock.calls[0][1];
    expect(meta.error).toBe('boom sync');
    expect(JSON.stringify(meta)).not.toMatch(/at .*\.ts/); // no stack
  });

  it('does not throw when the audit rejects with a non-Error value', async () => {
    audit.mockRejectedValue('string failure');
    await expect(logEvent(enrollment, 'STOPPED', 'Stopped')).resolves.toEqual({ id: 'ev1' });
  });

  it('writes nothing else when the event row fails', async () => {
    eventCreate.mockRejectedValue(new Error('db down'));
    await expect(logEvent(enrollment, 'EMAIL_SENT', 'Sent')).rejects.toThrow('db down');
    expect(activityCreate).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it('writes in order: event, then timeline, then audit', async () => {
    const order: string[] = [];
    eventCreate.mockImplementation(async () => { order.push('event'); return { id: 'ev1' }; });
    activityCreate.mockImplementation(async () => { order.push('activity'); return { id: 'a1' }; });
    audit.mockImplementation(async () => { order.push('audit'); });
    await logEvent(enrollment, 'COMPLETED', 'Done');
    expect(order).toEqual(['event', 'activity', 'audit']);
  });

  it('handles concurrent calls independently', async () => {
    let n = 0;
    eventCreate.mockImplementation(async () => ({ id: `ev${++n}` }));
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) => logEvent({ ...enrollment, id: `e${i}` }, 'EMAIL_SENT', `s${i}`)),
    );
    expect(new Set(results.map((r) => r.id)).size).toBe(20);
    expect(activityCreate).toHaveBeenCalledTimes(20);
    expect(audit).toHaveBeenCalledTimes(20);
  });
  // Round 2: re-verify T4-QA-1 and nearby shapes.
  it('T4-QA-1: keeps the real eventType when only eventType is overridden, and keeps other caller keys', async () => {
    await logEvent(enrollment, 'HANDOVER', 'Handed over', { metadata: { eventType: 'EMAIL_SENT', reason: 'pricing' } });
    const meta = activityCreate.mock.calls[0][0].data.metadata;
    expect(meta).toEqual({ eventType: 'HANDOVER', enrollmentId: 'e1', reason: 'pricing' });
    // The AiRepEvent row keeps the caller metadata as given; its own type column is authoritative.
    expect(eventCreate.mock.calls[0][0].data.type).toBe('HANDOVER');
    expect(audit.mock.calls[0][1].details).toEqual({ eventType: 'HANDOVER', enrollmentId: 'e1' });
  });

  it('T4-QA-1: identity keys win even when the caller sets them to null or undefined', async () => {
    await logEvent(enrollment, 'REPLY_RECEIVED', 'Reply', { metadata: { eventType: null, enrollmentId: undefined } });
    const meta = activityCreate.mock.calls[0][0].data.metadata;
    expect(meta.eventType).toBe('REPLY_RECEIVED');
    expect(meta.enrollmentId).toBe('e1');
  });

  it('treats an explicit undefined metadata the same as no metadata', async () => {
    await logEvent(enrollment, 'DRAFT_READY', 'Draft', { metadata: undefined, channel: 'EMAIL', emailId: 'm1' });
    const data = eventCreate.mock.calls[0][0].data;
    expect(data).toMatchObject({ channel: 'EMAIL', emailId: 'm1' });
    expect(data.metadata).toBeUndefined();
    expect(activityCreate.mock.calls[0][0].data.metadata).toEqual({ eventType: 'DRAFT_READY', enrollmentId: 'e1' });
  });

  it('does not mutate the caller metadata object', async () => {
    const callerMeta = { eventType: 'X', step: 3 };
    await logEvent(enrollment, 'EMAIL_SENT', 'Sent', { metadata: callerMeta });
    expect(callerMeta).toEqual({ eventType: 'X', step: 3 });
  });

  it('rejects (and skips the audit) when the timeline write fails', async () => {
    activityCreate.mockRejectedValue(new Error('timeline down'));
    await expect(logEvent(enrollment, 'EMAIL_SENT', 'Sent')).rejects.toThrow('timeline down');
    expect(audit).not.toHaveBeenCalled();
  });
});
