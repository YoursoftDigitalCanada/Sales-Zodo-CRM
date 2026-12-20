import { useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ActivityTimeline } from "@/components/ActivityTimeline";
import type { CSSProperties } from "react";
import { Button, FinCard, FinChip, FinEmpty, FinHead, FinKpis, FinLoading, FinPage, FinSearch, FinToolbar, Icon, statusTone } from "./finance-tpl/kit";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/use-toast";
import { cancelSubscription, createRenewalReminders, createSubscription, getPricingPlans, getSubscription, getSubscriptions, pauseSubscription, reactivateSubscription, updateSubscription } from "@/features/billing/services/billing-service";
import { getClients } from "@/features/clients/services/clients-service";
import { useHasPermission } from "@/hooks/usePermissionAccess";
import { AlertCircle, Loader2 } from "lucide-react";

// Financial amounts keep their cents (a $49.99 plan must not show as $50).
const money = (value: unknown, currency: unknown = "CAD") => {
  const code = typeof currency === "string" && /^[A-Za-z]{3}$/.test(currency) ? currency.toUpperCase() : "CAD";
  return new Intl.NumberFormat("en-CA", { style: "currency", currency: code, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value || 0));
};

/** yyyy-mm-dd for the user's local day. */
const localDateInput = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const dateLabel = (value?: string | null) => {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "-" : date.toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" });
};

const OVERVIEW_FIELDS: Array<{ key: string; label: string; kind?: "date" | "money" | "percent" }> = [
  { key: "billingCycle", label: "Billing cycle" },
  { key: "status", label: "Status" },
  { key: "seats", label: "Seats" },
  { key: "setupFee", label: "Setup fee", kind: "money" },
  { key: "discountAmount", label: "Discount", kind: "money" },
  { key: "taxRate", label: "Tax rate", kind: "percent" },
  { key: "paymentTerms", label: "Payment terms" },
  { key: "startDate", label: "Start date", kind: "date" },
  { key: "renewalDate", label: "Renewal date", kind: "date" },
];

const overviewValue = (value: unknown, kind?: "date" | "money" | "percent") => {
  if (value === null || value === undefined || value === "") return "-";
  if (kind === "date") return dateLabel(String(value));
  if (kind === "money") return new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" }).format(Number(value || 0));
  if (kind === "percent") return `${Number(value || 0)}%`;
  return String(value).replace(/_/g, " ");
};

