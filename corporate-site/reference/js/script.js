/* ============================================================
   ZODO Book-a-Demo – script.js
   Vanilla JS | ES6 | Production-ready
   ============================================================ */

(function () {
  'use strict';

  /* -------------------------------------------------------
     1. Interest Card Selection
  ------------------------------------------------------- */
  const interestCards = document.querySelectorAll('.bd-int-card');
  const interestVal   = document.getElementById('interestVal');

  interestCards.forEach(card => {
    card.addEventListener('click', () => {
      // Deactivate all
      interestCards.forEach(c => {
        c.classList.remove('bd-int-card--active');
        c.setAttribute('aria-pressed', 'false');
        c.setAttribute('aria-checked', 'false');
      });
      // Activate clicked
      card.classList.add('bd-int-card--active');
      card.setAttribute('aria-pressed', 'true');
      card.setAttribute('aria-checked', 'true');
      if (interestVal) interestVal.value = card.dataset.value || '';

      // Micro-animation
      card.style.transform = 'scale(0.97)';
      setTimeout(() => { card.style.transform = ''; }, 150);
    });

    // Keyboard support
    card.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        card.click();
      }
    });
  });

  /* -------------------------------------------------------
     2. Country Selector Dropdown
  ------------------------------------------------------- */
  const countryBtn      = document.getElementById('countryBtn');
  const countryDropdown = document.getElementById('countryDropdown');
  const flagSpan        = countryBtn  ? countryBtn.querySelector('.bd-flag')         : null;
  const codeSpan        = countryBtn  ? countryBtn.querySelector('.bd-country-code') : null;
  const countryOpts     = document.querySelectorAll('.bd-country-opt');

  function openCountryDD() {
    if (!countryDropdown) return;
    countryDropdown.hidden = false;
    countryDropdown.classList.add('bd-open');
    countryBtn && countryBtn.setAttribute('aria-expanded', 'true');
  }

  function closeCountryDD() {
    if (!countryDropdown) return;
    countryDropdown.classList.remove('bd-open');
    countryDropdown.hidden = true;
    countryBtn && countryBtn.setAttribute('aria-expanded', 'false');
  }

  if (countryBtn) {
    countryBtn.addEventListener('click', e => {
      e.stopPropagation();
      countryDropdown.classList.contains('bd-open') ? closeCountryDD() : openCountryDD();
    });
  }

  countryOpts.forEach(opt => {
    opt.addEventListener('click', () => {
      const code = opt.dataset.code || '+1';
      const flag = opt.dataset.flag || '';

      // Update selected state
      countryOpts.forEach(o => o.classList.remove('bd-country-opt--sel'));
      opt.classList.add('bd-country-opt--sel');

      // Update button display
      if (flagSpan) flagSpan.textContent = flag;
      if (codeSpan) codeSpan.textContent = code;

      closeCountryDD();
    });
  });

  // Close on outside click
  document.addEventListener('click', e => {
    if (countryDropdown && !countryDropdown.contains(e.target) && e.target !== countryBtn) {
      closeCountryDD();
    }
  });

  // Close on Escape
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeCountryDD();
  });

  /* -------------------------------------------------------
     3. Form Submission Handling (stub / UX feedback)
  ------------------------------------------------------- */
  const form       = document.getElementById('bookDemoForm');
  const submitBtn  = document.getElementById('submitBtn');

  if (form) {
    form.addEventListener('submit', e => {
      e.preventDefault();

      // Basic required-field highlight
      let valid = true;
      const required = form.querySelectorAll('input[required], select[required], textarea[required]');
      required.forEach(el => {
        if (!el.value.trim()) {
          el.style.borderColor = '#EF4444';
          valid = false;
          el.addEventListener('input', () => { el.style.borderColor = ''; }, { once: true });
        }
      });

      if (!valid) return;

      // Loading state
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Submitting...';
      }

      // Simulate async submission
      setTimeout(() => {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = '<i class="fa-solid fa-circle-check"></i> Demo Booked!';
          submitBtn.style.background = '#10B981';
          setTimeout(() => {
            submitBtn.innerHTML = 'Book my demo <i class="fa-regular fa-calendar-check"></i>';
            submitBtn.style.background = '';
          }, 3000);
        }
        form.reset();
        // Re-set interest
        interestCards.forEach(c => c.classList.remove('bd-int-card--active'));
        const first = document.querySelector('.bd-int-card[data-value="roofing"]');
        if (first) {
          first.classList.add('bd-int-card--active');
          first.setAttribute('aria-pressed', 'true');
          first.setAttribute('aria-checked', 'true');
        }
        if (interestVal) interestVal.value = 'roofing';
      }, 1500);
    });
  }

  /* -------------------------------------------------------
     4. Scroll-triggered Fade-up Animations
  ------------------------------------------------------- */
  const animTargets = document.querySelectorAll(
    '.bd-demo-card, .bd-tl-step, .bd-testi-card, .bd-form-card, .animate-fade-up'
  );

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          if (entry.target.classList.contains('animate-fade-up')) {
            entry.target.classList.add('is-visible');
          } else {
            entry.target.style.animation = 'bd-fadeUp 0.5s ease both';
          }
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.1 });

    animTargets.forEach((el, i) => {
      if (!el.classList.contains('animate-fade-up')) {
        el.style.opacity = '0';
        el.style.animationDelay = `${i * 60}ms`;
      }
      observer.observe(el);
    });
  }

  /* -------------------------------------------------------
     5. Smooth CTA scroll
  ------------------------------------------------------- */
  document.querySelectorAll('a[href^="#"]').forEach(anchor => {
    anchor.addEventListener('click', e => {
      const href = anchor.getAttribute('href');
      if (href === '#') return;
      try {
        const target = document.querySelector(href);
        if (target) {
          e.preventDefault();
          if (location.hash !== href) history.pushState(null, '', href);
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      } catch (err) {
        console.warn('Invalid scroll selector:', href);
      }
    });
  });

})();

