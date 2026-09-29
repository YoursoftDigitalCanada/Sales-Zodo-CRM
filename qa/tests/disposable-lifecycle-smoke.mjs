import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const requireFrontend = createRequire(path.join(repo, 'frontend/package.json'));
const playwrightPath = process.env.PLAYWRIGHT_MODULE || requireFrontend.resolve('playwright');
const { chromium } = await import(pathToFileURL(playwrightPath).href);

const frontend = process.env.QA_FRONTEND_URL;
const api = process.env.QA_API_URL;
const password = process.env.QA_SEED_PASSWORD;
const runId = process.env.QA_RUN_ID;
const tag = process.env.QA_JOURNEY_ID || `${runId}-${Date.now().toString(36)}`;
for (const [name, value] of [['QA_FRONTEND_URL', frontend], ['QA_API_URL', api]]) {
  if (!value || !/^http:\/\/127\.0\.0\.1:\d+$/.test(value)) {
    throw new Error(`${name} must be an explicit loopback URL`);
  }
}
if (!password || !/^[-a-z0-9]+$/i.test(runId || '') || !/^[-a-z0-9]+$/i.test(tag)) {
  throw new Error('Disposable QA identity and alphanumeric journey ID are required');
}

const identity = `qa-${runId}-admin-alpha@example.invalid`;
const leadEmail = process.env.QA_LEAD_EMAIL || `qa-lifecycle-${tag}@example.invalid`;
if (!/^qa-lifecycle-[-a-z0-9]+@example\.invalid$/i.test(leadEmail)) {
  throw new Error('QA_LEAD_EMAIL must be a disposable lifecycle .invalid address');
}
const companyName = `QA Lifecycle ${tag} Inc`;
const phone = `416555${String(Date.now() % 10000).padStart(4, '0')}`;
const results = [];
const blockedExternal = new Set();
const prohibitedWrites = [];
let stage = 'launch';
let browser;

function record(name, detail) {
  results.push({ name, status: 'PASS', detail });
  console.log(`PASS ${name}: ${detail}`);
}

function data(payload) {
  return payload?.data ?? payload;
}

async function mutation(page, method, pathname, action) {
  const responsePromise = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.origin === api && url.pathname === `/api/v1${pathname}` && response.request().method() === method;
  }, { timeout: 20_000 });
  await action();
  const response = await responsePromise;
  const payload = await response.json().catch(() => null);
  assert.ok(response.ok(), `${method} ${pathname}: HTTP ${response.status()} ${JSON.stringify(payload)}`);
  return data(payload);
}

