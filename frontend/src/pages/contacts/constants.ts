// Contacts page: data shapes, mapping and the template's status/sort constants.
import { hueOf } from "@/components/planora/tpl/format";

// ============================================

// ============================================
// TYPES
// ============================================

export interface Contact {
  id: string;
  type: string;
  clientName: string;
  clientId?: string;
  dealId?: string;
  dealName?: string;
  contactPerson: string;
  firstName?: string;
  lastName?: string;
  designation: string;
  department?: string;
  contactEmail: string;
  contactNo: string;
  mobile?: string;
  linkedin?: string;
  relationshipStatus?: string;
  roleInBuyingProcess?: string;
  seniorityLevel?: string;
  buyingAuthorityScore?: string;
  secondaryEmail?: string;
  alternatePhone?: string;
  preferredContactMethod?: string;
  timeZone?: string;
  tags?: string[];
  assignedToId?: string;
  assignedToName?: string;
  totalInteractions?: number;
  lastActivityType?: string;
  deals?: Array<{ id: string; dealId: string; dealName: string; role?: string; isPrimary?: boolean }>;
  isPrimary?: boolean;
  isFavorite?: boolean;
  lastContacted?: string;
  notes?: string;
  avatar?: string;
  createdAt?: string;
}

export const typeOptions = [
  { value: "all", label: "All Types" },
  { value: "Client", label: "Client" },
  { value: "Prospect", label: "Prospect" },
];

export const relationshipStatusOptions = ["Active", "Inactive"];
export const buyingRoleOptions = ["Decision Maker", "Influencer", "User", "Gatekeeper"];
export const seniorityOptions = ["Manager", "Director", "VP", "CXO", "Owner", "Individual Contributor"];
export const authorityScoreOptions = ["1", "2", "3", "4", "5"];
export const preferredContactOptions = ["Email", "Call", "WhatsApp"];

export const toContactTypeLabel = (type?: string | null) => {
  if (type === "LEAD" || type === "Prospect") return "Prospect";
  return "Client";
};

export const toContactTypePayload = (type?: string | null) => {
  return type === "Prospect" ? "LEAD" : "CLIENT";
};

export const toPreferredContactMethod = (method?: string | null) => {
  if (method === "Phone Call" || method === "Phone") return "Call";
  if (method === "Text" || method === "SMS") return "WhatsApp";
  return method || "";
};

/** Favorites are stored as a tag on the contact record so they persist (PUT /contacts/:id { tags }). */
export const FAVORITE_TAG = "Favorite";
export const isFavoriteTag = (tag: string) => tag.trim().toLowerCase() === FAVORITE_TAG.toLowerCase();

export const mapApiContact = (contact: any): Contact => ({
  id: String(contact.id),
  type: toContactTypeLabel(contact.type),
  clientName: contact.company?.clientName || "",
  clientId: contact.company?.id ? String(contact.company.id) : contact.companyId ? String(contact.companyId) : undefined,
  contactPerson: contact.contactName || "",
  firstName: contact.firstName || "",
  lastName: contact.lastName || "",
  designation: contact.jobTitle || "",
  department: contact.department || "",
  contactEmail: contact.email || "",
  contactNo: contact.officePhone || "",
  mobile: contact.mobilePhone || "",
  relationshipStatus: contact.relationshipStatus || "Active",
  roleInBuyingProcess: contact.roleInBuyingProcess || "",
  seniorityLevel: contact.seniorityLevel || "",
  buyingAuthorityScore: contact.buyingAuthorityScore || "",
  secondaryEmail: contact.secondaryEmail || "",
  alternatePhone: contact.alternatePhone || "",
  preferredContactMethod: toPreferredContactMethod(contact.preferredContactMethod),
  timeZone: contact.timeZone || "",
  tags: Array.isArray(contact.tags) ? contact.tags : [],
  assignedToId: contact.assignedTo?.id || contact.assignedToId || "",
  assignedToName: contact.assignedTo?.user
    ? [contact.assignedTo.user.firstName, contact.assignedTo.user.lastName].filter(Boolean).join(" ") || contact.assignedTo.user.email
    : "",
  totalInteractions: contact.totalInteractions || 0,
  lastActivityType: contact.lastActivityType || "",
  deals: contact.deals || [],
  dealId: contact.deals?.[0]?.dealId || "",
  dealName: contact.deals?.[0]?.dealName || "",
  isPrimary: contact.isPrimaryContact || false,
  isFavorite: Array.isArray(contact.tags) ? contact.tags.some((tag: unknown) => typeof tag === "string" && isFavoriteTag(tag)) : false,
  lastContacted: contact.lastContactedAt || contact.updatedAt,
  linkedin: contact.linkedInUrl || "",
  notes: contact.notes || "",
  createdAt: contact.createdAt || "",
});

