import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, it } from 'vitest';

const runtime = readFileSync(new URL('../../public/legal/privacy-controls.js', import.meta.url), 'utf8');
const key = 'zodo-consent-v1';
const pages = [];

function createPage({ saved, footer = true, storageBlocked = false } = {}) {
  const dom = new JSDOM(`<!doctype html><body><div id="root"><main>Sales CRM</main></div>${footer ? '<footer><button data-zodo-cookie-settings>Cookie settings</button></footer>' : ''}</body>`, {
    url: 'https://sales.example.test', runScripts: 'outside-only', pretendToBeVisual: true,
  });
  pages.push(dom);
  const { window } = dom;
  window.matchMedia = () => ({ matches: false, addEventListener() {} });
  // JSDOM has no native dialog top layer; browser checks cover real focus and Escape behavior.
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; this.querySelector('input').focus(); };
  window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new window.Event('close')); };
  if (saved) window.localStorage.setItem(key, saved);
  if (storageBlocked) {
    window.Storage.prototype.setItem = () => { throw new Error('Storage denied'); };
    window.Storage.prototype.getItem = () => { throw new Error('Storage denied'); };
  }
  window.eval(runtime);
  const document = window.document;
  return {
    window, document,
    banner: document.querySelector('.zodo-consent-banner'),
    dialog: document.querySelector('dialog'),
    click: selector => document.querySelector(selector).click(),
    saved: () => window.localStorage.getItem(key),
  };
}

afterEach(() => { pages.splice(0).forEach(page => page.window.close()); });

describe('cookie notice dismissal', () => {
  it.each(['accept', 'reject', 'close'])('dismisses the banner with %s and remembers it on reload', choice => {
    const page = createPage();
    expect(page.banner.hidden).toBe(false);
    page.click(`.zodo-consent-banner [data-choice="${choice}"]`);
    expect(page.banner.hidden).toBe(true);
    expect(page.document.querySelector('.zodo-cookie-launcher')).toBeNull();
    const saved = page.saved();
    expect(JSON.parse(saved)).toMatchObject({ analytics: choice === 'accept', marketing: choice === 'accept' });
    const reloaded = createPage({ saved });
    expect(reloaded.banner.hidden).toBe(true);
    expect(reloaded.dialog.open).toBe(false);
    reloaded.click('footer [data-zodo-cookie-settings]');
    expect(reloaded.dialog.open).toBe(true);
  });

  it.each(['accept', 'reject', 'save', 'close', 'escape'])('dismisses both first-visit controls with %s', choice => {
    const page = createPage();
    page.click('.zodo-consent-banner [data-zodo-cookie-settings]');
    expect(page.dialog.open).toBe(true);
    if (choice === 'save') page.dialog.querySelector('[name="analytics"]').checked = true;
    if (choice === 'escape') page.dialog.dispatchEvent(new page.window.Event('cancel', { cancelable: true }));
    else page.click(`dialog [data-choice="${choice}"]`);
    expect(page.dialog.open).toBe(false);
    expect(page.banner.hidden).toBe(true);
    expect(page.document.activeElement).toBe(page.document.querySelector('main'));
    expect(JSON.parse(page.saved())).toMatchObject({ analytics: ['accept', 'save'].includes(choice), marketing: choice === 'accept' });
    expect(createPage({ saved: page.saved() }).banner.hidden).toBe(true);
  });

  it.each(['close', 'escape'])('preserves saved preferences and restores opener focus on %s', choice => {
    const saved = JSON.stringify({ version: 1, analytics: true, marketing: false, savedAt: Date.now() });
    const page = createPage({ saved });
    const opener = page.document.querySelector('footer button');
    opener.getClientRects = () => [{}];
    opener.focus();
    opener.click();
    page.dialog.querySelector('[name="analytics"]').checked = false;
    page.dialog.querySelector('[name="marketing"]').checked = true;
    if (choice === 'escape') page.dialog.dispatchEvent(new page.window.Event('cancel', { cancelable: true }));
    else page.click('dialog [data-choice="close"]');
    expect(page.saved()).toBe(saved);
    expect(page.document.activeElement).toBe(opener);
    expect(page.banner.hidden).toBe(true);
    expect(page.dialog.open).toBe(false);
  });

  it('keeps an inline settings entry on CRM pages without a footer', () => {
    const page = createPage({ footer: false });
    page.click('.zodo-consent-banner [data-choice="close"]');
    page.click('nav[aria-label="Privacy settings"] button');
    expect(page.dialog.open).toBe(true);
    expect(page.document.querySelector('.zodo-cookie-launcher')).toBeNull();
  });

  it('dismisses even when browser storage is blocked', () => {
    const page = createPage({ storageBlocked: true });
    page.click('.zodo-consent-banner [data-choice="accept"]');
    expect(page.banner.hidden).toBe(true);
    expect(page.window.ZodoPrivacy.hasConsent('analytics')).toBe(true);
    page.click('footer button');
    page.click('dialog [data-choice="close"]');
    expect(page.dialog.open).toBe(false);
    expect(page.window.ZodoPrivacy.hasConsent('analytics')).toBe(true);
  });

  it('syncs other-tab choices and reopens only when stored consent is removed', () => {
    const page = createPage();
    page.window.localStorage.setItem(key, JSON.stringify({ version: 1, analytics: true, marketing: false, savedAt: Date.now() }));
    page.window.dispatchEvent(new page.window.StorageEvent('storage', { key }));
    expect(page.banner.hidden).toBe(true);
    expect(page.window.ZodoPrivacy.hasConsent('analytics')).toBe(true);
    page.window.localStorage.removeItem(key);
    page.window.dispatchEvent(new page.window.StorageEvent('storage', { key }));
    expect(page.banner.hidden).toBe(false);
    expect(page.window.ZodoPrivacy.hasConsent('analytics')).toBe(false);
  });
});
