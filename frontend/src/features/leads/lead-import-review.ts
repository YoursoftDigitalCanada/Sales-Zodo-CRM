import { ImportLeadSchema } from "@contracts/lead";
import { isValidPersonName } from "@contracts/contact";
import { LEAD_IMPORT_FIELDS, type LeadImportField } from "@contracts/lead-import";

export type ImportOption = { id: string; name: string };
export type ImportMapping = Record<string, LeadImportField | null>;

/** Problems per import column, so the row editor can show each message next to its field (NEW-034). */
export type FieldErrors = Partial<Record<LeadImportField, string[]>>;

const IMPORT_FIELD_KEYS = new Set<string>(LEAD_IMPORT_FIELDS.map(([field]) => field));
const PAYLOAD_TO_FIELD: Record<string, LeadImportField> = {
  leadSourceId: "leadSource",
  assignedToId: "assignedTo",
  leadOwnerEmployeeId: "leadOwnerEmployee",
  salutation: "fullName",
};

const key = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");

export function mappedImportRow(row: Record<string, string>, mapping: ImportMapping): Partial<Record<LeadImportField, string>> {
  const fields: Partial<Record<LeadImportField, string>> = {};
  for (const [header, target] of Object.entries(mapping)) {
    if (target && row[header]?.trim()) fields[target] = row[header].trim();
  }
  return fields;
}

