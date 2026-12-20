// src/pages/ClientContactList.tsx
// Contacts — a copy of the Planora template's Contacts page (pages/Contacts.jsx), filled with CRM data.
// Every CRM feature of the old page is kept: extra columns live in the Columns menu, grid view in the
// view switch, edit/delete/linked records in the row menu and the contact drawer.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import Icon from "@/components/planora/tpl/Icon";
import {
  Avatar,
  Card,
  Checkbox,
  Chip,
  CountUp,
  Empty,
  Logo,
  Menu,
  MenuItem,
  Modal,
  PageHead,
  Popover,
  Progress,
  Ring,
  SearchInput,
  Segmented,
  Select,
} from "@/components/planora/tpl/ui";
import { DAY, ago, compact, cx, hueOf, sum, usd } from "@/components/planora/tpl/format";
import { copyText, downloadCsv } from "@/components/planora/tpl/files";
import { Notice } from "@/components/planora";
import { pageWindow } from "@/components/planora/utils";
import { useToast } from "@/components/ui/use-toast";
import { getAllClients as getClientEntities } from "@/features/clients";
import { getDeals } from "@/features/projects/services/projects-service";
import { getEmployees } from "@/features/users";
import api from "@/lib/axios";
import { normalizeEmailAddress, normalizeWhitespace } from "@contracts/contact";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useCanPerformAction, useHasPermission } from "@/hooks/usePermissionAccess";
import {
  ListCardSkeleton,
  PullToRefreshIndicator,
  SwipeActionCard,
  usePullToRefresh,
} from "@/features/clients/components/responsive-helpers";
import ContactDialog from "./contacts/ContactDialog";
import ContactDrawer from "./contacts/ContactDrawer";
import Companies from "./contacts/Companies";
import {
  type ColumnConfig,
  type CompanyLite,
  type Contact,
  type DealLite,
  type SortConfig,
  type SortKey,
  DEFAULT_COLUMNS,
  FAVORITE_TAG,
  PAGE_SIZES,
  SORTS,
  SORT_FIRST_DIR,
  STATUSES,
  STATUS_LABEL,
  STATUS_TONE,
  authorityColor,
  authorityOf,
  getEmployeeName,
  isFavoriteTag,
  logoOf,
  mapApiContact,
  mapCompany,
  mapDeal,
  timeOf,
  toContactTypePayload,
  toPreferredContactMethod,
} from "./contacts/constants";

const OVERDUE_MS = 30 * DAY;

const lastContactedLabel = (c: Contact, now: number) => (c.lastContacted && timeOf(c.lastContacted) ? ago(timeOf(c.lastContacted), now) : "Never");

/* ---------------- KPI strip (template PeopleKpis) ---------------- */
function PeopleKpis({ contacts, companies, now }: { contacts: Contact[]; companies: number; now: number }) {
  const total = contacts.length;
  const clients = contacts.filter((c) => c.type === "Client").length;
  const prospects = contacts.filter((c) => c.type === "Prospect");
  const freshProspects = prospects.filter((c) => c.createdAt && now - timeOf(c.createdAt) < 90 * DAY).length;
  const primary = contacts.filter((c) => c.isPrimary).length;
  const share = total ? Math.round((primary / total) * 100) : 0;
  const tiles = [
    { id: "total", label: "Total contacts", value: total, icon: "users", tone: "var(--accent)", note: `across ${companies} ${companies === 1 ? "company" : "companies"}` },
    { id: "client", label: "Client contacts", value: clients, icon: "heart", tone: "var(--green)", note: `${total ? Math.round((clients / total) * 100) : 0}% of all contacts` },
    { id: "prospect", label: "Prospect contacts", value: prospects.length, icon: "userPlus", tone: "var(--amber)", note: `${freshProspects} added in the last 90 days` },
  ];
  return (
    <div className="ct-kpis">
      {tiles.map((t, i) => (
        <Card key={t.id} className="ct-kpi" d={160 + i * 80} style={{ "--kc": t.tone }}>
          <span className="ct-kpi-ic rv" style={{ "--i": 0 }}>
            <Icon name={t.icon} size={19} stroke={2} />
          </span>
          <div>
            <small className="rv" style={{ "--i": 1 }}>
              {t.label}
            </small>
            <strong className="rv" style={{ "--i": 2 }}>
              <CountUp value={t.value} delay={i * 90} />
            </strong>
            <em className="rv" style={{ "--i": 3 }}>
              {t.note}
            </em>
          </div>
        </Card>
      ))}
      <Card className="ct-kpi score" d={400} style={{ "--kc": "var(--green)" }}>
        <Ring className="" value={share / 100} size={62} stroke={7} color="var(--green)">
          <b className="ct-ring-val">
            <CountUp value={share} delay={300} />%
          </b>
        </Ring>
        <div>
          <small className="rv" style={{ "--i": 1 }}>
            Primary contacts
          </small>
          <strong className="rv" style={{ "--i": 2 }}>
            <CountUp value={primary} delay={300} />
            <span className="ct-unit"> of {total}</span>
          </strong>
          <em className="rv" style={{ "--i": 3 }}>
            main contact on their account
          </em>
        </div>
      </Card>
    </div>
  );
}

/* ---------------- sortable header (template Deals SortTh) ---------------- */
function SortTh({ by, sort, onSort, children, className }: { by: SortKey; sort: SortConfig; onSort: (k: SortKey) => void; children: React.ReactNode; className?: string }) {
  const on = sort?.key === by;
  return (
    <th className={className} aria-sort={on ? (sort?.direction === "asc" ? "ascending" : "descending") : undefined}>
      <button type="button" className={cx("th-sort", on && "on")} onClick={() => onSort(by)}>
        {children}
        <Icon name={on && sort?.direction === "asc" ? "chevUp" : "chevDown"} size={13} stroke={2.2} />
      </button>
    </th>
  );
}