/* ============================================================
   BLOG DETAILS PAGE INTERACTIONS
   ============================================================ */
(function() {
  'use strict';

  // Social Share Prevent Default (Mock behavior)
  const shareBtns = document.querySelectorAll('.blog-details-share-btn');
  shareBtns.forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      // Analytics or actual share window logic would go here
    });
  });

  // TOC Sticky Navigation Highlight (Intersection Observer)
  const tocLinks = document.querySelectorAll('.blog-toc-link');
  if (tocLinks.length > 0) {
    const sections = Array.from(tocLinks).map(link => {
      const id = link.getAttribute('href');
      return document.querySelector(id);
    }).filter(sec => sec !== null);

    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          const id = '#' + entry.target.id;
          tocLinks.forEach(link => {
            if (link.getAttribute('href') === id) {
              link.classList.add('active');
            } else {
              link.classList.remove('active');
            }
          });
        }
      });
    }, { rootMargin: '-20% 0px -80% 0px', threshold: 0 });

    sections.forEach(sec => observer.observe(sec));

    // Smooth scroll for TOC links
    tocLinks.forEach(link => {
      link.addEventListener('click', (e) => {
        const id = link.getAttribute('href');
        const target = document.querySelector(id);
        if (target) {
          e.preventDefault();
          const offset = 100; // Account for sticky headers if any
          const bodyRect = document.body.getBoundingClientRect().top;
          const elementRect = target.getBoundingClientRect().top;
          const elementPosition = elementRect - bodyRect;
          const offsetPosition = elementPosition - offset;

          window.scrollTo({
            top: offsetPosition,
            behavior: 'smooth'
          });
        }
      });
    });
  }
})();

/* ============================================================
   WHATS-NEW MOBILE FILTER TOGGLES
   Adds click handlers to open/close mobile filter panels
   ============================================================ */
(function() {
  'use strict';

  const toggles = document.querySelectorAll('.wn-mobile-filter-toggle');
  const closeBtns = document.querySelectorAll('.wn-mobile-filter-close');

  function openPanel(panel) {
    panel.hidden = false;
    panel.style.opacity = '1';
    panel.style.transform = 'translateY(0)';
  }

  function closePanel(panel) {
    panel.hidden = true;
    panel.style.opacity = '';
    panel.style.transform = '';
  }

  toggles.forEach(btn => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.target;
      if (!targetId) return;
      const panel = document.getElementById(targetId);
      if (!panel) return;

      const expanded = btn.getAttribute('aria-expanded') === 'true';
      if (expanded) {
        btn.setAttribute('aria-expanded', 'false');
        closePanel(panel);
      } else {
        // close other panels
        document.querySelectorAll('.wn-mobile-filter-panel').forEach(p => closePanel(p));
        document.querySelectorAll('.wn-mobile-filter-toggle').forEach(t => t.setAttribute('aria-expanded', 'false'));

        btn.setAttribute('aria-expanded', 'true');
        openPanel(panel);
      }
    });
  });

  closeBtns.forEach(cb => {
    cb.addEventListener('click', () => {
      const panel = cb.closest('.wn-mobile-filter-panel');
      if (!panel) return;
      closePanel(panel);
      // find toggle that controls this panel and set aria
      document.querySelectorAll('.wn-mobile-filter-toggle').forEach(t => {
        if (t.dataset.target === panel.id) t.setAttribute('aria-expanded', 'false');
      });
    });
  });

  // Close panels on outside click
  document.addEventListener('click', (e) => {
    if (e.target.closest('.wn-mobile-filters')) return;
    document.querySelectorAll('.wn-mobile-filter-panel').forEach(panel => closePanel(panel));
    document.querySelectorAll('.wn-mobile-filter-toggle').forEach(t => t.setAttribute('aria-expanded', 'false'));
  });

})();

