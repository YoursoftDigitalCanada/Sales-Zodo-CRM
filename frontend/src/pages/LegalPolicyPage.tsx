import { useEffect } from "react";
import pages from "@/data/legal-pages.json";

type Policy = keyof typeof pages;
export default function LegalPolicyPage({ policy }: { policy: Policy }) {
  const page = pages[policy];
  useEffect(() => { document.title = `${page.title} | ${page.name}`; }, [page]);
  return <div style={{ background: "#fff", minHeight: "100vh" }}>
    <header className="zodo-legal-header"><a href="/">{page.name}</a></header>
    <main id="zodo-main" tabIndex={-1} className="zodo-legal">
      <p className="zodo-legal-eyebrow">{page.name} · Yoursoft Digital Inc.</p>
      <h1>{page.title}</h1>
      <div dangerouslySetInnerHTML={{ __html: page.html }} />
    </main>
    <nav className="zodo-legal-links" aria-label="Legal and accessibility">
      <a href="/privacy-policy">Privacy Policy</a><a href="/cookie-policy">Cookie Policy</a>
      <a href="/accessibility">Accessibility</a><button type="button" data-zodo-cookie-settings>Cookie settings</button>
    </nav>
  </div>;
}