export const getEmployeeName = (employee: any) => {
  const user = employee?.user || {};
  return (
    employee?.fullName ||
    employee?.name ||
    [user.firstName || employee?.firstName, user.lastName || employee?.lastName].filter(Boolean).join(" ") ||
    user.email ||
    employee?.email ||
    "Sales Rep"
  );
};


/* ---------------- template constants, mapped to CRM data ---------------- */

/** Contact "status" in the template = contact type in the CRM. */
export const STATUSES = ["Client", "Prospect"] as const;
export const STATUS_TONE: Record<string, string> = { Client: "green", Prospect: "amber" };
export const STATUS_LABEL: Record<string, string> = { Client: "Client", Prospect: "Prospect" };

export const PAGE_SIZES = [10, 25, 50, 100];

export type SortKey = "lastContacted" | "contactPerson" | "clientName" | "designation" | "contactEmail" | "type" | "owner" | "authority" | "dealValue" | "createdAt";
export type SortConfig = { key: SortKey; direction: "asc" | "desc" } | null;

export const SORTS: { value: string; label: string }[] = [
  { value: "", label: "Default order" },
  { value: "lastContacted", label: "Last contacted" },
  { value: "contactPerson", label: "Name A–Z" },
  { value: "clientName", label: "Company A–Z" },
  { value: "authority", label: "Buying authority" },
  { value: "dealValue", label: "Deal value" },
  { value: "createdAt", label: "Recently added" },
];
/** Natural first direction for each sort key. */
export const SORT_FIRST_DIR: Record<string, "asc" | "desc"> = {
  lastContacted: "desc",
  authority: "desc",
  dealValue: "desc",
  createdAt: "desc",
};

export interface ColumnConfig {
  key: string;
  label: string;
  visible: boolean;
}

/** Every CRM column stays available; email and role also sit under the name/company like the template. */
export const DEFAULT_COLUMNS: ColumnConfig[] = [
  { key: "clientName", label: "Company", visible: true },
  { key: "designation", label: "Role", visible: false },
  { key: "contactEmail", label: "Email", visible: false },
  { key: "contactNo", label: "Phone", visible: true },
  { key: "type", label: "Type", visible: true },
  { key: "owner", label: "Owner", visible: true },
  { key: "authority", label: "Buying authority", visible: true },
  { key: "dealValue", label: "Deal value", visible: true },
  { key: "lastContacted", label: "Last contacted", visible: true },
];

/** Buying authority (1–5) on the template's lead-score colour scale. */
export const authorityOf = (c: Contact) => {
  const n = Number(c.buyingAuthorityScore);
  return Number.isFinite(n) && n > 0 ? Math.min(5, n) : 0;
};
export const authorityColor = (s: number) => (s >= 4 ? "var(--green)" : s >= 3 ? "var(--amber)" : "var(--red)");

export const timeOf = (iso?: string) => {
  const t = iso ? new Date(iso).getTime() : NaN;
  return Number.isFinite(t) ? t : 0;
};

/** Letter-mark colour for a company name (template `Logo`). */
export const logoOf = (name?: string) => ({ name: name || "?", color: `hsl(${hueOf(name || "?")} 58% 52%)` });

export interface DealLite {
  id: string;
  name: string;
  value: number;
  stage: string;
  clientId: string;
  open: boolean;
}

const toNumber = (v: unknown) => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

export const mapDeal = (deal: any): DealLite => {
  const stage = String(deal.dealStatus || deal.stage?.name || "Qualification");
  return {
    id: String(deal.id ?? ""),
    name: deal.name ?? deal.projectName ?? deal.dealName ?? "Untitled Deal",
    value: toNumber(deal.dealValue ?? deal.contractValue ?? deal.expectedDealValue ?? deal.budget ?? deal.total),
    stage,
    clientId: String(deal.clientId ?? deal.client?.id ?? ""),
    open: !/^(won|lost)$/i.test(stage.trim()),
  };
};

export interface CompanyLite {
  id: string;
  clientName: string;
  industry: string;
  city: string;
  employees: string;
  revenue: number;
  stage: string;
  ownerName: string;
}

export const mapCompany = (c: any): CompanyLite => {
  const owner = c.assignedOwner;
  const ownerName =
    owner && typeof owner === "object"
      ? getEmployeeName(owner)
      : "";
  return {
    id: String(c.id ?? c.Id ?? ""),
    clientName: c.clientName ?? c.ClientName ?? c.name ?? "",
    industry: c.industry || "",
    city: c.city || "",
    employees: c.noOfEmployees ? String(c.noOfEmployees) : "",
    revenue: toNumber(c.annualRevenue ?? c.invoiceRevenue),
    stage: c.lifecycleStage || c.type || "",
    ownerName,
  };
};
