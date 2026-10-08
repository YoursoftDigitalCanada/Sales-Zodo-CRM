import { useEffect } from "react";
import { Accessibility, Cookie, FileLock2 } from "lucide-react";
import { TrustPageTemplate } from "@/components/public-v2/TrustPageTemplate";
import pages from "@/data/legal-pages.json";

type Policy = keyof typeof pages;

const navigation = [
  { label: "Privacy Policy", to: "/privacy-policy", slug: "privacy-policy" },
  { label: "Cookie Policy", to: "/cookie-policy", slug: "cookie-policy" },
  { label: "Accessibility", to: "/accessibility", slug: "accessibility" },
  { label: "Terms of Service", to: "/terms-of-service", slug: "terms-of-service" },
  { label: "Security", to: "/security", slug: "security" },
];

const introductions = {
  "privacy-policy": {
    icon: FileLock2,
    description: "How ZODO Sales CRM collects, uses, stores, and protects information, and how you can exercise your privacy choices.",
    summary: "Learn what information supports your account and workspace, how it is shared, and how to request access, correction or deletion.",
    highlights: [
      "Yoursoft Digital Inc. operates ZODO Sales CRM.",
      "We do not sell personal information.",
      "Contact privacy@yoursoftdigital.ca for privacy requests.",
    ],
  },
  "cookie-policy": {
    icon: Cookie,
    description: "The cookies, browser storage and optional services used by ZODO Sales CRM, with choices you can change at any time.",
    summary: "See the storage inventory, its providers and purposes, and how to accept, reject or withdraw optional consent.",
    highlights: [
      "Essential storage supports the features you request.",
      "Optional analytics and advertising require your permission.",
      "Reopen Privacy & cookies to update your choices.",
    ],
  },
  accessibility: {
    icon: Accessibility,
    description: "Our commitment to accessible services and how to report a barrier or request information in another format.",
    summary: "We continue to improve keyboard navigation, readable content and compatibility with assistive technology.",
    highlights: [
      "We aim to improve access in line with WCAG 2.2 Level AA.",
      "Accessibility is an ongoing goal, not a certification.",
      "Contact privacy@yoursoftdigital.ca for accessibility support.",
    ],
  },
};

export default function LegalPolicyPage({ policy }: { policy: Policy }) {
  const page = pages[policy];
  useEffect(() => { document.title = `${page.title} | ${page.name}`; }, [page]);

  return (
    <TrustPageTemplate
      navigation={navigation}
      content={{
        ...introductions[policy],
        slug: policy,
        title: page.title,
        eyebrow: `${page.name} · Yoursoft Digital Inc.`,
        color: "cyan",
        updatedLabel: page.html.match(/<p class="zodo-legal-date">([^<]+)<\/p>/)?.[1] ?? "Yoursoft Digital Inc.",
        sections: [],
      }}
      richContent={
        <div
          className="zodo-legal-trust-content grid min-w-0 gap-5 break-words [&>section]:min-w-0 [&>section]:rounded-[1.9rem] [&>section]:border [&>section]:border-border/60 [&>section]:bg-white [&>section]:p-7 [&>section]:shadow-[0_18px_46px_rgba(15,23,42,0.06)] md:[&>section]:p-8 [&_h2]:text-2xl [&_h2]:font-semibold [&_h2]:tracking-tight [&_h2]:text-foreground [&_p]:text-base [&_p]:leading-8 [&_p]:text-muted-foreground [&_section>p]:mt-4 [&_a]:text-cyan-800 [&_a]:underline [&_button]:text-cyan-800 [&_button]:underline [&_button]:underline-offset-4 [&_table]:w-full [&_table]:border-collapse [&_th]:bg-muted [&_th]:text-foreground"
          dangerouslySetInnerHTML={{ __html: page.html }}
        />
      }
    />
  );
}
