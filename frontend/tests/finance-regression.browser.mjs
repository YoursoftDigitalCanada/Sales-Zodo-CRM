import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const frontend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(frontend, 'package.json'));
const { build } = require('esbuild');
const playwrightPath = process.env.PLAYWRIGHT_MODULE || require.resolve('playwright');
const { chromium } = await import(pathToFileURL(playwrightPath).href);
const { expect } = await import(pathToFileURL(path.join(path.dirname(playwrightPath), 'test.mjs')).href);

const bundle = await build({
  stdin: {
    contents: `
      import React from 'react';
      import { createRoot } from 'react-dom/client';
      import { BrowserRouter, Routes, Route } from 'react-router-dom';
      import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
      import { TooltipProvider } from '@/components/ui/tooltip';
      import { Toaster } from '@/components/ui/toaster';
      import api from '@/lib/axios';
      import Contracts from '@/pages/Contracts';
      import Quotes from '@/pages/Quotes';
      import Payments from '@/pages/Payments';
      api.defaults.baseURL = window.location.origin + '/__mock-api';
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      createRoot(document.getElementById('root')).render(
        <QueryClientProvider client={client}><TooltipProvider><Toaster /><BrowserRouter><Routes>
          <Route path='/contracts' element={<Contracts />} />
          <Route path='/contracts/:id' element={<Contracts />} />
          <Route path='/proposals' element={<Quotes />} />
          <Route path='/payments' element={<Payments />} />
        </Routes></BrowserRouter></TooltipProvider></QueryClientProvider>
      );`,
    resolveDir: frontend,
    loader: 'tsx',
  },
  bundle: true,
  write: false,
  outfile: 'harness.js',
  platform: 'browser',
  format: 'esm',
  jsx: 'automatic',
  alias: {
    '@': path.join(frontend, 'src'),
    '@contracts': path.resolve(frontend, '../packages/contracts'),
    zod: path.join(frontend, 'node_modules/zod'),
  },
  define: {
    'import.meta.env': JSON.stringify({ MODE: 'test', DEV: false, VITE_API_URL: 'http://127.0.0.1' }),
    'process.env.NODE_ENV': '"production"',
  },
});

const assets = await readdir(path.join(frontend, 'dist/assets'));
const cssTree = require('postcss').parse(await readFile(path.join(frontend, 'dist/assets', assets.find((name) => /^index-.*\.css$/.test(name))), 'utf8'));
cssTree.walkAtRules('import', (rule) => rule.remove());
const css = cssTree.toString();
const server = createServer((req, res) => {
  if (req.url === '/harness.js') {
    res.setHeader('Content-Type', 'text/javascript');
    res.end(bundle.outputFiles.find((file) => file.path.endsWith('.js')).contents);
  } else if (req.url === '/style.css') {
    res.setHeader('Content-Type', 'text/css');
    res.end(css);
  } else {
    res.setHeader('Content-Type', 'text/html');
    res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"></head><body><div id="root"></div><script type="module" src="/harness.js"></script></body></html>');
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

const contract = {
  id: 'fixture-contract', contractNumber: 'CT-FIXTURE', title: 'Fixture contract', status: 'DRAFT',
  client: { id: 'fixture-client', clientName: 'Fixture Company' }, contact: null,
  value: 500, currency: 'CAD', startDate: '2026-09-01', endDate: '2026-10-01',
  createdAt: '2026-09-01T12:00:00.000Z', updatedAt: '2026-09-01T12:00:00.000Z',
};
const quote = {
  id: 'fixture-quote', quoteNumber: 'QT-FIXTURE', proposalId: null, title: 'Fixture proposal',
  status: 'DRAFT', client: contract.client, contact: null, leadId: null, description: null,
  issueDate: '2026-09-01', validUntil: '2026-10-01', currency: 'CAD', subtotal: 500,
  taxRate: 0, taxAmount: 0, discountAmount: 0, total: 500, notes: null, terms: null,
  items: [], createdAt: '2026-09-01T12:00:00.000Z', updatedAt: '2026-09-01T12:00:00.000Z',
  linkedProjectId: null,
};
const payment = {
  id: 'fixture-payment', paymentNumber: 'PAY-FIXTURE', invoiceId: 'fixture-invoice',
  amount: 100, status: 'SUCCESSFUL', paymentMethod: 'BANK_TRANSFER', paymentDate: '2026-09-01',
  client: contract.client, invoice: { id: 'fixture-invoice', invoiceNumber: 'INV-FIXTURE', currency: 'CAD' },
};
const invoice = { id: 'fixture-invoice', invoiceNumber: 'INV-FIXTURE', amountDue: 400, currency: 'CAD' };

let browser;
let passed = 0;
async function scenario(name, viewport, options, run) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
  const requests = [];
  const external = [];
  const errors = [];
  const attempts = new Map();
  await context.addInitScript(() => {
    localStorage.setItem('permissions', JSON.stringify([
      'contracts.view', 'quotes.view', 'payments.view', 'payments.create',
    ]));
    localStorage.setItem('employee', JSON.stringify({ id: 'fixture-employee', role: { name: 'Fixture role' } }));
  });
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) { external.push(url.href); return route.abort(); }
    if (!url.pathname.startsWith('/__mock-api/')) return route.continue();
    const endpoint = url.pathname.slice('/__mock-api'.length);
    requests.push({ endpoint, method: request.method() });
    if (request.method() !== 'GET') return route.fulfill({ status: 405, json: { message: 'Unexpected fixture write' } });
    const attempt = (attempts.get(endpoint) || 0) + 1;
    attempts.set(endpoint, attempt);
    if (options.failFirst?.includes(endpoint) && attempt === 1) {
      return route.fulfill({ status: 503, json: { message: 'Fixture request unavailable' } });
    }
    const data = endpoint === '/contracts' ? (options.emptyContracts ? [] : [contract])
      : endpoint === '/contracts/fixture-contract' ? contract
      : endpoint === '/quotes' ? [quote]
      : endpoint === '/billing/payments' ? [payment]
      : endpoint === '/billing/invoices' ? [invoice]
      : endpoint === '/billing/payments/fixture-payment' ? payment
      : [];
    return route.fulfill({ json: { data, meta: { page: 1, limit: 100, total: 1, totalPages: 1 } } });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await run(page, requests);
    assert.deepEqual(external, [], 'No external requests may be attempted');
    assert.deepEqual(errors, [], 'Page must not throw');
    assert.equal(requests.some((request) => request.method !== 'GET'), false, 'No fixture writes may occur');
    passed++;
    console.log(`PASS ${viewport.width}px: ${name}`);
  } finally {
    await context.close();
  }
}