/* ---------------- contact card (grid view, built from the template's company card) ---------------- */
function ContactCard({
  contact: c,
  index,
  selected,
  now,
  onSelect,
  onOpen,
  menu,
}: {
  contact: Contact;
  index: number;
  selected: boolean;
  now: number;
  onSelect?: (on: boolean) => void;
  onOpen: () => void;
  menu?: React.ReactNode;
}) {
  const logo = logoOf(c.clientName || c.contactPerson);
  const tone = c.type === "Prospect" ? "var(--amber)" : "var(--green)";
  return (
    <Card
      as="article"
      className={cx("co-card", selected && "hl")}
      d={240 + index * 50}
      style={{ "--i": index, "--lc": logo.color, cursor: "pointer" }}
      onClick={onOpen}
      aria-label={`${c.contactPerson || "Contact"}: open profile`}
    >
      <span className="co-band" aria-hidden="true" />
      <div className="co-top rv" style={{ "--i": 0 }}>
        <Avatar name={c.contactPerson || "?"} hue={hueOf(c.contactPerson || "?")} size={50} />
        <div className="co-name">
          <h4>
            {c.contactPerson || "Unknown"}
            {c.isFavorite ? <Icon name="star" size={14} style={{ marginLeft: 6, color: "var(--amber)", fill: "currentColor", verticalAlign: -1 }} /> : null}
          </h4>
          <small>{[c.designation, c.clientName].filter(Boolean).join(" · ") || "No title"}</small>
        </div>
        <span onClick={(e) => e.stopPropagation()} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          {onSelect ? <Checkbox checked={selected} onChange={onSelect} label={`Select ${c.contactPerson || "contact"}`} /> : null}
          {menu}
        </span>
      </div>
      <span className="co-tag rv" style={{ "--i": 1, "--hc": tone }}>
        <i /> {STATUS_LABEL[c.type] ?? c.type}
        {c.isPrimary ? " · Primary" : ""}
      </span>
      <dl className="co-stats rv" style={{ "--i": 2 }}>
        <div>
          <dt>Email</dt>
          <dd style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{c.contactEmail || "—"}</dd>
        </div>
        <div>
          <dt>Phone</dt>
          <dd>{c.contactNo || c.mobile || "—"}</dd>
        </div>
        <div>
          <dt>Last contacted</dt>
          <dd>{lastContactedLabel(c, now)}</dd>
        </div>
        <div>
          <dt>Deals</dt>
          <dd>{c.deals?.length || 0}</dd>
        </div>
      </dl>
      <div className="co-foot rv" style={{ "--i": 3 }}>
        <span className="co-owner">
          {c.assignedToName ? <Avatar name={c.assignedToName} hue={hueOf(c.assignedToName)} size={26} /> : null}
          {c.assignedToName || "No owner"}
        </span>
        <span className="co-go">
          Open profile <Icon name="arrowRight" size={14} stroke={2.2} />
        </span>
      </div>
    </Card>
  );
}

/* ---------------- Columns popover (keeps every CRM column) ---------------- */
function ColumnsButton({ columns, onToggle }: { columns: ColumnConfig[]; onToggle: (key: string) => void }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button ref={anchor} type="button" className={cx("select", open && "on")} onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-label="Columns">
        <Icon name="sliders" size={16} />
        <span>Columns</span>
        <Icon name="chevDown" size={15} stroke={2.2} className="select-chev" />
      </button>
      <Popover open={open} onClose={close} anchor={anchor} align="end" className="select-pop">
        {columns.map((col) => (
          <MenuItem key={col.key} active={col.visible} onClick={() => onToggle(col.key)}>
            {col.label}
          </MenuItem>
        ))}
      </Popover>
    </>
  );
}

