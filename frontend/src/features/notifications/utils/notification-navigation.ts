export interface NotificationNavigationSource {
  actionUrl?: string | null;
  link?: string | null;
  metadata?: Record<string, unknown> | null;
}

function readString(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return null;
}

function withLeadingSlash(target: string): string {
  return target.startsWith("/") ? target : `/${target}`;
}

function withQuery(pathname: string, key: string, value: string): string {
  return `${pathname}?${key}=${encodeURIComponent(value)}`;
}

function normalizeProposalQuery(search: string): string {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const proposalId = params.get("proposalId");
  if (proposalId && !params.has("quoteId")) {
    params.set("quoteId", proposalId);
  }
  params.delete("proposalId");
  const query = params.toString();
  return query ? `?${query}` : "";
}

export function resolveNotificationTarget(source?: NotificationNavigationSource | null): string | undefined {
  const rawTarget = readString(source?.actionUrl) || readString(source?.link);
  const metadata = source?.metadata || {};

  if (rawTarget && /^https?:\/\//i.test(rawTarget)) {
    return rawTarget;
  }

  const metadataInvoiceId = readString(metadata.invoiceId);
  const metadataProjectId = readString(metadata.projectId);
  const metadataLeadId = readString(metadata.leadId);
  const metadataClientId = readString(metadata.clientId);
  const metadataContactId = readString(metadata.contactId);
  const metadataOrganizationId = readString(metadata.organizationId) || readString(metadata.companyId);
  const metadataRoomId = readString(metadata.roomId);
  const metadataTaskId = readString(metadata.taskId);
  const metadataExpenseId = readString(metadata.expenseId);
  const metadataPaymentId = readString(metadata.paymentId);
  const metadataBookingId = readString(metadata.bookingId);
  const metadataEventId = readString(metadata.eventId);
  const metadataQuoteId = readString(metadata.quoteId);
  const metadataProposalId = readString(metadata.proposalId);
  const metadataContractId = readString(metadata.contractId);
  const metadataDocumentId = readString(metadata.documentId) || readString(metadata.fileId);

  if (!rawTarget) {
    if (metadataInvoiceId) return `/invoice/${metadataInvoiceId}`;
    if (metadataProjectId) return withQuery("/deals", "dealId", metadataProjectId);
    if (metadataLeadId) return `/leads/${metadataLeadId}`;
    if (metadataClientId) return `/client-list/${metadataClientId}`;
    if (metadataOrganizationId) return withQuery("/organizations", "organizationId", metadataOrganizationId);
    if (metadataContactId) return withQuery("/contacts", "contactId", metadataContactId);
    if (metadataProposalId) return withQuery("/proposals", "quoteId", metadataProposalId);
    if (metadataQuoteId) return withQuery("/proposals", "quoteId", metadataQuoteId);
    if (metadataContractId) return withQuery("/contracts", "contractId", metadataContractId);
    if (metadataDocumentId) return `/documents?documentId=${encodeURIComponent(metadataDocumentId)}`;
    if (metadataRoomId) return withQuery("/chats", "conversationId", metadataRoomId);
    if (metadataTaskId) return withQuery("/tasks", "taskId", metadataTaskId);
    if (metadataExpenseId) return withQuery("/bookkeeping", "expenseId", metadataExpenseId);
    if (metadataPaymentId) return withQuery("/bookkeeping", "paymentId", metadataPaymentId);
    if (metadataBookingId) return withQuery("/calendar", "bookingId", metadataBookingId);
    if (metadataEventId) return withQuery("/calendar", "event", metadataEventId);
    return undefined;
  }

  const normalized = withLeadingSlash(rawTarget);
  const [pathname, queryString] = normalized.split("?");
  const search = queryString ? `?${queryString}` : "";

  if (pathname === "/invoices") return `/invoice${search}`;
  if (/^\/invoices\/[^/]+$/.test(pathname)) {
    return pathname.replace(/^\/invoices\//, "/invoice/") + search;
  }
  if (pathname === "/clients") return `/client-list${search}`;
  if (/^\/clients\/[^/]+$/.test(pathname)) {
    return pathname.replace(/^\/clients\//, "/client-list/") + search;
  }
  // Old notifications stored "/kanban" for the former deals board, so they still open Deals.
  // A typed /kanban goes to the task pipeline instead (see App.tsx and shell/navigation.ts).
  if (pathname === "/projects" || pathname === "/kanban") return `/deals${search}`;
  if (/^\/projects\/[^/]+$/.test(pathname)) {
    const dealId = pathname.split("/")[2];
    return withQuery("/deals", "dealId", dealId);
  }
  if (/^\/projects\/[^/]+\/documents$/.test(pathname)) {
    const dealId = pathname.split("/")[2];
    return `/documents?linkedEntityType=Deal&linkedEntityId=${encodeURIComponent(dealId)}`;
  }
  if (/^\/deals\/[^/]+$/.test(pathname)) {
    const dealId = pathname.split("/")[2];
    return withQuery("/deals", "dealId", dealId);
  }
  if (pathname === "/quotes") return `/proposals${normalizeProposalQuery(search)}`;
  if (pathname === "/proposals") return `/proposals${normalizeProposalQuery(search)}`;
  if (/^\/proposals\/[^/]+$/.test(pathname)) {
    const proposalId = pathname.split("/")[2];
    return withQuery("/proposals", "quoteId", proposalId);
  }
  if (pathname === "/contracts") return `/contracts${search}`;
  if (/^\/contracts\/[^/]+$/.test(pathname)) {
    const contractId = pathname.split("/")[2];
    return withQuery("/contracts", "contractId", contractId);
  }
  if (pathname === "/chat") return `/chats${search}`;
  if (/^\/chat\/[^/]+$/.test(pathname)) {
    const roomId = pathname.split("/")[2];
    return withQuery("/chats", "conversationId", roomId);
  }
  if (/^\/quotes\/[^/]+$/.test(pathname)) {
    const quoteId = pathname.split("/")[2];
    return withQuery("/proposals", "quoteId", quoteId);
  }
  if (/^\/tasks\/[^/]+$/.test(pathname)) {
    const taskId = pathname.split("/")[2];
    return withQuery("/tasks", "taskId", taskId);
  }
  if (/^\/expenses\/[^/]+$/.test(pathname)) {
    const expenseId = pathname.split("/")[2];
    return withQuery("/bookkeeping", "expenseId", expenseId);
  }
  if (pathname === "/expenses") return `/bookkeeping${search}`;
  if (/^\/bookings\/[^/]+$/.test(pathname)) {
    const bookingId = pathname.split("/")[2];
    return withQuery("/calendar", "bookingId", bookingId);
  }
  if (pathname === "/bookings") return `/calendar${search}`;

  return normalized;
}
