import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Link, useSearchParams } from "react-router-dom";
import { Building2, ExternalLink, Loader2, Mail, Pencil, Phone, Plus, Search, Trash2, Users, X, RefreshCw } from "lucide-react";
import { CrmPageHeader } from "@/components/crm/CrmPageHeader";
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
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import { usePageCreateEvent } from "@/hooks/usePageCreateEvent";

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

const formatCurrency = (value?: number | string | null, currency = "CAD") => {
  const amount = Number(value || 0);
  return new Intl.NumberFormat("en-CA", { style: "currency", currency, maximumFractionDigits: 0 }).format(amount);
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
      className="group rounded-2xl border border-border bg-card p-5 transition-all hover:border-primary/30 hover:shadow-md"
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
    } catch (error: any) {
      toast({ title: "Error", description: error?.response?.data?.message || "Failed to load organizations", variant: "destructive" });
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
    setModalOpen(true);
  }

  function openEdit(org: Organization) {
    setEditing(org);
    setForm({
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
    });
    setModalOpen(true);
  }

  async function saveOrganization() {
    if (!form.clientName.trim() || !form.primaryEmail.trim() || !form.primaryPhone.trim()) {
      toast({ title: "Missing details", description: "Organization name, email, and phone are required.", variant: "destructive" });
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
      clientLogo: form.clientLogo.trim() || null,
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
    if (!confirm(`Delete ${org.clientName}?`)) return;
    try {
      await deleteClient(org.id);
      setOrganizations((prev) => prev.filter((item) => item.id !== org.id));
      toast({ title: "Deleted", description: "Organization deleted successfully." });
    } catch (error: any) {
      toast({ title: "Error", description: error?.response?.data?.message || "Failed to delete organization", variant: "destructive" });
    }
  }

  // Top header "Add Organization" dispatches this event; the in-page button
  // stays as the mobile-only fallback (command bar is hidden below md).
  usePageCreateEvent("zodo:organizations-create", () => {
    if (canCreate) openCreate();
  });

  return (
    <main className="page-shell">
      <div className="space-y-5">
        <CrmPageHeader page="/organizations" actions={canCreate ? <Button onClick={openCreate} className="rounded-xl bg-primary text-primary-foreground hover:bg-brand-active md:hidden"><Plus size={16} className="mr-2" />Create Organization</Button> : undefined} />

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            ["Organizations", stats.total, Building2, "hsl(var(--primary))"],
            ["Active", stats.active, Users, "hsl(var(--success))"],
            ["Invoice Revenue", formatCurrency(stats.revenue), Mail, "hsl(var(--warning))"],
            ["Contacts", stats.contacts, Phone, "hsl(var(--info))"],
          ].map(([label, value, Icon, color]: any, index) => (
            <OrganizationStatCard
              key={label}
              title={label}
              value={value}
              Icon={Icon}
              color={color}
              delay={index * 0.05}
            />
          ))}
        </div>

        <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm flex flex-col">
          <div className="border-b border-border p-6 bg-background">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="relative flex-1 sm:max-w-md">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search organizations, website, email..." className="h-10 rounded-xl border-border pl-10 focus-visible:ring-primary/20" />
              </div>
              <div className="flex items-center gap-2 overflow-x-auto">
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger className="w-[120px] sm:w-[140px] h-10 rounded-xl border-border text-sm flex-shrink-0">
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl">
                    <SelectItem value="ALL" className="rounded-xl">All Statuses</SelectItem>
                    <SelectItem value="ACTIVE" className="rounded-xl">Active</SelectItem>
                    <SelectItem value="PROSPECT" className="rounded-xl">Prospect</SelectItem>
                    <SelectItem value="INACTIVE" className="rounded-xl">Inactive</SelectItem>
                    <SelectItem value="CHURNED" className="rounded-xl">Churned</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={industryFilter} onValueChange={setIndustryFilter}>
                  <SelectTrigger className="w-[120px] sm:w-[150px] h-10 rounded-xl border-border text-sm flex-shrink-0">
                    <SelectValue placeholder="Industry" />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl max-h-64">
                    <SelectItem value="ALL" className="rounded-xl">All Industries</SelectItem>
                    {uniqueIndustries.map((ind) => (
                      <SelectItem key={String(ind)} value={String(ind)} className="rounded-xl">
                        {String(ind)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={territoryFilter} onValueChange={setTerritoryFilter}>
                  <SelectTrigger className="w-[120px] sm:w-[140px] h-10 rounded-xl border-border text-sm flex-shrink-0">
                    <SelectValue placeholder="Territory" />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl max-h-64">
                    <SelectItem value="ALL" className="rounded-xl">All Territories</SelectItem>
                    {uniqueTerritories.map((terr) => (
                      <SelectItem key={String(terr)} value={String(terr)} className="rounded-xl">
                        {String(terr)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button variant="outline" onClick={loadOrganizations} className="rounded-xl h-10"><RefreshCw size={14} className="mr-2" />Refresh</Button>
              </div>
            </div>

            {/* Active Filter Chips */}
            {hasActiveFilters && (
              <div className="flex items-center gap-2 mt-3 flex-wrap">
                <span className="text-xs text-muted-foreground font-medium">Active filters:</span>
                {search && (
                  <span className="inline-flex items-center gap-1 px-2 py-1 bg-card border border-border text-muted-foreground rounded-lg text-xs shadow-sm">
                    <Search size={10} /> "{search}"
                    <button onClick={() => setSearch("")} className="ml-0.5 hover:text-destructive transition-colors"><X size={12} /></button>
                  </span>
                )}
                {statusFilter !== "ALL" && (
                  <span className="inline-flex items-center gap-1 px-2 py-1 bg-card border border-border text-muted-foreground rounded-lg text-xs shadow-sm">
                    Status: {statusFilter.charAt(0) + statusFilter.slice(1).toLowerCase()}
                    <button onClick={() => setStatusFilter("ALL")} className="ml-0.5 hover:text-destructive transition-colors"><X size={12} /></button>
                  </span>
                )}
                {industryFilter !== "ALL" && (
                  <span className="inline-flex items-center gap-1 px-2 py-1 bg-card border border-border text-muted-foreground rounded-lg text-xs shadow-sm">
                    Industry: {industryFilter}
                    <button onClick={() => setIndustryFilter("ALL")} className="ml-0.5 hover:text-destructive transition-colors"><X size={12} /></button>
                  </span>
                )}
                {territoryFilter !== "ALL" && (
                  <span className="inline-flex items-center gap-1 px-2 py-1 bg-card border border-border text-muted-foreground rounded-lg text-xs shadow-sm">
                    Territory: {territoryFilter}
                    <button onClick={() => setTerritoryFilter("ALL")} className="ml-0.5 hover:text-destructive transition-colors"><X size={12} /></button>
                  </span>
                )}
                <button onClick={() => { setSearch(""); setStatusFilter("ALL"); setIndustryFilter("ALL"); setTerritoryFilter("ALL"); }} className="text-xs text-primary hover:text-brand-active font-medium transition-colors ml-1">
                  Clear all
                </button>
              </div>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="bg-background text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Organization</th>
                  <th className="px-4 py-3">Website</th>
                  <th className="px-4 py-3">Industry</th>
                  <th className="px-4 py-3">Employees</th>
                  <th className="px-4 py-3 text-right">Annual Revenue</th>
                  <th className="px-4 py-3">Territory</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={7} className="px-4 py-10 text-center text-muted-foreground"><Loader2 className="mx-auto mb-2 animate-spin" />Loading organizations...</td></tr>
                ) : filtered.length ? filtered.map((org) => (
                  <tr key={org.id} className="group border-l-2 border-l-transparent border-t border-border transition-colors hover:border-l-primary hover:bg-brand-hover">
                    <td className="px-4 py-4">
                      <button onClick={() => setViewing(org)} className="flex items-center gap-3 text-left">
                        <div className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-md bg-primary/10 font-semibold text-primary">
                          {org.clientLogo ? <img src={String(org.clientLogo)} alt="" className="h-full w-full object-cover" /> : org.clientName.slice(0, 2).toUpperCase()}
                        </div>
                        <div>
                          <p className="font-semibold text-foreground">{org.clientName}</p>
                          <p className="text-xs text-muted-foreground">{org.primaryEmail || "-"}</p>
                        </div>
                      </button>
                    </td>
                    <td className="px-4 py-4">{org.website ? <a className="text-primary" href={withProtocol(String(org.website))} target="_blank" rel="noreferrer">{cleanWebsite(String(org.website))}</a> : "-"}</td>
                    <td className="px-4 py-4">{org.industry || "-"}</td>
                    <td className="px-4 py-4">{org.noOfEmployees || "-"}</td>
                    <td className="px-4 py-4 text-right font-medium">{formatCurrency(org.annualRevenue, String(org.currency || "CAD"))}</td>
                    <td className="px-4 py-4">{org.territory || "-"}</td>
                    <td className="px-4 py-4">
                      <div className="flex justify-end gap-2">
                        {canUpdate ? <Button size="icon" variant="outline" onClick={() => openEdit(org)} aria-label={`Edit ${org.clientName}`} className="h-9 w-9 rounded-xl hover:border-primary/30 hover:bg-primary/10 hover:text-primary"><Pencil size={15} /></Button> : null}
                        {canDelete ? <Button size="icon" variant="outline" onClick={() => removeOrganization(org)} aria-label={`Delete ${org.clientName}`} className="h-9 w-9 rounded-xl text-destructive"><Trash2 size={15} /></Button> : null}
                      </div>
                    </td>
                  </tr>
                )) : (
                  <tr><td colSpan={7} className="px-4 py-10 text-center text-muted-foreground">No organizations found.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <Dialog open={modalOpen && (editing ? canUpdate : canCreate)} onOpenChange={setModalOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto rounded-2xl p-0 sm:max-w-[760px]">
          <DialogHeader className="border-b border-border bg-brand-hover p-5">
            <DialogTitle>{editing ? "Edit Organization" : "New Organization"}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 p-5 md:grid-cols-2">
            <Field label="Organization Name" required value={form.clientName} onChange={(value) => setForm({ ...form, clientName: value })} />
            <Field label="Organization Logo URL" value={form.clientLogo} onChange={(value) => setForm({ ...form, clientLogo: value })} />
            <Field label="Website" value={form.website} onChange={(value) => setForm({ ...form, website: value })} />
            <Field label="Annual Revenue" type="number" value={form.annualRevenue} onChange={(value) => setForm({ ...form, annualRevenue: value })} />
            <div className="space-y-2">
              <Label>No. of Employees</Label>
              <Select value={form.noOfEmployees} onValueChange={(value) => setForm({ ...form, noOfEmployees: value })}>
                <SelectTrigger className="h-11 rounded-md"><SelectValue /></SelectTrigger>
                <SelectContent>{employeeRanges.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Industry</Label>
              <Select value={form.industry} onValueChange={(value) => setForm({ ...form, industry: value })}>
                <SelectTrigger className="h-11 rounded-md"><SelectValue placeholder="Select industry" /></SelectTrigger>
                <SelectContent>{industries.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Territory</Label>
              <Select value={form.territory} onValueChange={(value) => setForm({ ...form, territory: value })}>
                <SelectTrigger className="h-11 rounded-md"><SelectValue placeholder="Select territory" /></SelectTrigger>
                <SelectContent>{territories.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <Field label="Currency" value={form.currency} onChange={(value) => setForm({ ...form, currency: value })} />
            <Field label="Exchange Rate" type="number" value={form.exchangeRate} onChange={(value) => setForm({ ...form, exchangeRate: value })} />
            <Field label="Primary Email" required value={form.primaryEmail} onChange={(value) => setForm({ ...form, primaryEmail: value })} />
            <Field label="Primary Phone" required value={form.primaryPhone} onChange={(value) => setForm({ ...form, primaryPhone: value })} />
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
            <Field label="Source" value={form.leadSource} onChange={(value) => setForm({ ...form, leadSource: value })} />
            <Field label="Category" value={form.clientCategory} onChange={(value) => setForm({ ...form, clientCategory: value })} />
            <Field label="Tags" value={form.tags} onChange={(value) => setForm({ ...form, tags: value })} />
            <div className="space-y-2">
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
            <div className="space-y-2 md:col-span-2">
              <Label>Notes</Label>
              <Textarea value={form.internalNotes} onChange={(event) => setForm({ ...form, internalNotes: event.target.value })} className="min-h-[90px] rounded-md" />
            </div>
          </div>
          <div className="flex justify-end gap-3 border-t border-border p-5">
            <Button variant="outline" onClick={() => setModalOpen(false)} className="rounded-md">Cancel</Button>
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
                    {viewing.clientLogo ? <img src={String(viewing.clientLogo)} alt="" className="h-full w-full object-cover" /> : viewing.clientName.slice(0, 2).toUpperCase()}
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
    </main>
  );
}

function Field({ label, value, onChange, type = "text", required = false }: { label: string; value: string; type?: string; required?: boolean; onChange: (value: string) => void }) {
  return (
    <div className="space-y-2">
      <Label>{label} {required ? <span className="text-destructive">*</span> : null}</Label>
      <Input type={type} value={value} onChange={(event) => onChange(event.target.value)} className="h-11 rounded-xl border-border focus-visible:ring-primary/20" />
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
  if (error) return <div role="alert" className="rounded-md border border-destructive bg-destructive px-4 py-4 text-sm text-destructive"><p>{error}</p><Button variant="outline" size="sm" className="mt-2" onClick={onRetry}>Retry</Button></div>;
  if (!rows.length) return <div className="rounded-md border border-dashed border-border py-8 text-center text-muted-foreground">{empty}</div>;
  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full min-w-[620px] text-sm">
        <thead className="bg-background text-left text-xs uppercase tracking-wide text-muted-foreground">
          <tr>{columns.map((column) => <th key={column} className="px-4 py-3">{column.replace(/([A-Z])/g, " $1")}</th>)}{resource ? <th className="px-4 py-3">Action</th> : null}</tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.id || row.name || index} className="border-t border-border transition-colors hover:bg-brand-hover">
              {columns.map((column) => <td key={column} className="px-4 py-3">{String(row[column] ?? "-")}</td>)}
              {resource ? <td className="px-4 py-3">{row.id && organizationRecordUrl(resource, String(row.id)) ? <Button asChild variant="outline" size="sm"><Link to={organizationRecordUrl(resource, String(row.id))!}>Open</Link></Button> : "-"}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
