import type { ContractDesign, ContractDesignSection, ContractSectionType } from "../services/contracts-service";

export const fieldTokens = [
  { label: "Contract title", token: "{{contract.title}}" },
  { label: "Contract number", token: "{{contract.number}}" },
  { label: "Contract value", token: "{{contract.value}}" },
  { label: "Start date", token: "{{contract.startDate}}" },
  { label: "End date", token: "{{contract.endDate}}" },
  { label: "Counterparty name", token: "{{counterparty.name}}" },
  { label: "Company name", token: "{{company.name}}" },
] as const;

export type PreviewFields = Partial<Record<(typeof fieldTokens)[number]["token"], string>>;

export function resolvePreviewText(value: string, fields: PreviewFields): string {
  return value.replace(/\{\{\s*([^{}]+?)\s*\}\}/g,
    (token, key: string) => fields[`{{${key.trim()}}}` as keyof PreviewFields] || token);
}

const baseTheme: ContractDesign["theme"] = {
  accentColor: "hsl(var(--brand-active))", fontFamily: "helvetica", pageSize: "A4", showLogo: true,
};

export function legacyContractDesign(description = "", terms = "", notes = ""): ContractDesign {
  return {
    version: 1,
    theme: { ...baseTheme },
    sections: [
      { id: "contract-heading", type: "HEADING", title: "{{contract.title}}" },
      { id: "contract-scope", type: "PARAGRAPH", title: "Scope and deliverables", body: description },
      { id: "contract-terms", type: "CLAUSE", title: "Terms", body: terms },
      ...(notes ? [{ id: "contract-notes", type: "PARAGRAPH" as const, title: "Additional notes", body: notes }] : []),
    ],
  };
}

export const starterPresets: { id: string; name: string; design: ContractDesign }[] = [
  {
    id: "service-agreement", name: "Service Agreement",
    design: {
      version: 1, theme: { ...baseTheme }, sections: [
        { id: "service-heading", type: "HEADING", title: "Service Agreement" },
        { id: "service-intro", type: "PARAGRAPH", body: "This Service Agreement is between {{company.name}} and {{counterparty.name}} and begins on {{contract.startDate}}." },
        { id: "service-scope", type: "CLAUSE", title: "Services", body: "The parties will agree on the services, deliverables, and any milestones in writing before work begins." },
        { id: "service-fees", type: "CLAUSE", title: "Fees and payment", body: "The contract value is {{contract.value}}. The parties will confirm payment timing and any approved expenses in writing." },
        { id: "service-term", type: "CLAUSE", title: "Term", body: "The agreement runs from {{contract.startDate}} to {{contract.endDate}}, unless ended earlier under agreed written terms." },
        { id: "service-confidentiality", type: "CLAUSE", title: "Confidentiality", body: "Each party will protect the other's non-public information and use it only to perform this agreement." },
      ],
    },
  },
  {
    id: "independent-contractor", name: "Independent Contractor",
    design: {
      version: 1, theme: { ...baseTheme }, sections: [
        { id: "contractor-heading", type: "HEADING", title: "Independent Contractor Agreement" },
        { id: "contractor-intro", type: "PARAGRAPH", body: "{{company.name}} engages {{counterparty.name}} for the work described below from {{contract.startDate}} to {{contract.endDate}}." },
        { id: "contractor-scope", type: "CLAUSE", title: "Work and deliverables", body: "The contractor will perform the agreed work and provide deliverables on the schedule approved by both parties." },
        { id: "contractor-fees", type: "CLAUSE", title: "Compensation", body: "The contract value is {{contract.value}}. Invoices and payment timing will follow the parties' written agreement." },
        { id: "contractor-status", type: "CLAUSE", title: "Independent relationship", body: "The parties intend an independent contractor relationship, subject to applicable law and the actual working arrangement." },
        { id: "contractor-ip", type: "CLAUSE", title: "Work product", body: "Ownership and permitted use of work product will be as agreed in writing by the parties." },
      ],
    },
  },
  {
    id: "nda", name: "NDA",
    design: {
      version: 1, theme: { ...baseTheme }, sections: [
        { id: "nda-heading", type: "HEADING", title: "Non-Disclosure Agreement" },
        { id: "nda-intro", type: "PARAGRAPH", body: "{{company.name}} and {{counterparty.name}} may share confidential information to evaluate or carry out their business relationship." },
        { id: "nda-protection", type: "CLAUSE", title: "Protection and permitted use", body: "Each recipient will use confidential information only for the stated purpose and take reasonable steps to prevent unauthorized disclosure." },
        { id: "nda-exclusions", type: "CLAUSE", title: "Exclusions", body: "Confidential information does not include information that is public through no breach, already lawfully known, independently developed, or lawfully received from another source." },
        { id: "nda-return", type: "CLAUSE", title: "Return or deletion", body: "On written request, the recipient will return or delete confidential materials, subject to legal retention requirements." },
        { id: "nda-term", type: "CLAUSE", title: "Duration", body: "The parties will confirm the disclosure period and any continuing confidentiality obligations in writing." },
      ],
    },
  },
  {
    id: "sow", name: "SOW",
    design: {
      version: 1, theme: { ...baseTheme }, sections: [
        { id: "sow-heading", type: "HEADING", title: "Statement of Work" },
        { id: "sow-intro", type: "PARAGRAPH", body: "This statement of work records the project between {{company.name}} and {{counterparty.name}}." },
        { id: "sow-objectives", type: "CLAUSE", title: "Objectives and scope", body: "Describe the work, assumptions, and work that is out of scope." },
        { id: "sow-deliverables", type: "BULLETS", title: "Deliverables", items: ["Deliverable and acceptance criteria", "Target delivery date"] },
        { id: "sow-schedule", type: "CLAUSE", title: "Schedule", body: "Work is planned from {{contract.startDate}} to {{contract.endDate}}. Changes to milestones require written agreement." },
        { id: "sow-fees", type: "CLAUSE", title: "Fees", body: "The contract value is {{contract.value}}. State the billing milestones and payment terms here." },
        { id: "sow-changes", type: "CLAUSE", title: "Changes", body: "Any change to scope, schedule, or fees must be approved in writing by both parties." },
      ],
    },
  },
];

