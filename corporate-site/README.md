# Sales public website

Exact public website copy of the deployed ZODO corporate site at commit
`96b5e7369356df306d0ebdab8e4f71f2e4d3d59c` in the Roofing repository.
Reference fonts, SVGs and bitmap graphics are retained. The Sales homepage
how-it-works section uses the supplied September 2026 Sales archive's 15-stage
lead-to-customer workflow and automation panel. Homepage-only styles live in
`sales-automation.css`, including responsive layout rules. Dashboard activity
in that graphic is explicitly an illustrative preview, not live account data.
Shared responsive fixes and functional booking/contact runtime are included.

## Route Map

| Source | Public Sales route | Status |
| --- | --- | --- |
| index.html | / | Copied |
| pages/product.html | /product | Copied |
| pages/whats-new.html | /whats-new | Copied |
| pages/contact-us.html | /contact | Copied |
| pages/about-us.html | /about | Copied |
| pages/blog.html | /blog | Copied |
| pages/roofin-blog-details.html | /blog/roofing-crm | Copied |
| pages/pricing.html | /pricing | Copied |
| pages/book-demo.html | /book-demo | Copied |
| pages/privacy-policy.html | /privacy-policy | Copied |
| pages/terms-of-service.html | /terms-of-service | Copied |

`node build.mjs`, `node test-build.mjs`, and `node test-routing.mjs` build and
verify the site. `npm run dev` in frontend serves public documents through the
Vite middleware while all CRM routes retain the existing React application.

Production uses exact nginx route locations and isolated `/zodo-site/assets/`
files. The sales homepage, product, solutions, contact, pricing, and demo pages
use sales.zodo.ca canonicals and appear in its sitemap. Copied About, Blog,
What's New, Privacy, and Terms pages point their canonicals to www.zodo.ca and
are omitted from the Sales sitemap. Login/signup remain Sales
routes. Contact and demo booking retain ZODO's public lead-capture API and
existing scheduling/email/SMS behavior. Do not submit production forms in QA.
Public releases neither rebuild the CRM nor restart APIs or change databases.
The deployment backs up nginx configuration, validates it and rolls back a
failed configuration/reload. CRM API, permissions and authenticated data are
unchanged. `/automation` and `/integrations` are deliberately not overridden
because they are Sales application routes; public links use homepage anchors.
