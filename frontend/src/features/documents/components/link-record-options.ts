import { getClients } from "@/features/clients/services/clients-service";
import { getLeads } from "@/features/leads/services/leads-service";
import { getProjects } from "@/features/projects/services/projects-service";
import api from "@/lib/axios";

export type LinkRecordOption = { id: string; label: string; detail?: string };

/**
 * Record types the Link dialog can search by name or number. Payments, expenses and
 * bookkeeping transactions have no searchable list endpoint yet, so they still take a pasted ID.
 */
export const SEARCHABLE_LINK_TYPES = new Set(["Client", "Lead", "Deal", "Contact", "Proposal", "Quote", "Contract", "Invoice"]);

/** List endpoints that accept ?search= for the other searchable types. */
const SEARCH_PATHS: Record<string, string> = {
  Contact: "/contacts",
  Proposal: "/proposals",
  Quote: "/quotes",
  Contract: "/contracts",
  Invoice: "/invoices",
};

function rowsFrom(payload: unknown): unknown[] {
  const body = payload as { data?: unknown } | unknown[] | null;
  if (Array.isArray(body)) return body;
  const data = (body as { data?: unknown } | null)?.data;
  if (Array.isArray(data)) return data;
  const nested = (data as { data?: unknown } | null)?.data;
  if (Array.isArray(nested)) return nested;
  const items = (data as { items?: unknown } | null)?.items;
  return Array.isArray(items) ? items : [];
}

const text = (value: unknown) => (typeof value === "string" || typeof value === "number" ? String(value).trim() : "");
const first = (record: Record<string, unknown>, keys: string[]) => keys.map((key) => text(record[key])).find(Boolean) || "";

export function toLinkRecordOption(type: string, record: Record<string, unknown>): LinkRecordOption | null {
  const id = first(record, ["id", "Id"]);
  if (!id) return null;
  if (type === "Lead") {
    const person = [text(record.firstName), text(record.lastName)].filter(Boolean).join(" ");
    const label = first(record, ["name", "fullName", "title"]) || person || first(record, ["companyName", "email"]) || id;
    return { id, label, detail: [first(record, ["companyName"]), first(record, ["email"])].filter((part) => part && part !== label).join(" · ") || undefined };
  }
  if (type === "Deal") {
    const label = first(record, ["name", "title"]) || id;
    return { id, label, detail: first(record, ["projectNumber", "code"]) || undefined };
  }
  if (type === "Contact") {
    const person = first(record, ["contactName"]) || [text(record.firstName), text(record.lastName)].filter(Boolean).join(" ");
    return { id, label: person || first(record, ["email"]) || id, detail: [first(record, ["jobTitle"]), first(record, ["email"])].filter((part) => part && part !== person).join(" · ") || undefined };
  }
  if (type === "Proposal" || type === "Quote" || type === "Contract" || type === "Invoice") {
    const number = first(record, ["proposalNumber", "quoteNumber", "contractNumber", "invoiceNumber", "number"]);
    const title = first(record, ["title", "name"]);
    const client = record.client && typeof record.client === "object" ? first(record.client as Record<string, unknown>, ["clientName", "name", "companyName"]) : "";
    return { id, label: [number, title].filter(Boolean).join(" · ") || id, detail: client || first(record, ["clientName", "status"]) || undefined };
  }
  const label = first(record, ["clientName", "ClientName", "name", "Name", "companyName"]) || id;
  return { id, label, detail: first(record, ["email", "Email", "contactPerson", "primaryContactName"]) || undefined };
}

export async function searchRecords(type: string, search: string): Promise<LinkRecordOption[]> {
  const params = { search, limit: 8 };
  const path = SEARCH_PATHS[type];
  const rows: unknown[] = path ? rowsFrom((await api.get(path, { params })).data)
    : type === "Lead" ? await getLeads(params)
      : type === "Deal" ? await getProjects(params)
        : await getClients(params);
  return rows
    .map((row) => toLinkRecordOption(type, (row || {}) as Record<string, unknown>))
    .filter((option): option is LinkRecordOption => Boolean(option))
    .slice(0, 8);
}
