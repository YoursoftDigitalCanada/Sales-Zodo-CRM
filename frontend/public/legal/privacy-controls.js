/* Optional integrations must register here, never load an unconditional tracking script. */
(() => {
  if (window.ZodoPrivacy) return;
  // The legacy recorder is disabled: remove its identifiers, preserving any opt-out preference.
  try { localStorage.removeItem('ys_analytics_visitor'); } catch { /* Storage may be denied. */ }
  try { sessionStorage.removeItem('ys_analytics_session'); } catch { /* Storage may be denied. */ }
  const KEY = 'zodo-consent-v1';
  const TTL = 180 * 24 * 60 * 60 * 1000;
  const valid = value => value && value.version === 1 && typeof value.analytics === 'boolean' && typeof value.marketing === 'boolean' && Number.isFinite(value.savedAt) && value.savedAt <= Date.now() && Date.now() - value.savedAt < TTL;
  function read() { try { const value = JSON.parse(localStorage.getItem(KEY)); return valid(value) ? value : null; } catch { return null; } }
  let consent = read();
  let settingsOpener = null;
  const registrations = new Map();
  const allowed = category => valid(consent) && consent[category] === true;
  function stop(entry) {
    try { if (typeof entry.stop === 'function') entry.stop(); }
    catch (error) { console.error('Optional integration failed to stop', error); }
    finally { entry.running = false; entry.stop = null; }
  }
  function reconcile() {
    registrations.forEach(entry => {
      if (allowed(entry.category) && !entry.running) {
        try { entry.stop = entry.start(); entry.running = true; } catch (error) { console.error('Optional integration failed to start', error); }
      } else if (!allowed(entry.category) && entry.running) {
        stop(entry);
      }
    });
  }
  function save(analytics, marketing) {
    consent = { version: 1, analytics, marketing, savedAt: Date.now() };
    try { localStorage.setItem(KEY, JSON.stringify(consent)); } catch { /* In-memory consent only if storage is unavailable. */ }
    reconcile();
    window.dispatchEvent(new CustomEvent('zodo:consent-change', { detail: { ...consent } }));
    hideControls();
  }
  function restoreFocus() {
    if (settingsOpener?.isConnected && settingsOpener.getClientRects().length) {
      settingsOpener.focus({ preventScroll: true });
    } else {
      const main = document.querySelector('main') || document.querySelector('[role="main"]') || document.querySelector('.section-hero') || document.querySelector('#root') || document.body;
      if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
      main.focus({ preventScroll: true });
    }
    settingsOpener = null;
  }
  function hideControls() {
    banner.hidden = true;
    if (dialog.open) dialog.close();
    else restoreFocus();
  }
  function dismiss() {
    // Closing a first-visit notice keeps optional categories off; later closes preserve saved choices.
    if (!valid(consent)) save(false, false);
    else hideControls();
  }
  window.ZodoPrivacy = {
    hasConsent: category => ['analytics', 'marketing'].includes(category) && Boolean(allowed(category)),
    // start must return a cleanup function that stops collection and removes the provider's optional storage.
    register(id, category, start) {
      if (!['analytics', 'marketing'].includes(category) || typeof start !== 'function' || registrations.has(id)) throw new Error('Invalid optional integration');
      const entry = { category, start, running: false, stop: null };
      registrations.set(id, entry);
      reconcile();
      return () => { stop(entry); registrations.delete(id); };
    },
    openSettings: () => openSettings(),
  };
  const banner = document.createElement('section');
  banner.className = 'zodo-consent zodo-consent-banner';
  banner.setAttribute('aria-labelledby', 'zodo-consent-title');
  banner.innerHTML = '<h2 id="zodo-consent-title">Your privacy choices</h2><p>We use essential storage to operate this site. Optional analytics and advertising stay off unless you allow them. No optional trackers are currently enabled.</p><p><a href="/cookie-policy">Cookie Policy</a> · <a href="/privacy-policy">Privacy Policy</a></p><div class="zodo-consent-actions"><button type="button" data-choice="reject">Reject optional</button><button type="button" data-choice="accept">Accept optional</button><button type="button" data-zodo-cookie-settings>Choose settings</button><button type="button" data-choice="close">Close</button></div>';
  banner.hidden = Boolean(consent);
  const dialog = document.createElement('dialog');
  dialog.className = 'zodo-consent zodo-consent-dialog';
  dialog.setAttribute('aria-labelledby', 'zodo-settings-title');
  dialog.innerHTML = '<h2 id="zodo-settings-title">Privacy & cookie settings</h2><p>Yoursoft Digital Inc. · Choices apply only to this website.</p><p>Essential storage is always available for sign-in, security and requested settings. No optional trackers are currently enabled.</p><label><input type="checkbox" name="analytics">Allow optional analytics</label><label><input type="checkbox" name="marketing">Allow optional advertising</label><div class="zodo-consent-actions"><button type="button" data-choice="reject">Reject optional</button><button type="button" data-choice="accept">Accept optional</button><button type="button" data-choice="save">Save choices</button><button type="button" data-choice="close">Close</button></div><p><a href="/privacy-policy">Privacy Policy</a> · <a href="/cookie-policy">Cookie Policy</a> · <a href="/accessibility">Accessibility</a></p>';
  dialog.addEventListener('cancel', event => { event.preventDefault(); dismiss(); });
  dialog.addEventListener('close', restoreFocus);
  function openSettings() {
    dialog.querySelector('[name="analytics"]').checked = Boolean(allowed('analytics'));
    dialog.querySelector('[name="marketing"]').checked = Boolean(allowed('marketing'));
    if (!dialog.open) {
      settingsOpener = document.activeElement;
      dialog.showModal();
    }
  }
  document.addEventListener('click', event => {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('[data-zodo-cookie-settings]')) { event.preventDefault(); openSettings(); }
    const button = target?.closest('.zodo-consent [data-choice]');
    if (!button) return;
    if (button.dataset.choice === 'close') dismiss();
    else if (button.dataset.choice === 'accept') save(true, true);
    else if (button.dataset.choice === 'reject') save(false, false);
    else save(dialog.querySelector('[name="analytics"]').checked, dialog.querySelector('[name="marketing"]').checked);
  });
  const skip = document.createElement('a');
  skip.href = '#zodo-main';
  skip.className = 'zodo-skip';
  skip.textContent = 'Skip to main content';
  skip.addEventListener('click', event => {
    const main = document.querySelector('main') ?? document.querySelector('[role="main"]') ?? document.querySelector('.section-hero') ?? document.querySelector('#root');
    if (!main) return;
    event.preventDefault();
    if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
    main.focus();
    main.scrollIntoView({ block: 'start', behavior: 'instant' });
  });
  document.body.prepend(skip);
  // CRM routes without the public footer still need a non-floating way to reopen settings.
  if (!document.querySelector('[data-zodo-cookie-settings]')) {
    const footer = document.createElement('nav');
    footer.className = 'zodo-legal-links';
    footer.setAttribute('aria-label', 'Privacy settings');
    footer.innerHTML = '<button type="button" data-zodo-cookie-settings>Cookie settings</button>';
    document.body.append(footer);
  }
  document.body.append(banner, dialog);
  const refresh = () => {
    consent = read();
    reconcile();
    banner.hidden = Boolean(consent);
    if (dialog.open) {
      dialog.querySelector('[name="analytics"]').checked = Boolean(allowed('analytics'));
      dialog.querySelector('[name="marketing"]').checked = Boolean(allowed('marketing'));
    }
  };
  window.addEventListener('storage', event => { if (event.key === KEY || event.key === null) refresh(); });
  // Expired consent must stop long-lived integrations even without a page reload.
  setInterval(() => { if (consent && !valid(consent)) refresh(); }, 60000);
})();

