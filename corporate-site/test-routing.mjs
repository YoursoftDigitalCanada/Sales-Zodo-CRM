import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import { publicRoutes, publicFileForPath } from "./public-routes.mjs";
import { addPublicInclude, renderPublicLocations } from "../deploy/install-public-site.mjs";

for (const [route, file] of publicRoutes) {
  await access(new URL(`./dist/${file}`, import.meta.url));
  assert.equal(publicFileForPath(route), file);
}
const protectedRoutes = ["/login", "/signin", "/signup", "/reset-password", "/dashboard", "/leads", "/employees", "/automation", "/integrations", "/forms/example", "/quote/example", "/proposal/sign/example", "/settings", "/api/v1/auth/login"];
for (const route of protectedRoutes) assert.equal(publicFileForPath(route), null, `${route} must stay in Sales CRM`);
assert.equal(publicFileForPath("/zodo-site/assets/../private.env"), null);
assert.equal(publicFileForPath("/zodo-site/assets/%2e%2e/private.env"), null);
assert.equal(publicFileForPath("/zodo-site/assets/%xx"), null);
const include = "/etc/nginx/snippets/sales-zodo-public.conf";
const original = 'server { listen 80; server_name sales.zodo.ca; return 301 https://$host$request_uri; }\nserver { listen 443 ssl; server_name sales.zodo.ca; root /var/www/sales-zodo-crm/frontend/dist; location / { try_files $uri $uri/ /index.html; } }\nserver { listen 443 ssl; server_name roofing.zodo.ca; location / { return 200 "roofing {}"; } }';
const result = addPublicInclude(original, include);
assert.equal(result.matched, 1);
assert.equal(result.source.split(`include ${include};`).length, 2);
assert.equal(addPublicInclude(result.source, include).source, result.source);
assert.ok(result.source.includes('location / { try_files $uri $uri/ /index.html; }'));
assert.ok(result.source.endsWith('server { listen 443 ssl; server_name roofing.zodo.ca; location / { return 200 "roofing {}"; } }'));
assert.throws(() => addPublicInclude('server { listen 443 ssl; server_name sales.zodo.ca roofing.zodo.ca; }', include));
const snippet = renderPublicLocations(`/var/www/sales-zodo-public-releases/${"a".repeat(40)}`);
assert.match(snippet, /location = \/ \{\s+root [^;]+;\s+try_files \/index\.html =404;/);
assert.match(snippet, /location = \/product\/ \{\s+root [^;]+;\s+try_files \/product\/index\.html =404;/);
assert.match(snippet, /location = \/product \{[^}]*default_type text\/html;/);
assert.match(snippet, /location = \/rss\.xml \{[^]*?types \{\};\s+default_type application\/rss\+xml;/);
for (const route of protectedRoutes) assert.ok(!snippet.includes(`location = ${route} `));
assert.throws(() => renderPublicLocations("/var/www/zodo-crm"));
console.log(`Verified ${publicRoutes.size} public paths, ${protectedRoutes.length} CRM/auth isolation paths, traversal protection, nginx scoping and idempotency.`);
