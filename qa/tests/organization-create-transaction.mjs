import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const requireBackend = createRequire(path.join(repo, 'backend/package.json'));
const { PrismaClient } = requireBackend('@prisma/client');
const apiUrl = process.env.QA_API_URL;
const databaseUrl = process.env.DATABASE_URL;
const password = process.env.QA_SEED_PASSWORD;
const runId = process.env.QA_RUN_ID;

if (!apiUrl || !/^http:\/\/127\.0\.0\.1:\d+$/.test(apiUrl)) {
  throw new Error('QA_API_URL must point to an explicit 127.0.0.1 port');
}
const database = new URL(databaseUrl || '');
if (
  !['127.0.0.1', 'localhost'].includes(database.hostname)
  || !['/qa_codex_', '/sales_crm_qa_'].some((prefix) => database.pathname.startsWith(prefix))
) {
  throw new Error('DATABASE_URL must target a disposable local QA database');
}
if (!password || !runId) throw new Error('QA_SEED_PASSWORD and QA_RUN_ID are required');

const prisma = new PrismaClient();
const unique = Date.now().toString(36);
const successName = `QA Transaction Success ${unique}`;
const failureName = `QA Transaction Failure ${unique}`;
const failureContact = 'QA Forced Failure';

async function request(pathname, { token, method = 'GET', body } = {}) {
  const response = await fetch(`${apiUrl}/api/v1${pathname}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json() };
}

async function login(suffix) {
  const result = await request('/auth/login', {
    method: 'POST',
    body: { email: `qa-${runId}-admin-${suffix}@example.invalid`, password },
  });
  assert.equal(result.status, 200, `Disposable ${suffix} login failed: ${result.body.message}`);
  assert.ok(result.body.data?.token);
  return result.body.data.token;
}

async function countRows(tenantId, clientName) {
  const clients = await prisma.client.findMany({ where: { tenantId, clientName }, select: { id: true } });
  const ids = clients.map((client) => client.id);
  return {
    clients,
    contacts: await prisma.contact.count({ where: { tenantId, companyId: { in: ids } } }),
    outbox: await prisma.domainEventOutbox.count({
      where: { tenantId, eventName: 'client.created', entityId: { in: ids } },
    }),
  };
}

let triggerInstalled = false;
try {
  const alpha = await prisma.tenant.findUnique({ where: { slug: `qa-${runId}-alpha` }, select: { id: true } });
  const beta = await prisma.tenant.findUnique({ where: { slug: `qa-${runId}-beta` }, select: { id: true } });
  assert.ok(alpha && beta, 'Two disposable QA tenants must be seeded first');
  const alphaToken = await login('alpha');
  const betaToken = await login('beta');

  const created = await request('/clients', {
    token: alphaToken,
    method: 'POST',
    body: {
      clientName: successName,
      primaryEmail: `success-${unique}@example.invalid`,
      primaryPhone: '+1 416 555 0123',
      contactName: 'QA Success Contact',
      tenantId: beta.id,
    },
  });
  assert.equal(created.status, 201, `Create-with-contact failed: ${created.body.message}`);
  const clientId = created.body.data?.id;
  assert.ok(clientId);
  const success = await countRows(alpha.id, successName);
  assert.equal(success.clients.length, 1);
  assert.equal(success.contacts, 1);
  assert.equal(success.outbox, 1);
  assert.deepEqual(await countRows(beta.id, successName), { clients: [], contacts: 0, outbox: 0 });
  const crossTenantRead = await request(`/clients/${clientId}`, { token: betaToken });
  assert.ok([403, 404].includes(crossTenantRead.status), `Cross-tenant GET returned ${crossTenantRead.status}`);
  console.log('PASS create-with-contact: one client, contact, and outbox event in tenant alpha; beta cannot read it');

  await prisma.$executeRawUnsafe(`
    CREATE FUNCTION qa_reject_contact_insert() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW."contactName" = '${failureContact}' THEN
        RAISE EXCEPTION 'QA forced contact insert failure';
      END IF;
      RETURN NEW;
    END;
    $$
  `);
  await prisma.$executeRawUnsafe(`CREATE TRIGGER qa_reject_contact_insert BEFORE INSERT ON "Contact" FOR EACH ROW EXECUTE FUNCTION qa_reject_contact_insert()`);
  triggerInstalled = true;

  const failed = await request('/clients', {
    token: alphaToken,
    method: 'POST',
    body: {
      clientName: failureName,
      primaryEmail: `failure-${unique}@example.invalid`,
      primaryPhone: '+1 416 555 0123',
      contactName: failureContact,
    },
  });
  assert.ok(failed.status >= 400, `Forced contact failure unexpectedly returned ${failed.status}`);
  assert.deepEqual(await countRows(alpha.id, failureName), { clients: [], contacts: 0, outbox: 0 });
  console.log(`PASS contact-insert failure (${failed.status}): no partial client, contact, or outbox event`);
} finally {
  if (triggerInstalled) {
    await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS qa_reject_contact_insert ON "Contact"');
  }
  await prisma.$executeRawUnsafe('DROP FUNCTION IF EXISTS qa_reject_contact_insert()');
  await prisma.$disconnect();
}
