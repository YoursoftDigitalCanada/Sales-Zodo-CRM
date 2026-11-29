const mockUpdateMany = jest.fn();
jest.mock('../../src/config/database', () => ({ prisma: { email: { updateMany: mockUpdateMany } } }));

import { appendOpenTrackingPixel, createOpenTrackingToken } from '../../src/modules/emails/email-open-tracking';
import { recordEmailOpen } from '../../src/modules/emails/email-open-tracking.routes';

describe('outbound email open tracking', () => {
  beforeEach(() => mockUpdateMany.mockReset());

  it('generates an unguessable token and adds a pixel to delivery HTML', () => {
    const token = createOpenTrackingToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(appendOpenTrackingPixel('<p>Hello</p>', token)).toContain(`/api/v1/public/emails/open/${token}`);
    expect(appendOpenTrackingPixel('<html><body>Hello</body></html>', token)).toMatch(/<img[^>]+><\/body><\/html>$/);
  });

  it('records only the first observed open for a sent message', async () => {
    const token = createOpenTrackingToken();
    mockUpdateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    await recordEmailOpen(token);
    await recordEmailOpen(token);
    expect(mockUpdateMany).toHaveBeenCalledTimes(2);
    for (const call of mockUpdateMany.mock.calls) {
      expect(call[0].where).toEqual({ openTrackingToken: token, status: 'SENT', firstOpenedAt: null });
    }
  });

  it('ignores invalid tokens without querying mail', async () => {
    await recordEmailOpen('invalid');
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });
});
