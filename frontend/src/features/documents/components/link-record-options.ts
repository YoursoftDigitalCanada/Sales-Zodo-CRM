import { getClients } from "@/features/clients/services/clients-service";
import { getLeads } from "@/features/leads/services/leads-service";
import { getProjects } from "@/features/projects/services/projects-service";
import api from "@/lib/axios";

export type LinkRecordOption = { id: string; label: string; detail?: string };

/** Record types the Link dialog can search by name or number (every type it offers).
 *  Expense is not offered any more: expenses are bookkeeping transactions now, and the old
 *  /expenses API is not mounted. Documents already linked to an Expense still show it. */
export const SEARCHABLE_LINK_TYPES = new Set(["Client", "Lead", "Deal", "Contact", "Proposal", "Quote", "Contract", "Invoice", "Payment", "BookkeepingTransaction"]);

/** List endpoints that accept ?search= for the other searchable types. */
const SEARCH_PATHS: Record<string, string> = {
  Contact: "/contacts",
  Proposal: "/proposals",
  Quote: "/quotes",
  Contract: "/contracts",
  Invoice: "/invoices",
  Payment: "/billing/payments",
  BookkeepingTransaction: "/bookkeeping/transactions",
};

const money = (record: Record<string, unknown>) => {
  const amount = Number(record.amount);
  if (!Number.isFinite(amount)) return "";
  const currency = text(record.currency) || "";
  return `${currency ? `${currency} ` : ""}${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};
const day = (value: unknown) => {
  const raw = text(value);
  return raw ? raw.slice(0, 10) : "";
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
  if (type === "Payment") {
    const invoice = record.invoice && typeof record.invoice === "object" ? first(record.invoice as Record<string, unknown>, ["invoiceNumber"]) : "";
    const client = record.client && typeof record.client === "object" ? first(record.client as Record<string, unknown>, ["clientName", "name"]) : "";
    const label = [first(record, ["paymentNumber", "reference"]) || (invoice ? `Payment for ${invoice}` : ""), money(record)].filter(Boolean).join(" · ") || id;
    return { id, label, detail: [client, day(record.paymentDate)].filter(Boolean).join(" · ") || undefined };
  }
  if (type === "Expense") {
    const label = [first(record, ["title", "vendor"]), money(record)].filter(Boolean).join(" · ") || id;
    return { id, label, detail: [first(record, ["vendor"]), day(record.paymentDate)].filter((part) => part && !label.startsWith(part)).join(" · ") || undefined };
  }
  if (type === "BookkeepingTransaction") {
    const label = [first(record, ["transactionNumber"]), first(record, ["description"]), money(record)].filter(Boolean).join(" · ") || id;
    return { id, label, detail: [first(record, ["reference"]), day(record.transactionDate)].filter(Boolean).join(" · ") || undefined };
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
