import type { ClientEntity } from "@/features/clients/services/clients-service";
import type { ProjectEntity } from "@/features/projects/services/projects-service";

export type LinkedDealContact = {
  id: string;
  contactName?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  officePhone?: string | null;
  mobilePhone?: string | null;
  jobTitle?: string | null;
  company?: { id: string; clientName?: string | null } | null;
};

export function buildLinkedDealDraft(
  requestedClientId: string,
  requestedContactId: string,
  account?: ClientEntity,
  contact?: LinkedDealContact,
): ProjectEntity {
  const accountId = String(account?.id || account?.Id || "");
  if (requestedClientId && accountId !== requestedClientId) throw new Error("Account unavailable");
  if (requestedContactId && contact?.id !== requestedContactId) throw new Error("Contact unavailable");
  if (requestedContactId && !accountId) throw new Error("Account unavailable");
  if (contact?.company?.id && accountId && contact.company.id !== accountId) throw new Error("Contact belongs to another account");

  const contactName = contact?.contactName?.trim() || "";
  const nameParts = contactName.split(/\s+/);
  return {
    id: "",
    name: "",
    clientId: accountId,
    organizationName: account?.clientName || account?.ClientName || account?.name || account?.Name || contact?.company?.clientName || "",
    contactId: contact?.id || "",
    firstName: contact?.firstName || (contactName ? nameParts[0] : ""),
    lastName: contact?.lastName || (contactName ? nameParts.slice(1).join(" ") : ""),
    email: contact?.email || "",
    phone: contact?.officePhone || contact?.mobilePhone || "",
    mobileNo: contact?.mobilePhone || "",
    jobTitle: contact?.jobTitle || "",
  };
}
