import { getCalendarEvents } from "@/features/calendar/services/calendar-service";
import api from "@/lib/axios";

export type OrganizationLink = "deals" | "contacts" | "leads" | "tasks" | "meetings" | "proposals" | "invoices" | "emails";
export type OrganizationLinks = Record<OrganizationLink, unknown[]>;
export type OrganizationLinkErrors = Partial<Record<OrganizationLink, true>>;

export function organizationRecordUrl(resource: OrganizationLink, id: string): string | null {
  const encodedId = encodeURIComponent(id);
  switch (resource) {
    case "leads": return `/leads/${encodedId}`;
    case "deals": return `/deals?dealId=${encodedId}`;
    case "contacts": return `/contacts?contactId=${encodedId}`;
    case "tasks": return `/tasks?taskId=${encodedId}`;
    case "meetings": return `/meetings?event=${encodedId}`;
    case "proposals": return `/proposals?quoteId=${encodedId}`;
    case "invoices": return `/invoice/${encodedId}`;
    case "emails": return null;
  }
}

function responseRows(response: { data?: any }): unknown[] {
  const data = response.data?.data;
  return Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [];
}

export async function loadOrganizationLinks(organizationId: string): Promise<{
  data: OrganizationLinks;
  errors: OrganizationLinkErrors;
}> {
  const requests: Record<OrganizationLink, Promise<unknown[]>> = {
    deals: api.get("/projects/pipeline/deals", { params: { clientId: organizationId, limit: 100 } }).then(responseRows),
    contacts: api.get("/contacts", { params: { companyId: organizationId, limit: 100 } }).then(responseRows),
    leads: api.get("/leads", { params: { convertedToClientId: organizationId, limit: 100 } }).then(responseRows),
    tasks: api.get("/tasks", { params: { clientId: organizationId, limit: 100 } }).then(responseRows),
    meetings: getCalendarEvents({ clientId: organizationId, limit: 100 }, "meetings"),
    proposals: api.get("/quotes", { params: { clientId: organizationId, limit: 100 } }).then(responseRows),
    invoices: api.get("/invoices", { params: { clientId: organizationId, limit: 100 } }).then(responseRows),
    emails: api.get("/emails", { params: { clientId: organizationId, limit: 50 } }).then(responseRows),
  };
  const keys = Object.keys(requests) as OrganizationLink[];
  const results = await Promise.allSettled(keys.map((key) => requests[key]));
  const data = {} as OrganizationLinks;
  const errors: OrganizationLinkErrors = {};

  results.forEach((result, index) => {
    const key = keys[index];
    if (result.status === "fulfilled") data[key] = result.value;
    else {
      data[key] = [];
      errors[key] = true;
    }
  });
  return { data, errors };
}
