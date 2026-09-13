// pricing-toggle.js - Fresh script for Monthly/Yearly toggle without conflicts
(function() {
  'use strict';

  // Elements
  const toggleMonthly = document.getElementById('pricingToggleMonthly');
  const toggleYearly = document.getElementById('pricingToggleYearly');
  const pricingAmounts = document.querySelectorAll('.pricing-amount');
  const pricingPeriods = document.querySelectorAll('.pricing-period');
  const originalRows = document.querySelectorAll('.pricing-original-row:not(#original-row-enterprise)');
  const billingTerms = document.querySelectorAll('.pricing-billing-term');
  const outsideText = document.querySelector('.pricing-toggle-outside-text');

  const thPriceStarter = document.getElementById('th-price-starter');
  const thPriceGrowth = document.getElementById('th-price-growth');
  const thPricePro = document.getElementById('th-price-pro');

  function updatePrices(isYearly) {
    // Amounts
    pricingAmounts.forEach(amount => {
      const val = isYearly ? amount.dataset.yearly : amount.dataset.monthly;
      if (val) amount.textContent = val;
    });
    // Period label
    pricingPeriods.forEach(p => p.textContent = isYearly ? '/year' : '/month');
    // Original price rows visibility
    originalRows.forEach(row => row.style.display = isYearly ? 'flex' : 'none');
    // Billing term text
    billingTerms.forEach(t => t.textContent = isYearly ? 'Billed yearly' : 'Billed monthly');
    // Outside toggle note
    if (outsideText) outsideText.textContent = isYearly ? '(Billed yearly)' : '(Billed monthly)';
    // Table header prices (if present)
    if (thPriceStarter) thPriceStarter.innerHTML = isYearly ? '$1,609<span class="pricing-th-period">/year</span>' : '$149<span class="pricing-th-period">/month</span>';
    if (thPriceGrowth) thPriceGrowth.innerHTML = isYearly ? '$2,689<span class="pricing-th-period">/year</span>' : '$249<span class="pricing-th-period">/month</span>';
    if (thPricePro) thPricePro.innerHTML = isYearly ? '$4,309<span class="pricing-th-period">/year</span>' : '$399<span class="pricing-th-period">/month</span>';
  }

  // Initialise based on which button has the active class
  if (toggleYearly && toggleYearly.classList.contains('pricing-toggle-active')) {
    updatePrices(true);
  } else {
    updatePrices(false);
  }

  // Click handlers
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
})();