/* ============================================================
   BLOG PAGE INTERACTIONS
   ============================================================ */
(function() {
  'use strict';

  // Category Pill Active State
  const catPills = document.querySelectorAll('.blog-cat-pill');
  catPills.forEach(pill => {
    pill.addEventListener('click', () => {
      catPills.forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
    });
  });

  // Pagination Active State
  const pageBtns = document.querySelectorAll('.blog-page-btn:not(.blog-page-dots)');
  pageBtns.forEach(btn => {
    btn.addEventListener('click', (e) => {
      if(btn.querySelector('i')) return; // Ignore prev/next arrows for active state
      pageBtns.forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
    });
  });

})();

/* ============================================================
   ZODO PRICING PAGE INTERACTIONS
   ============================================================ */
(function() {
  'use strict';

  /* Old billing toggle logic removed – new script will handle toggle */

  // --- FAQ Accordion Logic ---
  const faqItems = document.querySelectorAll('.pricing-faq-item');

  faqItems.forEach(item => {
    const questionBtn = item.querySelector('.pricing-faq-question');
    if (!questionBtn) return;

    questionBtn.addEventListener('click', () => {
      const isActive = item.classList.contains('pricing-faq-active');

      // Close all items
      faqItems.forEach(otherItem => {
        otherItem.classList.remove('pricing-faq-active');
        const icon = otherItem.querySelector('.pricing-faq-icon');
        if (icon) {
          icon.classList.remove('fa-minus');
          icon.classList.add('fa-plus');
        }
      });

      // Toggle current item
      if (!isActive) {
        item.classList.add('pricing-faq-active');
        const icon = item.querySelector('.pricing-faq-icon');
        if (icon) {
          icon.classList.remove('fa-plus');
          icon.classList.add('fa-minus');
        }
      }
    });
  });

  // --- Pricing Toggle Logic ---
  const toggleMonthly = document.getElementById('pricingToggleMonthly');
  const toggleYearly = document.getElementById('pricingToggleYearly');
  const pricingAmounts = document.querySelectorAll('.pricing-amount');
  const pricingPeriods = document.querySelectorAll('.pricing-period');
  const originalRows = document.querySelectorAll('.pricing-original-row:not(#original-row-enterprise)');
  const billingTerms = document.querySelectorAll('.pricing-billing-term');
  const outsideText = document.querySelector('.pricing-toggle-outside-text');
  // Discount label appears only for yearly pricing
  const discountLabels = document.querySelectorAll('.pricing-discount-label');

  const thPriceStarter = document.getElementById('th-price-starter');
  const thPriceGrowth = document.getElementById('th-price-growth');
  const thPricePro = document.getElementById('th-price-pro');

  function updatePrices(isYearly) {
    pricingAmounts.forEach(amount => {
      const val = isYearly ? amount.dataset.yearly : amount.dataset.monthly;
      if (val) amount.textContent = val;
    });
    pricingPeriods.forEach(p => p.textContent = isYearly ? '/year' : '/month');
    originalRows.forEach(row => row.style.display = isYearly ? 'flex' : 'none');
    billingTerms.forEach(t => t.textContent = isYearly ? 'Billed yearly' : 'Billed monthly');
    if (outsideText) outsideText.textContent = isYearly ? '(Billed yearly)' : '(Billed monthly)';
    // Toggle discount label visibility
    discountLabels.forEach(lbl => lbl.style.display = isYearly ? 'flex' : 'none');
    if (thPriceStarter) thPriceStarter.innerHTML = isYearly ? '$1,609<span class="pricing-th-period">/year</span>' : '$149<span class="pricing-th-period">/month</span>';
    if (thPriceGrowth) thPriceGrowth.innerHTML = isYearly ? '$2,689<span class="pricing-th-period">/year</span>' : '$249<span class="pricing-th-period">/month</span>';
    if (thPricePro) thPricePro.innerHTML = isYearly ? '$4,309<span class="pricing-th-period">/year</span>' : '$399<span class="pricing-th-period">/month</span>';
  }

  // Initialise default based on active button (Monthly is active by default)
  if (toggleYearly && toggleYearly.classList.contains('pricing-toggle-active')) {
    updatePrices(true);
  } else {
    updatePrices(false);
  }

  if (toggleMonthly && toggleYearly) {
    toggleMonthly.addEventListener('click', e => {
      e.preventDefault();
      toggleYearly.classList.remove('pricing-toggle-active');
      toggleMonthly.classList.add('pricing-toggle-active');
      updatePrices(false);
    });
    toggleYearly.addEventListener('click', e => {
      e.preventDefault();
      toggleMonthly.classList.remove('pricing-toggle-active');
      toggleYearly.classList.add('pricing-toggle-active');
      updatePrices(true);
    });
  }

  // --- Mobile Hamburger Menu ---
  const pricingHamburger = document.getElementById('pricingHamburger');
  const navLinks = document.querySelector('.nav-links');

  if (pricingHamburger && navLinks) {
    pricingHamburger.addEventListener('click', () => {
      pricingHamburger.classList.toggle('active');
      navLinks.classList.toggle('nav-links--open');
    });
  }

})();

