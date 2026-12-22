import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Link, useSearchParams } from "react-router-dom";
import { Building2, ExternalLink, Loader2, Mail, Pencil, Phone, Plus, Search, Trash2, Users, X, RefreshCw } from "lucide-react";
import TplIcon from "@/components/planora/tpl/Icon";
import { Avatar as TAvatar, Card, Chip, Empty, Menu, PageHead, SearchInput, Segmented, Select as TSelect } from "@/components/planora/tpl/ui";
import { hueOf } from "@/components/planora/tpl/format";
import { KpiRow, TONE_COLOR, TplLoading, TplPage, TplPager } from "./Leads/tpl-kit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/use-toast";
import AddressAutocompleteInput from "@/components/address/AddressAutocompleteInput";
import api from "@/lib/axios";
import { loadOrganizationLinks, organizationRecordUrl, type OrganizationLink, type OrganizationLinkErrors } from "./organization-links";
import {
  createClient,
  deleteClient,
  getAllClients,
  getClientById,
  updateClient,
  type ClientEntity,
} from "@/features/clients";
import { getEmployees } from "@/features/users";
import { getPhoneError, isValidEmailAddress, PHONE_PLACEHOLDER } from "@contracts/contact";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { FormSection } from "@/components/ui/form-section";
import { resolveClientLogoUrl } from "@/features/clients/services/clients-service";

type Organization = ClientEntity & {
  id: string;
  clientLogo?: string | null;
  clientName: string;
  primaryEmail: string;
  primaryPhone: string;
  status: string;
  contactsCount?: number;
  projectsCount?: number;
  invoiceRevenue?: number;
  createdAt?: string;
  updatedAt?: string;
};

type OrgForm = {
  clientName: string;
  clientLogo: string;
  website: string;
  noOfEmployees: string;
  currency: string;
  exchangeRate: string;
  annualRevenue: string;
  industry: string;
  territory: string;
  organizationAddress: string;
  streetAddress: string;
  city: string;
  province: string;
  postalCode: string;
  country: string;
  primaryEmail: string;
  primaryPhone: string;
  status: string;
  lifecycleStage: string;
  assignedOwner: string;
  leadSource: string;
  clientCategory: string;
  tags: string;
  internalNotes: string;
  preferredContactMethod: string;
};

const employeeRanges = ["1-10", "11-50", "51-200", "201-500", "501-1000", "1000+"];
const industries = ["Technology", "Manufacturing", "Consulting", "Financial Services", "Advertising", "Telecommunications", "Healthcare", "Construction", "Retail", "Other"];
const territories = ["Canada", "United States", "North America", "Europe", "APAC", "Global", "Other"];

const emptyForm: OrgForm = {
  clientName: "",
  clientLogo: "",
  website: "",
  noOfEmployees: "1-10",
  currency: "CAD",
  exchangeRate: "1",
  annualRevenue: "",
  industry: "",
  territory: "",
  organizationAddress: "",
  streetAddress: "",
  city: "",
  province: "",
  postalCode: "",
  country: "Canada",
  primaryEmail: "",
  primaryPhone: "",
  status: "ACTIVE",
  lifecycleStage: "PROSPECT",
  assignedOwner: "",
  leadSource: "",
  clientCategory: "Prospect",
  tags: "",
  internalNotes: "",
  preferredContactMethod: "",
};

/** True when Intl accepts the code (e.g. "CAD"); "CA" or "C$" would throw a RangeError. */
const isValidCurrencyCode = (code: string) => {
  if (!/^[A-Z]{3}$/.test(code)) return false;
  try {
    new Intl.NumberFormat("en-CA", { style: "currency", currency: code });
    return true;
  } catch {
    return false;
  }
};

const formatCurrency = (value?: number | string | null, currency = "CAD") => {
  const amount = Number(value || 0);
  const code = String(currency || "").trim().toUpperCase();
  // A bad stored code must never crash the list, cards or detail view.
  return new Intl.NumberFormat("en-CA", { style: "currency", currency: isValidCurrencyCode(code) ? code : "CAD", maximumFractionDigits: 0 }).format(amount);
};

const humanizeColumn = (column: string) => {
  const spaced = column.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

const MONEY_COLUMNS = new Set(["contractValue", "total", "amountDue", "amount"]);
const DATE_COLUMNS = /(At|Date|Time|Until)$/;

/** Readable value for a linked-record cell: dates, money, enums and nested objects. */
const formatLinkedCell = (column: string, value: unknown, row: Record<string, unknown>): string => {
  if (value === null || value === undefined || value === "") return "-";
  if (MONEY_COLUMNS.has(column) && Number.isFinite(Number(value))) {
    return formatCurrency(Number(value), String(row.currency || "CAD"));
  }
  if (DATE_COLUMNS.test(column) && typeof value === "string") {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
      const hasTime = /Time$|At$/.test(column);
      return hasTime
        ? date.toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" })
        : date.toLocaleDateString("en-CA", { dateStyle: "medium" });
    }
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const label = obj.name ?? obj.title ?? obj.label ?? ([obj.firstName, obj.lastName].filter(Boolean).join(" ") || undefined);
    return label ? String(label) : "-";
  }
  if (typeof value === "string" && /^[A-Z][A-Z0-9_]+$/.test(value)) {
    const words = value.toLowerCase().replace(/_/g, " ");
    return words.charAt(0).toUpperCase() + words.slice(1);
  }
  return String(value);
};

const cleanWebsite = (website?: string | null) => {
  if (!website) return "";
  return website.replace(/^(https?:\/\/)?(www\.)?/i, "");
};

const withProtocol = (website?: string | null) => {
  if (!website) return "";
  return /^https?:\/\//i.test(website) ? website : `https://${website}`;
};

const formattedOrganizationAddress = (value: Partial<OrgForm> | Organization) => {
  const structured = [value.streetAddress, value.city, value.province, value.postalCode, value.country]
    .map((part) => String(part || "").trim())
    .filter(Boolean)
    .join(", ");
  return structured || String(value.organizationAddress || "").trim();
};

