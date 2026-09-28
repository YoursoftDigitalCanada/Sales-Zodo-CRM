import type { AddressInfo } from 'net';
import type { Server } from 'http';
import { app } from '../../src/app';
import { closeRedisConnection } from '../../src/config/redis';

describe('public upload surface', () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    await closeRedisConnection();
  });

  it('does not expose arbitrary tenant uploads through a static route', async () => {
    const tenantId = '11111111-1111-4111-8111-111111111111';
    const response = await fetch(`${baseUrl}/uploads/${tenantId}/documents/private.pdf`);

    expect(response.status).toBe(404);
  });

  it('rejects malformed tenant identifiers on the public branding route', async () => {
    const response = await fetch(`${baseUrl}/uploads/not-a-tenant/settings/logo.png`);

    expect(response.status).toBe(404);
  });
});