/* ============================================================
   TERMS OF SERVICE PAGE INTERACTIONS
   ============================================================ */
(function() {
  'use strict';

  const termsNavToggle = document.querySelector('.terms-nav-toggle');
  const termsNav = document.getElementById('termsNavigation');
  const termsNavLinks = document.querySelectorAll('.terms-nav-link');
  const termsSections = Array.from(document.querySelectorAll('.terms-section'));

  const mobileTermsQuery = window.matchMedia('(max-width: 820px)');

  function closeAllTermsSections() {
    termsSections.forEach(section => {
      section.classList.remove('terms-section--open');
      const button = section.querySelector('.terms-accordion-button');
      if (button) button.setAttribute('aria-expanded', 'false');
      const panel = section.querySelector('.terms-section-content');
      if (panel) panel.style.maxHeight = '0px';
    });
  }

  function openTermsSection(section) {
    if (!section) return;
    section.classList.add('terms-section--open');
    const button = section.querySelector('.terms-accordion-button');
    if (button) button.setAttribute('aria-expanded', 'true');
    const panel = section.querySelector('.terms-section-content');
    if (panel) panel.style.maxHeight = 'none';
  }

  function buildTermsAccordion() {
    if (!termsSections.length || termsSections[0].querySelector('.terms-accordion-button')) return;

    termsSections.forEach(section => {
      const heading = section.querySelector('h2');
      if (!heading) return;

      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'terms-accordion-button';
      button.setAttribute('aria-expanded', 'false');

      while (heading.firstChild) {
        button.appendChild(heading.firstChild);
      }
      heading.appendChild(button);

      const panel = document.createElement('div');
      panel.className = 'terms-section-content';

      const contentChildren = Array.from(section.children).slice(1);
      contentChildren.forEach(child => panel.appendChild(child));
      section.appendChild(panel);

      button.addEventListener('click', () => {
        const isOpen = section.classList.contains('terms-section--open');
        closeAllTermsSections();
        if (!isOpen) {
          openTermsSection(section);
        }
      });
    });

    openTermsSection(termsSections[0]);
  }

  function handleTermsAccordionBreakpoint(event) {
    if (event.matches) {
      buildTermsAccordion();
    }
  }

  if (mobileTermsQuery.matches) {
    buildTermsAccordion();
  }

  if (typeof mobileTermsQuery.addEventListener === 'function') {
    mobileTermsQuery.addEventListener('change', handleTermsAccordionBreakpoint);
  } else if (typeof mobileTermsQuery.addListener === 'function') {
    mobileTermsQuery.addListener(handleTermsAccordionBreakpoint);
  }

  if (termsNavToggle && termsNav) {
    termsNavToggle.addEventListener('click', () => {
      const expanded = termsNavToggle.getAttribute('aria-expanded') === 'true';
      termsNavToggle.setAttribute('aria-expanded', String(!expanded));
      termsNav.classList.toggle('terms-sidebar-nav--open');
    });
  }

  termsNavLinks.forEach(link => {
    link.addEventListener('click', event => {
      event.preventDefault();
      const targetId = link.getAttribute('href');
      const target = document.querySelector(targetId);
      if (!target) return;

      termsNavLinks.forEach(item => item.classList.remove('active'));
      link.classList.add('active');
      termsNav.classList.remove('terms-sidebar-nav--open');
      termsNavToggle && termsNavToggle.setAttribute('aria-expanded', 'false');

      if (mobileTermsQuery.matches) {
        const section = target.closest('.terms-section');
        if (section) {
          closeAllTermsSections();
          openTermsSection(section);
        }
      }

      const headerOffset = 100;
      const elementPosition = target.getBoundingClientRect().top + window.pageYOffset;
      const offsetPosition = elementPosition - headerOffset;

      window.scrollTo({ top: offsetPosition, behavior: 'smooth' });
    });
  });

})();
/* ============================================================
   PRIVACY POLICY PAGE INTERACTIONS
   ============================================================ */