const sectionTypes: ContractSectionType[] = ["HEADING", "PARAGRAPH", "CLAUSE", "BULLETS", "PAGE_BREAK"];

function isEmptyImportedParagraph(section: ContractDesignSection): boolean {
  return section.type === "PARAGRAPH" && /^import-page-\d+-block-\d+$/.test(section.id)
    && !section.title?.trim() && !section.body?.trim() && !section.items?.some((item) => item.trim());
}

export function normalizeContractDesign(value: unknown, fallback: ContractDesign = legacyContractDesign()): ContractDesign {
  if (!value || typeof value !== "object") return fallback;
  const input = value as Partial<ContractDesign>;
  if (input.version !== 1 || !Array.isArray(input.sections)) return fallback;
  const theme = input.theme;
  const seen = new Set<string>();
  const sections = input.sections.flatMap((section) => {
    if (!section || typeof section !== "object" || !sectionTypes.includes(section.type)) return [];
    if (isEmptyImportedParagraph(section)) return [];
    const id = typeof section.id === "string" && section.id && !seen.has(section.id) ? section.id : crypto.randomUUID();
    seen.add(id);
    return [{
      id, type: section.type,
      ...(typeof section.title === "string" ? { title: section.title } : {}),
      ...(typeof section.body === "string" ? { body: section.body } : {}),
      ...(section.richText && typeof section.richText === "object" && section.richText.type === "doc" ? { richText: section.richText } : {}),
      ...(Array.isArray(section.items) ? { items: section.items.filter((item): item is string => typeof item === "string") } : {}),
    } satisfies ContractDesignSection];
  });
  return {
    version: 1,
    theme: {
      accentColor: typeof theme?.accentColor === "string" && /^#[0-9a-fA-F]{6}$/.test(theme.accentColor) ? theme.accentColor : baseTheme.accentColor,
      fontFamily: theme?.fontFamily === "times" || theme?.fontFamily === "courier" ? theme.fontFamily : "helvetica",
      pageSize: theme?.pageSize === "LETTER" ? "LETTER" : "A4",
      showLogo: typeof theme?.showLogo === "boolean" ? theme.showLogo : true,
    },
    sections,
  };
}