async function read(context, token, pathname) {
  const response = await context.request.get(`${api}/api/v1${pathname}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const payload = await response.json().catch(() => null);
  assert.ok(response.ok(), `GET ${pathname}: HTTP ${response.status()} ${JSON.stringify(payload)}`);
  return data(payload);
}

async function visit(page, pathname) {
  const response = await page.goto(`${frontend}${pathname}`, { waitUntil: 'domcontentloaded', timeout: 20_000 });
  assert.equal(response?.status(), 200, `${pathname} did not load`);
  assert.equal(new URL(page.url()).pathname, pathname.split('?')[0], `${pathname} redirected`);
}

try {
  browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  const context = await browser.newContext({ viewport: { width: 1365, height: 900 }, serviceWorkers: 'block' });
  await context.route('**/*', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname !== '127.0.0.1') {
      blockedExternal.add(`${request.method()} ${url.origin}${url.pathname}`);
      return route.abort();
    }
    if (request.method() !== 'GET' && /\/(send|send-email|sign|mark-signed|dispatch|test-email)(?:\/|$)/i.test(url.pathname)) {
      prohibitedWrites.push(`${request.method()} ${url.pathname}`);
      return route.abort();
    }
    return route.continue();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  stage = 'login';
  await visit(page, '/login');
  await page.locator('input[type=email]').fill(identity);
  await page.locator('input[type=password]').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => url.pathname !== '/login');
  const session = await page.evaluate(() => ({
    token: localStorage.getItem('accessToken'),
    tenant: JSON.parse(localStorage.getItem('tenant') || 'null'),
    user: JSON.parse(localStorage.getItem('user') || 'null'),
  }));
  assert.ok(session.token, 'Browser did not persist an access token');
  assert.equal(session.user?.email, identity, 'Wrong QA login identity');
  assert.ok(session.tenant?.id, 'QA tenant missing from browser session');
  record('login', `${identity}; tenant ${session.tenant.id}`);

  stage = 'lead create';
  let lead;
  if (process.env.QA_EXISTING_LEAD_ID) {
    lead = await read(context, session.token, `/leads/${process.env.QA_EXISTING_LEAD_ID}`);
  } else {
    await visit(page, '/leads');
    await page.getByRole('button', { name: 'Add Lead' }).click();
    const leadDialog = page.getByRole('dialog', { name: 'Add New Lead' });
    await leadDialog.getByPlaceholder('John', { exact: true }).fill('QA');
    await leadDialog.getByPlaceholder('Doe', { exact: true }).fill('Lifecycle');
    await leadDialog.getByPlaceholder('john@company.com').fill(leadEmail);
    await leadDialog.getByPlaceholder('Office phone').fill(phone);
    await leadDialog.getByPlaceholder('Acme Inc.').fill(companyName);
    for (let index = 0; index < 5; index += 1) {
      await leadDialog.getByRole('button', { name: 'Save & Continue' }).click();
    }
    assert.equal(await leadDialog.getByRole('tab', { name: 'Additional Details' }).getAttribute('data-state'), 'active',
      `Lead form did not reach Additional Details: ${(await leadDialog.innerText()).slice(-600)}`);
    await leadDialog.getByPlaceholder('50000').fill('123.45');
    lead = await mutation(page, 'POST', '/leads', () => leadDialog.getByRole('button', { name: 'Save Draft' }).click());
  }
  assert.ok(lead?.id, 'Lead response lacked an ID');
  const savedLead = await read(context, session.token, `/leads/${lead.id}`);
  assert.equal(savedLead.email, leadEmail);
  if (savedLead.tenantId) assert.equal(savedLead.tenantId, session.tenant.id);
  record('lead', `${lead.id}; ${leadEmail}; ${savedLead.status}${process.env.QA_EXISTING_LEAD_ID ? '; resumed' : '; created in browser'}`);

  stage = 'lead qualification and deal';
  await visit(page, `/leads/${lead.id}`);
  if (savedLead.status !== 'QUALIFIED' || !savedLead.convertedToDealId) {
    await page.getByRole('button', { name: 'Qualify Lead' }).waitFor();
    const qualified = await mutation(page, 'PATCH', `/leads/${lead.id}/status`, () => page.getByRole('button', { name: 'Qualify Lead' }).click());
    assert.equal(qualified.status, 'QUALIFIED');
  }
  const convertedLead = await read(context, session.token, `/leads/${lead.id}`);
  const clientId = convertedLead.convertedToClientId;
  const contactId = convertedLead.convertedToContactId;
  const dealId = convertedLead.convertedToDealId;
  assert.ok(clientId && contactId && dealId, 'Qualification omitted an account, contact, or deal ID');
  const [client, contact, deal] = await Promise.all([
    read(context, session.token, `/clients/${clientId}`),
    read(context, session.token, `/contacts/${contactId}`),
    read(context, session.token, `/projects/${dealId}/deal-detail`),
  ]);
  if (client.tenantId) assert.equal(client.tenantId, session.tenant.id);
  if (contact.tenantId) assert.equal(contact.tenantId, session.tenant.id);
  assert.equal(contact.company?.id, clientId);
  assert.equal(deal.clientId, clientId);
  record('qualification', `lead ${lead.id} -> account ${client.id}, contact ${contact.id}, deal ${deal.id}`);

  stage = 'proposal';
  let quote;
  if (process.env.QA_EXISTING_QUOTE_ID) {
    quote = await read(context, session.token, `/quotes/${process.env.QA_EXISTING_QUOTE_ID}`);
  } else {
    await visit(page, `/proposals?dealId=${dealId}&create=1`);
    const proposalDialog = page.getByRole('dialog', { name: 'Create New Proposal' });
    await proposalDialog.getByPlaceholder('e.g. Professional Services Plan').fill(`QA Proposal ${tag}`);
    await proposalDialog.getByPlaceholder('Implementation, onboarding, license, support, or professional services').fill('QA lifecycle implementation');
    const proposalRate = proposalDialog.locator('tbody tr').first().locator('input[type=number]').nth(1);
    await proposalRate.fill('123.45');
    assert.equal(await proposalRate.evaluate((input) => input.validity.stepMismatch), false,
      'Proposal CAD 123.45 rate fails native step validation');
    record('proposal cents', 'CAD 123.45 accepted by the form without fallback');
    quote = await mutation(page, 'POST', '/quotes', () => proposalDialog.getByRole('button', { name: 'Create Proposal' }).click());
  }
  assert.ok(quote?.id, 'Proposal create response lacked an ID');
  const savedQuote = await read(context, session.token, `/quotes/${quote.id}`);
  assert.equal(savedQuote.linkedProjectId, dealId);
  assert.equal(savedQuote.client?.id, clientId);
  if (!process.env.QA_EXISTING_QUOTE_ID) assert.equal(Number(savedQuote.subtotal), 123.45);
  record('proposal', `${quote.id}; ${savedQuote.quoteNumber}; ${savedQuote.status}; total ${savedQuote.total}${process.env.QA_EXISTING_QUOTE_ID ? '; resumed' : '; created in browser'}`);

  stage = 'contract';
  let contract;
  if (process.env.QA_EXISTING_CONTRACT_ID) {
    contract = await read(context, session.token, `/contracts/${process.env.QA_EXISTING_CONTRACT_ID}`);
  } else {
    await visit(page, `/contracts?dealId=${dealId}&quoteId=${quote.id}&create=1`);
    const contractDialog = page.getByRole('dialog', { name: 'Create Contract' });
    await contractDialog.locator('input').first().fill(`QA Contract ${tag}`);
    await contractDialog.getByRole('combobox').nth(1).click();
    await page.getByRole('option', { name: 'QA Lifecycle' }).click();
    contract = await mutation(page, 'POST', '/contracts', () => contractDialog.getByRole('button', { name: 'Save Contract' }).click());
  }
  assert.ok(contract?.id, 'Contract create response lacked an ID');
  const savedContract = await read(context, session.token, `/contracts/${contract.id}`);
  assert.equal(savedContract.clientId, clientId);
  assert.equal(savedContract.contactId, contactId);
  assert.equal(savedContract.projectId, dealId);
  assert.equal(savedContract.quoteId, quote.id);
  assert.equal(savedContract.status, 'DRAFT');
  record('contract', `${contract.id}; ${savedContract.contractNumber}; DRAFT${process.env.QA_EXISTING_CONTRACT_ID ? '; resumed' : '; created in browser'}`);

  stage = 'contract document';
  await visit(page, `/contracts?contractId=${contract.id}`);
  const document = await mutation(page, 'POST', `/contracts/${contract.id}/save-document`, () => page.getByRole('button', { name: 'Save to Documents' }).click());
  assert.ok(document?.id, 'Contract document response lacked an ID');
  const savedDocument = await read(context, session.token, `/documents/${document.id}`);
  assert.equal(savedDocument.linkedEntityId, contract.id);
  assert.equal(savedDocument.linkedEntityType, 'Contract');
  await visit(page, '/documents');
  await page.getByText(savedDocument.name, { exact: true }).first().waitFor();
  record('documents', `${document.id}; linked Contract ${contract.id}; visible in Documents`);

  stage = 'invoice';
  await visit(page, `/contracts?contractId=${contract.id}`);
  const invoice = await mutation(page, 'POST', `/contracts/${contract.id}/create-invoice`, () => page.getByRole('button', { name: 'Create Invoice' }).click());
  assert.ok(invoice?.id, 'Contract invoice response lacked an ID');
  const savedInvoice = await read(context, session.token, `/invoices/${invoice.id}`);
  assert.equal(savedInvoice.contractId, contract.id);
  assert.equal(savedInvoice.projectId, dealId);
  assert.equal(savedInvoice.quoteId, quote.id);
  assert.equal(savedInvoice.clientId, clientId);
  await visit(page, '/invoice');
  await page.getByText(savedInvoice.invoiceNumber, { exact: true }).first().waitFor();
  record('invoice', `${invoice.id}; ${savedInvoice.invoiceNumber}; ${savedInvoice.status}; total ${savedInvoice.total}`);

  stage = 'manual partial payment';
  await visit(page, '/payments');
  let payment;
  if (process.env.QA_EXISTING_PAYMENT_ID) {
    payment = await read(context, session.token, `/billing/payments/${process.env.QA_EXISTING_PAYMENT_ID}`);
  } else {
    await page.getByRole('button', { name: 'Record Payment' }).first().click();
    const paymentDialog = page.getByRole('dialog', { name: 'Record Payment' });
    await paymentDialog.getByRole('combobox').first().click();
    await page.getByRole('option', { name: new RegExp(savedInvoice.invoiceNumber) }).click();
    await paymentDialog.locator('input[type=number]').fill('12.34');
    await paymentDialog.locator('input').nth(2).fill(`QA-${tag}`);
    const result = await mutation(page, 'POST', '/billing/payments', () => paymentDialog.getByRole('button', { name: 'Record Payment' }).click());
    payment = result.payment;
  }
  assert.ok(payment?.id, 'Payment create response lacked an ID');
  assert.equal(payment.invoiceId, invoice.id);
  const afterPayment = await read(context, session.token, `/invoices/${invoice.id}`);
  assert.equal(afterPayment.status, 'PARTIALLY_PAID');
  assert.equal(Number(afterPayment.amountPaid), 12.34);
  assert.equal(payment.reference, `QA-${tag}`);
  await page.getByText(payment.reference, { exact: true }).first().waitFor();
  record('payment', `${payment.id}; reference ${payment.reference}; invoice PARTIALLY_PAID, amountPaid 12.34${process.env.QA_EXISTING_PAYMENT_ID ? '; resumed' : '; recorded in browser'}`);

  stage = 'bookkeeping';
  await visit(page, '/bookkeeping');
  await page.getByRole('tab', { name: 'Transactions' }).click();
  const transactions = await read(context, session.token, '/bookkeeping/transactions?limit=100');
  const sourceTransactions = (Array.isArray(transactions) ? transactions : transactions?.data || []).filter((item) => item.sourceType === 'INVOICE_PAYMENT' && item.sourceId === payment.id);
  assert.equal(sourceTransactions.length, 1, 'Payment did not produce exactly one bookkeeping source transaction');
  assert.equal(sourceTransactions[0].status, 'POSTED');
  assert.equal(Number(sourceTransactions[0].amount), 12.34);
  const journal = await read(context, session.token, `/bookkeeping/journal-entries/${sourceTransactions[0].journalEntryId}`);
  assert.equal(journal.status, 'POSTED');
  assert.equal(journal.sourceId, sourceTransactions[0].id);
  assert.equal(journal.lines.reduce((sum, line) => sum + Number(line.debit || 0), 0).toFixed(2), '12.34');
  assert.equal(journal.lines.reduce((sum, line) => sum + Number(line.credit || 0), 0).toFixed(2), '12.34');
  await page.getByText(sourceTransactions[0].transactionNumber, { exact: true }).first().waitFor();
  record('bookkeeping', `${sourceTransactions[0].id}; POSTED; source payment ${payment.id}; balanced journal ${journal.id}, CAD 12.34`);

  stage = 'tenant isolation';
  const betaContext = await browser.newContext({ serviceWorkers: 'block' });
  await betaContext.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1') {
      blockedExternal.add(`${route.request().method()} ${url.origin}${url.pathname}`);
      return route.abort();
    }
    return route.continue();
  });
  const betaPage = await betaContext.newPage();
  betaPage.on('pageerror', (error) => pageErrors.push(error.message));
  await visit(betaPage, '/login');
  await betaPage.locator('input[type=email]').fill(`qa-${runId}-admin-beta@example.invalid`);
  await betaPage.locator('input[type=password]').fill(password);
  await betaPage.getByRole('button', { name: 'Sign in' }).click();
  await betaPage.waitForURL((url) => url.pathname !== '/login');
  const betaSession = await betaPage.evaluate(() => ({
    token: localStorage.getItem('accessToken'),
    tenant: JSON.parse(localStorage.getItem('tenant') || 'null'),
  }));
  assert.ok(betaSession.token && betaSession.tenant?.id);
  assert.notEqual(betaSession.tenant.id, session.tenant.id);
  const protectedPaths = [
    `/leads/${lead.id}`, `/clients/${clientId}`, `/contacts/${contactId}`,
    `/projects/${dealId}/deal-detail`, `/quotes/${quote.id}`, `/contracts/${contract.id}`,
    `/invoices/${invoice.id}`, `/billing/payments/${payment.id}`,
    `/documents/${document.id}`, `/bookkeeping/journal-entries/${journal.id}`,
  ];
  const denialStatuses = [];
  for (const pathname of protectedPaths) {
    const response = await betaContext.request.get(`${api}/api/v1${pathname}`, {
      headers: { Authorization: `Bearer ${betaSession.token}` },
    });
    assert.ok([403, 404].includes(response.status()), `Beta tenant could read ${pathname}: HTTP ${response.status()}`);
    denialStatuses.push(response.status());
  }
  record('tenant isolation', `beta tenant denied ${protectedPaths.length} alpha source/detail reads: ${JSON.stringify(denialStatuses)}`);
  await betaContext.close();

  assert.deepEqual(prohibitedWrites, [], 'A forbidden send/sign endpoint was attempted');
  const unexpectedExternal = [...blockedExternal].filter((request) => !request.startsWith('GET https://fonts.googleapis.com/'));
  assert.deepEqual(unexpectedExternal, [], `Unexpected external browser requests were attempted: ${unexpectedExternal.join(', ')}`);
  assert.deepEqual(pageErrors, [], 'Browser page errors occurred');
  record('safety', `${blockedExternal.size} external asset request(s) blocked; no external API, send/sign write, or page error`);
} catch (error) {
  results.push({ name: stage, status: 'FAIL', detail: error.message });
  console.error(`FAIL ${stage}: ${error.stack || error}`);
  process.exitCode = 1;
} finally {
  console.log(`JOURNEY ${tag}: ${JSON.stringify(results)}`);
  if (blockedExternal.size) console.log(`BLOCKED_EXTERNAL ${JSON.stringify([...blockedExternal])}`);
  if (prohibitedWrites.length) console.log(`BLOCKED_SEND_OR_SIGN ${JSON.stringify(prohibitedWrites)}`);
  await browser?.close();
}
