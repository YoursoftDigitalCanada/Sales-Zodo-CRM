import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const requireFrontend = createRequire(path.join(repo, 'frontend/package.json'));
const playwrightPath = process.env.PLAYWRIGHT_MODULE || requireFrontend.resolve('playwright');
const { chromium } = await import(pathToFileURL(playwrightPath).href);
const base = process.env.QA_FRONTEND_URL;
const password = process.env.QA_SEED_PASSWORD;
const runId = process.env.QA_RUN_ID;
if (!base || !/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) {
  throw new Error('QA_FRONTEND_URL must be an explicit loopback URL');
}
if (!password || !runId) throw new Error('Disposable QA identity is required');

const routes = [
  '/dashboard', '/calendar', '/tasks', '/leads', '/leads/sources', '/leads/sources/forms',
  '/organizations', '/contacts', '/deals', '/notes', '/pipeline', '/meetings', '/calls',
  '/time-tracking', '/sequences', '/email-templates', '/proposals', '/contracts',
  '/invoice', '/payments', '/bookkeeping', '/services', '/subscriptions', '/pricing-plans',
  '/mail', '/chats', '/notifications', '/documents', '/ai/sales-assistant',
  '/ai/email-generator', '/ai/lead-scoring', '/ai/deal-insights', '/users', '/roles',
  '/employees', '/reports', '/forecast', '/website-analytics', '/settings/general',
  '/integrations', '/automation', '/data-import', '/help', '/inspections',
];
const mobileRoutes = ['/dashboard', '/leads', '/organizations', '/deals', '/proposals',
  '/contracts', '/invoice', '/payments', '/bookkeeping', '/documents', '/automation'];
const issues = [];
let browser;

async function sweep(label, viewport, paths) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
  const blockedExternal = new Set();
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1') {
      blockedExternal.add(`${url.origin}${url.pathname}`);
      return route.abort();
    }
    return route.continue();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' });
  await page.locator('input[type=email]').fill(`qa-${runId}-admin-alpha@example.invalid`);
  await page.locator('input[type=password]').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => url.pathname !== '/login', { timeout: 15_000 });

  for (const pathname of paths) {
    const pageErrors = [];
    const apiErrors = [];
    const onPageError = (error) => pageErrors.push(error.message);
    const onResponse = (response) => {
      const url = new URL(response.url());
      if (url.hostname === '127.0.0.1' && url.pathname.startsWith('/api/v1/') && response.status() >= 400) {
        apiErrors.push(`${response.status()} ${url.pathname}`);
      }
    };
    page.on('pageerror', onPageError);
    page.on('response', onResponse);
    try {
      const response = await page.goto(`${base}${pathname}`, { waitUntil: 'domcontentloaded', timeout: 20_000 });
      await page.waitForTimeout(700);
      const destination = new URL(page.url()).pathname;
      const body = await page.locator('body').innerText();
      const gated = body.includes('Feature is disabled');
      const result = `${label} ${pathname}: HTTP ${response?.status() ?? 'none'}, path ${destination}, body ${body.length} chars, API errors ${apiErrors.length}, page errors ${pageErrors.length}${gated ? ', gated' : ''}`;
      console.log(result);
      if (pathname !== '/inspections' && (destination === '/login' || pageErrors.length || body.length < 40 || gated)) {
        issues.push({ label, pathname, destination, pageErrors, apiErrors, gated });
      }
      if (apiErrors.length) issues.push({ label, pathname, apiErrors: [...new Set(apiErrors)] });
    } catch (error) {
      issues.push({ label, pathname, error: error.message });
      console.log(`${label} ${pathname}: ERROR ${error.message}`);
    } finally {
      page.off('pageerror', onPageError);
      page.off('response', onResponse);
    }
  }
  console.log(`${label}: blocked external origins/paths: ${[...blockedExternal].join(', ') || 'none'}`);
  await context.close();
}

try {
  browser = await chromium.launch({
    headless: true,
    ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}),
  });
  await sweep('desktop', { width: 1365, height: 900 }, routes);
  await sweep('mobile', { width: 390, height: 844 }, mobileRoutes);
  console.log(`Disposable browser sweep: ${routes.length + mobileRoutes.length} visits; ${issues.length} issue records`);
  if (issues.length) console.log(JSON.stringify(issues, null, 2));
  assert.equal(issues.length, 0, 'Local route sweep found issues; see printed issue records');
} finally {
  await browser?.close();
}