export default function SubscriptionsPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const canCreate = useHasPermission("subscriptions.create");
  const canUpdate = useHasPermission("subscriptions.update");
  const canViewPlans = useHasPermission("pricing_plans.view");
  const canViewAccounts = useHasPermission("clients.view");
  const [filters, setFilters] = useState({ status: "all", plan: "all", renewalFrom: "", renewalTo: "", search: "" });
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [accountSearch, setAccountSearch] = useState("");
  // Wait for a pause in typing before searching accounts, instead of one request per keystroke.
  const [debouncedAccountSearch, setDebouncedAccountSearch] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedAccountSearch(accountSearch.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [accountSearch]);
  // Remember the chosen account so it stays visible when a new search no longer returns it.
  const [selectedAccount, setSelectedAccount] = useState<{ id: string; label: string } | null>(null);
  const [draft, setDraft] = useState({ clientId: "", pricingPlanId: "", billingCycle: "MONTHLY", seats: "1", startDate: localDateInput(), renewalDate: "", paymentTerms: "", notes: "" });

  const renewalRangeInvalid = Boolean(filters.renewalFrom && filters.renewalTo && filters.renewalFrom > filters.renewalTo);
  // An inverted renewal range can only return nothing, so keep querying with the last valid filters.
  const lastValidFilters = useRef(filters);
  if (!renewalRangeInvalid) lastValidFilters.current = filters;
  const queryFilters = renewalRangeInvalid ? lastValidFilters.current : filters;

  useEffect(() => { setPage(1); }, [filters]);
  // keepPreviousData: keep the current list mounted while a new filter/search/page loads, so the
  // search box is not unmounted (and does not lose focus) on every keystroke.
  const subscriptionsQuery = useQuery({ queryKey: ["subscriptions", queryFilters, page], queryFn: () => getSubscriptions({ ...queryFilters, page, limit: 50 }), placeholderData: keepPreviousData });
  const plansQuery = useQuery({ queryKey: ["pricing-plans"], queryFn: () => getPricingPlans(), enabled: canViewPlans });
  const detailQuery = useQuery({ queryKey: ["subscription-detail", selectedId], queryFn: () => getSubscription(selectedId!), enabled: Boolean(selectedId) });
  const accountsQuery = useQuery({ queryKey: ["subscription-accounts", debouncedAccountSearch], queryFn: () => getClients({ search: debouncedAccountSearch, limit: 100 }), enabled: createOpen && canViewAccounts });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["subscriptions"] });
    queryClient.invalidateQueries({ queryKey: ["subscription-detail"] });
  };

  const statusMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "pause" | "cancel" | "reactivate" }) => {
      if (!canUpdate) throw new Error("You do not have permission to update subscriptions.");
      return action === "pause" ? pauseSubscription(id) : action === "cancel" ? cancelSubscription(id) : reactivateSubscription(id);
    },
    onSuccess: () => { refresh(); toast({ title: "Subscription updated" }); },
    onError: (error: any) => toast({ title: "Update failed", description: error?.response?.data?.message || error?.message, variant: "destructive" }),
  });
  const createMutation = useMutation({
    mutationFn: () => {
      if (editingId) {
        if (!Number.isInteger(Number(draft.seats)) || Number(draft.seats) < 1 || !draft.renewalDate) throw new Error("Enter a valid seat count and renewal date.");
        if (draft.startDate && draft.renewalDate < draft.startDate) throw new Error("The renewal date can't be before the start date.");
        return updateSubscription(editingId, { seats: Number(draft.seats), renewalDate: draft.renewalDate, paymentTerms: draft.paymentTerms.trim(), notes: draft.notes.trim() });
      }
      const plan = (plansQuery.data || []).find((item) => item.id === draft.pricingPlanId);
      if (!draft.clientId || !plan || !plan.isActive) throw new Error("Choose an account and an active pricing plan.");
      if (!Number.isInteger(Number(draft.seats)) || Number(draft.seats) < 1) throw new Error("Seats must be a positive whole number.");
      return createSubscription({ clientId: draft.clientId, pricingPlanId: plan.id, planName: plan.planName, billingCycle: draft.billingCycle, seats: Number(draft.seats), startDate: draft.startDate, status: "TRIAL", paymentTerms: draft.paymentTerms.trim() || undefined, notes: draft.notes.trim() || null });
    },
    onSuccess: () => { refresh(); setCreateOpen(false); toast({ title: editingId ? "Subscription updated" : "Subscription and draft invoice created" }); setEditingId(null); },
    onError: (error: any) => toast({ title: editingId ? "Subscription update failed" : "Subscription creation failed", description: error?.response?.data?.message || error?.message, variant: "destructive" }),
  });
  const renewalMutation = useMutation({
    mutationFn: () => {
      if (!canUpdate) throw new Error("You do not have permission to prepare renewal reminders.");
      return createRenewalReminders(30);
    },
    onSuccess: (data: any) => { refresh(); toast({ title: "Renewal reminders prepared", description: `${data?.created || 0} task(s) created.` }); },
    onError: (error: any) => toast({ title: "Renewal preparation failed", description: error?.response?.data?.message || error?.message, variant: "destructive" }),
  });

  const updateStatus = (id: string, action: "pause" | "cancel" | "reactivate") => {
    if (!canUpdate) {
      toast({ title: "Permission required", description: "You cannot update subscriptions.", variant: "destructive" });
      return;
    }
    if (action === "cancel") { setCancelId(id); return; }
    statusMutation.mutate({ id, action });
  };

  const editSubscription = (sub: any) => {
    setEditingId(sub.id);
    setDraft({ clientId: sub.clientId || "", pricingPlanId: sub.pricingPlanId || "", billingCycle: sub.billingCycle || "MONTHLY", seats: String(sub.seats || 1), startDate: String(sub.startDate || "").slice(0, 10), renewalDate: String(sub.renewalDate || "").slice(0, 10), paymentTerms: sub.paymentTerms || "", notes: sub.notes || "" });
    setCreateOpen(true);
  };

  const prepareRenewals = () => {
    if (!canUpdate) {
      toast({ title: "Permission required", description: "You cannot prepare renewal reminders.", variant: "destructive" });
      return;
    }
    renewalMutation.mutate();
  };

  const filtered = useMemo(() => subscriptionsQuery.data?.data || [], [subscriptionsQuery.data?.data]);
  const totals = subscriptionsQuery.data?.totals;
  const pageInfo = (subscriptionsQuery.data as typeof subscriptionsQuery.data & { pagination?: { page: number; totalPages: number; hasNextPage: boolean } })?.pagination;
  const detail = detailQuery.data;

  /* Shell top bar "New Subscription" */
  useEffect(() => {
    const onCreate = () => {
      if (!canCreate || !canViewPlans || !canViewAccounts) {
        toast({ title: "Access denied", description: "You need permission to create subscriptions and view pricing plans and accounts.", variant: "destructive" });
        return;
      }
      setEditingId(null);
      setDraft({ clientId: "", pricingPlanId: "", billingCycle: "MONTHLY", seats: "1", startDate: localDateInput(), renewalDate: "", paymentTerms: "", notes: "" }); setSelectedAccount(null); setAccountSearch("");
      setCreateOpen(true);
    };
    window.addEventListener("zodo:subscriptions-create", onCreate);
    return () => window.removeEventListener("zodo:subscriptions-create", onCreate);
  }, [canCreate, canViewPlans, canViewAccounts, toast]);

  return (
    <>
    <FinPage>
      <FinHead page="/subscriptions">
        {canCreate && canViewPlans && canViewAccounts ? <Button onClick={() => { setEditingId(null); setDraft({ clientId: "", pricingPlanId: "", billingCycle: "MONTHLY", seats: "1", startDate: localDateInput(), renewalDate: "", paymentTerms: "", notes: "" }); setSelectedAccount(null); setAccountSearch(""); setCreateOpen(true); }} className="gap-2 bg-brand-active hover:bg-success"><Icon name="plus" size={17} />New Subscription</Button> : null}
        {canUpdate ? (
          <Button onClick={prepareRenewals} disabled={renewalMutation.isPending}>
            <Icon name="refresh" size={17} className={renewalMutation.isPending ? "fin-spin" : ""} />Prepare Renewals
          </Button>
        ) : null}
      </FinHead>

        {subscriptionsQuery.isLoading ? (
          <FinCard><FinLoading label="Loading subscriptions..." /></FinCard>
        ) : subscriptionsQuery.isError ? (
          <FinCard>
            <FinEmpty
              icon="info"
              title="Subscriptions could not be loaded"
              body={(subscriptionsQuery.error as any)?.response?.data?.message || (subscriptionsQuery.error as Error)?.message || "Please try again."}
              action={<Button variant="outline" size="sm" onClick={() => subscriptionsQuery.refetch()}>Try Again</Button>}
            />
          </FinCard>
        ) : <>
        <FinKpis
          tiles={[
            { id: "count", label: "Subscriptions", value: totals?.count ?? 0, icon: "layers", note: "on the current filters" },
            { id: "mrr", label: "MRR", value: money(totals?.mrr), icon: "dollar", tone: "var(--green)", note: "monthly recurring revenue" },
            { id: "arr", label: "ARR", value: money(totals?.arr), icon: "trend", tone: "var(--blue)", note: "annual recurring revenue" },
            { id: "renewals", label: "Renewals", value: (totals as typeof totals & { renewals?: number })?.renewals ?? 0, icon: "calendar", tone: "var(--amber)", note: "coming up for renewal" },
          ]}
        />

        <FinCard className="ct-table-card">
          <FinToolbar>
            <FinSearch value={filters.search} onChange={(value) => setFilters((current) => ({ ...current, search: value }))} placeholder="Search subscriptions" />
            <span className="grow" />
            {subscriptionsQuery.isFetching ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Updating subscriptions" role="status" /> : null}
            <Select value={filters.status} onValueChange={(value) => setFilters((current) => ({ ...current, status: value }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All statuses</SelectItem>{["TRIAL", "ACTIVE", "PAST_DUE", "PAUSED", "CANCELLED", "EXPIRED"].map((status) => <SelectItem key={status} value={status}>{status.replace("_", " ")}</SelectItem>)}</SelectContent></Select>
            {canViewPlans ? <Select value={filters.plan} onValueChange={(value) => setFilters((current) => ({ ...current, plan: value }))}><SelectTrigger><SelectValue placeholder={plansQuery.isLoading ? "Loading plans..." : "All plans"} /></SelectTrigger><SelectContent><SelectItem value="all">All plans</SelectItem>{(plansQuery.data || []).map((plan) => <SelectItem key={plan.id} value={plan.planName}>{plan.planName}</SelectItem>)}</SelectContent></Select> : null}
            <div className="fin-dates"><Input type="date" aria-label="Renewal from" max={filters.renewalTo || undefined} aria-invalid={renewalRangeInvalid || undefined} aria-describedby={renewalRangeInvalid ? "renewal-range-error" : undefined} value={filters.renewalFrom} onChange={(event) => setFilters((current) => ({ ...current, renewalFrom: event.target.value }))} /><Input type="date" aria-label="Renewal to" min={filters.renewalFrom || undefined} aria-invalid={renewalRangeInvalid || undefined} aria-describedby={renewalRangeInvalid ? "renewal-range-error" : undefined} value={filters.renewalTo} onChange={(event) => setFilters((current) => ({ ...current, renewalTo: event.target.value }))} /></div>
          </FinToolbar>
          {renewalRangeInvalid ? <p id="renewal-range-error" role="alert" className="px-4 pb-2 text-sm text-destructive">"Renewal from" is after "Renewal to". Pick a range that runs forward to update the list.</p> : null}

          {filtered.length ? (
            <div className="table-wrap rv" style={{ "--i": 2 } as CSSProperties}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Subscription</th>
                    <th>Plan</th>
                    <th>Status</th>
                    <th className="num">MRR / ARR</th>
                    <th>Renewal</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((sub, i) => (
                    <tr key={sub.id} className="click" style={{ "--i": i } as CSSProperties} onClick={() => setSelectedId(sub.id)}>
                      <td className="td-person">
                        <div className="person">
                          <span className="ct-kpi-ic fin-row-ic" style={{ "--kc": "var(--accent)" } as CSSProperties}><Icon name="layers" size={17} /></span>
                          <div>
                            <strong>{sub.subscriptionNumber || sub.id}</strong>
                            <small>{sub.client?.clientName || "Account"} · {sub.project?.organizationName || sub.project?.name || "No deal"}</small>
                          </div>
                        </div>
                      </td>
                      <td>{sub.planName}</td>
                      <td><FinChip tone={statusTone(sub.status)}>{String(sub.status).replace("_", " ")}</FinChip></td>
                      <td className="num nowrap">{money(sub.mrr)} / {money(sub.arr)}</td>
                      <td className="muted nowrap">{dateLabel(sub.renewalDate)}</td>
                      <td className="td-menu" onClick={(event) => event.stopPropagation()}>
                        <div className="fin-row-actions">
                          <Button variant="ghost" size="icon" aria-label={`View ${sub.subscriptionNumber || "subscription"}`} onClick={() => setSelectedId(sub.id)}><Icon name="eye" size={16} /></Button>
                          {canUpdate ? <Button variant="ghost" size="icon" aria-label={`Edit ${sub.subscriptionNumber || "subscription"}`} onClick={() => editSubscription(sub)}><Icon name="pencil" size={16} /></Button> : null}
                          {canUpdate && ["ACTIVE", "TRIAL", "PAST_DUE"].includes(String(sub.status).toUpperCase()) ? <Button variant="ghost" size="icon" disabled={statusMutation.isPending} aria-label={`Pause ${sub.subscriptionNumber || "subscription"}`} onClick={() => updateStatus(sub.id, "pause")}><Icon name="pause" size={16} /></Button> : null}
                          {canUpdate && ["PAUSED", "CANCELLED"].includes(String(sub.status).toUpperCase()) ? <Button variant="ghost" size="icon" disabled={statusMutation.isPending} aria-label={`Reactivate ${sub.subscriptionNumber || "subscription"}`} onClick={() => updateStatus(sub.id, "reactivate")}><Icon name="play" size={16} /></Button> : null}
                          {canUpdate && !["CANCELLED", "EXPIRED"].includes(String(sub.status).toUpperCase()) ? <Button variant="ghost" size="icon" disabled={statusMutation.isPending} aria-label={`Cancel ${sub.subscriptionNumber || "subscription"}`} onClick={() => updateStatus(sub.id, "cancel")}><Icon name="close" size={16} /></Button> : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <FinEmpty icon="layers" title="No subscriptions match these filters." body="Try another search, or clear the filters." />
          )}
        {(pageInfo?.totalPages || 0) > 1 ? <div className="pager"><span>Page <b>{pageInfo?.page || page}</b> of <b>{pageInfo?.totalPages}</b></span><div className="pager-btns"><Button variant="outline" size="sm" disabled={page <= 1 || subscriptionsQuery.isFetching} onClick={() => setPage((current) => current - 1)}>Previous</Button><Button variant="outline" size="sm" disabled={!pageInfo?.hasNextPage || subscriptionsQuery.isFetching} onClick={() => setPage((current) => current + 1)}>Next</Button></div></div> : null}
        </FinCard>
        </>}
    </FinPage>

      <Dialog open={Boolean(selectedId)} onOpenChange={(open) => !open && setSelectedId(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-5xl">
          <DialogHeader><DialogTitle>{detail?.subscriptionNumber || "Subscription"}</DialogTitle><DialogDescription>{detail?.client?.clientName || "Account"} · {detail?.planName}</DialogDescription></DialogHeader>
          {detailQuery.isLoading ? (
            <div className="py-12 text-center text-sm text-muted-foreground"><Loader2 className="mx-auto mb-3 animate-spin text-brand-active" size={26} />Loading subscription details...</div>
          ) : detailQuery.isError ? (
            <div className="rounded-lg border border-destructive p-6 text-center"><AlertCircle className="mx-auto mb-2 text-destructive" size={24} /><p className="font-medium">Unable to load subscription details</p><Button variant="outline" className="mt-3" onClick={() => detailQuery.refetch()}>Try Again</Button></div>
          ) : <Tabs defaultValue="overview">
            <TabsList className="flex w-full justify-start overflow-x-auto">{["Overview", "Invoices", "Account Payments", "Renewal Tasks", "Activity Timeline"].map((tab) => <TabsTrigger key={tab} value={tab.toLowerCase().replace(/\s+/g, "-")}>{tab}</TabsTrigger>)}</TabsList>
            <TabsContent value="overview" className="grid grid-cols-2 gap-3 pt-4 md:grid-cols-3">{OVERVIEW_FIELDS.map(({ key, label, kind }) => <div key={key} className="rounded-lg border border-border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="font-medium text-foreground">{overviewValue(detail?.[key], kind)}</p></div>)}</TabsContent>
            <TabsContent value="invoices" className="pt-4">{detail?.invoice ? <div className="rounded-lg border border-border p-4"><p className="font-medium">{detail.invoice.invoiceNumber}</p><p className="text-sm text-muted-foreground">{detail.invoice.status} · {money(detail.invoice.total, detail.invoice.currency)}</p></div> : <p className="text-sm text-muted-foreground">No invoice linked.</p>}</TabsContent>
            <TabsContent value="account-payments" className="space-y-3 pt-4"><p className="text-xs text-muted-foreground">Recent payments for this account, including other invoices.</p>{(detail?.payments || []).length === 0 ? <p className="text-sm text-muted-foreground">No payments recorded for this account.</p> : null}{(detail?.payments || []).map((payment: any) => <div key={payment.id} className="rounded-lg border border-border p-4"><p className="font-medium">{money(payment.amount, payment.currency)} · {payment.paymentMethod}</p><p className="text-sm text-muted-foreground">{dateLabel(payment.paymentDate)} · {payment.reference || "No reference"}</p></div>)}</TabsContent>
            <TabsContent value="renewal-tasks" className="space-y-3 pt-4">{(detail?.renewalTasks || []).length === 0 ? <p className="text-sm text-muted-foreground">No renewal tasks yet. Use Prepare Renewals to create follow-ups for upcoming renewals.</p> : null}{(detail?.renewalTasks || []).map((task: any) => <div key={task.id} className="rounded-lg border border-border p-4"><p className="font-medium">{task.title}</p><p className="text-sm text-muted-foreground">{task.status} · Due {dateLabel(task.dueDate)}</p></div>)}</TabsContent>
            <TabsContent value="activity-timeline" className="pt-4">{selectedId ? <ActivityTimeline entityType="CustomerSubscription" entityId={selectedId} includeRelated /> : null}</TabsContent>
          </Tabs>}
        </DialogContent>
      </Dialog>
      <Dialog open={createOpen} onOpenChange={(open) => { if (!createMutation.isPending) setCreateOpen(open); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl"><DialogHeader><DialogTitle>{editingId ? "Edit Subscription" : "New Subscription"}</DialogTitle><DialogDescription>{editingId ? "Update renewal details and account notes." : "Creating a subscription also creates its first draft invoice and an onboarding task."}</DialogDescription></DialogHeader>
          <div className="space-y-4">{!editingId ? <><div className="space-y-2"><Label htmlFor="subscription-account-search">Find account</Label><Input id="subscription-account-search" value={accountSearch} onChange={(event) => setAccountSearch(event.target.value)} placeholder="Search by name or email" /><Label id="subscription-account-label" className="sr-only">Account</Label><Select value={draft.clientId} onValueChange={(value) => {
              const account = (accountsQuery.data || []).find((item) => String(item.id) === value);
              setSelectedAccount(account ? { id: value, label: String(account.clientName || account.name || account.primaryEmail || account.id) } : null);
              setDraft((current) => ({ ...current, clientId: value }));
            }}><SelectTrigger aria-labelledby="subscription-account-label"><SelectValue placeholder={accountsQuery.isLoading ? "Loading accounts..." : "Select account"} /></SelectTrigger><SelectContent>{selectedAccount && selectedAccount.id === draft.clientId && !(accountsQuery.data || []).some((account) => String(account.id) === selectedAccount.id) ? <SelectItem value={selectedAccount.id}>{selectedAccount.label}</SelectItem> : null}{(accountsQuery.data || []).map((account) => <SelectItem key={String(account.id)} value={String(account.id)}>{account.clientName || account.name || account.primaryEmail || account.id}</SelectItem>)}</SelectContent></Select>{accountsQuery.isError && <p className="text-sm text-destructive">Could not load accounts.</p>}</div>
            <div className="space-y-2"><Label id="subscription-plan-label">Pricing plan</Label><Select value={draft.pricingPlanId} onValueChange={(value) => setDraft((current) => ({ ...current, pricingPlanId: value }))}><SelectTrigger aria-labelledby="subscription-plan-label"><SelectValue placeholder={plansQuery.isLoading ? "Loading plans..." : "Select plan"} /></SelectTrigger><SelectContent>{(plansQuery.data || []).filter((plan) => plan.isActive).map((plan) => <SelectItem key={plan.id} value={plan.id}>{plan.planName} · {money(plan.monthlyPrice, plan.currency)}/month</SelectItem>)}</SelectContent></Select>{plansQuery.isError && <p className="text-sm text-destructive">Could not load pricing plans.</p>}</div></> : null}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{!editingId ? <div className="space-y-2"><Label id="subscription-cycle-label">Billing cycle</Label><Select value={draft.billingCycle} onValueChange={(value) => setDraft((current) => ({ ...current, billingCycle: value }))}><SelectTrigger aria-labelledby="subscription-cycle-label"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="MONTHLY">Monthly</SelectItem><SelectItem value="ANNUAL">Annual</SelectItem></SelectContent></Select></div> : null}<div className="space-y-2"><Label htmlFor="subscription-seats">Seats</Label><Input id="subscription-seats" type="number" min={1} step={1} value={draft.seats} onChange={(event) => setDraft((current) => ({ ...current, seats: event.target.value }))} /></div>{editingId ? <div className="space-y-2"><Label htmlFor="subscription-renewal-date">Renewal date</Label><Input id="subscription-renewal-date" type="date" min={draft.startDate || undefined} value={draft.renewalDate} onChange={(event) => setDraft((current) => ({ ...current, renewalDate: event.target.value }))} /></div> : <div className="space-y-2"><Label htmlFor="subscription-start-date">Start date</Label><Input id="subscription-start-date" type="date" value={draft.startDate} onChange={(event) => setDraft((current) => ({ ...current, startDate: event.target.value }))} /></div>}</div>
            <div className="space-y-2"><Label htmlFor="subscription-payment-terms">Payment terms</Label><Input id="subscription-payment-terms" value={draft.paymentTerms} onChange={(event) => setDraft((current) => ({ ...current, paymentTerms: event.target.value }))} placeholder="Due on receipt" /></div><div className="space-y-2"><Label htmlFor="subscription-notes">Notes</Label><Textarea id="subscription-notes" value={draft.notes} onChange={(event) => setDraft((current) => ({ ...current, notes: event.target.value }))} /></div>
          </div><DialogFooter><Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button><Button disabled={(!editingId && (!draft.clientId || !draft.pricingPlanId)) || createMutation.isPending} onClick={() => createMutation.mutate()}>{createMutation.isPending ? "Saving..." : editingId ? "Save changes" : "Create subscription"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={Boolean(cancelId)} onOpenChange={(open) => { if (!open) setCancelId(null); }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Cancel subscription?</AlertDialogTitle><AlertDialogDescription>This changes the subscription's billing status. Existing invoices and payments remain on the account.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Keep subscription</AlertDialogCancel><AlertDialogAction onClick={() => { if (cancelId) statusMutation.mutate({ id: cancelId, action: "cancel" }); setCancelId(null); }}>Cancel subscription</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    </>
  );
}