const mapOrganization = (item: any): Organization => ({
  ...item,
  id: String(item.id),
  clientName: item.clientName || item.organizationName || item.companyName || "Untitled Organization",
  primaryEmail: item.primaryEmail || "",
  primaryPhone: item.primaryPhone || "",
  status: item.status || "ACTIVE",
  contactsCount: item.contactsCount || 0,
  projectsCount: item.projectsCount || 0,
});

function OrganizationStatCard({
  title,
  value,
  Icon,
  color = "hsl(var(--primary))",
  delay = 0,
}: {
  title: string;
  value: string | number;
  Icon: any;
  color?: string;
  delay?: number;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay }}
      whileHover={{ y: -4 }}
      className="group rounded-2xl border border-border bg-card p-5 transition-all hover:border-primary hover:shadow-md"
    >
      <div className="flex items-start justify-between">
        <div>
          <p className="mb-1 text-sm text-muted-foreground">{title}</p>
          <p className="text-xl font-bold text-foreground sm:text-2xl">
            {typeof value === "number" ? value.toLocaleString() : value}
          </p>
        </div>
        <div
          className="flex h-12 w-12 items-center justify-center rounded-md"
          style={{ backgroundColor: `${color}15` }}
        >
          <Icon size={22} style={{ color }} />
        </div>
      </div>
    </motion.div>
  );
}

