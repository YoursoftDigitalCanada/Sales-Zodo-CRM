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
      import api from '@/lib/axios';
      import AILeadScoring from '@/pages/ai/AILeadScoring';
      import LeadDetailPage from '@/pages/Leads/LeadDetailPage';
      import AllLeads from '@/pages/Leads/AllLeads';
      import Pipeline from '@/pages/Leads/Pipeline';
      api.defaults.baseURL = window.location.origin + '/__mock-api';
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      createRoot(document.getElementById('root')).render(
        <QueryClientProvider client={client}><TooltipProvider><BrowserRouter><Routes>
          <Route path='/ai/lead-scoring' element={<AILeadScoring />} />
          <Route path='/leads/:id' element={<LeadDetailPage />} />
          <Route path='/leads' element={<AllLeads />} />
          <Route path='/pipeline' element={<Pipeline />} />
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
let browser;
let passed = 0;
const id = (digit) => `${digit.repeat(8)}-${digit.repeat(4)}-4${digit.repeat(3)}-8${digit.repeat(3)}-${digit.repeat(12)}`;
const markers = `[ZODO_DEMO_REQUEST:${id('9')}:START]\nFixture demo request body\n[ZODO_DEMO_REQUEST:${id('9')}:END]`;
const leads = ['One', 'Two', 'Missing', 'Zero', 'NewLow', 'LegacyEight'].map((name, index) => ({
  id: id(String(index + 1)), firstName: 'Fixture', lastName: name,
  email: `fixture-${index}@example.invalid`, phone: '+14165550100',
  companyName: 'Test account', status: 'NEW', temperature: 'COLD',
  leadScore: [70, 4, null, 0, 4, 8][index], leadScoreScale: [null, null, null, 100, 100, null][index],
  notes: markers, tags: [], activities: [],
  createdAt: '2026-09-01T12:00:00.000Z', updatedAt: '2026-09-01T12:00:00.000Z',
  leadSource: null, assignedTo: null, createdBy: null,
}));

async function scenario(name, viewport, permissions, run, options = {}) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
  const requests = [];
  const external = [];
  const errors = [];
  await context.addInitScript((permissions) => {
    localStorage.setItem('permissions', JSON.stringify(permissions));
    localStorage.setItem('employee', JSON.stringify({ id: 'fixture-employee', role: { name: 'Test representative' } }));
  }, permissions);
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    // Never contact an external API, CDN, or a user's authenticated browser.
    if (url.origin !== origin) { external.push(url.href); return route.abort(); }
    if (!url.pathname.startsWith('/__mock-api/')) return route.continue();
    const endpoint = url.pathname.slice('/__mock-api'.length);
    requests.push({ endpoint, method: request.method(), body: request.postDataJSON() });
    let data = [];
    if (endpoint === '/leads') data = options.allLeads ? leads : leads.slice(1);
    else if (endpoint.startsWith('/leads/')) data = leads.find((lead) => lead.id === endpoint.split('/').pop());
    else if (endpoint === '/ai/score-lead') {
      const body = request.postDataJSON();
      if (options.waitForScore) await options.waitForScore;
      const lead = leads.find((item) => item.id === body.leadId);
      data = { leadId: lead.id, score: lead.leadScore, scoreMax: 100, temperature: 'WARM', reasons: ['Fixture data only.'], recommendedNextAction: 'Fixture next action' };
    } else if (request.method() !== 'GET') {
      return route.fulfill({ status: 405, json: { message: 'Unexpected test write' } });
    }
    return route.fulfill({ json: { data, meta: { page: 1, total: 0, totalPages: 1 } } });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await run(page, requests);
    assert.deepEqual(external, [], 'External requests must never be attempted');
    assert.deepEqual(errors, [], 'Page must not throw');
    passed++;
    console.log(`PASS ${viewport.width}px: ${name}`);
  } finally {
    await context.close();
  }
}