export function cloneContractDesign(design: ContractDesign): ContractDesign {
  return {
    version: 1, theme: { ...design.theme },
    sections: design.sections.map((section) => ({ ...section, ...(section.items ? { items: [...section.items] } : {}),
      ...(section.richText ? { richText: JSON.parse(JSON.stringify(section.richText)) } : {}) })),
  };
}

export function prepareDesignForSave(design: ContractDesign): ContractDesign {
  return {
    version: 1, theme: { ...design.theme },
    sections: design.sections.filter((section) => !isEmptyImportedParagraph(section)).map((section) => ({
      id: section.id, type: section.type,
      ...(section.title?.trim() ? { title: section.title.trim() } : {}),
      ...(section.body?.trim() ? { body: section.body.trim() } : {}),
      ...(section.body?.trim() && section.richText ? { richText: section.richText } : {}),
      ...(section.items?.some((item) => item.trim()) ? { items: section.items.map((item) => item.trim()).filter(Boolean) } : {}),
    })),
  };
}

export function designSaveError(design: ContractDesign): string | null {
  const prepared = prepareDesignForSave(design);
  if (prepared.sections.length > 100) return "Use no more than 100 document sections.";
  const supported = new Set(fieldTokens.map((field) => field.token.slice(2, -2)));
  const invalidToken = (value: string) => {
    let unknown = false;
    const remainder = value.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_token, key: string) => {
      if (!supported.has(key.trim())) unknown = true;
      return "";
    });
    return unknown || /\{\{|\}\}/.test(remainder);
  };
  const textIsInvalid = (value: string, maxLength: number) => value.length > maxLength || /[<>]/.test(value) ||
    [...value].some((character) => {
      const code = character.charCodeAt(0);
      return code <= 8 || code === 11 || code === 12 || code >= 14 && code <= 31 || code === 127;
    });
  for (const [index, section] of prepared.sections.entries()) {
    if (section.title && textIsInvalid(section.title, 200)) return `Section ${index + 1} title must be plain text under 200 characters.`;
    if (section.body && textIsInvalid(section.body, 10_000)) return `Section ${index + 1} text must be plain text under 10,000 characters.`;
    if (section.items && (section.items.length > 40 || section.items.some((item) => textIsInvalid(item, 1_000)))) return `Section ${index + 1} bullets must be plain text, at most 40 items of 1,000 characters each.`;
    if ([section.title, section.body, ...(section.items || [])].some((value) => value && invalidToken(value))) return `Section ${index + 1} contains an unsupported field token.`;
  }
  if (new TextEncoder().encode(JSON.stringify(prepared)).length > 10 * 1024 * 1024) return "The document exceeds the 10 MB limit.";
  return null;
}

export function contractSaveFailureMessage(error: unknown): string {
  const data = (error as { response?: { data?: { message?: string; details?: { errors?: Record<string, string[]> } } } })?.response?.data;
  const issue = Object.entries(data?.details?.errors || {}).find(([, messages]) => messages?.length);
  if (issue) {
    const section = issue[0].match(/^design\.sections\.(\d+)/);
    const label = section ? `Document section ${Number(section[1]) + 1}` : issue[0].replace(/^design\./, "Document ");
    return `${label}: ${issue[1][0]}`;
  }
  return data?.message || "Could not save the contract draft.";
}

export function hasDocumentContent(design: ContractDesign): boolean {
  return !designSendError(design);
}

export function designSendError(design: ContractDesign): string | null {
  const prepared = prepareDesignForSave(design);
  const contentSections = prepared.sections.filter((section) => section.type !== "HEADING" && section.type !== "PAGE_BREAK");
  if (contentSections.length === 0 || prepared.sections.some((section) => section.type === "HEADING" && !section.title) ||
    contentSections.some((section) => section.type === "BULLETS" ? !section.items?.length : !section.body)) {
    return "Complete each document section before sending for signature.";
  }
  if (prepared.sections.some((section, index) => section.type === "PAGE_BREAK" &&
    (index === 0 || index === prepared.sections.length - 1 || prepared.sections[index - 1].type === "PAGE_BREAK" || section.title || section.body || section.items?.length))) {
    return "Page breaks cannot create blank pages or contain text.";
  }
  return null;
}
