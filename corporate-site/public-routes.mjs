// Only marketing routes belong here; CRM, authentication and customer links stay in the SPA.
export const publicRoutes = new Map([
  ["/", "index.html"],
  ...["product", "whats-new", "contact", "about", "blog", "pricing", "book-demo", "privacy-policy", "cookie-policy", "accessibility", "terms-of-service", "about-us", "contact-us", "features", "solutions", "demo"].flatMap((route) => [
    [`/${route}`, `${route}/index.html`],
    [`/${route}/`, `${route}/index.html`],
  ]),
  ...["about-us", "contact-us", "product", "pricing", "book-demo", "sign-in"].map((route) => [`/${route}.html`, `${route}.html`]),
  ["/robots.txt", "robots.txt"],
  ["/sitemap.xml", "sitemap.xml"],
  ["/zodo-site/favicon.png", "favicon.png"],
  ["/zodo-site/favicon.ico", "favicon.ico"],
]);

export function publicFileForPath(pathname) {
  if (publicRoutes.has(pathname)) return publicRoutes.get(pathname);
  if (!pathname.startsWith("/zodo-site/assets/")) return null;
  try {
    const relative = decodeURIComponent(pathname.slice("/zodo-site/".length));
    if (relative.split("/").some((segment) => segment === "..") || relative.includes("\\") || relative.includes("\0")) return null;
    return relative;
  } catch {
    return null;
  }
}
