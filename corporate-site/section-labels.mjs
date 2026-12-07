const labels = new Map([
  ["section-hero", "Sales CRM"], ["pp-hero", "Product"], ["pp-trusted", "One workspace"],
  ["pp-features", "Features"], ["pp-built", "Built for your team"], ["pp-integrations", "Integrations"], ["pp-cta", "Get started"],
  ["about-partners", "One connected platform"],
  ["sol-core-features-section", "Features"], ["sol-industry-section", "Solutions"], ["sol-pain-section", "Connected workflows"],
  ["sol-ai-section", "Automation and AI"], ["sol-why-section", "Why ZODO"], ["sol-cta-section", "Get started"],
  ["cp-methods", "Get in touch"], ["cp-bottom", "Location and support"],
  ["wn-main", "Product updates"], ["wn-cta-section", "Stay updated"], ["wn-subscription-section", "Subscribe"],
  ["pricing-toggle-sec", "Billing options"], ["pricing-cards-sec", "Plans"], ["pricing-benefits-sec", "Included in every plan"],
  ["pricing-compare-sec", "Compare plans"], ["pricing-faq-sec", "FAQs"], ["pricing-cta-sec", "Get started"],
  ["blog-main-layout", "Latest articles"], ["bd-demos", "Product tours"], ["bd-what", "Your demo"],
]);
const existingLabels = new Set(["pill-btn", "pp-hero-label", "about-badge", "sol-eyebrow", "wn-hero-label", "pricing-badge", "blog-badge", "privacy-hero-badge", "terms-hero-badge", "cp-label", "bd-label"]);

export function addSectionLabels(markup) {
  markup = markup.replace(/class="([^"]+)"/g, (attribute, classes) =>
    classes.split(/\s+/).some((name) => existingLabels.has(name)) && !classes.includes("zodo-section-label") ? `class="${classes} zodo-section-label"` : attribute);
  return markup.replace(/(<section\b[^>]*class="([^"]+)"[^>]*>)([\s\S]*?)(<\/section>)/g, (section, opening, classes, content, closing) => {
    const label = [...labels].find(([className]) => classes.split(/\s+/).includes(className))?.[1];
    if (!label || content.includes('zodo-section-label')) return section;
    const badge = `<span class="pill-btn zodo-section-label">${label}</span>`;
    // Labels sit with the section heading; card grids and comparison tables retain their structure.
    if (/<h[12]\b/.test(content)) content = content.replace(/<h[12]\b/, `${badge}\n$&`);
    else content = `<div class="zodo-section-label-row">${badge}</div>\n${content}`;
    return opening + content + closing;
  });
}