export default function OrganizationsPage() {
  const { toast } = useToast();
  const canCreate = useCanPerformAction("clients", "create");
  const canUpdate = useCanPerformAction("clients", "update");
  const canDelete = useCanPerformAction("clients", "delete");
  const [searchParams, setSearchParams] = useSearchParams();
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [industryFilter, setIndustryFilter] = useState("ALL");
  const [territoryFilter, setTerritoryFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formErrors, setFormErrors] = useState<Partial<Record<"clientName" | "primaryEmail" | "primaryPhone" | "currency", string>>>({});
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Organization | null>(null);
  const [viewing, setViewing] = useState<Organization | null>(null);
  const [deals, setDeals] = useState<any[]>([]);
  const [contacts, setContacts] = useState<any[]>([]);
  const [leads, setLeads] = useState<any[]>([]);
  const [tasks, setTasks] = useState<any[]>([]);
  const [meetings, setMeetings] = useState<any[]>([]);
  const [proposals, setProposals] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [emails, setEmails] = useState<any[]>([]);
  const [employeeOptions, setEmployeeOptions] = useState<{ value: string; label: string }[]>([]);
  const [linkedLoading, setLinkedLoading] = useState(false);
  const [linkedForId, setLinkedForId] = useState("");
  const [linkedErrors, setLinkedErrors] = useState<OrganizationLinkErrors>({});
  const [linkedRefresh, setLinkedRefresh] = useState(0);
  const [form, setForm] = useState<OrgForm>(emptyForm);
  /* The form as it was when the dialog opened; closing with changes asks first (UX-227). */
  const formBaselineRef = useRef<string>(JSON.stringify(emptyForm));
  const [orgPage, setOrgPage] = useState(1);
  const [view, setView] = useState<"list" | "grid">("list");
  const linkedCountsReady = !linkedLoading && linkedForId === viewing?.id;
  const linkedTableState = (resource: OrganizationLink) => ({
    loading: !linkedCountsReady,
    error: linkedErrors[resource] ? `Could not load linked ${resource}. Access may be unavailable.` : undefined,
    onRetry: () => setLinkedRefresh((value) => value + 1),
  });

  const loadOrganizations = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getAllClients();
      setOrganizations((data || []).map(mapOrganization));
      setLoadError(null);
    } catch (error: any) {
      const message = error?.response?.data?.message || "Failed to load organizations";
      setLoadError(message);
      toast({ title: "Error", description: message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  const filtered = useMemo(() => {
    let result = organizations;
    
    if (statusFilter !== "ALL") {
      result = result.filter((org) => org.status === statusFilter);
    }
    if (industryFilter !== "ALL") {
      result = result.filter((org) => org.industry === industryFilter);
    }
    if (territoryFilter !== "ALL") {
      result = result.filter((org) => org.territory === territoryFilter);
    }

    const q = search.trim().toLowerCase();
    if (!q) return result;
    return result.filter((org) =>
      [org.clientName, org.website, org.industry, org.territory, org.primaryEmail]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(q)),
    );
  }, [organizations, search, statusFilter, industryFilter, territoryFilter]);

  const uniqueIndustries = useMemo(() => Array.from(new Set(organizations.map((org) => org.industry).filter(Boolean))).sort(), [organizations]);
  const uniqueTerritories = useMemo(() => Array.from(new Set(organizations.map((org) => org.territory).filter(Boolean))).sort(), [organizations]);

  const hasActiveFilters = Boolean(search) || statusFilter !== "ALL" || industryFilter !== "ALL" || territoryFilter !== "ALL";

  const stats = useMemo(() => ({
    total: organizations.length,
    active: organizations.filter((org) => org.status === "ACTIVE").length,
    revenue: organizations.reduce((sum, org) => sum + Number(org.invoiceRevenue || 0), 0),
    contacts: organizations.reduce((sum, org) => sum + Number(org.contactsCount || 0), 0),
  }), [organizations]);

  useEffect(() => {
    loadOrganizations();
    getEmployees()
      .then((employees: any[]) => {
        setEmployeeOptions(employees.map((employee: any) => ({
          value: String(employee.id),
          label: `${employee.user?.firstName || employee.firstName || ""} ${employee.user?.lastName || employee.lastName || ""}`.trim() || String(employee.id),
        })));
      })
      .catch(() => setEmployeeOptions([]));
  }, [loadOrganizations]);

  const linkedOrganizationId = searchParams.get("organizationId");
  useEffect(() => {
    if (!linkedOrganizationId || loading || viewing?.id === linkedOrganizationId) return;

    const loadedOrganization = organizations.find((organization) => organization.id === linkedOrganizationId);
    if (loadedOrganization) {
      setViewing(loadedOrganization);
      return;
    }

    let cancelled = false;
    getClientById(linkedOrganizationId)
      .then((organization) => {
        if (!cancelled) setViewing(mapOrganization(organization));
      })
      .catch((error: any) => {
        if (cancelled) return;
        toast({
          title: "Organization not found",
          description: error?.response?.data?.message || "The linked organization is unavailable or you do not have access.",
          variant: "destructive",
        });
        const next = new URLSearchParams(searchParams);
        next.delete("organizationId");
        setSearchParams(next, { replace: true });
      });

    return () => { cancelled = true; };
  }, [linkedOrganizationId, loading, organizations, searchParams, setSearchParams, toast, viewing?.id]);

  useEffect(() => {
    if (!viewing) return;
    let active = true;
    setLinkedLoading(true);
    setLinkedForId("");
    setLinkedErrors({});
    setDeals([]);
    setContacts([]);
    setLeads([]);
    setTasks([]);
    setMeetings([]);
    setProposals([]);
    setInvoices([]);
    setEmails([]);
    void loadOrganizationLinks(viewing.id).then(({ data, errors }) => {
      if (!active) return;
      setDeals(data.deals);
      setContacts(data.contacts);
      setLeads(data.leads);
      setTasks(data.tasks);
      setMeetings(data.meetings);
      setProposals(data.proposals);
      setInvoices(data.invoices);
      setEmails(data.emails);
      setLinkedErrors(errors);
      setLinkedForId(viewing.id);
    }).catch(() => {
      if (!active) return;
      setLinkedErrors({ deals: true, contacts: true, leads: true, tasks: true, meetings: true, proposals: true, invoices: true, emails: true });
      setLinkedForId(viewing.id);
    }).finally(() => {
      if (active) setLinkedLoading(false);
    });
    return () => { active = false; };
  }, [viewing, linkedRefresh]);

  function openCreate() {
    setEditing(null);
    setForm(emptyForm);
    formBaselineRef.current = JSON.stringify(emptyForm);
    setFormErrors({});
    setModalOpen(true);
  }

  /* The top bar's "Add Organization" action. */
  useEffect(() => {
    const onCreate = () => {
      if (!canCreate) {
        toast({ title: "Access denied", description: "You do not have permission to create organizations.", variant: "destructive" });
        return;
      }
      openCreate();
    };
    window.addEventListener("zodo:organizations-create", onCreate);
    return () => window.removeEventListener("zodo:organizations-create", onCreate);
  });

  function openEdit(org: Organization) {
    setEditing(org);
    const nextForm: OrgForm = {
      clientName: org.clientName || "",
      clientLogo: String(org.clientLogo || ""),
      website: String(org.website || ""),
      noOfEmployees: String(org.noOfEmployees || "1-10"),
      currency: String(org.currency || "CAD"),
      exchangeRate: String(org.exchangeRate || "1"),
      annualRevenue: org.annualRevenue ? String(org.annualRevenue) : "",
      industry: String(org.industry || ""),
      territory: String(org.territory || ""),
      organizationAddress: String(org.organizationAddress || ""),
      streetAddress: String(org.streetAddress || org.organizationAddress || ""),
      city: String(org.city || ""),
      province: String(org.province || ""),
      postalCode: String(org.postalCode || ""),
      country: String(org.country || "Canada"),
      primaryEmail: org.primaryEmail || "",
      primaryPhone: org.primaryPhone || "",
      status: org.status || "ACTIVE",
      lifecycleStage: String((org as any).lifecycleStage || "PROSPECT"),
      assignedOwner: String((org as any).assignedOwner?.id || ""),
      leadSource: String(org.leadSource || ""),
      clientCategory: String(org.clientCategory || "Prospect"),
      tags: Array.isArray((org as any).tags) ? (org as any).tags.join(", ") : String((org as any).tags || ""),
      internalNotes: String((org as any).internalNotes || ""),
      preferredContactMethod: String((org as any).preferredContactMethod || ""),
    };
    setForm(nextForm);
    formBaselineRef.current = JSON.stringify(nextForm);
    setFormErrors({});
    setModalOpen(true);
  }

  /* Escape, an outside click, the X and Cancel all come through here. */
  async function requestCloseModal() {
    if (saving) return;
    if (JSON.stringify(form) !== formBaselineRef.current) {
      const discard = await confirmDialog(
        editing ? "Close without saving? Your changes to this organization will be lost." : "Close without saving? The details you entered for this organization will be lost.",
        { title: "Discard unsaved changes?", confirmLabel: "Discard changes", cancelLabel: "Keep editing" },
      );
      if (!discard) return;
    }
    setModalOpen(false);
  }

  async function saveOrganization() {
    const errors: typeof formErrors = {};
    if (!form.clientName.trim()) errors.clientName = "Organization name is required.";
    if (!form.primaryEmail.trim()) errors.primaryEmail = "Primary email is required.";
    else if (!isValidEmailAddress(form.primaryEmail)) errors.primaryEmail = "Enter a valid email address.";
    // Same browser-side format check as leads and contacts, before the server's 422 (NEW-055).
    const phoneError = getPhoneError(form.primaryPhone, "Primary phone", { required: true });
    if (phoneError) errors.primaryPhone = phoneError;
    const currencyCode = form.currency.trim().toUpperCase();
    if (currencyCode && !isValidCurrencyCode(currencyCode)) errors.currency = "Use a 3-letter currency code, e.g. CAD or USD.";
    setFormErrors(errors);
    if (Object.keys(errors).length) {
      toast({ title: "Missing details", description: "Fix the highlighted fields and try again.", variant: "destructive" });
      return;
    }

    setSaving(true);
    const payload = {
      clientName: form.clientName.trim(),
      companyName: form.clientName.trim(),
      clientType: "BUSINESS",
      primaryEmail: form.primaryEmail.trim(),
      primaryPhone: form.primaryPhone.trim(),
      status: form.status,
      lifecycleStage: form.lifecycleStage,
      assignedOwner: form.assignedOwner || null,
      // An uploaded logo ("/uploads/…" path) is managed on the organization page; leave it as is.
      ...(form.clientLogo.trim().startsWith("/uploads/") ? {} : { clientLogo: form.clientLogo.trim() || null }),
      website: form.website.trim() || null,
      noOfEmployees: form.noOfEmployees,
      currency: form.currency.trim().toUpperCase() || "CAD",
      exchangeRate: Number(form.exchangeRate || 1),
      annualRevenue: form.annualRevenue ? Number(form.annualRevenue) : null,
      industry: form.industry || null,
      territory: form.territory || null,
      organizationAddress: formattedOrganizationAddress(form) || null,
      streetAddress: form.streetAddress.trim() || null,
      city: form.city.trim() || null,
      province: form.province.trim() || null,
      postalCode: form.postalCode.trim() || null,
      country: form.country.trim() || null,
      leadSource: form.leadSource || null,
      clientCategory: form.clientCategory || null,
      tags: form.tags.split(",").map((tag) => tag.trim()).filter(Boolean),
      internalNotes: form.internalNotes.trim() || null,
      preferredContactMethod: form.preferredContactMethod || null,
    };

    try {
      if (editing) {
        await updateClient(editing.id, payload);
        toast({ title: "Updated", description: "Organization updated successfully." });
      } else {
        await createClient(payload);
        toast({ title: "Created", description: "Organization created successfully." });
      }
      setModalOpen(false);
      await loadOrganizations();
    } catch (error: any) {
      toast({ title: "Error", description: error?.response?.data?.message || "Failed to save organization", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  async function removeOrganization(org: Organization) {
    if (!(await confirmDialog(`Delete ${org.clientName}? This cannot be undone.`))) return;
    try {
      await deleteClient(org.id);
      setOrganizations((prev) => prev.filter((item) => item.id !== org.id));
      toast({ title: "Deleted", description: "Organization deleted successfully." });
    } catch (error: any) {
      toast({ title: "Error", description: error?.response?.data?.message || "Failed to delete organization", variant: "destructive" });
    }
  }

  const ORG_STATUS_TONE: Record<string, string> = { ACTIVE: "green", PROSPECT: "blue", INACTIVE: "muted", CHURNED: "red" };
  const ORG_PAGE_SIZE = view === "grid" ? 12 : 15;
  const orgPages = Math.max(1, Math.ceil(filtered.length / ORG_PAGE_SIZE));
  const currentOrgPage = Math.min(orgPage, orgPages);
  const pageOrgs = filtered.slice((currentOrgPage - 1) * ORG_PAGE_SIZE, currentOrgPage * ORG_PAGE_SIZE);
  const clearAllFilters = () => { setSearch(""); setStatusFilter("ALL"); setIndustryFilter("ALL"); setTerritoryFilter("ALL"); };
  const orgLogo = (org: Organization, size: number) =>
    org.clientLogo ? (
      <span className="avatar" style={{ width: size, height: size, overflow: "hidden", borderRadius: 12 }}>
        <img src={resolveClientLogoUrl(String(org.clientLogo))} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      </span>
    ) : (
      <TAvatar name={org.clientName} hue={hueOf(org.clientName)} size={size} />
    );

  return (
    <TplPage root="lp-page organizations-page" testId="organizations-page">
        <PageHead eyebrow="Accounts" title="Organizations" sub="Every company you sell to, with its contacts, deals and invoices.">
          <button type="button" className="btn outline" onClick={loadOrganizations}>
            <TplIcon name="refresh" size={16} /> Refresh
          </button>
          {canCreate ? (
            <button type="button" className="btn accent" onClick={openCreate}>
              <TplIcon name="plus" size={17} stroke={2.4} /> Create Organization
            </button>
          ) : null}
        </PageHead>

        <KpiRow
          cards={[
            { id: "orgs", label: "Organizations", icon: "building", value: stats.total, note: `${filtered.length} in view`, color: "var(--accent)" },
            { id: "active", label: "Active", icon: "users", value: stats.active, note: "Active accounts", color: "var(--green)", ring: stats.total ? stats.active / stats.total : 0 },
            { id: "revenue", label: "Invoice Revenue", icon: "dollar", value: stats.revenue, fmt: (n) => formatCurrency(n), note: "Invoiced to date", color: "var(--amber)" },
            { id: "contacts", label: "Contacts", icon: "user", value: stats.contacts, note: "Across all organizations", color: "var(--blue)" },
          ]}
        />

        <Card className="ct-table-card" d={240}>
          <div className="toolbar">
            <SearchInput value={search} onChange={(value: string) => { setSearch(value); setOrgPage(1); }} placeholder="Search organizations, website, email..." />
            <span className="grow" />
            <TSelect
              value={statusFilter}
              onChange={(value: string) => { setStatusFilter(value); setOrgPage(1); }}
              label="Status"
              options={[
                { value: "ALL", label: "All Statuses" },
                { value: "ACTIVE", label: "Active" },
                { value: "PROSPECT", label: "Prospect" },
                { value: "INACTIVE", label: "Inactive" },
                { value: "CHURNED", label: "Churned" },
              ]}
            />
            <TSelect
              value={industryFilter}
              onChange={(value: string) => { setIndustryFilter(value); setOrgPage(1); }}
              label="Industry"
              icon="briefcase"
              options={[{ value: "ALL", label: "All Industries" }, ...uniqueIndustries.map((ind) => ({ value: String(ind), label: String(ind) }))]}
            />
            <TSelect
              value={territoryFilter}
              onChange={(value: string) => { setTerritoryFilter(value); setOrgPage(1); }}
              label="Territory"
              icon="globe"
              align="right"
              options={[{ value: "ALL", label: "All Territories" }, ...uniqueTerritories.map((terr) => ({ value: String(terr), label: String(terr) }))]}
            />
            <Segmented
              size="sm"
              iconOnly
              label="View"
              value={view}
              onChange={(value: "list" | "grid") => { setView(value); setOrgPage(1); }}
              items={[
                { value: "list", label: "List", icon: "list" },
                { value: "grid", label: "Cards", icon: "grid" },
              ]}
            />
          </div>

          {/* Active Filter Chips */}
          {hasActiveFilters && (
            <div className="lp-chips">
              <span className="muted" style={{ fontSize: 12.5 }}>Active filters:</span>
              {search && (
                <button type="button" className="filter-chip" onClick={() => setSearch("")}>
                  "{search}" <TplIcon name="close" size={12} />
                </button>
              )}
              {statusFilter !== "ALL" && (
                <button type="button" className="filter-chip" onClick={() => setStatusFilter("ALL")}>
                  Status: {statusFilter.charAt(0) + statusFilter.slice(1).toLowerCase()} <TplIcon name="close" size={12} />
                </button>
              )}
              {industryFilter !== "ALL" && (
                <button type="button" className="filter-chip" onClick={() => setIndustryFilter("ALL")}>
                  Industry: {industryFilter} <TplIcon name="close" size={12} />
                </button>
              )}
              {territoryFilter !== "ALL" && (
                <button type="button" className="filter-chip" onClick={() => setTerritoryFilter("ALL")}>
                  Territory: {territoryFilter} <TplIcon name="close" size={12} />
                </button>
              )}
              <button type="button" className="link-btn" onClick={clearAllFilters}>
                Clear all
              </button>
            </div>
          )}

          {loading ? (
            <TplLoading rows={5} />
          ) : loadError && !organizations.length ? (
            <Empty
              icon="building"
              title="Could not load organizations."
              body={loadError}
              action={<button type="button" className="btn outline sm" onClick={() => void loadOrganizations()}><TplIcon name="refresh" size={14} /> Retry</button>}
            />
          ) : !filtered.length ? (
            <Empty icon="building" title="No organizations found." body={hasActiveFilters ? "Try clearing the filters." : "Create your first organization to start tracking accounts."} />
          ) : view === "grid" ? (
            <div className="co-grid lp-grid">
              {pageOrgs.map((org, index) => (
                <Card
                  key={org.id}
                  as="article"
                  className="co-card"
                  style={{ "--i": index, "--lc": TONE_COLOR[ORG_STATUS_TONE[org.status] || "muted"] }}
                  role="button"
                  tabIndex={0}
                  onClick={() => setViewing(org)}
                  onKeyDown={(event: React.KeyboardEvent) => {
                    if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
                    event.preventDefault();
                    setViewing(org);
                  }}
                >
                  <span className="co-band" />
                  <div className="co-top">
                    {orgLogo(org, 46)}
                    <div className="co-name">
                      <h4>{org.clientName}</h4>
                      <small>{org.website ? cleanWebsite(String(org.website)) : org.primaryEmail || "—"}</small>
                    </div>
                    {canUpdate || canDelete ? (
                      <span onClick={(event) => event.stopPropagation()}>
                        <Menu
                          icon="dotsV"
                          size={18}
                          label={`Actions for ${org.clientName}`}
                          items={[
                            { label: "View details", icon: "eye", run: () => setViewing(org) },
                            canUpdate ? { label: "Edit", icon: "edit", run: () => openEdit(org) } : null,
                            canDelete ? "divider" : null,
                            canDelete ? { label: "Delete", icon: "trash", tone: "danger", run: () => removeOrganization(org) } : null,
                          ].filter(Boolean)}
                        />
                      </span>
                    ) : null}
                  </div>
                  <div className="lp-chips" style={{ margin: "14px 0 0" }}>
                    <Chip tone={ORG_STATUS_TONE[org.status] || "muted"} dot>
                      {org.status.charAt(0) + org.status.slice(1).toLowerCase()}
                    </Chip>
                    {org.industry ? <Chip tone="muted">{String(org.industry)}</Chip> : null}
                  </div>
                  <dl className="co-stats">
                    <div>
                      <dt>Revenue</dt>
                      <dd>{formatCurrency(org.annualRevenue, String(org.currency || "CAD"))}</dd>
                    </div>
                    <div>
                      <dt>Employees</dt>
                      <dd>{org.noOfEmployees || "—"}</dd>
                    </div>
                    <div>
                      <dt>Contacts</dt>
                      <dd>{org.contactsCount || 0}</dd>
                    </div>
                    <div>
                      <dt>Projects</dt>
                      <dd>{org.projectsCount || 0}</dd>
                    </div>
                  </dl>
                  <div className="co-foot">
                    <span className="muted">{org.territory || "No territory"}</span>
                    <span className="muted">{org.primaryPhone || ""}</span>
                  </div>
                </Card>
              ))}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="table ct-table">
                <thead>
                  <tr>
                    <th>Organization</th>
                    <th className="hide-sm">Website</th>
                    <th className="hide-md">Industry</th>
                    <th className="hide-md">Employees</th>
                    <th className="num">Annual Revenue</th>
                    <th className="hide-sm">Territory</th>
                    <th>Status</th>
                    <th className="td-menu" aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {pageOrgs.map((org, index) => (
                    <tr key={org.id} className="click" style={{ "--i": index } as React.CSSProperties} onClick={() => setViewing(org)}>
                      <td className="td-person">
                        <div className="person">
                          {orgLogo(org, 38)}
                          <div>
                            <strong>{org.clientName}</strong>
                            <small>{org.primaryEmail || "-"}</small>
                          </div>
                        </div>
                      </td>
                      <td className="hide-sm" onClick={(event) => event.stopPropagation()}>
                        {org.website ? <a className="lp-link" href={withProtocol(String(org.website))} target="_blank" rel="noreferrer">{cleanWebsite(String(org.website))}</a> : <span className="muted">-</span>}
                      </td>
                      <td className="hide-md muted">{org.industry || "-"}</td>
                      <td className="hide-md muted">{org.noOfEmployees || "-"}</td>
                      <td className="num">{formatCurrency(org.annualRevenue, String(org.currency || "CAD"))}</td>
                      <td className="hide-sm muted">{org.territory || "-"}</td>
                      <td>
                        <Chip tone={ORG_STATUS_TONE[org.status] || "muted"} dot>
                          {org.status.charAt(0) + org.status.slice(1).toLowerCase()}
                        </Chip>
                      </td>
                      <td className="td-menu" onClick={(event) => event.stopPropagation()}>
                        <span className="lp-acts">
                          {canUpdate ? (
                            <button type="button" className="icon-btn sm" onClick={() => openEdit(org)} aria-label={`Edit ${org.clientName}`} data-tip="Edit">
                              <TplIcon name="edit" size={16} />
                            </button>
                          ) : null}
                          {canDelete ? (
                            <button type="button" className="icon-btn sm" onClick={() => removeOrganization(org)} aria-label={`Delete ${org.clientName}`} data-tip="Delete">
                              <TplIcon name="trash" size={16} />
                            </button>
                          ) : null}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {!loading && filtered.length ? (
            <TplPager
              page={currentOrgPage}
              pages={orgPages}
              onPage={setOrgPage}
              summary={
                <>
                  Showing <b>{(currentOrgPage - 1) * ORG_PAGE_SIZE + 1}–{Math.min(currentOrgPage * ORG_PAGE_SIZE, filtered.length)}</b> of <b>{filtered.length}</b> organizations
                </>
              }
            />
          ) : null}
        </Card>

      <Dialog open={modalOpen && (editing ? canUpdate : canCreate)} onOpenChange={(open) => { if (open) setModalOpen(true); else void requestCloseModal(); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto rounded-2xl p-0 sm:max-w-[760px]">
          <DialogHeader className="p-5 pb-0">
            <DialogTitle>{editing ? "Edit Organization" : "New Organization"}</DialogTitle>
            <DialogDescription>{editing ? "Update this account's details." : "Add a company account to the CRM."}</DialogDescription>
          </DialogHeader>
          <div className="px-5 py-4">
            <FormSection title="Company">
              <Field label="Organization Name" error={formErrors.clientName} required placeholder="e.g. Northwind Roofing" value={form.clientName} onChange={(value) => setForm((current) => ({ ...current, clientName: value }))} />
              <Field label="Website" placeholder="northwind.com" value={form.website} onChange={(value) => setForm((current) => ({ ...current, website: value }))} />
              <div className="space-y-2">
                <Label>Industry</Label>
                <Select value={form.industry} onValueChange={(value) => setForm({ ...form, industry: value })}>
                  <SelectTrigger className="h-11 rounded-md"><SelectValue placeholder="Select industry" /></SelectTrigger>
                  <SelectContent>{industries.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>No. of Employees</Label>
                <Select value={form.noOfEmployees} onValueChange={(value) => setForm({ ...form, noOfEmployees: value })}>
                  <SelectTrigger className="h-11 rounded-md"><SelectValue /></SelectTrigger>
                  <SelectContent>{employeeRanges.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <Field label="Annual Revenue" type="number" placeholder="0" value={form.annualRevenue} onChange={(value) => setForm((current) => ({ ...current, annualRevenue: value }))} />
              <Field label="Logo URL" placeholder="https://…/logo.png" value={form.clientLogo} onChange={(value) => setForm((current) => ({ ...current, clientLogo: value }))} />
            </FormSection>
            <FormSection title="Contact & address">
              <Field label="Primary Email" error={formErrors.primaryEmail} type="email" required placeholder="hello@company.com" value={form.primaryEmail} onChange={(value) => setForm((current) => ({ ...current, primaryEmail: value }))} />
              <Field label="Primary Phone" error={formErrors.primaryPhone} type="tel" required placeholder={PHONE_PLACEHOLDER} value={form.primaryPhone} onChange={(value) => setForm((current) => ({ ...current, primaryPhone: value }))} />
              <div className="space-y-2 md:col-span-2">
                <Label>Preferred Contact</Label>
                <Select value={form.preferredContactMethod || "none"} onValueChange={(value) => setForm({ ...form, preferredContactMethod: value === "none" ? "" : value })}>
                  <SelectTrigger className="h-11 rounded-md"><SelectValue placeholder="Select" /></SelectTrigger>
                  <SelectContent><SelectItem value="none">Not set</SelectItem><SelectItem value="Phone Call">Phone Call</SelectItem><SelectItem value="Email">Email</SelectItem><SelectItem value="Text">Text</SelectItem></SelectContent>
                </Select>
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label>Address</Label>
                <AddressAutocompleteInput
                  value={form.streetAddress}
                  onValueChange={(value) => setForm((current) => {
                    const next = { ...current, streetAddress: value };
                    return { ...next, organizationAddress: formattedOrganizationAddress(next) };
                  })}
                  onSelectAddress={(details) => setForm((current) => {
                    const next = {
                      ...current,
                      streetAddress: details.addressLine1 || current.streetAddress,
                      city: details.city || current.city,
                      province: details.state || current.province,
                      postalCode: details.postalCode || current.postalCode,
                      country: details.country || current.country || "Canada",
                    };
                    return {
                      ...next,
                      organizationAddress: details.formattedAddress || formattedOrganizationAddress(next),
                    };
                  })}
                  className="h-11 rounded-md border-border focus-visible:ring-primary/20"
                  iconClassName="text-muted-foreground"
                  placeholder="Start typing an address..."
                />
              </div>
              <Field label="City" value={form.city} onChange={(value) => setForm((current) => ({ ...current, city: value }))} />
              <Field label="State / Province" value={form.province} onChange={(value) => setForm((current) => ({ ...current, province: value }))} />
              <Field label="Postal Code" value={form.postalCode} onChange={(value) => setForm((current) => ({ ...current, postalCode: value }))} />
              <Field label="Country" value={form.country} onChange={(value) => setForm((current) => ({ ...current, country: value }))} />
            </FormSection>
            <FormSection title="Pipeline & ownership">
              <div className="space-y-2">
                <Label>Status</Label>
                <Select value={form.status} onValueChange={(value) => setForm({ ...form, status: value })}>
                  <SelectTrigger className="h-11 rounded-md"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="PROSPECT">Prospect</SelectItem><SelectItem value="ACTIVE">Active</SelectItem><SelectItem value="INACTIVE">Inactive</SelectItem><SelectItem value="CHURNED">Churned</SelectItem></SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Lifecycle</Label>
                <Select value={form.lifecycleStage} onValueChange={(value) => setForm({ ...form, lifecycleStage: value })}>
                  <SelectTrigger className="h-11 rounded-md"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PROSPECT">Prospect</SelectItem>
                    <SelectItem value="NEW_CUSTOMER">New Customer</SelectItem>
                    <SelectItem value="ONBOARDING">Onboarding</SelectItem>
                    <SelectItem value="ACTIVE">Customer</SelectItem>
                    <SelectItem value="AT_RISK">At Risk</SelectItem>
                    <SelectItem value="CHURNED">Inactive</SelectItem>
                    <SelectItem value="VIP">VIP</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Account Manager</Label>
                <Select value={form.assignedOwner || "unassigned"} onValueChange={(value) => setForm({ ...form, assignedOwner: value === "unassigned" ? "" : value })}>
                  <SelectTrigger className="h-11 rounded-md"><SelectValue placeholder="Unassigned" /></SelectTrigger>
                  <SelectContent><SelectItem value="unassigned">Unassigned</SelectItem>{employeeOptions.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Territory</Label>
                <Select value={form.territory} onValueChange={(value) => setForm({ ...form, territory: value })}>
                  <SelectTrigger className="h-11 rounded-md"><SelectValue placeholder="Select territory" /></SelectTrigger>
                  <SelectContent>{territories.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <Field label="Source" placeholder="e.g. Referral" value={form.leadSource} onChange={(value) => setForm((current) => ({ ...current, leadSource: value }))} />
              <Field label="Category" value={form.clientCategory} onChange={(value) => setForm((current) => ({ ...current, clientCategory: value }))} />
              <div className="md:col-span-2">
  <Field label="Tags" placeholder="Comma separated, e.g. vip, renewal" value={form.tags} onChange={(value) => setForm((current) => ({ ...current, tags: value }))} />
              </div>
            </FormSection>
            <FormSection title="Billing">
              <Field label="Currency" error={formErrors.currency} placeholder="CAD" value={form.currency} onChange={(value) => setForm((current) => ({ ...current, currency: value }))} />
              <Field label="Exchange Rate" type="number" placeholder="1" value={form.exchangeRate} onChange={(value) => setForm((current) => ({ ...current, exchangeRate: value }))} />
            </FormSection>
            <FormSection title="Notes" columns={1}>
              <div className="space-y-2">
                <Label className="sr-only">Notes</Label>
                <Textarea value={form.internalNotes} onChange={(event) => setForm({ ...form, internalNotes: event.target.value })} className="min-h-[90px] rounded-md" />
              </div>
            </FormSection>
          </div>
          <div className="pl-modal-foot flex justify-end gap-3 px-5 pb-5 pt-2">
            <Button variant="outline" onClick={() => void requestCloseModal()} className="rounded-md">Cancel</Button>
            <Button onClick={saveOrganization} disabled={saving} className="rounded-xl bg-primary text-primary-foreground hover:bg-brand-active">
              {saving ? <Loader2 size={16} className="mr-2 animate-spin" /> : null}
              {editing ? "Update" : "Create"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(viewing)} onOpenChange={(open) => {
        if (open) return;
        setViewing(null);
        if (searchParams.has("organizationId")) {
          const next = new URLSearchParams(searchParams);
          next.delete("organizationId");
          setSearchParams(next, { replace: true });
        }
      }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto rounded-2xl p-0 sm:max-w-[900px]">
          {viewing ? (
            <>
              <div className="flex items-start justify-between border-b border-border bg-brand-hover p-5">
                <div className="flex items-center gap-4">
                  <div className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-md bg-primary/10 font-bold text-primary">
                    {viewing.clientLogo ? <img src={resolveClientLogoUrl(String(viewing.clientLogo))} alt="" className="h-full w-full object-cover" /> : viewing.clientName.slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <DialogTitle className="text-xl font-bold text-foreground">{viewing.clientName}</DialogTitle>
                    <DialogDescription className="sr-only">Organization details and linked CRM records.</DialogDescription>
                    {viewing.website ? <a href={withProtocol(String(viewing.website))} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-primary">{cleanWebsite(String(viewing.website))}<ExternalLink size={13} /></a> : null}
                  </div>
                </div>
                <Button size="icon" variant="ghost" aria-label="Close organization details" onClick={() => setViewing(null)}><X size={18} /></Button>
              </div>
              <Tabs defaultValue="details" className="p-5">
                <TabsList className="flex w-full justify-start overflow-x-auto rounded-md">
                  <TabsTrigger value="details">Details</TabsTrigger>
                  <TabsTrigger value="leads">Leads {!linkedCountsReady || linkedErrors.leads ? "-" : leads.length}</TabsTrigger>
                  <TabsTrigger value="deals">Deals {!linkedCountsReady || linkedErrors.deals ? "-" : deals.length}</TabsTrigger>
                  <TabsTrigger value="contacts">Contacts {!linkedCountsReady || linkedErrors.contacts ? "-" : contacts.length}</TabsTrigger>
                  <TabsTrigger value="activity">Activity</TabsTrigger>
                </TabsList>
                <TabsContent value="details" className="mt-5 grid gap-4 md:grid-cols-2">
                  <div className="md:col-span-2 rounded-2xl border border-primary/15 bg-brand-hover p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-foreground">Automation Links</p>
                        <p className="mt-1 text-xs text-muted-foreground">Accounts are reused from company name and linked to contacts, deals, tasks, proposals, invoices, and subscriptions as the sales flow moves forward.</p>
                      </div>
                      <div className="flex flex-wrap gap-2 text-xs font-semibold">
                        <span className="rounded-md bg-card px-2.5 py-1 text-primary">{!linkedCountsReady || linkedErrors.contacts ? "-" : contacts.length} Contacts</span>
                        <span className="rounded-md bg-card px-2.5 py-1 text-info">{!linkedCountsReady || linkedErrors.deals ? "-" : deals.length} Deals</span>
                        <span className="rounded-md bg-card px-2.5 py-1 text-primary">{!linkedCountsReady || linkedErrors.tasks ? "-" : tasks.length} Tasks</span>
                        <span className="rounded-md bg-card px-2.5 py-1 text-warning">{String((viewing as any).lifecycleStage || viewing.status || "PROSPECT").replace(/_/g, " ")}</span>
                      </div>
                    </div>
                  </div>
                  <Detail label="Lifecycle" value={String((viewing as any).lifecycleStage || "-").replace(/_/g, " ")} />
                  <Detail label="Account Manager" value={String((viewing as any).assignedOwner ? `${(viewing as any).assignedOwner.firstName || ""} ${(viewing as any).assignedOwner.lastName || ""}`.trim() : "-")} />
                  <Detail label="No. of Employees" value={String(viewing.noOfEmployees || "-")} />
                  <Detail label="Annual Revenue" value={formatCurrency(viewing.annualRevenue, String(viewing.currency || "CAD"))} />
                  <Detail label="Industry" value={String(viewing.industry || "-")} />
                  <Detail label="Territory" value={String(viewing.territory || "-")} />
                  <Detail label="Currency" value={String(viewing.currency || "CAD")} />
                  <Detail label="Exchange Rate" value={String(viewing.exchangeRate || 1)} />
                  <Detail label="Source" value={String(viewing.leadSource || "-")} />
                  <Detail label="Category" value={String(viewing.clientCategory || "-")} />
                  <Detail label="Email" value={viewing.primaryEmail || "-"} />
                  <Detail label="Phone" value={viewing.primaryPhone || "-"} />
                  <Detail label="Preferred Contact" value={String((viewing as any).preferredContactMethod || "-")} />
                  <div className="md:col-span-2"><Detail label="Address" value={formattedOrganizationAddress(viewing) || "-"} /></div>
                  <div className="md:col-span-2"><Detail label="Tags" value={Array.isArray((viewing as any).tags) ? (viewing as any).tags.join(", ") || "-" : String((viewing as any).tags || "-")} /></div>
                  <div className="md:col-span-2"><Detail label="Notes" value={String((viewing as any).internalNotes || "-")} /></div>
                </TabsContent>
                <TabsContent value="leads" className="mt-5">
                  <LinkedTable {...linkedTableState("leads")} resource="leads" rows={leads} columns={["firstName", "lastName", "status", "leadSource", "updatedAt"]} empty="No linked leads. Create or import a lead for this account." />
                </TabsContent>
                <TabsContent value="deals" className="mt-5">
                  <LinkedTable {...linkedTableState("deals")} resource="deals" rows={deals} columns={["name", "status", "contractValue", "updatedAt"]} empty="No linked deals." />
                </TabsContent>
                <TabsContent value="contacts" className="mt-5">
                  <LinkedTable {...linkedTableState("contacts")} resource="contacts" rows={contacts} columns={["contactName", "email", "officePhone", "roleInBuyingProcess"]} empty="No linked contacts." />
                </TabsContent>
                <TabsContent value="activity" className="mt-5 space-y-5">
                  <div className="grid gap-4 md:grid-cols-2">
                    <LinkedTable {...linkedTableState("tasks")} resource="tasks" rows={tasks} columns={["title", "status", "priority", "dueDate"]} empty="No tasks. Create a follow-up task." />
                    <LinkedTable {...linkedTableState("meetings")} resource="meetings" rows={meetings} columns={["title", "eventType", "startTime", "status"]} empty="No meetings. Schedule a demo or follow-up." />
                    <LinkedTable {...linkedTableState("proposals")} resource="proposals" rows={proposals} columns={["quoteNumber", "status", "total", "validUntil"]} empty="No proposals. Create one from a qualified deal." />
                    <LinkedTable {...linkedTableState("invoices")} resource="invoices" rows={invoices} columns={["invoiceNumber", "status", "total", "amountDue"]} empty="No invoices yet." />
                    <LinkedTable {...linkedTableState("emails")} rows={emails} columns={["subject", "status", "fromAddress", "createdAt"]} empty="No emails linked." />
                    <LinkedTable {...linkedTableState("invoices")} rows={invoices.flatMap((invoice: any) => invoice.payments || [])} columns={["amount", "paymentMethod", "paymentDate", "reference"]} empty="No payments yet." />
                  </div>
                </TabsContent>
              </Tabs>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </TplPage>
  );
}

function Field({ label, value, onChange, type = "text", required = false, placeholder, error }: { label: string; value: string; type?: string; required?: boolean; placeholder?: string; error?: string; onChange: (value: string) => void }) {
  const id = `org-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label} {required ? <span className="text-destructive">*</span> : null}</Label>
      <Input
        id={id}
        type={type}
        value={value}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={error ? "border-destructive focus-visible:ring-destructive" : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {error ? <p id={`${id}-error`} className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-card border border-border bg-card p-4 transition-all hover:border-primary/20 hover:shadow-sm">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 font-semibold text-foreground">{value}</p>
    </div>
  );
}

function LinkedTable({ loading, error, onRetry, resource, rows, columns, empty }: { loading: boolean; error?: string; onRetry: () => void; resource?: OrganizationLink; rows: any[]; columns: string[]; empty: string }) {
  if (loading) return <div className="py-8 text-center text-muted-foreground"><Loader2 className="mx-auto mb-2 animate-spin" />Loading...</div>;
  if (error) return <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-4 py-4 text-sm text-destructive"><p>{error}</p><Button variant="outline" size="sm" className="mt-2" onClick={onRetry}>Retry</Button></div>;
  if (!rows.length) return <div className="rounded-md border border-dashed border-border py-8 text-center text-muted-foreground">{empty}</div>;
  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full min-w-[620px] text-sm">
        <thead className="bg-background text-left text-xs uppercase tracking-wide text-muted-foreground">
          <tr>{columns.map((column) => <th key={column} className="px-4 py-3">{humanizeColumn(column)}</th>)}{resource ? <th className="px-4 py-3">Action</th> : null}</tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.id || row.name || index} className="border-t border-border transition-colors hover:bg-brand-hover">
              {columns.map((column) => <td key={column} className="px-4 py-3">{formatLinkedCell(column, row[column], row)}</td>)}
              {resource ? <td className="px-4 py-3">{row.id && organizationRecordUrl(resource, String(row.id)) ? <Button asChild variant="outline" size="sm"><Link to={organizationRecordUrl(resource, String(row.id))!}>Open</Link></Button> : "-"}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