export function buildLeadImportPayload(
  fields: Partial<Record<LeadImportField, string>>,
  employees: ImportOption[],
  sources: ImportOption[],
  canAssign: boolean,
  defaults: { assignedToId?: string; leadSourceId?: string } = {},
): { lead?: Record<string, unknown>; errors: string[]; fieldErrors: FieldErrors; tagNames: string[] } {
  const errors: string[] = [];
  const fieldErrors: FieldErrors = {};
  const flag = (field: LeadImportField, message: string) => { (fieldErrors[field] ||= []).push(message); };
  const [contactName, contactRole] = (fields.fullName || "").split(/,(.+)/, 2);
  const salutation = /^(Mr|Mrs|Ms|Dr)\.\s+/i.exec(contactName)?.[1];
  const normalizedName = contactName.trim()
    .replace(/^(Mr|Mrs|Ms|Dr)\.\s+/i, "")
    .replace(/\b([A-Za-z])\.(?=\s|$|[A-Za-z]\.)/g, "$1 ")
    .replace(/\s+/g, " ").trim();
  const nameParts = normalizedName.split(/\s+/).filter(Boolean);
  const sourceNameValid = nameParts.length >= 2
    && isValidPersonName(nameParts[0])
    && isValidPersonName(nameParts.slice(1).join(" "));
  const companyOnly = !fields.firstName && !fields.lastName && !sourceNameValid;
  const firstName = companyOnly ? (fields.companyName || "").trim() : fields.firstName || nameParts[0] || "";
  const lastName = companyOnly ? "" : fields.lastName || nameParts.slice(1).join(" ") || "";
  const source = fields.leadSource?.trim();
  const sourceId = source
    ? sources.find((item) => key(item.id) === key(source) || key(item.name) === key(source))?.id
    : defaults.leadSourceId;
  if (source && !sourceId) { errors.push(`Unknown lead source: ${source}`); flag("leadSource", `Unknown lead source: ${source}`); }

  const assignee = fields.assignedTo?.trim();
  const assignedToId = canAssign
    ? (assignee ? employees.find((item) => key(item.id) === key(assignee) || key(item.name) === key(assignee))?.id : defaults.assignedToId)
    : undefined;
  if (assignee && !canAssign) { errors.push("Lead assignment permission is required for this row."); flag("assignedTo", "Lead assignment permission is required for this row."); }
  else if (assignee && !assignedToId) { errors.push(`Unknown assigned rep: ${assignee}`); flag("assignedTo", `Unknown assigned rep: ${assignee}`); }

  const owner = fields.leadOwnerEmployee?.trim();
  const leadOwnerEmployeeId = owner
    ? employees.find((item) => key(item.id) === key(owner) || key(item.name) === key(owner))?.id
    : undefined;
  if (owner && !canAssign) { errors.push("Lead assignment permission is required to set an employee owner."); flag("leadOwnerEmployee", "Lead assignment permission is required to set an employee owner."); }
  else if (owner && !leadOwnerEmployeeId) { errors.push(`Unknown lead owner: ${owner}`); flag("leadOwnerEmployee", `Unknown lead owner: ${owner}`); }

  const number = (value?: string): number | undefined => {
    if (!value?.trim()) return undefined;
    const parsed = Number(value.replace(/[$,\s]/g, ""));
    return Number.isFinite(parsed) ? parsed : Number.NaN;
  };
  const status = fields.status?.trim().toUpperCase().replace(/[\s-]+/g, "_") || "NEW";
  const temperature = fields.temperature?.trim().toUpperCase() || "WARM";
  const leadType = fields.leadType?.trim().toLowerCase();
  const buyingIntent = fields.buyingIntent?.trim().toLowerCase();
  const leadOwnerType = fields.leadOwnerType?.trim().toUpperCase() || (leadOwnerEmployeeId ? "EMPLOYEE" : "COMPANY");
  const phoneParts = (fields.phone || "").split(/\s*;\s*/).filter(Boolean);
  const lead: Record<string, unknown> = {
    firstName, lastName, email: fields.email || "", phone: phoneParts[0] || "", companyName: fields.companyName || "",
    status, temperature, leadOwnerType,
    ...(salutation ? { salutation: `${salutation}.` } : {}),
    ...(sourceId ? { leadSourceId: sourceId } : {}),
    ...(assignedToId ? { assignedToId } : {}),
    ...(leadOwnerEmployeeId ? { leadOwnerEmployeeId } : {}),
    ...(leadType ? { leadType: leadType[0].toUpperCase() + leadType.slice(1) } : {}),
    ...(buyingIntent ? { buyingIntent: buyingIntent[0].toUpperCase() + buyingIntent.slice(1) } : {}),
  };
  const strings = ["jobTitle", "website", "industry", "companySize", "budgetRange", "purchaseTimeline", "productInterest", "useCase", "currentSolution", "teamRegion", "country", "state", "city", "zipCode", "location", "notes"] as const;
  for (const field of strings) if (fields[field]?.trim()) lead[field] = fields[field]!.trim();
  if (!companyOnly && !lead.jobTitle && contactRole?.trim()) lead.jobTitle = contactRole.trim();
  if (companyOnly && fields.fullName?.trim()) lead.notes = [lead.notes, `Public contact (unverified): ${fields.fullName.trim()}`].filter(Boolean).join("\n");
  if (phoneParts.length > 1) lead.notes = [lead.notes, `Additional phone numbers: ${phoneParts.slice(1).join('; ')}`].filter(Boolean).join("\n");
  for (const field of ["annualRevenue", "numberOfUsers", "potentialValue"] as const) {
    const value = number(fields[field]);
    if (value !== undefined) lead[field] = value;
  }
  const result = ImportLeadSchema.safeParse(lead);
  if (!result.success) {
    for (const issue of result.error.issues) {
      errors.push(`${issue.path.join(".")}: ${issue.message}`);
      const path = String(issue.path[0] ?? "");
      // A company-only row takes its first name from the company column.
      const field = path === "firstName" && companyOnly ? "companyName" : PAYLOAD_TO_FIELD[path] ?? (IMPORT_FIELD_KEYS.has(path) ? path as LeadImportField : undefined);
      if (field) flag(field, issue.message);
    }
  }
  return {
    lead: errors.length ? undefined : result.success ? result.data : undefined,
    errors,
    fieldErrors,
    tagNames: (fields.tags || "").split(/[,;]+/).map((tag) => tag.trim()).filter(Boolean),
  };
}
