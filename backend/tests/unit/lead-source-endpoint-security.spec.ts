import {
  createPinnedHttpsAgent,
  isBlockedNetworkAddress,
  resolveSafeLeadSourceEndpoint,
} from '../../src/modules/lead-sources/lead-source-endpoint-security';

describe('lead source endpoint SSRF protection', () => {
  it.each([
    'http://api.example.com/leads',
    'https://localhost/leads',
    'https://127.0.0.1/leads',
    'https://10.20.30.40/leads',
    'https://169.254.169.254/latest/meta-data',
    'https://[::1]/leads',
    'https://[fc00::1]/leads',
    'https://[fe80::1]/leads',
    'https://[ff02::1]/leads',
    'https://[::ffff:127.0.0.1]/leads',
  ])('rejects unsafe endpoint %s', async (endpoint) => {
    await expect(resolveSafeLeadSourceEndpoint(endpoint)).rejects.toThrow();
  });

  it('rejects a hostname when any DNS answer is private', async () => {
    await expect(resolveSafeLeadSourceEndpoint(
      'https://leads.example.com/import',
      async () => [
        { address: '93.184.216.34', family: 4 },
        { address: '10.0.0.5', family: 4 },
      ],
    )).rejects.toThrow('public HTTPS address');
  });

  it('accepts and normalizes a public HTTPS destination', async () => {
    const endpoint = await resolveSafeLeadSourceEndpoint(
      'https://LEADS.example.com/import#fragment',
      async () => [{ address: '93.184.216.34', family: 4 }],
    );

    expect(endpoint).toEqual({
      url: 'https://leads.example.com/import',
      hostname: 'leads.example.com',
      addresses: [{ address: '93.184.216.34', family: 4 }],
    });
  });

  it('pins connections to the validated address', (done) => {
    const endpoint = {
      url: 'https://leads.example.com/import',
      hostname: 'leads.example.com',
      addresses: [{ address: '93.184.216.34', family: 4 as const }],
    };
    const lookup = (createPinnedHttpsAgent(endpoint) as any).options.lookup;

    lookup('leads.example.com', {}, (error: Error | null, address: string, family: number) => {
      expect(error).toBeNull();
      expect(address).toBe('93.184.216.34');
      expect(family).toBe(4);
      done();
    });
  });

  it('classifies private, link-local, multicast, and metadata addresses as blocked', () => {
    expect(isBlockedNetworkAddress('192.168.1.1')).toBe(true);
    expect(isBlockedNetworkAddress('169.254.169.254')).toBe(true);
    expect(isBlockedNetworkAddress('224.0.0.1')).toBe(true);
    expect(isBlockedNetworkAddress('fd00::1')).toBe(true);
    expect(isBlockedNetworkAddress('2001:db8::1')).toBe(true);
    expect(isBlockedNetworkAddress('2606:4700:4700::1111')).toBe(false);
  });
});
