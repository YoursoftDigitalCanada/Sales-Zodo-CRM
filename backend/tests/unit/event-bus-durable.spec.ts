import { CRMEventBus } from '../../src/common/events/event-bus';

describe('durable event dispatch', () => {
  it('resumes after a failed handler without repeating an acknowledged side effect', async () => {
    const bus = new CRMEventBus();
    const completed = new Set<string>();
    const acknowledgements: string[] = [];
    const first = jest.fn().mockResolvedValue(undefined);
    const second = jest.fn().mockRejectedValueOnce(new Error('temporary mail failure')).mockResolvedValue(undefined);
    bus.on('lead.created', first, 'lead.first-task');
    bus.on('lead.created', second, 'lead.mail');
    const payload = { tenantId: 'tenant-a', leadId: 'lead-a', leadName: 'Ada' };
    const acknowledge = async (key: string) => { acknowledgements.push(key); };

    await expect(bus.dispatchDurable('lead.created', payload, completed, acknowledge)).rejects.toThrow('temporary mail failure');
    await bus.dispatchDurable('lead.created', payload, completed, acknowledge);

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
    expect(acknowledgements).toEqual(['lead.first-task', 'lead.mail']);
  });

  it('rejects duplicate subscriber identities for the same event', () => {
    const bus = new CRMEventBus();
    bus.on('lead.created', () => undefined, 'lead.first-task');
    expect(() => bus.on('lead.created', () => undefined, 'lead.first-task')).toThrow('Duplicate handler identity');
  });
});
