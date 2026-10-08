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
    banner.hidden = true;
    launcher.hidden = false;
    if (dialog.open) {
      dialog.close();
      // The first-visit banner is now hidden, so its settings button cannot receive restored focus.
      if (!settingsOpener?.isConnected || !settingsOpener.getClientRects().length) launcher.focus();
    }
    else launcher.focus();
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
  banner.innerHTML = '<h2 id="zodo-consent-title">Your privacy choices</h2><p>We use essential storage to operate this site. Optional analytics and advertising stay off unless you allow them. No optional trackers are currently enabled.</p><p><a href="/cookie-policy">Cookie Policy</a> · <a href="/privacy-policy">Privacy Policy</a></p><div class="zodo-consent-actions"><button type="button" data-choice="reject">Reject optional</button><button type="button" data-choice="accept">Accept optional</button><button type="button" data-zodo-cookie-settings>Choose settings</button></div>';
  banner.hidden = Boolean(consent);
  const launcher = document.createElement('button');
  launcher.type = 'button';
  launcher.className = 'zodo-cookie-launcher';
  launcher.textContent = 'Privacy & cookies';
  launcher.setAttribute('data-zodo-cookie-settings', '');
  launcher.hidden = !consent;
  const dialog = document.createElement('dialog');
  dialog.className = 'zodo-consent zodo-consent-dialog';
  dialog.setAttribute('aria-labelledby', 'zodo-settings-title');
  dialog.innerHTML = '<h2 id="zodo-settings-title">Privacy & cookie settings</h2><p>Yoursoft Digital Inc. · Choices apply only to this website.</p><p>Essential storage is always available for sign-in, security and requested settings. No optional trackers are currently enabled.</p><label><input type="checkbox" name="analytics">Allow optional analytics</label><label><input type="checkbox" name="marketing">Allow optional advertising</label><div class="zodo-consent-actions"><button type="button" data-choice="reject">Reject optional</button><button type="button" data-choice="accept">Accept optional</button><button type="button" data-choice="save">Save choices</button><button type="button" data-choice="close">Close</button></div><p><a href="/privacy-policy">Privacy Policy</a> · <a href="/cookie-policy">Cookie Policy</a> · <a href="/accessibility">Accessibility</a></p>';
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
    if (button.dataset.choice === 'close') dialog.close();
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
  document.body.append(banner, launcher, dialog);
  const refresh = () => {
    consent = read();
    reconcile();
    banner.hidden = Boolean(consent);
    launcher.hidden = !consent;
    if (dialog.open) {
      dialog.querySelector('[name="analytics"]').checked = Boolean(allowed('analytics'));
      dialog.querySelector('[name="marketing"]').checked = Boolean(allowed('marketing'));
    }
  };
  window.addEventListener('storage', event => { if (event.key === KEY || event.key === null) refresh(); });
  // Expired consent must stop long-lived integrations even without a page reload.
  setInterval(() => { if (consent && !valid(consent)) refresh(); }, 60000);
})();
