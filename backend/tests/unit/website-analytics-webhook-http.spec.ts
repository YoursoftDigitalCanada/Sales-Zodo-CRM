import { EventEmitter } from 'events';

const mockLookup = jest.fn();
const mockHttpRequest = jest.fn();
const mockHttpsRequest = jest.fn();

jest.mock('dns/promises', () => ({ lookup: mockLookup }));
jest.mock('http', () => ({ __esModule: true, default: { request: mockHttpRequest } }));
jest.mock('https', () => ({ __esModule: true, default: { request: mockHttpsRequest } }));

import { isPublicWebhookAddress, postWebhook, validateWebhookUrl } from '../../src/modules/website-analytics/webhook-http';

function respondWith(statusCode: number) {
  const response = Object.assign(new EventEmitter(), {
    statusCode,
    headers: { location: 'http://169.254.169.254/latest/meta-data/' },
    destroy: jest.fn(),
    setEncoding: jest.fn(),
  });
  let options: any;
  mockHttpsRequest.mockImplementation((_url: URL, requestOptions: any, callback: (response: any) => void) => {
    options = requestOptions;
    return Object.assign(new EventEmitter(), {
      end: jest.fn(() => {
        callback(response);
        response.emit('end');
      }),
      destroy: jest.fn(),
    });
  });
  return { response, getOptions: () => options };
}

describe('custom webhook egress', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLookup.mockResolvedValue([{ address: '8.8.8.8', family: 4 }]);
  });

  it.each([
    '127.0.0.1', '10.2.3.4', '169.254.169.254', '100.64.0.1',
    '192.0.2.1', '::1', 'fc00::1', '::ffff:127.0.0.1',
  ])('rejects non-public address %s', (address) => {
    expect(isPublicWebhookAddress(address)).toBe(false);
  });

  it('rejects private literals and local hostnames even with the old bypass flag', () => {
    process.env.WEBSITE_ANALYTICS_ALLOW_PRIVATE_WEBHOOKS = 'true';
    try {
      expect(() => validateWebhookUrl('http://127.1/')).toThrow('Private or local');
      expect(() => validateWebhookUrl('http://[::1]/')).toThrow('Private or local');
      expect(() => validateWebhookUrl('https://localhost./hook')).toThrow('Private or local');
      expect(() => validateWebhookUrl('https://service.internal/hook')).toThrow('Private or local');
      expect(() => validateWebhookUrl('https://user:pass@example.com/hook')).toThrow('without credentials');
    } finally {
      delete process.env.WEBSITE_ANALYTICS_ALLOW_PRIVATE_WEBHOOKS;
    }
  });

  it('blocks DNS answers containing private addresses before making a request', async () => {
    mockLookup.mockResolvedValue([
      { address: '8.8.8.8', family: 4 },
      { address: '10.0.0.8', family: 4 },
    ]);

    await expect(postWebhook('https://example.com/hook', '{}', {})).rejects.toThrow('private or invalid');
    expect(mockHttpsRequest).not.toHaveBeenCalled();
    expect(mockHttpRequest).not.toHaveBeenCalled();
  });

  it('pins the validated public DNS address and never follows a private redirect', async () => {
    const { response, getOptions } = respondWith(302);

    await expect(postWebhook('https://example.com/hook', '{}', {})).resolves.toEqual({
      ok: false, status: 302, body: '',
    });
    expect(getOptions().agent).toBe(false);
    const lookupCallback = jest.fn();
    getOptions().lookup('example.com', {}, lookupCallback);
    expect(lookupCallback).toHaveBeenCalledWith(null, '8.8.8.8', 4);
    expect(response.destroy).toHaveBeenCalled();
    expect(mockHttpsRequest).toHaveBeenCalledTimes(1);
    expect(mockHttpRequest).not.toHaveBeenCalled();
  });

  it('preserves successful direct delivery to a public host', async () => {
    respondWith(204);

    await expect(postWebhook('https://example.com/hook', '{}', { 'Content-Type': 'application/json' }))
      .resolves.toEqual({ ok: true, status: 204, body: '' });
  });
});
