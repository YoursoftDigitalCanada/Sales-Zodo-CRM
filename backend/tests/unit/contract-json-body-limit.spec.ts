import type { AddressInfo } from 'net';
import type { Server } from 'http';
import { app } from '../../src/app';
import { closeRedisConnection } from '../../src/config/redis';

describe('contract JSON request size', () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await closeRedisConnection();
  });

  it('parses a 10 MB contract design envelope before applying authentication', async () => {
    const body = JSON.stringify({ design: { padding: 'x'.repeat(10 * 1024 * 1024 - 100) }, title: 'y'.repeat(200) });
    expect(Buffer.byteLength(body)).toBeGreaterThan(10 * 1024 * 1024);
    const response = await fetch(`${baseUrl}/api/v1/contracts`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body,
    });

    expect(response.status).toBe(401);
  });

  it('rejects requests above the contract cap with a clear 413', async () => {
    const response = await fetch(`${baseUrl}/api/v1/contracts`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ design: { padding: 'x'.repeat(11 * 1024 * 1024) } }),
    });

    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ code: 'REQUEST_BODY_TOO_LARGE' });
  });
});