(function() {
  'use strict';

  const privacyNavToggle = document.querySelector('.privacy-nav-toggle');
  const privacyNav = document.getElementById('privacyNavigation');
  const privacyNavLinks = document.querySelectorAll('.privacy-nav-link');
  const privacySections = Array.from(document.querySelectorAll('.privacy-section'));
  const mobilePrivacyQuery = window.matchMedia('(max-width: 820px)');

  function closeAllPrivacySections() {
    privacySections.forEach(section => {
      section.classList.remove('privacy-section--open');
      const button = section.querySelector('.privacy-accordion-button');
      if (button) button.setAttribute('aria-expanded', 'false');
      const panel = section.querySelector('.privacy-section-content');
      if (panel) panel.style.maxHeight = '0px';
    });
  }

  function openPrivacySection(section) {
    if (!section) return;
    section.classList.add('privacy-section--open');
    const button = section.querySelector('.privacy-accordion-button');
    if (button) button.setAttribute('aria-expanded', 'true');
    const panel = section.querySelector('.privacy-section-content');
    if (panel) panel.style.maxHeight = 'none';
  }

  function buildPrivacyAccordion() {
    if (!privacySections.length || privacySections[0].querySelector('.privacy-accordion-button')) return;

    privacySections.forEach(section => {
      const heading = section.querySelector('h2');
      if (!heading) return;

      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'privacy-accordion-button';
      button.setAttribute('aria-expanded', 'false');

      while (heading.firstChild) {
        button.appendChild(heading.firstChild);
      }

      heading.appendChild(button);

      const panel = document.createElement('div');
      panel.className = 'privacy-section-content';

      Array.from(section.children).forEach(child => {
        if (child !== heading) {
          panel.appendChild(child);
        }
      });

      section.appendChild(panel);

      button.addEventListener('click', () => {
        const isOpen = section.classList.contains('privacy-section--open');
        closeAllPrivacySections();
        if (!isOpen) {
          openPrivacySection(section);
        }
      });
    });

    openPrivacySection(privacySections[0]);
  }

  function handlePrivacyAccordionBreakpoint(event) {
    if (event.matches) {
      buildPrivacyAccordion();
    }
  }

  if (mobilePrivacyQuery.matches) {
    buildPrivacyAccordion();
  }

  if (typeof mobilePrivacyQuery.addEventListener === 'function') {
    mobilePrivacyQuery.addEventListener('change', handlePrivacyAccordionBreakpoint);
  } else if (typeof mobilePrivacyQuery.addListener === 'function') {
    mobilePrivacyQuery.addListener(handlePrivacyAccordionBreakpoint);
  }

  if (privacyNavToggle && privacyNav) {
    privacyNavToggle.addEventListener('click', () => {
      const expanded = privacyNavToggle.getAttribute('aria-expanded') === 'true';
      privacyNavToggle.setAttribute('aria-expanded', String(!expanded));
      privacyNav.classList.toggle('privacy-sidebar-nav--open');
    });
  }

  privacyNavLinks.forEach(link => {
    link.addEventListener('click', event => {
      event.preventDefault();
      const targetId = link.getAttribute('href');
      const target = document.querySelector(targetId);
      if (!target) return;

      privacyNavLinks.forEach(item => item.classList.remove('active'));
      link.classList.add('active');
      privacyNav.classList.remove('privacy-sidebar-nav--open');
      privacyNavToggle && privacyNavToggle.setAttribute('aria-expanded', 'false');

      if (mobilePrivacyQuery.matches) {
        const section = target.closest('.privacy-section');
        if (section) {
          closeAllPrivacySections();
          openPrivacySection(section);
        }
      }

      const offset = 100;
      const elementPosition = target.getBoundingClientRect().top + window.pageYOffset;
      const scrollTo = elementPosition - offset;

      window.scrollTo({ top: scrollTo, behavior: 'smooth' });
    });
  });

})();