const scoringUrl = `${origin}/ai/lead-scoring`;
const preview = async (page) => page.getByRole('button', { name: 'Re-score Lead', exact: true }).click();
const chooseSecond = async (page) => {
  await page.getByRole('combobox').click();
  await page.getByRole('option', { name: /Fixture Two/ }).click();
  await expect(page).toHaveURL(`${scoringUrl}?leadId=${leads[1].id}`);
};
try {
  browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}) });
  for (const viewport of [{ width: 1365, height: 900 }, { width: 390, height: 844 }]) {
    const edit = ['leads.view', 'leads.update'];
    await scenario('no selection returns to leads and cannot score', viewport, edit, async (page, requests) => {
      await page.goto(scoringUrl);
      await expect(page.getByRole('link', { name: 'Back to leads', exact: true })).toHaveAttribute('href', '/leads');
      await expect(page.getByRole('button', { name: 'Re-score Lead' })).toBeDisabled();
      assert.equal(requests.some((request) => request.method === 'POST'), false);
    });
    await scenario('query selection outside picker page and back target', viewport, edit, async (page, requests) => {
      await page.goto(`${scoringUrl}?leadId=${leads[0].id}`);
      await expect(page.getByRole('combobox')).toContainText('Fixture One');
      await expect(page.getByRole('button', { name: 'Re-score Lead' })).toBeEnabled();
      await page.getByRole('link', { name: 'Back to lead', exact: true }).click();
      await expect(page).toHaveURL(`${origin}/leads/${leads[0].id}`);
      await expect(page.getByText('70/100', { exact: true })).toBeVisible();
      assert.equal(requests.some((request) => request.method === 'POST'), false);
    });
    await scenario('switching lead clears preview and applies only the selected fixture', viewport, edit, async (page, requests) => {
      await page.goto(`${scoringUrl}?leadId=${leads[0].id}`);
      await preview(page);
      await expect(page.getByText('70/100', { exact: true })).toBeVisible();
      await chooseSecond(page);
      await expect(page.getByText('70/100', { exact: true })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Apply Score to Lead' })).toHaveCount(0);
      await preview(page);
      await expect(page.getByText('4/100', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Apply Score to Lead' }).click();
      await expect(page.getByRole('status')).toHaveText('Score applied to lead.');
      assert.deepEqual(requests.filter((request) => request.method === 'POST').map((request) => request.body), [
        { leadId: leads[0].id, confirmUpdate: false },
        { leadId: leads[1].id, confirmUpdate: false },
        { leadId: leads[1].id, confirmUpdate: true },
      ]);
    });
    let releaseScore;
    const waitForScore = new Promise((resolve) => { releaseScore = resolve; });
    await scenario('late preview response cannot attach to a new selection', viewport, edit, async (page) => {
      await page.goto(`${scoringUrl}?leadId=${leads[0].id}`);
      const sent = page.waitForRequest((request) => request.url().endsWith('/ai/score-lead'));
      await preview(page);
      await sent;
      await chooseSecond(page);
      const received = page.waitForResponse((response) => response.url().endsWith('/ai/score-lead'));
      releaseScore();
      await received;
      await expect(page.getByRole('button', { name: 'Re-score Lead' })).toBeEnabled();
      await expect(page.getByText('70/100', { exact: true })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Apply Score to Lead' })).toHaveCount(0);
    }, { waitForScore });
    await scenario('read-only permission allows preview but hides apply', viewport, ['leads.view'], async (page, requests) => {
      await page.goto(`${scoringUrl}?leadId=${leads[0].id}`);
      await preview(page);
      await expect(page.getByText('70/100', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Apply Score to Lead' })).toHaveCount(0);
      assert.deepEqual(requests.filter((request) => request.method === 'POST').map((request) => request.body), [{ leadId: leads[0].id, confirmUpdate: false }]);
    });
    await scenario('details preserve score provenance and hide note markers', viewport, edit, async (page, requests) => {
      for (const [index, score] of ['70/100', '4 (scale unknown)', 'Not scored', '0/100', '4/100', '8 (scale unknown)'].entries()) {
        await page.goto(`${origin}/leads/${leads[index].id}`);
        await expect(page.getByText(score, { exact: true })).toBeVisible();
        await expect(page.getByText('Fixture demo request body', { exact: true })).toBeVisible();
        await expect(page.getByText(/ZODO_DEMO_REQUEST/)).toHaveCount(0);
      }
      assert.equal(requests.some((request) => request.method !== 'GET'), false);
      assert.ok(leads.every((lead) => lead.notes === markers));
    });
    await scenario('list, active preview and pipeline share stored score presentation', viewport, edit, async (page, requests) => {
      await page.goto(`${origin}/leads`);
      const scores = ['70/100', '4 (scale unknown)', 'Not scored', '0/100', '4/100', '8 (scale unknown)'];
      if (viewport.width > 768) {
        for (const score of scores) await expect(page.getByText(score, { exact: true }).first()).toBeVisible();
        await expect(page.getByText('4 (scale unknown)', { exact: true }).locator('..').locator('..').locator('[style*="width"]')).toHaveCount(0);
      }
      await page.getByText('Fixture One', { exact: true }).first().click();
      await expect(page.getByRole('dialog').getByText('Fixture demo request body', { exact: true })).toBeVisible();
      await expect(page.getByRole('dialog').getByText('Score: 70/100', { exact: true })).toBeVisible();
      await expect(page.getByText(/ZODO_DEMO_REQUEST/)).toHaveCount(0);
      await page.goto(`${origin}/pipeline`);
      for (const score of scores) await expect(page.getByText(score, { exact: true }).first()).toBeVisible();
      await expect(page.getByText('4 (scale unknown)', { exact: true }).locator('..').locator('..').locator('[style*="width"]')).toHaveCount(0);
      assert.equal(requests.some((request) => request.method !== 'GET'), false);
    }, { allLeads: true });
    await scenario('unrelated full form edit omits the untouched legacy score', viewport, edit, async (page, requests) => {
      await page.goto(`${origin}/leads`);
      await page.getByText('Fixture Two', { exact: true }).first().click();
      await page.getByRole('dialog').getByRole('button', { name: 'Edit', exact: true }).click();
      await page.getByPlaceholder('John', { exact: true }).fill('Updated');
      await page.getByRole('button', { name: 'Save Draft', exact: true }).click();
      await expect.poll(() => requests.filter((request) => request.method === 'PUT').length).toBe(1);
      const update = requests.find((request) => request.method === 'PUT');
      assert.equal(update.body.firstName, 'Updated');
      assert.equal(Object.hasOwn(update.body, 'leadScore'), false);
      assert.equal(Object.hasOwn(update.body, 'leadScoreScale'), false);
    }, { allLeads: true });
  }
  console.log(`Verified ${passed} mocked browser scenarios; no external requests or real customer writes.`);
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
