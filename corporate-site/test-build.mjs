import assert from "node:assert/strict";
import { access, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { publicRoutes } from "./public-routes.mjs";

const siteDir = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(siteDir, "dist");
const expectedRoutes = [
  "index.html",
  "product/index.html",
  "solutions/index.html",
  "whats-new/index.html",
  "contact/index.html",
  "about/index.html",
  "blog/index.html",
  "pricing/index.html",
  "book-demo/index.html",
  "privacy-policy/index.html",
  "terms-of-service/index.html",
  "about-us/index.html",
  "contact-us/index.html",
  "product.html",
  "pricing.html",
  "book-demo.html",
  "404.html",
  "favicon.ico",
  "favicon.png",
  "robots.txt",
  "sitemap.xml",
];
const primaryPageRoutes = [
  "index.html",
  "product/index.html",
  "solutions/index.html",
  "whats-new/index.html",
  "contact/index.html",
  "about/index.html",
  "blog/index.html",
  "pricing/index.html",
  "book-demo/index.html",
  "privacy-policy/index.html",
  "terms-of-service/index.html",
];

for (const route of expectedRoutes) await access(path.join(dist, route));
await assert.rejects(access(path.join(dist, "blog/roofing-crm/index.html")));
assert.equal(publicRoutes.has("/blog/roofing-crm"), false);
assert.equal(publicRoutes.has("/blog/roofing-crm/"), false);
const solutions = await readFile(path.join(dist, "solutions/index.html"), "utf8");
assert.match(solutions, /<h1>ZODO Sales CRM Solutions<\/h1>/);
assert.doesNotMatch(solutions, /http-equiv="refresh"/);
assert.match(solutions, /href="https:\/\/sales\.zodo\.ca\/solutions\/"/);
assert.match(solutions, /href="\/book-demo\?crm=sales"/);
assert.match(solutions, /Lead capture and assignment/);
assert.match(solutions, /zodosalesdashboard\.svg/);
const landing = await readFile(path.join(dist, "index.html"), "utf8");
assert.match(landing, /href="\/solutions"[^>]*>\s*→\s*Solutions/);

for (const route of ["whats-new", "about", "blog", "privacy-policy", "terms-of-service"]) {
  const html = await readFile(path.join(dist, route, "index.html"), "utf8");
  assert.match(html, new RegExp(`<link rel="canonical" href="https://www\\.zodo\\.ca/${route}/">`));
  assert.match(html, new RegExp(`<meta property="og:url" content="https://sales\\.zodo\\.ca/${route}/">`));
}
for (const route of ["product", "solutions", "contact", "pricing", "book-demo"]) {
  const html = await readFile(path.join(dist, route, "index.html"), "utf8");
  assert.match(html, new RegExp(`<link rel="canonical" href="https://sales\\.zodo\\.ca/${route}/">`));
}
const sitemap = await readFile(path.join(dist, "sitemap.xml"), "utf8");
// 6 static pages plus the 5 React product feature pages.
assert.equal((sitemap.match(/<loc>/g) || []).length, 11);
const featureSource = await readFile(path.join(siteDir, "../frontend/src/data/salesProductFeatureContent.ts"), "utf8");
const featureSlugs = [...featureSource.matchAll(/^    slug: "([^"]+)"/gm)].map((match) => match[1]);
const sitemapFeatureSlugs = [...sitemap.matchAll(/<loc>https:\/\/sales\.zodo\.ca\/product\/([^<]+)<\/loc>/g)].map((match) => match[1]).filter(Boolean);
assert.deepEqual(sitemapFeatureSlugs, featureSlugs, "Sitemap product pages must match the React product pages");
assert.doesNotMatch(sitemap, /sales\.zodo\.ca\/(?:about|blog|whats-new|privacy-policy|terms-of-service)\//);

const favicon = await readFile(path.join(dist, "favicon.ico"));
assert.equal(favicon.readUInt16LE(0), 0);
assert.equal(favicon.readUInt16LE(2), 1);
assert.equal(favicon.readUInt16LE(4), 1);

const htmlFiles = [];
const walk = async (directory) => {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const item = path.join(directory, entry.name);
    if (entry.isDirectory()) await walk(item);
    else if (entry.name.endsWith(".html")) htmlFiles.push(item);
  }
};
await walk(dist);

for (const file of htmlFiles) {
  const html = await readFile(file, "utf8");
  assert.doesNotMatch(html, /(?:href|src)=["'][^"']*pages\/[^"']+\.html/i, `${file} contains a reference-page URL`);
  assert.doesNotMatch(html, /javascript:/i, `${file} contains a javascript URL`);
  assert.doesNotMatch(html, /<div\s+class=["']hamburger["']/i, `${file} contains an inaccessible menu toggle`);
  assert.match(html, /<meta\s+name=["']viewport["']/i, `${file} is missing viewport metadata`);

  for (const match of html.matchAll(/\b(?:href|src|poster)=["'](\/zodo-site\/assets\/[^"'?#]+)[^"']*["']/gi)) {
    const assetPath = decodeURIComponent(match[1].replace(/^\/zodo-site\/assets\//, ""));
    await access(path.join(dist, "assets", assetPath));
  }
}

for (const route of primaryPageRoutes) {
  const html = await readFile(path.join(dist, route), "utf8");
  const navbar = html.match(/<nav\b[^>]*class=["'][^"']*\bnavbar\b[^"']*["'][^>]*>[\s\S]*?<\/nav>/i)?.[0];
  assert.ok(navbar, `${route} is missing the primary navbar`);
  assert.match(navbar, /href=["']\/product["'][^>]*>Product<\/a>/i, `${route} is missing Product`);
  assert.match(navbar, /href=["']\/whats-new["'][^>]*>What's New<\/a>/i, `${route} is missing What's New`);
  assert.match(navbar, /href=["']\/contact["'][^>]*>Contact Us<\/a>/i, `${route} is missing Contact Us`);
  assert.match(navbar, />\s*Industries\s*<svg/i, `${route} is missing Industries`);
  assert.match(navbar, /class=["'][^"']*\bbtn-getdemo\b[^"']*["']/i, `${route} is missing Get demo`);
  assert.match(navbar, /<a\s+class=["']nav-login["']\s+href=["']\/login["']>Login<\/a>\s*<button\s+class=["']btn-getdemo["']/i, `${route} is missing Login beside Get demo`);
  assert.doesNotMatch(navbar, /\bnav-signin\b|>\s*(?:About Us|Blog(?: details?)?|Sign in|Pricing)\s*</i, `${route} contains an excluded navbar item`);
}

const mobileRuntime = await readFile(path.join(dist, "assets/site-runtime.js"), "utf8");
assert.match(mobileRuntime, /class="zodo-mobile-menu__login" href="\/login">Login<\/a>\s*<a class="zodo-mobile-menu__demo" href="\/book-demo">Get demo<\/a>/, "Mobile menu is missing Login beside Get demo");

const primaryPagesHtml = (
  await Promise.all(primaryPageRoutes.map((route) => readFile(path.join(dist, route), "utf8")))
).join("\n");
const visiblePublicCopy = primaryPagesHtml
  .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
  .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
  .replace(/<[^>]+>/g, " ")
  .replace(/\s+/g, " ");
assert.doesNotMatch(
  visiblePublicCopy,
  /\broof(?:ing|ers?)?\b|\binspection(?:s)?\b|\binsurance claim(?:s)?\b|\bjob[- ]site(?:s)?\b/i,
  "Sales CRM public pages contain industry-specific marketing copy",
);
const unsupportedProof = [
  /Trusted by mid-sized businesses/i,
  /Trusted by businesses across industries/i,
  /Trusted by roofing companies/i,
  /NORTHSTAR(?:\s|<)[\s\S]{0,80}ROOFING/i,
  /PEAK(?:\s|<)[\s\S]{0,80}CONSTRUCTION/i,
  /SUMMIT(?:\s|<)[\s\S]{0,80}CONTRACTING/i,
  /BRIGHTLINE(?:\s|<)[\s\S]{0,80}SOLUTIONS/i,
  /CLEARVIEW(?:\s|<)[\s\S]{0,80}EXTERIORS/i,
  /NORTHERN PEAK/i,
  /Happy Clients/i,
  /Projects Delivered/i,
  /Countries Served/i,
  /Client Rating/i,
  /Save 8\+ hours per job/i,
  /99\.9% uptime guarantee/i,
  /Real Results from Roofing Companies/i,
];

for (const claim of unsupportedProof) {
  assert.doesNotMatch(primaryPagesHtml, claim, `Generated pages contain unsupported proof: ${claim}`);
}

assert.match(primaryPagesHtml, /One connected workspace from first lead to final payment/i);
assert.match(primaryPagesHtml, /One connected platform for the work that keeps business moving/i);
assert.match(primaryPagesHtml, /A workflow-first product tour/i);
assert.match(primaryPagesHtml, /Reduce repetitive admin/i);

const homepage = await readFile(path.join(dist, "index.html"), "utf8");
assert.match(homepage, /Think, Plan, and Track/i);
assert.match(homepage, /alt="100\+ integrations planned"/i);
assert.match(homepage, /class="hero-integration-roadmap-badge">Planned</i);
assert.match(homepage, /\/zodo-site\/assets\/site-runtime\.js/);
assert.match(homepage, /\/zodo-site\/assets\/site-runtime\.js\?v=[a-f0-9]{12}/);
assert.match(homepage, /rel="canonical" href="https:\/\/sales\.zodo\.ca\/"/);
assert.doesNotMatch(homepage, /\/zodo-site\/zodo-site\//);
assert.doesNotMatch(homepage, /The Smart AI Platform for Roofing Contractors/i);

const salesWorkflow = homepage.match(/<section\b[^>]*\bsection-how-it-works\b[^>]*>[\s\S]*?<\/section>/)?.[0];
assert.ok(salesWorkflow, "Sales homepage is missing its workflow section");
const salesStages = [
  "Lead", "Contacted", "Qualified", "Contact + Organization Created", "Deal Created",
  "Proposal Sent", "Proposal Accepted", "Contract Sent", "Contract Signed", "Invoice Sent",
  "Payment Received", "Bookkeeping Synced", "Documents Stored", "Customer Success Follow-up", "Closed / Customer",
];
const stageTitles = [...salesWorkflow.matchAll(/class="hiw-stage-copy">\s*<h3>([^<]+)<\/h3>/g)].map((match) => match[1]);
assert.deepEqual(stageTitles, salesStages, "Sales workflow must retain all 15 stages in order");
const stageNumbers = [...salesWorkflow.matchAll(/class="stage-badge">(\d+)<\/div>/g)].map((match) => Number(match[1]));
assert.deepEqual(stageNumbers, Array.from({ length: 15 }, (_, index) => index + 1));
assert.equal((salesWorkflow.match(/class="hiw-step-box"/g) || []).length, 15);
assert.equal((salesWorkflow.match(/class="hiw-automation-panel"/g) || []).length, 1);
assert.match(salesWorkflow, /Every handoff, already in motion/);
assert.match(salesWorkflow, /Workflow preview/);
assert.match(salesWorkflow, /SAMPLE ACTIVITY/);
assert.match(salesWorkflow, /NEXT BEST ACTION/);
assert.match(salesWorkflow, /HANDOFF COVERAGE/);
assert.match(salesWorkflow, /<b>15<\/b> connected stages/);
assert.doesNotMatch(salesWorkflow, /LIVE ACTIVITY|Updating now|Save 8\+ hours/);
for (const image of salesWorkflow.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/g)) {
  assert.ok(image[1].startsWith("/zodo-site/assets/"), `Workflow image was not resolved: ${image[1]}`);
}
assert.match(homepage, /\/zodo-site\/assets\/sales-automation\.css\?v=[a-f0-9]{12}/);
assert.ok(homepage.indexOf("/sales-automation.css?") > homepage.indexOf("/responsive-overrides.css?"), "Workflow styles must follow shared responsive styles");

const salesAutomationCss = await readFile(path.join(dist, "assets/sales-automation.css"), "utf8");
assert.equal(salesAutomationCss, await readFile(path.join(siteDir, "sales-automation.css"), "utf8"));
assert.match(salesAutomationCss, /@media \(max-width: 1024px\)/);
assert.match(salesAutomationCss, /@media \(max-width: 768px\)/);
assert.match(salesAutomationCss, /@media \(max-width: 480px\)/);
assert.match(salesAutomationCss, /\.hiw-automation-actions\s*\{\s*flex-direction: column;/);
assert.match(salesAutomationCss, /\.hiw-automation-dashboard,\s*\.hiw-automation-command-center\s*\{\s*grid-template-columns: minmax\(0, 1fr\);/);
assert.match(salesAutomationCss, /overflow-wrap: anywhere/);
for (const route of primaryPageRoutes.filter((route) => route !== "index.html")) {
  assert.doesNotMatch(await readFile(path.join(dist, route), "utf8"), /sales-automation\.css/, `${route} must not load homepage-only workflow styles`);
}

const product = await readFile(path.join(dist, "product/index.html"), "utf8");
const pricing = await readFile(path.join(dist, "pricing/index.html"), "utf8");
assert.doesNotMatch(product, /quickbooks|\bslack\b|accept payments|\bsso\b|single sign-on/i, "/product claims a feature ZODO does not have");
assert.doesNotMatch(pricing, /quickbooks|\bsso\b|single sign-on/i, "/pricing claims a feature ZODO does not have");
assert.equal((product.match(/<h1\b/gi) || []).length, 1);
for (const [, candidates] of product.matchAll(/\bsrcset="([^"]+)"/g)) {
  for (const candidate of candidates.split(",")) {
    await access(path.join(dist, candidate.trim().split(" ")[0].replace("/zodo-site/", "")));
  }
}
assert.match(product, /<script defer src="\/zodo-site\/assets\/product-page\.js\?v=/);
await access(path.join(dist, "assets/product-page.js"));
// The colour picker swaps file names, so every colour it offers needs its screens.
const themeAccents = [...product.matchAll(/name="pp-theme-accent" value="([a-z]+)"/g)].map((match) => match[1]);
assert.equal(themeAccents.length, 12);
for (const accent of themeAccents) {
  for (const mode of ["light", "dark"]) {
    for (const width of [1280, 720]) await access(path.join(dist, `assets/product-page-images/screens/theme-${accent}-${mode}-${width}.webp`));
  }
}
const jsonLdBlocks = [...product.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
assert.equal(jsonLdBlocks.length, 1);
const jsonLd = JSON.parse(jsonLdBlocks[0][1]);
assert.deepEqual(jsonLd["@graph"].map((node) => node["@type"]), ["SoftwareApplication", "BreadcrumbList", "FAQPage"]);
assert.equal(jsonLd["@graph"][2].mainEntity.length, (product.match(/<details\b/g) || []).length);
assert.doesNotMatch(jsonLdBlocks[0][1], /"(?:offers|price|aggregateRating|review)"/);

const contact = await readFile(path.join(dist, "contact/index.html"), "utf8");
assert.match(contact, /class="cp-form"/);
assert.match(contact, /<link rel="icon" type="image\/png" href="\/zodo-site\/favicon\.png">/);
assert.match(contact, /\/zodo-site\/assets\/responsive-overrides\.css\?v=[a-f0-9]{12}/);

const bookDemo = await readFile(path.join(dist, "book-demo/index.html"), "utf8");
assert.match(bookDemo, /Tell us about your team/i);
assert.match(bookDemo, /name="contactConsent" required/i);
assert.match(bookDemo, /name="marketingConsent"/i);
if (process.env.ZODO_WHATSAPP_ENABLED === "true") {
  assert.match(bookDemo, /name="whatsappConsent"/i);
} else {
  assert.doesNotMatch(bookDemo, /name="whatsappConsent"/i);
}
assert.match(bookDemo, /data-value="sales"/i);
assert.match(bookDemo, /data-value="sales"[^>]*aria-checked="true"/i);
assert.match(bookDemo, /data-value="recruiter"/i);
assert.match(bookDemo, /id="demoScheduleStep"/i);
assert.match(bookDemo, /id="demoConfirmedStep"/i);

const runtime = await readFile(path.join(dist, "assets/site-runtime.js"), "utf8");
assert.match(runtime, /src="\/zodo-site\/assets\/zodofavicon512by512\.svg"/);
assert.match(runtime, /API_ORIGIN = "https:\/\/salesapi\.zodo\.ca"/);
assert.doesNotMatch(runtime, /roofing\.zodo\.ca|Roofing CRM|\"roofing\"/i);
assert.match(runtime, /\/api\/v1\/public\/contact/);
assert.match(runtime, /\/api\/v1\/public\/demo-requests/);
assert.match(runtime, /CRM_ORIGIN = "https:\/\/sales\.zodo\.ca"/);
assert.match(runtime, /CRM_ORIGIN}\/forgot-password/);
assert.match(runtime, /data-mobile-industry-search-input/);
assert.match(runtime, /data-mobile-industry-card/);
assert.match(runtime, /window\.matchMedia\("\(min-width: 769px\)"\)/);

const heroPage = await readFile(path.join(dist, 'index.html'), 'utf8');
assert.match(heroPage, /class="hero-brand-pair"/);
assert.match(heroPage, /\/zodo-site\/assets\/proudly-canadian-90px\.svg" alt="Proudly a Canadian company"/);
assert.ok((await readFile(path.join(dist, 'assets/proudly-canadian-90px.svg'))).length > 0);

console.log(`Verified ${htmlFiles.length} generated HTML files and ${expectedRoutes.length} required outputs.`);