const ClientContactListPage = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { toast } = useToast();
  const { isMobile } = useIsMobile();
  const canCreateContacts = useCanPerformAction("contacts", "create");
  const canUpdateContacts = useCanPerformAction("contacts", "update");
  const canDeleteContacts = useCanPerformAction("contacts", "delete");
  const canViewDeals = useCanPerformAction("projects", "view");
  const canCreateDeals = useCanPerformAction("projects", "create");
  const canViewEmails = useHasPermission("emails.view");
  const canSendEmail = useHasPermission("emails.send");

  // Data
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [clients, setClients] = useState<CompanyLite[]>([]);
  const [deals, setDeals] = useState<DealLite[]>([]);
  const [employees, setEmployees] = useState<{ id: string; name: string }[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // True when the contact list hit CONTACT_LOAD_CAP and more records exist on the server.
  const [loadCapped, setLoadCapped] = useState(false);
  const [isOffline, setIsOffline] = useState(typeof window !== "undefined" ? !window.navigator.onLine : false);

  // View state (template Contacts)
  const [tab, setTab] = useState<"people" | "companies">("people");
  const [highlight, setHighlight] = useState("");
  const [company, setCompany] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [filterType, setFilterType] = useState("all");
  const [owner, setOwner] = useState("all");
  const [sortConfig, setSortConfig] = useState<SortConfig>(null);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [viewMode, setViewMode] = useState<"table" | "grid">("table");
  const [columns, setColumns] = useState<ColumnConfig[]>(DEFAULT_COLUMNS);
  const [selected, setSelected] = useState<string[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [settled, setSettled] = useState(false);

  // Dialogs
  const [contactDialogOpen, setContactDialogOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<Contact | null>(null);
  const [viewingContact, setViewingContact] = useState<Contact | null>(null);
  const [drawerContact, setDrawerContact] = useState<Contact | null>(null);
  const [toDelete, setToDelete] = useState<Contact[]>([]);
  const [isDeleting, setIsDeleting] = useState(false);

  /* ---------- effects ---------- */
  useEffect(() => {
    fetchContacts();
    fetchClients();
    fetchDeals();
    fetchEmployees();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => setSettled(true), 1700);
    const tick = window.setInterval(() => setNow(Date.now()), 60000);
    return () => {
      window.clearTimeout(t);
      window.clearInterval(tick);
    };
  }, []);

  /* The drawer keeps its last contact while it plays the exit animation. */
  useEffect(() => {
    if (viewingContact) {
      setDrawerContact(viewingContact);
      return undefined;
    }
    const t = window.setTimeout(() => setDrawerContact(null), 400);
    return () => window.clearTimeout(t);
  }, [viewingContact]);

  const linkedContactId = searchParams.get("contactId");
  useEffect(() => {
    if (!linkedContactId || isLoading || viewingContact?.id === linkedContactId) return;
    const contact = contacts.find((item) => item.id === linkedContactId);
    if (contact) {
      setViewingContact(contact);
      return;
    }

    let cancelled = false;
    api
      .get(`/contacts/${encodeURIComponent(linkedContactId)}`)
      .then((response) => {
        if (!cancelled) setViewingContact(mapApiContact(response.data?.data || response.data));
      })
      .catch((error: any) => {
        if (cancelled) return;
        toast({
          title: "Contact not found",
          description: error?.response?.data?.message || "The linked contact is unavailable or you do not have access.",
          variant: "destructive",
        });
        const next = new URLSearchParams(searchParams);
        next.delete("contactId");
        setSearchParams(next, { replace: true });
      });

    return () => {
      cancelled = true;
    };
  }, [contacts, isLoading, linkedContactId, searchParams, setSearchParams, toast, viewingContact?.id]);

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  useEffect(() => {
    const canUseContactDialog = editingContact ? canUpdateContacts : canCreateContacts;
    if (contactDialogOpen && !canUseContactDialog) {
      setContactDialogOpen(false);
      setEditingContact(null);
    }
    if (!canDeleteContacts) setToDelete([]);
  }, [canCreateContacts, canDeleteContacts, canUpdateContacts, contactDialogOpen, editingContact]);

  /* ---------- API calls ---------- */
  const fetchContacts = async () => {
    setIsLoading(true);
    try {
      // Search, filters and paging run client-side, so load every page (API max is 100/page).
      const pageSize = 100;
      const CONTACT_LOAD_CAP = 5000;
      const apiContacts: any[] = [];
      let capped = false;
      for (let page = 1; ; page += 1) {
        const res = await api.get("/contacts", { params: { page, limit: pageSize, sortBy: "contactName", sortOrder: "asc" } });
        const batch = res.data?.data?.data || res.data?.data || [];
        apiContacts.push(...(Array.isArray(batch) ? batch : []));
        const meta = res.data?.meta || res.data?.data?.meta;
        const hasNextPage = typeof meta?.hasNextPage === "boolean" ? meta.hasNextPage : batch.length === pageSize;
        if (!hasNextPage) break;
        if (apiContacts.length >= CONTACT_LOAD_CAP) {
          capped = true;
          break;
        }
      }
      const mapped: Contact[] = apiContacts.map(mapApiContact);
      setContacts(mapped);
      setLoadCapped(capped);
      setLoadError(null);
    } catch (error) {
      console.error("Network error:", error);
      setLoadError("Failed to load contacts");
      toast({ title: "Error", description: "Failed to load contacts", variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  };

  const fetchClients = async () => {
    try {
      const data = await getClientEntities();
      setClients(data.map(mapCompany));
    } catch (error) {
      console.error("Failed to fetch clients for dropdown");
    }
  };

  const fetchDeals = async () => {
    if (!canViewDeals) {
      setDeals([]);
      return;
    }
    try {
      const data = await getDeals({ limit: 200 });
      setDeals((data || []).map(mapDeal));
    } catch (error) {
      console.error("Failed to fetch deals for dropdown");
    }
  };

  const fetchEmployees = async () => {
    try {
      const data = await getEmployees({ limit: 200 });
      setEmployees((data || []).map((employee: any) => ({ id: String(employee.id ?? ""), name: getEmployeeName(employee) })));
    } catch (error) {
      console.error("Failed to fetch employees for dropdown");
    }
  };

  const getContactErrorMessage = (error: any, fallback: string) => {
    const responseData = error?.response?.data;
    const validationErrors = responseData?.details?.errors;
    if (validationErrors && typeof validationErrors === "object") {
      for (const value of Object.values(validationErrors)) {
        if (Array.isArray(value) && value.length > 0 && typeof value[0] === "string") return value[0];
      }
    }
    return responseData?.message || error?.message || fallback;
  };

  const handleAddContact = async (data: Partial<Contact>) => {
    if (!canCreateContacts) {
      toast({ title: "Permission required", description: "You do not have permission to create contacts.", variant: "destructive" });
      return false;
    }
    try {
      const payload = {
        contactName: normalizeWhitespace(data.contactPerson) || "",
        firstName: normalizeWhitespace(data.firstName) || undefined,
        lastName: normalizeWhitespace(data.lastName) || undefined,
        companyId: data.clientId ? String(data.clientId) : undefined,
        dealId: data.dealId ? String(data.dealId) : undefined,
        type: toContactTypePayload(data.type),
        jobTitle: data.designation?.trim() || undefined,
        department: data.department?.trim() || undefined,
        email: data.contactEmail ? normalizeEmailAddress(data.contactEmail) : "",
        officePhone: data.contactNo?.trim() || undefined,
        mobilePhone: data.mobile?.trim() || undefined,
        linkedInUrl: data.linkedin?.trim() || undefined,
        relationshipStatus: data.relationshipStatus || "Active",
        roleInBuyingProcess: data.roleInBuyingProcess || undefined,
        seniorityLevel: data.seniorityLevel || undefined,
        buyingAuthorityScore: data.buyingAuthorityScore || undefined,
        secondaryEmail: data.secondaryEmail ? normalizeEmailAddress(data.secondaryEmail) : undefined,
        alternatePhone: data.alternatePhone?.trim() || undefined,
        preferredContactMethod: toPreferredContactMethod(data.preferredContactMethod) || undefined,
        timeZone: data.timeZone?.trim() || undefined,
        notes: data.notes?.trim() || undefined,
        tags: data.tags || [],
        assignedToId: data.assignedToId || undefined,
        isPrimaryContact: data.isPrimary || false,
      };
      await api.post("/contacts", payload);
      toast({ title: "Success", description: "Contact added successfully" });
      fetchContacts();
      return true;
    } catch (error: any) {
      console.error("Add contact error:", error);
      toast({ title: "Error", description: getContactErrorMessage(error, "Failed to add contact."), variant: "destructive" });
      return false;
    }
  };

  const handleUpdateContact = async (data: Partial<Contact>) => {
    if (!canUpdateContacts) {
      toast({ title: "Permission required", description: "You do not have permission to update contacts.", variant: "destructive" });
      return false;
    }
    if (!editingContact) return false;
    try {
      const payload: Record<string, any> = {};
      if (data.contactPerson !== undefined) payload.contactName = normalizeWhitespace(data.contactPerson);
      if (data.firstName !== undefined) payload.firstName = normalizeWhitespace(data.firstName);
      if (data.lastName !== undefined) payload.lastName = normalizeWhitespace(data.lastName);
      if (data.clientId !== undefined) payload.companyId = data.clientId ? String(data.clientId) : null;
      if (data.dealId !== undefined) payload.dealId = data.dealId ? String(data.dealId) : null;
      if (data.type !== undefined) payload.type = toContactTypePayload(data.type);
      if (data.designation !== undefined) payload.jobTitle = data.designation?.trim() || null;
      if (data.department !== undefined) payload.department = data.department?.trim() || null;
      if (data.contactEmail !== undefined) payload.email = data.contactEmail ? normalizeEmailAddress(data.contactEmail) : data.contactEmail;
      if (data.contactNo !== undefined) payload.officePhone = data.contactNo?.trim() || null;
      if (data.mobile !== undefined) payload.mobilePhone = data.mobile?.trim() || null;
      if (data.linkedin !== undefined) payload.linkedInUrl = data.linkedin?.trim() || null;
      if (data.relationshipStatus !== undefined) payload.relationshipStatus = data.relationshipStatus || null;
      if (data.roleInBuyingProcess !== undefined) payload.roleInBuyingProcess = data.roleInBuyingProcess || null;
      if (data.seniorityLevel !== undefined) payload.seniorityLevel = data.seniorityLevel || null;
      if (data.buyingAuthorityScore !== undefined) payload.buyingAuthorityScore = data.buyingAuthorityScore || null;
      if (data.secondaryEmail !== undefined) payload.secondaryEmail = data.secondaryEmail ? normalizeEmailAddress(data.secondaryEmail) : null;
      if (data.alternatePhone !== undefined) payload.alternatePhone = data.alternatePhone?.trim() || null;
      if (data.preferredContactMethod !== undefined) payload.preferredContactMethod = toPreferredContactMethod(data.preferredContactMethod) || null;
      if (data.timeZone !== undefined) payload.timeZone = data.timeZone?.trim() || null;
      if (data.notes !== undefined) payload.notes = data.notes?.trim() || null;
      if (data.tags !== undefined) payload.tags = data.tags || [];
      if (data.assignedToId !== undefined) payload.assignedToId = data.assignedToId || null;
      if (data.isPrimary !== undefined) payload.isPrimaryContact = data.isPrimary;

      await api.put(`/contacts/${editingContact.id}`, payload);
      toast({ title: "Success", description: "Contact updated successfully" });
      fetchContacts();
      return true;
    } catch (error: any) {
      console.error("Update contact error:", error);
      toast({ title: "Error", description: getContactErrorMessage(error, "Failed to update contact."), variant: "destructive" });
      return false;
    }
  };

  /** Template "change status" = CRM contact type (Client / Prospect), saved through the same update endpoint. */
  const setTypeFor = async (list: Contact[], type: string) => {
    if (!canUpdateContacts || !list.length) return;
    const targets = list.filter((c) => c.type !== type);
    if (!targets.length) return;
    const results = await Promise.allSettled(targets.map((c) => api.put(`/contacts/${c.id}`, { type: toContactTypePayload(type) })));
    const done = new Set(targets.filter((_, i) => results[i].status === "fulfilled").map((c) => c.id));
    setContacts((prev) => prev.map((c) => (done.has(c.id) ? { ...c, type } : c)));
    setViewingContact((v) => (v && done.has(v.id) ? { ...v, type } : v));
    const failed = targets.length - done.size;
    toast({
      title: failed ? "Some contacts weren't updated" : "Type updated",
      description: failed
        ? `${done.size} updated, ${failed} failed.`
        : targets.length > 1
          ? `${targets.length} contacts marked as ${STATUS_LABEL[type].toLowerCase()}`
          : `${targets[0].contactPerson} is now a ${STATUS_LABEL[type].toLowerCase()}`,
      variant: failed ? "destructive" : undefined,
    });
  };

  const handleDelete = async () => {
    if (!canDeleteContacts || !toDelete.length) {
      setToDelete([]);
      return;
    }
    setIsDeleting(true);
    const list = toDelete;
    const results = await Promise.allSettled(list.map((c) => api.delete(`/contacts/${c.id}`)));
    const gone = new Set(list.filter((_, i) => results[i].status === "fulfilled").map((c) => c.id));
    setContacts((prev) => prev.filter((c) => !gone.has(c.id)));
    setSelected((prev) => prev.filter((id) => !gone.has(id)));
    if (viewingContact && gone.has(viewingContact.id)) closeDetail();
    const failed = list.length - gone.size;
    if (failed) {
      const firstError: any = results.find((r) => r.status === "rejected");
      toast({
        title: "Error",
        description: firstError?.reason?.response?.data?.message || `Failed to delete ${failed === 1 ? "contact" : `${failed} contacts`}`,
        variant: "destructive",
      });
    } else {
      toast({ title: "Deleted", description: list.length > 1 ? `${list.length} contacts have been deleted.` : `${list[0].contactPerson} has been deleted.` });
    }
    setIsDeleting(false);
    setToDelete([]);
  };

  /* ---------- lookups ---------- */
  const dealsById = useMemo(() => new Map(deals.map((d) => [d.id, d])), [deals]);
  const dealValueOf = useCallback((c: Contact) => sum((c.deals || []).map((d) => dealsById.get(String(d.dealId))?.value || 0)), [dealsById]);
  const companyName = (id: string) => clients.find((c) => c.id === id)?.clientName || contacts.find((c) => c.clientId === id)?.clientName || "Account";
  const companyCount = useMemo(() => {
    const ids = new Set(contacts.map((c) => c.clientId).filter(Boolean));
    return Math.max(ids.size, clients.length);
  }, [contacts, clients]);

  /* ---------- filtering ---------- */
  const term = searchTerm.trim().toLowerCase();
  const scoped = useMemo(
    () =>
      contacts.filter(
        (c) =>
          (owner === "all" || (owner === "none" ? !c.assignedToId : c.assignedToId === owner)) &&
          (!company || c.clientId === company) &&
          (!term || [c.contactPerson, c.clientName, c.contactEmail, c.designation ?? ""].some((s) => (s || "").toLowerCase().includes(term))),
      ),
    [contacts, owner, company, term],
  );
  const counts = useMemo(() => Object.fromEntries(STATUSES.map((s) => [s, scoped.filter((c) => c.type === s).length])), [scoped]);

  const filtered = useMemo(() => {
    const list = scoped.filter((c) => filterType === "all" || c.type === filterType);
    if (!sortConfig) return list;
    const dir = sortConfig.direction === "asc" ? 1 : -1;
    const value = (c: Contact): number | string => {
      switch (sortConfig.key) {
        case "lastContacted":
          return timeOf(c.lastContacted);
        case "createdAt":
          return timeOf(c.createdAt);
        case "authority":
          return authorityOf(c);
        case "dealValue":
          return dealValueOf(c);
        case "owner":
          return c.assignedToName || "";
        default:
          return String(c[sortConfig.key as keyof Contact] ?? "");
      }
    };
    return [...list].sort((a, b) => {
      const va = value(a);
      const vb = value(b);
      return (typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb))) * dir;
    });
  }, [scoped, filterType, sortConfig, dealValueOf]);

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const cur = Math.min(page, pages - 1);
  const rows = filtered.slice(cur * pageSize, (cur + 1) * pageSize);
  const live = new Set(selected.filter((id) => contacts.some((c) => c.id === id)));
  const chosen = contacts.filter((c) => live.has(c.id));
  const allOn = rows.length > 0 && rows.every((r) => live.has(r.id));
  const someOn = rows.some((r) => live.has(r.id));
  const visible = (key: string) => columns.find((c) => c.key === key)?.visible;
  const hasFilters = Boolean(term) || filterType !== "all" || owner !== "all" || Boolean(company);

  const reset =
    <T,>(fn: (v: T) => void) =>
    (v: T) => {
      fn(v);
      setPage(0);
    };
  const clearFilters = () => {
    setSearchTerm("");
    setFilterType("all");
    setOwner("all");
    setCompany("");
    setPage(0);
  };
  const toggle = (id: string, on: boolean) => setSelected((s) => (on ? [...new Set([...s, id])] : s.filter((x) => x !== id)));
  const toggleAll = () =>
    setSelected((s) => {
      const next = new Set(s);
      rows.forEach((r) => (allOn ? next.delete(r.id) : next.add(r.id)));
      return [...next];
    });
  const onSort = (key: SortKey) => {
    setSortConfig((prev) => {
      const first = SORT_FIRST_DIR[key] ?? "asc";
      if (prev?.key !== key) return { key, direction: first };
      if (prev.direction === first) return { key, direction: first === "asc" ? "desc" : "asc" };
      return null;
    });
    setPage(0);
  };

  /* ---------- actions ---------- */
  const handleSendEmail = (contact: Contact) => {
    if (!canSendEmail) return;
    window.location.href = `mailto:${contact.contactEmail}`;
  };
  const handleCall = (contact: Contact) => {
    window.location.href = `tel:${contact.contactNo || contact.mobile}`;
  };
  const copyEmail = async (contact: Contact) => {
    if (!contact.contactEmail) return;
    const ok = await copyText(contact.contactEmail);
    toast({ title: ok ? "Email copied" : "Copy blocked by the browser", description: contact.contactEmail });
  };
  const toggleFavorite = async (id: string) => {
    if (!canUpdateContacts) return;
    const contact = contacts.find((c) => c.id === id);
    if (!contact) return;
    const nextFavorite = !contact.isFavorite;
    const baseTags = (contact.tags || []).filter((tag) => !isFavoriteTag(tag));
    const tags = nextFavorite ? [...baseTags, FAVORITE_TAG] : baseTags;
    try {
      await api.put(`/contacts/${id}`, { tags });
      const apply = (c: Contact) => (c.id === id ? { ...c, tags, isFavorite: nextFavorite } : c);
      setContacts((prev) => prev.map(apply));
      setViewingContact((v) => (v ? apply(v) : v));
      toast({ title: nextFavorite ? "Added to favorites" : "Removed from favorites", description: contact.contactPerson });
    } catch (error: any) {
      toast({ title: "Favorite not saved", description: error?.response?.data?.message || "Please try again.", variant: "destructive" });
    }
  };

  const csvColumns = [
    { label: "Name", get: (c: Contact) => c.contactPerson },
    { label: "Company", get: (c: Contact) => c.clientName },
    { label: "Job Title", get: (c: Contact) => c.designation },
    { label: "Email", get: (c: Contact) => c.contactEmail },
    { label: "Phone", get: (c: Contact) => c.contactNo || c.mobile },
    { label: "Type", get: (c: Contact) => c.type },
    { label: "Owner", get: (c: Contact) => c.assignedToName },
    { label: "Buying authority", get: (c: Contact) => c.buyingAuthorityScore },
    { label: "Deal value", get: (c: Contact) => dealValueOf(c) || "" },
    { label: "Last Contacted", get: (c: Contact) => (c.lastContacted ? new Date(c.lastContacted).toISOString() : "") },
  ];
  const exportPeople = (list: Contact[], name: string) => {
    downloadCsv(`${name}-${new Date().toISOString().slice(0, 10)}`, list, csvColumns);
    toast({ title: "Export ready", description: `${list.length} contact${list.length === 1 ? "" : "s"} saved as CSV` });
  };
  const exportCurrent = () => {
    if (tab === "people") return exportPeople(filtered, "contacts");
    downloadCsv(`companies-${new Date().toISOString().slice(0, 10)}`, clients, [
      { label: "Company", get: (c: CompanyLite) => c.clientName },
      { label: "Industry", get: (c: CompanyLite) => c.industry },
      { label: "City", get: (c: CompanyLite) => c.city },
      { label: "Employees", get: (c: CompanyLite) => c.employees },
      { label: "Annual revenue", get: (c: CompanyLite) => c.revenue || "" },
      { label: "Stage", get: (c: CompanyLite) => c.stage },
      { label: "Owner", get: (c: CompanyLite) => c.ownerName },
      { label: "Contacts", get: (c: CompanyLite) => contacts.filter((x) => x.clientId === c.id).length },
    ]);
    toast({ title: "Export ready", description: `${clients.length} companies saved as CSV` });
  };
  const pickCompany = (id: string) => {
    setCompany(id);
    setHighlight(id);
    setFilterType("all");
    setSearchTerm("");
    setPage(0);
    setTab("people");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const openAddDialog = () => {
    if (!canCreateContacts) return;
    setEditingContact(null);
    setContactDialogOpen(true);
  };
  /* The top bar's "Add Contact" action. */
  useEffect(() => {
    const onCreate = () => {
      if (!canCreateContacts) {
        toast({ title: "Access denied", description: "You do not have permission to create contacts.", variant: "destructive" });
        return;
      }
      setTab("people");
      setEditingContact(null);
      setContactDialogOpen(true);
    };
    window.addEventListener("zodo:contacts-create", onCreate);
    return () => window.removeEventListener("zodo:contacts-create", onCreate);
  }, [canCreateContacts, toast]);
  const closeDetail = () => {
    setViewingContact(null);
    if (searchParams.has("contactId")) {
      const next = new URLSearchParams(searchParams);
      next.delete("contactId");
      setSearchParams(next, { replace: true });
    }
  };
  const openEditDialog = (contact: Contact) => {
    if (!canUpdateContacts) return;
    closeDetail();
    setEditingContact(contact);
    setContactDialogOpen(true);
  };
  const createDealFor = (c: Contact) => navigate(`/deals?create=1&contactId=${c.id}${c.clientId ? `&clientId=${c.clientId}` : ""}`);

  const { handlers, pullDistance, isRefreshing } = usePullToRefresh({ enabled: isMobile, onRefresh: fetchContacts });

  const rowMenu = (c: Contact) => (
    <Menu
      label={`Actions for ${c.contactPerson || "contact"}`}
      items={[
        { label: "Open profile", icon: "eye", run: () => setViewingContact(c) },
        ...(canUpdateContacts ? [{ label: "Edit contact", icon: "pencil", run: () => openEditDialog(c) }] : []),
        "divider",
        ...(canSendEmail && c.contactEmail ? [{ label: "Send email", icon: "mail", run: () => handleSendEmail(c) }] : []),
        ...(c.contactNo || c.mobile ? [{ label: "Call", icon: "phone", run: () => handleCall(c) }] : []),
        { label: "Schedule meeting", icon: "video", run: () => navigate("/calendar?create=1") },
        ...(c.contactEmail ? [{ label: "Copy email", icon: "copy", run: () => copyEmail(c) }] : []),
        ...(c.linkedin ? [{ label: "View LinkedIn", icon: "external", run: () => window.open(c.linkedin, "_blank", "noopener,noreferrer") }] : []),
        ...(canCreateDeals ? [{ label: "Create deal", icon: "board", run: () => createDealFor(c) }] : []),
        ...(canUpdateContacts
          ? [
              "divider",
              { label: c.isFavorite ? "Remove from favorites" : "Add to favorites", icon: "star", run: () => { void toggleFavorite(c.id); } },
              ...STATUSES.filter((s) => s !== c.type).map((s) => ({ label: `Mark as ${STATUS_LABEL[s].toLowerCase()}`, icon: "tag", run: () => setTypeFor([c], s) })),
            ]
          : []),
        ...(canDeleteContacts ? ["divider", { label: "Delete", icon: "trash", tone: "danger", run: () => setToDelete([c]) }] : []),
      ]}
    />
  );

  const ownerOptions = [
    { value: "all", label: "All owners", icon: "users" },
    ...employees.map((e) => ({ value: e.id, label: e.name })),
    { value: "none", label: "No owner" },
  ];
  const tabs = [
    { value: "people", label: "People", icon: "users", count: contacts.length },
    { value: "companies", label: "Companies", icon: "building", count: clients.length },
  ];
  const from = filtered.length ? cur * pageSize + 1 : 0;
  const to = Math.min(filtered.length, (cur + 1) * pageSize);
  const effectiveView = isMobile ? "grid" : viewMode;
  const shownContact = viewingContact ?? drawerContact;

  /* ---------- people body ---------- */
  let body: React.ReactNode;
  if (isLoading && !contacts.length) {
    body = <ListCardSkeleton rows={isMobile ? 4 : 3} />;
  } else if (loadError && !contacts.length) {
    body = (
      <Empty
        icon="info"
        title="Couldn't load contacts"
        body={loadError}
        action={
          <button type="button" className="btn sm soft" onClick={fetchContacts}>
            <Icon name="refresh" size={15} /> Retry
          </button>
        }
      />
    );
  } else if (isOffline && contacts.length === 0) {
    body = <Empty icon="globe" title="You're offline" body="Reconnect to load the latest contact list." />;
  } else if (!rows.length) {
    body = (
      <Empty
        icon="users"
        title={hasFilters ? "No contacts match" : "No contacts yet"}
        body={hasFilters ? "Try another search, or clear the filters to see everyone." : "Get started by adding your first contact."}
        action={
          hasFilters ? (
            <button type="button" className="btn sm soft" onClick={clearFilters}>
              Clear filters
            </button>
          ) : canCreateContacts ? (
            <button type="button" className="btn sm accent" onClick={openAddDialog}>
              <Icon name="userPlus" size={15} /> Add contact
            </button>
          ) : undefined
        }
      />
    );
  } else if (effectiveView === "grid") {
    body = (
      <div className="co-grid" key={`grid-${filterType}-${cur}-${sortConfig?.key}-${owner}-${company}`} style={{ marginTop: 4 }}>
        {rows.map((c, i) => {
          const card = (
            <ContactCard
              key={c.id}
              contact={c}
              index={i}
              now={now}
              selected={live.has(c.id)}
              onSelect={isMobile ? undefined : (on) => toggle(c.id, on)}
              onOpen={() => setViewingContact(c)}
              menu={rowMenu(c)}
            />
          );
          return isMobile && canDeleteContacts ? (
            <SwipeActionCard key={c.id} onView={() => setViewingContact(c)} onDelete={() => setToDelete([c])} onLongPress={() => toggle(c.id, !live.has(c.id))}>
              {card}
            </SwipeActionCard>
          ) : (
            card
          );
        })}
      </div>
    );
  } else {
    body = (
      <div className="table-wrap rv" style={{ "--i": 2 }}>
        <table className="table ct-table">
          <thead>
            <tr>
              <th className="th-check">
                <Checkbox checked={allOn} mixed={!allOn && someOn} onChange={toggleAll} label="Select all on this page" />
              </th>
              <SortTh by="contactPerson" sort={sortConfig} onSort={onSort}>
                Name
              </SortTh>
              {visible("clientName") ? (
                <SortTh by="clientName" sort={sortConfig} onSort={onSort} className="hide-sm">
                  Company
                </SortTh>
              ) : null}
              {visible("designation") ? (
                <SortTh by="designation" sort={sortConfig} onSort={onSort} className="hide-md">
                  Role
                </SortTh>
              ) : null}
              {visible("contactEmail") ? (
                <SortTh by="contactEmail" sort={sortConfig} onSort={onSort} className="hide-md">
                  Email
                </SortTh>
              ) : null}
              {visible("contactNo") ? <th className="hide-md">Phone</th> : null}
              {visible("type") ? (
                <SortTh by="type" sort={sortConfig} onSort={onSort}>
                  Type
                </SortTh>
              ) : null}
              {visible("owner") ? (
                <SortTh by="owner" sort={sortConfig} onSort={onSort} className="hide-md">
                  Owner
                </SortTh>
              ) : null}
              {visible("authority") ? (
                <SortTh by="authority" sort={sortConfig} onSort={onSort} className="hide-sm">
                  Buying authority
                </SortTh>
              ) : null}
              {visible("dealValue") ? (
                <SortTh by="dealValue" sort={sortConfig} onSort={onSort} className="num hide-md">
                  Deal value
                </SortTh>
              ) : null}
              {visible("lastContacted") ? (
                <SortTh by="lastContacted" sort={sortConfig} onSort={onSort} className="hide-md">
                  Last contacted
                </SortTh>
              ) : null}
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody key={`${filterType}-${cur}-${sortConfig?.key}-${sortConfig?.direction}-${owner}-${company}`}>
            {rows.map((c, i) => {
              const score = authorityOf(c);
              const value = dealValueOf(c);
              const last = timeOf(c.lastContacted);
              const overdue = last ? now - last > OVERDUE_MS : false;
              const logo = logoOf(c.clientName);
              return (
                <tr key={c.id} className={cx("click", live.has(c.id) && "sel")} style={{ "--i": i }} onClick={() => setViewingContact(c)}>
                  <td>
                    <Checkbox checked={live.has(c.id)} onChange={(on: boolean) => toggle(c.id, on)} label={`Select ${c.contactPerson || "contact"}`} />
                  </td>
                  <td className="td-person">
                    <div className="person">
                      <Avatar name={c.contactPerson || "?"} hue={hueOf(c.contactPerson || "?")} size={38} />
                      <div>
                        <strong>
                          {c.contactPerson || "Unknown"}
                          {c.isPrimary ? (
                            <span data-tip="Primary contact" style={{ display: "inline-flex", marginLeft: 6, color: "var(--accent)", verticalAlign: -2 }}>
                              <Icon name="checkCircle" size={14} stroke={2.2} />
                            </span>
                          ) : null}
                          {c.isFavorite ? (
                            <span data-tip="Favorite" style={{ display: "inline-flex", marginLeft: 4, color: "var(--amber)", verticalAlign: -2 }}>
                              <Icon name="star" size={14} style={{ fill: "currentColor" }} />
                            </span>
                          ) : null}
                        </strong>
                        <small>{c.contactEmail || c.department || "—"}</small>
                      </div>
                    </div>
                  </td>
                  {visible("clientName") ? (
                    <td className="hide-sm">
                      {c.clientName ? (
                        <span className="ct-co">
                          <Logo item={logo} size={30} />
                          <span>
                            <strong>{c.clientName}</strong>
                            <small>{c.designation || "—"}</small>
                          </span>
                        </span>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                  ) : null}
                  {visible("designation") ? <td className="hide-md">{c.designation || <span className="muted">—</span>}</td> : null}
                  {visible("contactEmail") ? (
                    <td className="hide-md">
                      {c.contactEmail ? (
                        canSendEmail ? (
                          <a href={`mailto:${c.contactEmail}`} onClick={(e) => e.stopPropagation()}>
                            {c.contactEmail}
                          </a>
                        ) : (
                          c.contactEmail
                        )
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                  ) : null}
                  {visible("contactNo") ? (
                    <td className="hide-md nowrap">
                      {c.contactNo || c.mobile ? (
                        <a href={`tel:${c.contactNo || c.mobile}`} onClick={(e) => e.stopPropagation()}>
                          {c.contactNo || c.mobile}
                        </a>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                  ) : null}
                  {visible("type") ? (
                    <td>
                      <Chip tone={STATUS_TONE[c.type]} dot>
                        {STATUS_LABEL[c.type] ?? c.type}
                      </Chip>
                    </td>
                  ) : null}
                  {visible("owner") ? (
                    <td className="hide-md">
                      {c.assignedToName ? (
                        <span className="ct-owner" data-tip={c.assignedToName}>
                          <Avatar name={c.assignedToName} hue={hueOf(c.assignedToName)} size={28} />
                        </span>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                  ) : null}
                  {visible("authority") ? (
                    <td className="hide-sm">
                      {score ? (
                        <span className="ct-score" data-tip={c.roleInBuyingProcess || undefined}>
                          <Progress value={score * 20} color={authorityColor(score)} thin />
                          <b>{score}</b>
                        </span>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                  ) : null}
                  {visible("dealValue") ? <td className="num hide-md">{value ? usd(value) : "—"}</td> : null}
                  {visible("lastContacted") ? (
                    <td className={cx("hide-md nowrap", !overdue && "muted")} style={overdue ? { color: "var(--red)", fontWeight: 650 } : undefined}>
                      <span data-tip={overdue ? "Overdue — no contact in 30+ days" : undefined}>{lastContactedLabel(c, now)}</span>
                    </td>
                  ) : null}
                  <td className="td-menu" onClick={(e) => e.stopPropagation()}>
                    {rowMenu(c)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  const pageSizeSelect = (
    <Select
      value={pageSize}
      onChange={(v: number) => {
        setPageSize(v);
        setPage(0);
      }}
      label="Rows per page"
      options={PAGE_SIZES.map((n) => ({ value: n, label: `${n} / page` }))}
    />
  );

  return (
    <div className="pl-tpl" onTouchStart={handlers.onTouchStart} onTouchMove={handlers.onTouchMove} onTouchEnd={handlers.onTouchEnd}>
      <PullToRefreshIndicator pullDistance={pullDistance} isRefreshing={isRefreshing} />
      <div className={cx("main quick", settled && "settled")} style={{ "--base": "0ms", "--stagger": 0.32, paddingBottom: 34 }}>
        <div className="contacts">
          <PageHead title="Contacts" sub="Everyone you sell to in one place — the people, their companies and how each relationship stands.">
            <button type="button" className="btn outline" onClick={exportCurrent}>
              <Icon name="download" size={17} /> {isMobile ? "Export" : "Export CSV"}
            </button>
            {canCreateContacts ? (
              <button type="button" className="btn accent" onClick={openAddDialog}>
                <Icon name="userPlus" size={17} /> {isMobile ? "Add" : "Add contact"}
              </button>
            ) : null}
          </PageHead>

          <div className="ct-tabs rv" style={{ "--i": 4 }}>
            <Segmented items={tabs} value={tab} onChange={setTab} label="Contacts view" />
            {tab === "people" && company ? (
              <button type="button" className="filter-chip" onClick={() => setCompany("")}>
                <Logo item={logoOf(companyName(company))} size={22} />
                {companyName(company)}
                <Icon name="close" size={13} stroke={2.4} />
              </button>
            ) : null}
          </div>

          {isOffline && contacts.length > 0 ? <Notice tone="amber">You&apos;re offline. Showing the latest loaded contact data.</Notice> : null}
          {loadCapped ? <Notice tone="amber">Showing the first {contacts.length.toLocaleString()} contacts. Search and filters only cover these.</Notice> : null}

          {tab === "people" ? (
            <div key="people" className="ct-people">
              <PeopleKpis contacts={contacts} companies={companyCount} now={now} />

              <Card className="ct-table-card" d={460}>
                <div className="toolbar rv" style={{ "--i": 0 }}>
                  <SearchInput value={searchTerm} onChange={reset(setSearchTerm)} placeholder="Search name, email, company…" />
                  <span className="grow" />
                  <Select value={owner} onChange={reset(setOwner)} options={ownerOptions} label="Owner" />
                  <Select
                    value={sortConfig?.key ?? ""}
                    onChange={(key: string) => {
                      setSortConfig(key ? { key: key as SortKey, direction: SORT_FIRST_DIR[key] ?? "asc" } : null);
                      setPage(0);
                    }}
                    options={SORTS}
                    icon="sort"
                    label="Sort"
                    align="end"
                  />
                  {!isMobile && viewMode === "table" ? (
                    <ColumnsButton columns={columns} onToggle={(key) => setColumns((prev) => prev.map((c) => (c.key === key ? { ...c, visible: !c.visible } : c)))} />
                  ) : null}
                  {!isMobile ? (
                    <Segmented
                      iconOnly
                      size="sm"
                      label="Layout"
                      value={viewMode}
                      onChange={setViewMode}
                      items={[
                        { value: "table", label: "Table view", icon: "list" },
                        { value: "grid", label: "Card view", icon: "grid" },
                      ]}
                    />
                  ) : null}
                  <button type="button" className="icon-btn" onClick={fetchContacts} disabled={isLoading} aria-label="Refresh contacts" data-tip="Refresh">
                    <Icon name="refresh" size={18} />
                  </button>
                </div>
                <div className="ct-status rv" style={{ "--i": 1 }}>
                  <Segmented
                    size="sm"
                    label="Type"
                    value={filterType}
                    onChange={reset(setFilterType)}
                    items={[{ value: "all", label: "All", count: scoped.length }, ...STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s], count: counts[s] }))]}
                  />
                  {hasFilters ? (
                    <button type="button" className="btn sm soft" style={{ marginLeft: 10 }} onClick={clearFilters}>
                      <Icon name="close" size={14} /> Clear
                    </button>
                  ) : null}
                </div>

                {live.size ? (
                  <div className="bulkbar">
                    <Checkbox checked mixed={!allOn} onChange={() => setSelected([])} label="Clear selection" />
                    <span className="grow">{live.size} selected</span>
                    {canUpdateContacts ? (
                      <Select
                        value=""
                        onChange={(s: string) => s && setTypeFor(chosen, s)}
                        align="end"
                        label="Change type"
                        options={[{ value: "", label: "Change type", icon: "tag" }, ...STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))]}
                      />
                    ) : null}
                    <button type="button" className="btn sm outline" onClick={() => exportPeople(chosen, "contacts-selected")}>
                      <Icon name="download" size={15} /> Export
                    </button>
                    {canDeleteContacts ? (
                      <button type="button" className="btn sm danger" onClick={() => setToDelete(chosen)}>
                        <Icon name="trash" size={15} /> Delete
                      </button>
                    ) : null}
                  </div>
                ) : null}

                {body}

                {rows.length && filtered.length > pageSize ? (
                  <div className="pager">
                    <span>
                      Showing <b>{from}</b>–<b>{to}</b> of <b>{filtered.length}</b> {!isMobile ? pageSizeSelect : null}
                    </span>
                    <div className="pager-btns">
                      <button type="button" className="icon-btn sm" disabled={cur === 0} onClick={() => setPage(cur - 1)} aria-label="Previous page">
                        <Icon name="chevLeft" size={17} />
                      </button>
                      {pageWindow(cur, pages).map((p, i) =>
                        p === null ? (
                          <span key={`gap-${i}`} className="pg" aria-hidden="true">
                            …
                          </span>
                        ) : (
                          <button key={p} type="button" className={cx("pg", p === cur && "on")} onClick={() => setPage(p)} aria-current={p === cur ? "page" : undefined}>
                            {p + 1}
                          </button>
                        ),
                      )}
                      <button type="button" className="icon-btn sm" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)} aria-label="Next page">
                        <Icon name="chevRight" size={17} />
                      </button>
                    </div>
                  </div>
                ) : rows.length ? (
                  <div className="pager">
                    <span>
                      {filtered.length} contact{filtered.length === 1 ? "" : "s"}
                      {sum(filtered.map(dealValueOf)) ? ` · ${compact(sum(filtered.map(dealValueOf)))} in linked deals` : ""}
                    </span>
                    {!isMobile && filtered.length > PAGE_SIZES[0] ? pageSizeSelect : null}
                  </div>
                ) : null}
              </Card>
            </div>
          ) : (
            <Companies key="companies" companies={clients} contacts={contacts} deals={deals} highlight={highlight} onPick={pickCompany} />
          )}
        </div>
      </div>

      {isMobile && canCreateContacts ? (
        <button type="button" onClick={openAddDialog} className="mobile-create-fab btn accent" aria-label="Add Contact" style={{ position: "fixed", right: 18, bottom: 88, width: 56, height: 56, borderRadius: 18, padding: 0, zIndex: 40 }}>
          <Icon name="userPlus" size={22} />
        </button>
      ) : null}

      {shownContact ? (
        <ContactDrawer
          open={Boolean(viewingContact)}
          contact={shownContact}
          dealsById={dealsById}
          lastContactedLabel={lastContactedLabel(shownContact, now)}
          canUpdate={canUpdateContacts}
          canDelete={canDeleteContacts}
          canSendEmail={canSendEmail}
          canViewEmails={canViewEmails}
          canViewDeals={canViewDeals}
          canCreateDeals={canCreateDeals}
          onClose={closeDetail}
          onEmail={() => handleSendEmail(shownContact)}
          onCall={() => handleCall(shownContact)}
          onEdit={() => openEditDialog(shownContact)}
          onDelete={() => setToDelete([shownContact])}
          onSetType={(type) => setTypeFor([shownContact], type)}
          onNotify={(title, description) => toast({ title, description })}
          go={(path) => {
            closeDetail();
            navigate(path);
          }}
        />
      ) : null}

      {(editingContact ? canUpdateContacts : canCreateContacts) ? (
        <ContactDialog
          isOpen={contactDialogOpen}
          onClose={() => {
            setContactDialogOpen(false);
            setEditingContact(null);
          }}
          onSubmit={editingContact ? handleUpdateContact : handleAddContact}
          contact={editingContact}
          clients={clients}
          deals={deals}
          employees={employees}
        />
      ) : null}

      {canDeleteContacts && toDelete.length ? (
        <Modal
          open
          onClose={() => !isDeleting && setToDelete([])}
          title={toDelete.length > 1 ? `Delete ${toDelete.length} contacts` : "Delete contact"}
          sub="This can't be undone."
          icon="trash"
          width={440}
          footer={
            <>
              <button type="button" className="btn soft" disabled={isDeleting} onClick={() => setToDelete([])}>
                Cancel
              </button>
              <button type="button" className="btn danger" disabled={isDeleting} onClick={handleDelete}>
                <Icon name="trash" size={16} /> {isDeleting ? "Deleting…" : toDelete.length > 1 ? `Delete ${toDelete.length}` : "Delete contact"}
              </button>
            </>
          }
        >
          {toDelete.length === 1 ? (
            <p>
              Are you sure you want to delete <b>{toDelete[0].contactPerson}</b>?
            </p>
          ) : toDelete.length > 1 ? (
            <p>
              Are you sure you want to delete the <b>{toDelete.length}</b> selected contacts?
            </p>
          ) : null}
        </Modal>
      ) : null}
    </div>
  );
};

export default ClientContactListPage;