/* Policy navigation is independent of consent and supports React-inserted policy views. */
(() => {
  if (window.__zodoPolicyNavigationReady) return;
  window.__zodoPolicyNavigationReady = true;
  const SELECTOR = 'main[data-zodo-policy-view]';
  const mobile = window.matchMedia('(max-width: 820px)');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const views = new WeakMap();
  const hashId = hash => { try { return decodeURIComponent(hash.replace(/^#/, '')); } catch { return ''; } };
  const findSection = (state, id) => id ? state.sections.find(item => item.section.id === id || item.heading.id === id || item.panel.id === id) : undefined;

  function select(state, item) {
    state.activeId = item.section.id;
    state.links.forEach(link => {
      const active = findSection(state, hashId(link.getAttribute('href') || '')) === item;
      link.classList.toggle('active', active);
      if (active) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
  }

  function render(state) {
    const narrow = mobile.matches;
    state.sections.forEach(item => {
      const open = !narrow || state.openId === item.section.id;
      // Move focus out before a resize hides a panel containing the current control.
      if (!open && item.panel.contains(document.activeElement)) item.heading.focus({ preventScroll: true });
      item.panel.hidden = !open;
      item.toggle.hidden = !narrow;
      item.toggle.setAttribute('aria-expanded', String(open));
      item.section.classList.toggle('privacy-section--open', open);
    });
    if (state.nav && state.navToggle) {
      const open = !narrow || state.navOpen;
      state.navToggle.hidden = !narrow;
      if (!open && state.nav.contains(document.activeElement)) state.navToggle.focus({ preventScroll: true });
      state.nav.hidden = !open;
      state.navToggle.setAttribute('aria-expanded', String(open));
    }
  }

  function reveal(state, item, moveFocus) {
    state.openId = item.section.id;
    state.navOpen = false;
    select(state, item);
    render(state);
    if (moveFocus) {
      item.heading.focus({ preventScroll: true });
      item.heading.scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth', block: 'start' });
    }
  }

  function initialize(root) {
    if (views.has(root)) return views.get(root);
    const sections = Array.from(root.querySelectorAll('.privacy-section')).map(section => {
      const heading = section.querySelector('h2');
      const toggle = heading?.querySelector('[data-policy-section-toggle]');
      const panel = document.getElementById(toggle?.getAttribute('aria-controls') || '');
      if (!section.id || !heading || !toggle || !panel || !section.contains(panel)) return null;
      heading.setAttribute('tabindex', '-1');
      return { section, heading, toggle, panel };
    }).filter(Boolean);
    if (!sections.length) return null;
    const navToggle = root.querySelector('[data-policy-navigation-toggle]');
    const controlledNav = document.getElementById(navToggle?.getAttribute('aria-controls') || '');
    const state = {
      sections,
      navToggle,
      nav: controlledNav && root.contains(controlledNav) ? controlledNav : null,
      links: Array.from(root.querySelectorAll('.zodo-policy-nav-link')),
      openId: sections[0].section.id,
      activeId: sections[0].section.id,
      navOpen: false,
    };
    views.set(root, state);
    root.setAttribute('data-policy-ready', '');
    const target = findSection(state, hashId(window.location.hash));
    reveal(state, target || sections[0], false);
    if (target) requestAnimationFrame(() => { if (root.isConnected) reveal(state, target, true); });
    return state;
  }

  document.addEventListener('click', event => {
    const target = event.target instanceof Element ? event.target : null;
    const root = target?.closest(SELECTOR);
    const state = root && initialize(root);
    if (!state) return;
    if (state.navToggle && target.closest('[data-policy-navigation-toggle]') === state.navToggle) {
      if (mobile.matches) { state.navOpen = !state.navOpen; render(state); }
      return;
    }
    const toggle = target.closest('[data-policy-section-toggle]');
    if (toggle && mobile.matches) {
      const item = state.sections.find(section => section.toggle === toggle);
      if (!item) return;
      state.openId = state.openId === item.section.id ? null : item.section.id;
      select(state, item);
      render(state);
      return;
    }
    const link = target.closest('.zodo-policy-nav-link');
    if (!link || !link.getAttribute('href')?.startsWith('#') || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const item = findSection(state, hashId(link.getAttribute('href')));
    if (!item) return;
    event.preventDefault();
    const hash = `#${encodeURIComponent(item.section.id)}`;
    if (window.location.hash !== hash) history.pushState(history.state, '', hash);
    reveal(state, item, true);
  });

  mobile.addEventListener('change', () => {
    document.querySelectorAll(SELECTOR).forEach(root => { const state = initialize(root); if (state) render(state); });
  });
  window.addEventListener('hashchange', () => {
    document.querySelectorAll(SELECTOR).forEach(root => {
      const state = initialize(root);
      const item = state && findSection(state, hashId(window.location.hash));
      if (item) reveal(state, item, true);
    });
  });
  document.querySelectorAll(SELECTOR).forEach(initialize);
  new MutationObserver(records => {
    // Ignore attributes and text edits; only inspect inserted elements for a new policy view.
    records.forEach(record => record.addedNodes.forEach(node => {
      if (!(node instanceof Element)) return;
      if (node.matches(SELECTOR)) initialize(node);
      else node.querySelectorAll(SELECTOR).forEach(initialize);
      const root = node.closest(SELECTOR);
      if (root && !views.has(root)) initialize(root);
    }));
  }).observe(document.body, { childList: true, subtree: true });
})();