try {
  browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}) });
  for (const viewport of [{ width: 1365, height: 900 }, { width: 390, height: 844 }]) {
    await scenario('contract list failure, retry and path deep link', viewport, { failFirst: ['/contracts'] }, async (page) => {
      await page.goto(`${origin}/contracts`);
      await expect(page.getByRole('alert')).toContainText('Contracts could not be loaded');
      await expect(page.getByText('No contracts yet')).toHaveCount(0);
      await page.getByRole('alert').getByRole('button', { name: 'Retry' }).click();
      await expect(page.getByText('CT-FIXTURE').first()).toBeVisible();
      await page.goto(`${origin}/contracts/fixture-contract`);
      await expect(page.getByRole('dialog')).toContainText('Fixture contract');
    });
    await scenario('contract path deep link outside first list page', viewport, { emptyContracts: true }, async (page, requests) => {
      await page.goto(`${origin}/contracts/fixture-contract`);
      await expect(page.getByRole('dialog')).toContainText('Fixture contract');
      assert.ok(requests.some((request) => request.endpoint === '/contracts/fixture-contract'));
      await page.getByRole('dialog').press('Escape');
      await expect(page).toHaveURL(`${origin}/contracts`);
    });
    await scenario('proposal list failure and retry', viewport, { failFirst: ['/quotes'] }, async (page) => {
      await page.goto(`${origin}/proposals`);
      await expect(page.getByRole('alert')).toContainText('Proposals could not be loaded');
      await expect(page.getByText('No proposals found')).toHaveCount(0);
      await page.getByRole('alert').getByRole('button', { name: 'Retry' }).click();
      await expect(page.getByText('QT-FIXTURE').first()).toBeVisible();
    });
    await scenario('payment list, invoice choices and detail retries', viewport, {
      failFirst: ['/billing/payments', '/billing/invoices', '/billing/payments/fixture-payment'],
    }, async (page) => {
      await page.goto(`${origin}/payments`);
      await expect(page.getByText("Couldn't load payments")).toBeVisible();
      await page.getByRole('button', { name: 'Retry payments' }).click();
      await expect(page.getByText('PAY-FIXTURE').first()).toBeVisible();
      await page.getByRole('button', { name: viewport.width < 640 ? 'Record' : 'Record Payment' }).first().click();
      await expect(page.getByRole('dialog')).toContainText('Could not load open invoices');
      await page.getByRole('dialog').getByRole('button', { name: 'Retry invoices' }).click();
      await expect(page.getByRole('dialog').getByRole('combobox').first()).toBeEnabled();
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
      await page.getByText('PAY-FIXTURE').first().click();
      await expect(page.getByRole('dialog')).toContainText('Could not load payment details');
      await page.getByRole('dialog').getByRole('button', { name: 'Retry payment details' }).click();
      await expect(page.getByRole('dialog')).toContainText('INV-FIXTURE');
    });
  }
  console.log(`Verified ${passed} finance browser scenarios with disposable mock data only.`);
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
