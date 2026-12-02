import { existsSync } from 'fs';
import { chromium, Page } from 'playwright-core';
import { DiscoveryCandidate, DiscoveryQuery, DiscoverySource, validateDiscoveryQuery } from './discovery-candidates';

const MAPS_ORIGIN = 'https://www.google.com';
const MAX_LISTINGS = 10;
const MAX_PAGE_LOAD_MS = 7000;

/** Prefer Playwright's browser revision; allow operators to supply a managed binary. */
export function resolveGoogleMapsExecutablePath(): string {
  return process.env.COPILOT_GOOGLE_MAPS_BROWSER_PATH?.trim() || chromium.executablePath();
}

function cardMentionsLocation(cardText: string, location: string): boolean {
  const escaped = location.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  if (!escaped) return false;
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, 'iu').test(cardText);
}

export interface GoogleMapsBrowserFactory {
  open(signal: AbortSignal): Promise<{ page: Page; close(): Promise<void> }>;
}

const defaultBrowser: GoogleMapsBrowserFactory = {
  async open(signal) {
    const executablePath = resolveGoogleMapsExecutablePath();
    if (signal.aborted) throw new Error('Discovery cancelled.');
    if (!existsSync(executablePath)) throw new Error('Google Maps browser worker is not configured: Chromium executable is missing.');
    const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
    try {
      const context = await browser.newContext({ locale: 'en-CA', serviceWorkers: 'block' });
      return { page: await context.newPage(), close: () => browser.close() };
    } catch (error) {
      await browser.close();
      throw error;
    }
  },
};

/** Extract only rendered listing fields; never use a Maps private endpoint. */
export async function extractGoogleMapsListings(page: Page, query: DiscoveryQuery): Promise<DiscoveryCandidate[]> {
  const valid = validateDiscoveryQuery(query);
  const links = page.locator('[role="feed"] a[href*="/maps/place/"]');
  const count = await links.count();
  const results: DiscoveryCandidate[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < count && results.length < Math.min(valid.limit, MAX_LISTINGS); i++) {
    const link = links.nth(i);
    const name = (await link.innerText()).trim();
    const href = await link.getAttribute('href');
    if (!name || !href) continue;
    let url: URL;
    try { url = new URL(href, MAPS_ORIGIN); } catch { continue; }
    if (!['www.google.com', 'google.com'].includes(url.hostname) || !url.pathname.startsWith('/maps/place/')) continue;
    const sourceId = /!1s([^!]+)/.exec(url.pathname)?.[1] || url.pathname;
    if (seen.has(sourceId)) continue;
    const card = link.locator('xpath=../..');
    const cardText = await card.innerText().catch(() => '');
    if (!cardMentionsLocation(cardText, valid.location)) continue;
    seen.add(sourceId);
    const websiteHref = await card.locator('a[data-value="Website"]').first().getAttribute('href').catch(() => null);
    let website: string | undefined;
    if (websiteHref) {
      try { const parsed = new URL(websiteHref); if (['http:', 'https:'].includes(parsed.protocol)) website = parsed.toString(); }
      catch { /* Invalid website links remain unknown. */ }
    }
    const phone = cardText.match(/(?:\+?1[\s.-]*)?\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}/)?.[0]?.trim();
    results.push({ source: 'google_maps', sourceId, sourceUrl: `${MAPS_ORIGIN}${url.pathname}`, extractionVersion: 'maps-visible-card-v1',
      name, city: valid.location, phone, website });
  }
  return results;
}

export class GoogleMapsDiscoverySource implements DiscoverySource {
  readonly id = 'google_maps';
  constructor(private readonly browserFactory: GoogleMapsBrowserFactory = defaultBrowser) {}

  async search(query: DiscoveryQuery, signal: AbortSignal): Promise<DiscoveryCandidate[]> {
    const valid = validateDiscoveryQuery(query);
    if (signal.aborted) throw new Error('Discovery cancelled.');
    const worker = await this.browserFactory.open(signal);
    if (signal.aborted) { await worker.close(); throw new Error('Discovery cancelled.'); }
    const onAbort = () => { void worker.close().catch(() => undefined); };
    signal.addEventListener('abort', onAbort, { once: true });
    try {
      const url = new URL('/maps/search/' + encodeURIComponent(`${valid.industry} ${valid.location}`) + '/', MAPS_ORIGIN);
      await worker.page.goto(url.toString(), { waitUntil: 'domcontentloaded', timeout: MAX_PAGE_LOAD_MS });
      if (!worker.page.url().startsWith('https://www.google.com/maps/')) throw new Error('Google Maps redirected away from search.');
      try { await worker.page.locator('[role="feed"] a[href*="/maps/place/"]').first().waitFor({ timeout: 5000 }); }
      catch {
        const text = (await worker.page.locator('body').innerText().catch(() => '')).slice(0, 2000);
        if (/no results found|couldn't find|did not match any locations/i.test(text)) return [];
        throw new Error('Google Maps listing layout changed or search was blocked.');
      }
      const links = worker.page.locator('[role="feed"] a[href*="/maps/place/"]');
      if (await links.count() < valid.limit) {
        await worker.page.locator('[role="feed"]').first().evaluate(element => element.scrollTo(0, element.scrollHeight));
        await worker.page.waitForTimeout(500);
      }
      if (signal.aborted) throw new Error('Discovery cancelled.');
      return await extractGoogleMapsListings(worker.page, valid);
    } finally {
      signal.removeEventListener('abort', onAbort);
      await worker.close().catch(() => undefined);
    }
  }
}
