import { getClients } from "@/features/clients/services/clients-service";
import { getLeads } from "@/features/leads/services/leads-service";
import { getProjects } from "@/features/projects/services/projects-service";

export type LinkRecordOption = { id: string; label: string; detail?: string };

/** Record types the Link dialog can search by name. Other types still take a pasted ID. */
export const SEARCHABLE_LINK_TYPES = new Set(["Client", "Lead", "Deal"]);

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
  const label = first(record, ["clientName", "ClientName", "name", "Name", "companyName"]) || id;
  return { id, label, detail: first(record, ["email", "Email", "contactPerson", "primaryContactName"]) || undefined };
}

export async function searchRecords(type: string, search: string): Promise<LinkRecordOption[]> {
  const params = { search, limit: 8 };
  const rows: unknown[] = type === "Lead" ? await getLeads(params)
    : type === "Deal" ? await getProjects(params)
      : await getClients(params);
  return rows
    .map((row) => toLinkRecordOption(type, (row || {}) as Record<string, unknown>))
    .filter((option): option is LinkRecordOption => Boolean(option))
    .slice(0, 8);
}
