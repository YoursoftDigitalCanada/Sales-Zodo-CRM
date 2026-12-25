import { createHash } from "node:crypto";
import { access, cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const siteDir = path.dirname(fileURLToPath(import.meta.url));
const referenceDir = path.join(siteDir, "reference");
const outputDir = path.join(siteDir, "dist");
const assetsDir = path.join(outputDir, "assets");
const runtimeSource = await readFile(path.join(siteDir, "site-runtime.js"));
const responsiveSource = await readFile(path.join(siteDir, "responsive-overrides.css"));
const refinementSource = await readFile(path.join(siteDir, "support-refinements.css"));
const salesAutomationSource = await readFile(path.join(siteDir, "sales-automation.css"));
const productPageSource = await readFile(path.join(siteDir, "product-page.css"));
const productScriptSource = await readFile(path.join(siteDir, "product-page.js"));
const sharedMobilePath = path.join(siteDir, "support-mobile.css");
const sharedMobileSource = await readFile(sharedMobilePath);
const sharedAssetVersion = createHash("sha256")
  .update(runtimeSource)
  .update(responsiveSource)
  .update(sharedMobileSource)
  .update(refinementSource)
  .update(salesAutomationSource)
  .update(productPageSource)
  .update(productScriptSource)
  .digest("hex")
  .slice(0, 12);
const whatsappEnabled = process.env.ZODO_WHATSAPP_ENABLED === "true";

const pages = [
  { source: "index.html", output: "index.html", route: "/" },
  { source: "pages/product.html", output: "product/index.html", route: "/product" },
  { source: "pages/sales-solutions.html", output: "solutions/index.html", route: "/solutions" },
  { source: "pages/whats-new.html", output: "whats-new/index.html", route: "/whats-new" },
  { source: "pages/contact-us.html", output: "contact/index.html", route: "/contact" },
  { source: "pages/about-us.html", output: "about/index.html", route: "/about" },
  { source: "pages/blog.html", output: "blog/index.html", route: "/blog" },
  { source: "pages/pricing.html", output: "pricing/index.html", route: "/pricing" },
  { source: "pages/book-demo.html", output: "book-demo/index.html", route: "/book-demo" },
  { source: "pages/privacy-policy.html", output: "privacy-policy/index.html", route: "/privacy-policy" },
  { source: "pages/terms-of-service.html", output: "terms-of-service/index.html", route: "/terms-of-service" },
];

// These reference pages duplicate the main corporate site's public content.
// Keep sales-specific purchase and solution pages indexed on this host.
const sharedCorporateRoutes = new Set([
  "/whats-new", "/about", "/blog", "/privacy-policy", "/terms-of-service",
]);

// Rendered by the React app, so they are listed here only for the sitemap.
// The slugs mirror frontend/src/data/salesProductFeatureContent.ts (checked in test-build.mjs).
const productFeatureUrls = ["job-management", "customer-crm", "proposals", "invoicing", "mobile-app"]
  .map((slug) => `https://sales.zodo.ca/product/${slug}`);

const defaultLastmod = "2026-09-13";
const productLastmod = "2026-12-25";
const lastmodByRoute = new Map([["/product", productLastmod], ["/pricing", productLastmod]]);

const selfUrlForRoute = (route) => `https://sales.zodo.ca${route === "/" ? "/" : `${route}/`}`;
const canonicalForRoute = (route) => sharedCorporateRoutes.has(route)
  ? `https://www.zodo.ca${route}/`
  : selfUrlForRoute(route);

const routeByHtmlName = new Map([
  ["index.html", "/"],
  ["product.html", "/product"],
  ["sales-solutions.html", "/solutions"],
  ["whats-new.html", "/whats-new"],
  ["contact-us.html", "/contact"],
  ["about-us.html", "/about"],
  ["blog.html", "/blog"],
  ["pricing.html", "/pricing"],
  ["book-demo.html", "/book-demo"],
  ["privacy-policy.html", "/privacy-policy"],
  ["terms-of-service.html", "/terms-of-service"],
  ["sign-in.html", "/login"],
]);

const pageMeta = new Map([
  ["/solutions", ["Sales CRM Solutions | ZODO Sales", "Connect lead capture, sales assignments, follow-ups, pipelines, proposals and reporting with ZODO Sales CRM."]],
  ["/", ["ZODO - Think, plan, and track all in one place", "ZODO brings leads, deals, proposals, invoices, payments, and automation into one sales operating system."]],
  ["/product", ["Sales CRM with an AI Sales Rep | ZODO Sales", "Sales CRM for Canadian businesses. Manage leads, deals, proposals and invoices. On selected plans, an AI sales rep follows up your leads by email."]],
  ["/whats-new", ["What's New - ZODO", "See the latest ZODO product updates, improvements, and releases."]],
  ["/contact", ["Contact Us - ZODO", "Talk with the ZODO team about your business, support needs, or partnership ideas."]],
  ["/about", ["About Us - ZODO", "Learn about ZODO and the team building practical operating software for growing businesses."]],
  ["/blog", ["ZODO Blog", "Read ZODO guides about CRM, automation, sales, operations, and business growth."]],
  ["/pricing", ["Pricing - ZODO", "Compare ZODO plans for teams that want one connected business operating system."]],
  ["/book-demo", ["Book a Demo - ZODO", "Book a personalized ZODO product demonstration with our team."]],
  ["/privacy-policy", ["Privacy Policy - ZODO", "Read how ZODO collects, uses, stores, and protects information."]],
  ["/terms-of-service", ["Terms of Service - ZODO", "Review the terms that apply when using ZODO products and services."]],
]);

const exists = async (filePath) => {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
};

const encodeAssetPath = (assetPath) => assetPath
  .split("/")
  .map((segment) => encodeURIComponent(segment))
  .join("/");

const splitUrl = (value) => {
  const match = value.match(/^([^?#]*)([?#].*)?$/);
  return { pathname: match?.[1] ?? value, suffix: match?.[2] ?? "" };
};

const isExternal = (value) => /^(?:[a-z]+:|\/\/)/i.test(value);

const resolveAssetPath = async (sourceFile, rawPath) => {
  const decodedPath = decodeURIComponent(rawPath).replace(/^\/+/, "");
  const sourceDirectory = path.posix.dirname(sourceFile);
  const candidates = rawPath.startsWith("/")
    ? [decodedPath]
    : [path.posix.normalize(path.posix.join(sourceDirectory, decodedPath)), decodedPath.replace(/^(?:\.\.\/)+/, "")];

  for (const candidate of candidates) {
    if (candidate.startsWith("..")) continue;
    if (await exists(path.join(referenceDir, candidate))) return candidate;
  }

  const basename = path.posix.basename(decodedPath);
  if (await exists(path.join(referenceDir, basename))) return basename;

  return null;
};

const rewriteUrl = async (sourceFile, attribute, value) => {
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith("#") || isExternal(trimmed)) return value;

  const { pathname: urlPath, suffix } = splitUrl(trimmed);
  const htmlName = path.posix.basename(urlPath).toLowerCase();
  if (routeByHtmlName.has(htmlName)) return `${routeByHtmlName.get(htmlName)}${suffix}`;

  if (attribute === "href" && !path.posix.extname(urlPath) && urlPath.startsWith("/")) {
    return trimmed;
  }

  const assetPath = await resolveAssetPath(sourceFile, urlPath);
  return assetPath ? `/assets/${encodeAssetPath(assetPath)}${suffix}` : value;
};

const rewriteAttributes = async (markup, sourceFile) => {
  const pattern = /\b(href|src|poster)=(['"])(.*?)\2/gi;
  let result = "";
  let cursor = 0;

  for (const match of markup.matchAll(pattern)) {
    const index = match.index ?? 0;
    const [fullMatch, attribute, quote, value] = match;
    result += markup.slice(cursor, index);
    const rewritten = await rewriteUrl(sourceFile, attribute.toLowerCase(), value);
    result += `${attribute}=${quote}${rewritten}${quote}`;
    cursor = index + fullMatch.length;
  }

  return result + markup.slice(cursor);
};

const findDivElement = (markup, openingPattern) => {
  const opening = openingPattern.exec(markup);
  if (!opening || opening.index === undefined) return null;

  const divPattern = /<\/?div\b[^>]*>/gi;
  divPattern.lastIndex = opening.index + opening[0].length;
  let depth = 1;
  let match;

  while ((match = divPattern.exec(markup))) {
    depth += /^<\/div/i.test(match[0]) ? -1 : 1;
    if (depth === 0) {
      return { start: opening.index, end: divPattern.lastIndex };
    }
  }

  return null;
};

const replaceDivElement = (markup, openingPattern, replacement) => {
  const range = findDivElement(markup, openingPattern);
  return range ? markup.slice(0, range.start) + replacement + markup.slice(range.end) : markup;
};

const navbarPattern = /<div\b[^>]*class=(['"])[^'"]*\bnavbar-container\b[^'"]*\1[^>]*>/i;
const homepageMarkup = await readFile(path.join(referenceDir, "index.html"), "utf8");
const navbarRange = findDivElement(homepageMarkup, navbarPattern);
if (!navbarRange) throw new Error("Missing shared homepage navigation");
const sharedNavbar = homepageMarkup.slice(navbarRange.start, navbarRange.end);

const normalizePrimaryNavigation = (markup, route) => {
  const navLink = (href, label) => {
    const activeClass = route === href ? ' class="active-nav"' : "";
    return `        <a href="${href}"${activeClass}>${label}</a>`;
  };
  const navigation = [
    '      <div class="nav-links">',
    navLink("/product", "Product"),
    navLink("/whats-new", "What's New"),
    navLink("/contact", "Contact Us"),
    '        <div class="nav-item nav-item--industries">',
    '          <a href="/#solutions" class="nav-link nav-link--dropdown" aria-haspopup="true" aria-expanded="false">',
    "            Industries",
    '            <svg class="nav-chevron" width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">',
    '              <path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />',
    "            </svg>",
    "          </a>",
    "        </div>",
    "      </div>",
  ].join("\n");

  let updated = replaceDivElement(
    markup,
    /<div\b[^>]*class=(['"])[^'"]*\bnav-links\b[^'"]*\1[^>]*>/i,
    navigation,
  );
  updated = updated.replace(
    /\s*<a\b[^>]*class=(['"])[^'"]*\bnav-signin\b[^'"]*\1[^>]*>[\s\S]*?<\/a>/gi,
    '\n        <a class="nav-login" href="/login">Login</a>',
  );
  return updated;
};

const upsertMeta = (markup, route) => {
  const [title, description] = pageMeta.get(route);
  const canonical = canonicalForRoute(route);
  const pageUrl = selfUrlForRoute(route);
  const image = "https://sales.zodo.ca/assets/zodolaptopniphonegkk.png";
  const escapedDescription = description.replace(/"/g, "&quot;");
  const meta = [
    `<meta name="description" content="${escapedDescription}">`,
    `<link rel="canonical" href="${canonical}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="ZODO">`,
    `<meta property="og:title" content="${title.replace(/"/g, "&quot;")}">`,
    `<meta property="og:description" content="${escapedDescription}">`,
    `<meta property="og:url" content="${pageUrl}">`,
    `<meta property="og:image" content="${image}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${title.replace(/"/g, "&quot;")}">`,
    `<meta name="twitter:description" content="${escapedDescription}">`,
    `<meta name="twitter:image" content="${image}">`,
  ].join("\n  ");

  let updated = markup
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${title}</title>`)
    .replace(/\s*<link\s+rel=["'](?:shortcut\s+)?icon["'][^>]*>/gi, "")
    .replace(/\s*<meta\s+name=["']description["'][^>]*>/gi, "")
    .replace(/\s*<link\s+rel=["']canonical["'][^>]*>/gi, "")
    .replace(/\s*<meta\s+(?:property|name)=["'](?:og:|twitter:)[^>]*>/gi, "");

  return updated.replace(/<\/head>/i, `  ${meta}\n  <link rel="icon" type="image/png" href="/favicon.png">\n  <link rel="stylesheet" href="/assets/responsive-overrides.css?v=${sharedAssetVersion}">\n</head>`);
};

const htmlEntities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ldquo: "\u201c", rdquo: "\u201d", lsquo: "\u2018", rsquo: "\u2019" };
const htmlToText = (html) => html
  .replace(/<[^>]+>/g, "")
  .replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (entity, decimal, hex, name) => {
    if (decimal) return String.fromCodePoint(Number(decimal));
    if (hex) return String.fromCodePoint(parseInt(hex, 16));
    if (!(name in htmlEntities)) throw new Error(`Unsupported HTML entity in FAQ: ${entity}`);
    return htmlEntities[name];
  })
  .replace(/\s+/g, " ")
  .trim();

const productJsonLd = (markup) => {
  const url = selfUrlForRoute("/product");
  const items = [...markup.matchAll(/<details\b[^>]*\bpp-faq-item\b[^>]*>([\s\S]*?)<\/details>/gi)].map(([, item]) => {
    const [, question, answer] = item.match(/<summary\b[^>]*>([\s\S]*?)<\/summary>([\s\S]*)/i) ?? [];
    if (!question || !answer?.trim()) throw new Error("Product FAQ item is missing a question or answer");
    return { "@type": "Question", name: htmlToText(question), acceptedAnswer: { "@type": "Answer", text: htmlToText(answer) } };
  });
  if (!items.length) throw new Error("Product page has no FAQ items");

  const data = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "SoftwareApplication",
        name: "ZODO Sales",
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web",
        url,
        description: pageMeta.get("/product")[1],
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: selfUrlForRoute("/") },
          { "@type": "ListItem", position: 2, name: "Product", item: url },
        ],
      },
      { "@type": "FAQPage", mainEntity: items },
    ],
  };
  // Escaping "<" keeps page copy from ever closing the script tag.
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
};

const transformPage = async ({ source, output, route }) => {
  let markup = await readFile(path.join(referenceDir, source), "utf8");
  if (route === "/solutions") {
    const footer = homepageMarkup.match(/<section class="section-footer">[\s\S]*?<\/section>/)?.[0];
    if (!footer) throw new Error("Missing shared homepage footer");
    markup = markup.replace('<!-- shared-footer -->', await rewriteAttributes(footer, "index.html"));
  }
  markup = replaceDivElement(markup, navbarPattern, sharedNavbar);
  // The shared runtime owns menu behavior on every page, including keyboard access.
  markup = markup.replace(/<script>([\s\S]*?)<\/script>/gi, (full, script) =>
    script.includes("const megaMenu = document.getElementById('industriesMegaMenu')") ? "" : full);
  markup = markup
    .replace(/\s+onclick=(['"])window\.location\.href=[\s\S]*?\1/gi, "")
    .replace(/<div\s+class=(['"])hamburger\1([^>]*)>([\s\S]*?)<\/div>/gi, '<button type="button" class="hamburger"$2 aria-label="Open menu" aria-expanded="false">$3</button>')
    .replace(/<link\s+rel=(['"])script\1\s+href=(['"])(.*?)\2\s*\/?\s*>/gi, '<script defer src="$3"></script>');
  markup = normalizePrimaryNavigation(markup, route);
  markup = markup.replace(/(<a\b[^>]*href=["'])(?:#|\/#solutions)(["'][^>]*>\s*(?:→\s*)?Solutions\s*<\/a>)/gi, "$1/solutions$2");
  if (!whatsappEnabled) {
    markup = markup.replace(/\s*<label\b[^>]*data-whatsapp-opt-in[^>]*>[\s\S]*?<\/label>/gi, "");
  }
  markup = await rewriteAttributes(markup, source);
  markup = upsertMeta(markup, route);
  if (route === "/") {
    markup = markup.replace(/<\/head>/i, `  <link rel="stylesheet" href="/assets/sales-automation.css?v=${sharedAssetVersion}">\n</head>`);
  }
  if (route === "/product") {
    markup = markup.replace(/<\/head>/i, `  <link rel="stylesheet" href="/assets/product-page.css?v=${sharedAssetVersion}">\n  <script defer src="/assets/product-page.js?v=${sharedAssetVersion}"></script>\n</head>`);
    const jsonLd = productJsonLd(markup);
    markup = markup.replace(/<\/head>/i, () => `  ${jsonLd}\n</head>`);
  }

  if (!markup.includes('/assets/js/script.js')) {
    markup = markup.replace(/<\/body>/i, '  <script defer src="/assets/js/script.js"></script>\n</body>');
  }
  markup = markup.replace(/<\/body>/i, `  <script defer src="/assets/site-runtime.js?v=${sharedAssetVersion}"></script>\n</body>`);
  markup = markup.replaceAll("/assets/", "/zodo-site/assets/").replaceAll('href="/favicon.png"', 'href="/zodo-site/favicon.png"');

  const outputPath = path.join(outputDir, output);
  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, markup);
};

const redirectPage = (destination, title = "Opening ZODO") => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="robots" content="noindex"><link rel="icon" href="/assets/zodofavicon512by512gg.svg">
<meta http-equiv="refresh" content="0;url=${destination}"><link rel="canonical" href="${destination}">
<style>body{font-family:Inter,system-ui,sans-serif;display:grid;min-height:100vh;place-items:center;margin:0;color:#111827}a{color:#2563eb}</style></head>
<body><p>Opening <a href="${destination}">ZODO</a>...</p><script>location.replace(${JSON.stringify(destination)});</script></body></html>`;

const writeRedirect = async (output, destination, title) => {
  const outputPath = path.join(outputDir, output);
  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, redirectPage(destination, title).replaceAll("/assets/", "/zodo-site/assets/"));
};

await rm(outputDir, { recursive: true, force: true });
await mkdir(assetsDir, { recursive: true });
await cp(referenceDir, assetsDir, {
  recursive: true,
  filter: (source) => {
    const relative = path.relative(referenceDir, source);
    if (!relative) return true;
    return !relative.endsWith(".html") && !relative.endsWith(".zip") && !relative.endsWith("debug.log");
  },
});
await cp(path.join(siteDir, "site-runtime.js"), path.join(assetsDir, "site-runtime.js"));
await writeFile(path.join(assetsDir, "sales-automation.css"), salesAutomationSource);
await writeFile(path.join(assetsDir, "product-page.css"), productPageSource);
await writeFile(path.join(assetsDir, "product-page.js"), productScriptSource);
await writeFile(path.join(assetsDir, "responsive-overrides.css"), Buffer.concat([responsiveSource, Buffer.from("\n"), sharedMobileSource, Buffer.from("\n"), refinementSource]));

const faviconPng = await readFile(path.join(referenceDir, "favicon.png"));
const faviconHeader = Buffer.alloc(22);
faviconHeader.writeUInt16LE(0, 0);
faviconHeader.writeUInt16LE(1, 2);
faviconHeader.writeUInt16LE(1, 4);
faviconHeader.writeUInt8(0, 6);
faviconHeader.writeUInt8(0, 7);
faviconHeader.writeUInt8(0, 8);
faviconHeader.writeUInt8(0, 9);
faviconHeader.writeUInt16LE(1, 10);
faviconHeader.writeUInt16LE(32, 12);
faviconHeader.writeUInt32LE(faviconPng.length, 14);
faviconHeader.writeUInt32LE(faviconHeader.length, 18);
await cp(path.join(referenceDir, "favicon.png"), path.join(outputDir, "favicon.png"));
await writeFile(path.join(outputDir, "favicon.ico"), Buffer.concat([faviconHeader, faviconPng]));

for (const page of pages) await transformPage(page);

const redirects = [
  ["sign-in.html", "/login", "Sign in to ZODO"],
  ["about-us/index.html", "/about", "About ZODO"],
  ["about-us.html", "/about", "About ZODO"],
  ["contact-us/index.html", "/contact", "Contact ZODO"],
  ["contact-us.html", "/contact", "Contact ZODO"],
  ["product.html", "/product", "ZODO Product"],
  ["pricing.html", "/pricing", "ZODO Pricing"],
  ["book-demo.html", "/book-demo", "Book a ZODO Demo"],
  ["demo/index.html", "/book-demo", "Book a ZODO Sales Demo"],
  ["features/index.html", "/#features", "ZODO Features"],
];
for (const [output, destination, title] of redirects) await writeRedirect(output, destination, title);

await writeFile(path.join(outputDir, "robots.txt"), `User-agent: *\nAllow: /\nDisallow: /login\nDisallow: /signin\nDisallow: /signup\nDisallow: /dashboard\nDisallow: /settings\nSitemap: https://sales.zodo.ca/sitemap.xml\n`);
await writeFile(path.join(outputDir, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.filter(({ route }) => !sharedCorporateRoutes.has(route)).map(({ route }) => ({ url: selfUrlForRoute(route), lastmod: lastmodByRoute.get(route) ?? defaultLastmod }))
    .concat(productFeatureUrls.map((url) => ({ url, lastmod: productLastmod })))
    .map(({ url, lastmod }) => `  <url><loc>${url}</loc><lastmod>${lastmod}</lastmod></url>`).join("\n")}
</urlset>\n`);
await writeFile(path.join(outputDir, "404.html"), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Page not found - ZODO</title><meta name="robots" content="noindex"><link rel="icon" href="/assets/zodofavicon512by512gg.svg"><style>body{font-family:Inter,system-ui,sans-serif;background:#f8fafc;color:#111827;display:grid;min-height:100vh;place-items:center;margin:0;text-align:center}.box{max-width:32rem;padding:2rem}img{width:9rem}h1{font-size:2rem}p{color:#64748b;line-height:1.6}a{display:inline-block;margin-top:1rem;padding:.75rem 1.15rem;border-radius:10px;background:#2563eb;color:white;text-decoration:none;font-weight:700}</style></head><body><main class="box"><img src="/assets/zodofavicon512by512.svg" alt="ZODO"><h1>Page not found</h1><p>The page you requested is not available.</p><a href="/">Return home</a></main></body></html>`);

console.log(`Built ${pages.length} ZODO pages in ${outputDir}`);
