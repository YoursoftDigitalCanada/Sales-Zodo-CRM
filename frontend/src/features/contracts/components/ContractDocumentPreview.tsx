import type { ContractDesign, ContractDesignSection } from "../services/contracts-service";
import { resolvePreviewText, type PreviewFields } from "./contract-design";
import { ContractRichTextPreview } from "./ContractRichTextPreview";

const fontFamilies: Record<ContractDesign["theme"]["fontFamily"], string> = {
  helvetica: "Arial, Helvetica, sans-serif",
  times: '"Times New Roman", Times, serif',
  courier: '"Courier New", Courier, monospace',
};

function PreviewSection({ section, fields, accentColor }: { section: ContractDesignSection; fields: PreviewFields; accentColor: string }) {
  const title = resolvePreviewText(section.title || "", fields);
  const body = resolvePreviewText(section.body || "", fields);
  if (section.type === "HEADING") return <h3 className="mb-5 break-words text-xl font-semibold leading-snug" style={{ color: accentColor }}>{title || "Untitled heading"}</h3>;
  if (section.type === "BULLETS") return <section className="mb-5 break-words">
    {title && <h4 className="mb-2 text-sm font-semibold" style={{ color: accentColor }}>{title}</h4>}
    <ul className="list-disc space-y-1 pl-5 text-sm leading-6">{section.items?.filter((item) => item.trim()).map((item, index) => <li key={index} className="whitespace-pre-wrap">{resolvePreviewText(item, fields)}</li>)}</ul>
  </section>;
  return <section className="mb-5 break-words">
    {title && <h4 className="mb-2 text-sm font-semibold" style={{ color: accentColor }}>{title}</h4>}
    {section.richText ? <ContractRichTextPreview document={section.richText} fields={fields} />
      : body && <p className="whitespace-pre-wrap text-sm leading-6">{body}</p>}
  </section>;
}

export function ContractDocumentPreview({ design, fields, companyName, logoUrl, counterpartyLabel, showValue = true }: {
  design: ContractDesign; fields: PreviewFields; companyName: string; logoUrl?: string | null; counterpartyLabel: string; showValue?: boolean;
}) {
  const pages: ContractDesignSection[][] = [[]];
  for (const section of design.sections) {
    if (section.type === "PAGE_BREAK") pages.push([]);
    else pages[pages.length - 1].push(section);
  }
  const unresolved = design.sections.some((section) => [section.title, section.body, ...(section.items || [])]
    .some((value) => value && /{{[^}]+}}/.test(resolvePreviewText(value, fields))));

  return <div aria-label="Live document preview" className="space-y-3 bg-sunken p-3 sm:p-5">
    {pages.map((sections, pageIndex) => <div key={pageIndex} className="mx-auto w-full max-w-[640px] bg-card px-6 py-8 text-foreground shadow-sm sm:px-10 sm:py-10"
      style={{ fontFamily: fontFamilies[design.theme.fontFamily], aspectRatio: design.theme.pageSize === "A4" ? "210 / 297" : "8.5 / 11" }}>
      <div className="-mx-6 -mt-8 mb-7 h-1 sm:-mx-10 sm:-mt-10" style={{ backgroundColor: design.theme.accentColor }} />
      {design.theme.showLogo && logoUrl && <img src={logoUrl} alt={companyName || "Company logo"} className="mb-3 max-h-10 max-w-36 object-contain object-left" />}
      <p className="mb-4 break-words text-xs text-muted-foreground">{companyName || "Company"}</p>
      <div className="mb-5 flex items-baseline justify-between gap-3"><h2 className="text-xl font-semibold">Contract</h2><span className="shrink-0 text-xs text-muted-foreground">{fields["{{contract.number}}"] || "Draft"}</span></div>
      <p className="mb-5 break-words text-base font-semibold">{fields["{{contract.title}}"] || "Untitled contract"}</p>
      <dl className="mb-7 grid grid-cols-2 gap-x-3 gap-y-2 border-b border-border pb-5 text-xs">
        <div><dt className="text-muted-foreground">{counterpartyLabel}</dt><dd className="break-words font-medium">{fields["{{counterparty.name}}"] || "Not selected"}</dd></div>
        {showValue && <div><dt className="text-muted-foreground">Value</dt><dd className="break-words font-medium">{fields["{{contract.value}}"] || "Not entered"}</dd></div>}
        <div><dt className="text-muted-foreground">Start date</dt><dd>{fields["{{contract.startDate}}"] || "Not entered"}</dd></div>
        <div><dt className="text-muted-foreground">End date</dt><dd>{fields["{{contract.endDate}}"] || "Not entered"}</dd></div>
      </dl>
      {sections.map((section) => <PreviewSection key={section.id} section={section} fields={fields} accentColor={design.theme.accentColor} />)}
      {sections.length === 0 && <p className="text-sm text-muted-foreground">Blank page</p>}
    </div>)}
    {unresolved && <p className="px-1 text-xs text-body-text">Unfilled fields appear as tokens until their values are available.</p>}
  </div>;
}
