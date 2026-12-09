// QA: SSRF guard for the AI calling service address (round 2).
import dns from 'dns';
import http from 'http';
import type { AddressInfo } from 'net';
import { guardedFetch, isBlockedAddress, validVoiceBaseUrl } from '../../src/modules/ai-rep/voice/voice-address';

const orig = process.env.NODE_ENV;
afterEach(() => { process.env.NODE_ENV = orig; jest.restoreAllMocks(); });

describe('validVoiceBaseUrl', () => {
  const bad = [
    'https://127.0.0.1', 'https://2130706433', 'https://0x7f.1', 'https://017700000001', 'https://127.1', 'https://0', 'https://localhost.', 'https://LOCALHOST',
    'https://[::1]', 'https://[0:0:0:0:0:0:0:1]', 'https://[::ffff:7f00:1]', 'https://[::ffff:127.0.0.1]', 'https://[::ffff:a9fe:a9fe]', 'https://[64:ff9b::a9fe:a9fe]',
    'https://[2002:a9fe:a9fe::1]', 'https://[fe80::1]', 'https://[fc00::1]', 'https://[::]', 'https://169.254.169.254.', 'https://169.254.169.254:8443/x',
    'https://100.64.0.1', 'https://192.0.0.1', 'https://198.18.0.1', 'https://255.255.255.255', 'https://224.0.0.1',
    'https://printer.local', 'https://a.internal', 'https://intranet', 'https://foo.localhost', 'https://metadata.google.internal.',
    'https://user@voice.example.com', 'https://user:pw@voice.example.com', 'https://voice.example.com#x', 'https://voice.example.com?x=1',
    'http://voice.example.com', 'http://169.254.169.254', 'ftp://voice.example.com', 'file:///etc/passwd', '', 'not a url',
  ];
  it.each(bad.map((b) => [b]))('refuses %s', (u) => { expect(validVoiceBaseUrl(u)).toBe(false); });
  it.each([['https://voice.example.com'], ['https://Voice.Example.COM/'], ['https://voice.example.com:8443/base'], ['https://8.8.8.8'], ['https://[2606:4700::1111]']])('accepts %s', (u) => { expect(validVoiceBaseUrl(u)).toBe(true); });

  it('http localhost is allowed outside production and refused in production', () => {
    process.env.NODE_ENV = 'development';
    expect(validVoiceBaseUrl('http://127.0.0.1:3000')).toBe(true);
    expect(validVoiceBaseUrl('http://localhost:3000')).toBe(true);
    for (const env of ['production']) {
      process.env.NODE_ENV = env;
      for (const u of ['http://127.0.0.1:3000', 'http://localhost:3000', 'http://[::1]:3000', 'https://127.0.0.1']) expect(validVoiceBaseUrl(u)).toBe(false);
    }
  });
  it('isBlockedAddress covers hex/mixed IPv6 forms', () => {
    for (const a of ['::ffff:10.1.2.3', '::ffff:0a01:0203', '0:0:0:0:0:ffff:7f00:1', '::127.0.0.1', 'fd12::1', 'FE80::1%eth0', 'fec0::1']) expect(isBlockedAddress(a)).toBe(true);
    for (const a of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111', '::ffff:8.8.8.8']) expect(isBlockedAddress(a)).toBe(false);
  });
});

describe('guardedFetch', () => {
  it('refuses a public name that resolves to a private address, including when one of several answers is private', async () => {
    for (const answers of [[{ address: '10.0.0.5', family: 4 }], [{ address: '8.8.8.8', family: 4 }, { address: '169.254.169.254', family: 4 }], [{ address: '::ffff:7f00:1', family: 6 }]]) {
      jest.spyOn(dns, 'lookup').mockImplementation(((_h: string, _o: unknown, cb: (...a: unknown[]) => void) => cb(null, answers)) as never);
      await expect(guardedFetch('https://voice.example.com/x')).rejects.toBeTruthy();
      jest.restoreAllMocks();
    }
  });
  it('refuses literals and internal forms without any lookup', async () => {
    const spy = jest.spyOn(dns, 'lookup');
    for (const u of ['https://169.254.169.254/', 'https://[::1]/', 'http://example.com/', 'https://intranet/', 'https://x.internal/']) await expect(guardedFetch(u)).rejects.toBeTruthy();
    expect(spy).not.toHaveBeenCalled();
  });
  it('refuses http localhost in production even for guardedFetch', async () => {
    process.env.NODE_ENV = 'production';
    await expect(guardedFetch('http://127.0.0.1:9/')).rejects.toBeTruthy();
  });
  it('does not follow redirects (a redirect to an internal address is returned as a 3xx)', async () => {
    let hits = 0;
    const internal = http.createServer((_q, r) => { hits++; r.end('secret'); });
    await new Promise<void>((r) => internal.listen(0, '127.0.0.1', r));
    const port = (internal.address() as AddressInfo).port;
    const redirector = http.createServer((_q, r) => { r.statusCode = 302; r.setHeader('location', `http://127.0.0.1:${port}/`); r.end(); });
    await new Promise<void>((r) => redirector.listen(0, '127.0.0.1', r));
    process.env.NODE_ENV = 'development';
    const res = await guardedFetch(`http://127.0.0.1:${(redirector.address() as AddressInfo).port}/`, { redirect: 'manual' });
    expect(res.status).toBe(302);
    expect(hits).toBe(0);
    await new Promise((r) => internal.close(r)); await new Promise((r) => redirector.close(r));
  });
  it('sends method, headers and body, and a Range answer comes back as 206 with streaming body', async () => {
    const srv = http.createServer((q, r) => {
      let b = ''; q.on('data', (c) => (b += c)); q.on('end', () => { r.statusCode = 206; r.setHeader('content-type', 'audio/mpeg'); r.end(`${q.method}|${q.headers.authorization}|${q.headers.range}|${b}`); });
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    process.env.NODE_ENV = 'development';
    const res = await guardedFetch(`http://localhost:${(srv.address() as AddressInfo).port}/p`, { method: 'POST', headers: { Authorization: 'Bearer k', Range: 'bytes=0-1' }, body: '{"a":1}' });
    expect(res.status).toBe(206);
    expect(await res.text()).toBe('POST|Bearer k|bytes=0-1|{"a":1}');
    await new Promise((r) => srv.close(r));
  });
});
