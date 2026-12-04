import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ActivityTimeline } from "@/components/ActivityTimeline";
import { CrmPageHeaderMeta } from "@/components/crm/CrmPageHeader";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { usePageCreateEvent } from "@/hooks/usePageCreateEvent";
import { AlertCircle, CalendarDays, CreditCard, DollarSign, Eye, Loader2, Pause, Pencil, Play, Plus, RefreshCw, Search, XCircle } from "lucide-react";

const money = (value: unknown, currency = "CAD") =>
  new Intl.NumberFormat("en-CA", { style: "currency", currency, maximumFractionDigits: 0 }).format(Number(value || 0));

const dateLabel = (value?: string | null) => {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "-" : date.toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" });
};

const statusColor = (status: string) => {
  const value = status.toUpperCase();
  if (value === "ACTIVE") return "bg-success text-success border-success";
  if (value === "TRIAL") return "bg-info text-info border-info";
  if (value === "PAST_DUE") return "bg-destructive text-destructive border-destructive";
  if (value === "PAUSED") return "bg-warning text-warning border-warning";
  return "bg-subtle text-body-text border-border";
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
  const [draft, setDraft] = useState({ clientId: "", pricingPlanId: "", billingCycle: "MONTHLY", seats: "1", startDate: new Date().toISOString().slice(0, 10), renewalDate: "", paymentTerms: "", notes: "" });

  useEffect(() => { setPage(1); }, [filters]);
  const subscriptionsQuery = useQuery({ queryKey: ["subscriptions", filters, page], queryFn: () => getSubscriptions({ ...filters, page, limit: 50 }) });
  const plansQuery = useQuery({ queryKey: ["pricing-plans"], queryFn: () => getPricingPlans(), enabled: canViewPlans });
  const detailQuery = useQuery({ queryKey: ["subscription-detail", selectedId], queryFn: () => getSubscription(selectedId!), enabled: Boolean(selectedId) });
  const accountsQuery = useQuery({ queryKey: ["subscription-accounts", accountSearch], queryFn: () => getClients({ search: accountSearch, limit: 100 }), enabled: createOpen && canViewAccounts });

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

  const openCreate = () => {
    setEditingId(null);
    setDraft({ clientId: "", pricingPlanId: "", billingCycle: "MONTHLY", seats: "1", startDate: new Date().toISOString().slice(0, 10), renewalDate: "", paymentTerms: "", notes: "" });
    setCreateOpen(true);
  };

  // Top header "New Subscription" dispatches this event; the in-page button
  // stays as the mobile-only fallback (command bar is hidden below md).
  usePageCreateEvent("zodo:subscriptions-create", () => {
    if (canCreate && canViewPlans && canViewAccounts) openCreate();
  });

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

  return (
    <div className="min-h-full">
      <div className="crm-page-header sticky top-0 z-30 mx-4 mt-4 md:mx-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <CrmPageHeaderMeta page="/subscriptions" />
          <div className="flex flex-wrap gap-2">{canCreate && canViewPlans && canViewAccounts ? <Button onClick={openCreate} className="gap-2 bg-brand-active hover:bg-success md:hidden"><Plus size={16} />New Subscription</Button> : null}{canUpdate ? (
            <Button onClick={prepareRenewals} disabled={renewalMutation.isPending} className="gap-2 bg-brand-active hover:bg-success">
              <RefreshCw size={16} className={renewalMutation.isPending ? "animate-spin" : ""} />Prepare Renewals
            </Button>
          ) : null}</div>
        </div>
      </div>

      <main className="page-shell">
        {subscriptionsQuery.isLoading ? (
          <div className="rounded-card border border-border bg-card p-12 text-center text-sm text-muted-foreground">
            <Loader2 className="mx-auto mb-3 animate-spin text-brand-active" size={28} />Loading subscriptions...
          </div>
        ) : subscriptionsQuery.isError ? (
          <div className="rounded-lg border border-destructive bg-card p-8 text-center">
            <AlertCircle className="mx-auto mb-3 text-destructive" size={28} />
            <p className="font-medium text-foreground">Subscriptions could not be loaded</p>
            <p className="mt-1 text-sm text-muted-foreground">{(subscriptionsQuery.error as any)?.response?.data?.message || (subscriptionsQuery.error as Error)?.message || "Please try again."}</p>
            <Button variant="outline" className="mt-4" onClick={() => subscriptionsQuery.refetch()}>Try Again</Button>
          </div>
        ) : <>
        <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            { label: "Subscriptions", value: totals?.count ?? 0, icon: CreditCard },
            { label: "MRR", value: money(totals?.mrr), icon: DollarSign },
            { label: "ARR", value: money(totals?.arr), icon: DollarSign },
            { label: "Renewals", value: (totals as typeof totals & { renewals?: number })?.renewals ?? 0, icon: CalendarDays },
          ].map((card) => (
            <div key={card.label} className="rounded-card border border-border bg-card p-4">
              <div className="flex items-center justify-between"><div><p className="text-sm text-muted-foreground">{card.label}</p><p className="mt-1 text-xl font-semibold text-foreground">{card.value}</p></div><card.icon className="text-brand-active" size={20} /></div>
            </div>
          ))}
        </div>

        <div className={`mb-4 grid grid-cols-2 gap-3 rounded-card border border-border bg-card p-4 ${canViewPlans ? "md:grid-cols-5" : "md:grid-cols-4"}`}>
          <div className="relative col-span-full md:col-span-2"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input value={filters.search} onChange={(event) => setFilters((current) => ({ ...current, search: event.target.value }))} placeholder="Search subscriptions" className="pl-9" /></div>
          <Select value={filters.status} onValueChange={(value) => setFilters((current) => ({ ...current, status: value }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All statuses</SelectItem>{["TRIAL", "ACTIVE", "PAST_DUE", "PAUSED", "CANCELLED", "EXPIRED"].map((status) => <SelectItem key={status} value={status}>{status.replace("_", " ")}</SelectItem>)}</SelectContent></Select>
          {canViewPlans ? <Select value={filters.plan} onValueChange={(value) => setFilters((current) => ({ ...current, plan: value }))}><SelectTrigger><SelectValue placeholder={plansQuery.isLoading ? "Loading plans..." : "All plans"} /></SelectTrigger><SelectContent><SelectItem value="all">All plans</SelectItem>{(plansQuery.data || []).map((plan) => <SelectItem key={plan.id} value={plan.planName}>{plan.planName}</SelectItem>)}</SelectContent></Select> : null}
          <div className="col-span-full flex gap-2 md:col-span-1"><Input type="date" aria-label="Renewal from" value={filters.renewalFrom} onChange={(event) => setFilters((current) => ({ ...current, renewalFrom: event.target.value }))} /><Input type="date" aria-label="Renewal to" value={filters.renewalTo} onChange={(event) => setFilters((current) => ({ ...current, renewalTo: event.target.value }))} /></div>
        </div>

        <div className="overflow-hidden rounded-card border border-border bg-card">
          <div className="grid grid-cols-7 border-b border-border bg-background px-4 py-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <span className="col-span-2">Subscription</span><span>Plan</span><span>Status</span><span>MRR / ARR</span><span>Renewal</span><span className="text-right">Actions</span>
          </div>
          {filtered.map((sub) => (
            <div key={sub.id} className="grid grid-cols-7 items-center gap-3 border-b border-border px-4 py-3 last:border-0">
              <button onClick={() => setSelectedId(sub.id)} className="col-span-2 text-left"><p className="font-medium text-foreground">{sub.subscriptionNumber || sub.id}</p><p className="text-sm text-muted-foreground">{sub.client?.clientName || "Account"} · {sub.project?.organizationName || sub.project?.name || "No deal"}</p></button>
              <span className="text-sm text-foreground">{sub.planName}</span>
              <Badge variant="outline" className={statusColor(String(sub.status))}>{String(sub.status).replace("_", " ")}</Badge>
              <span className="text-sm text-foreground">{money(sub.mrr)} / {money(sub.arr)}</span>
              <span className="text-sm text-muted-foreground">{dateLabel(sub.renewalDate)}</span>
              <div className="flex justify-end gap-2">
                <Button variant="outline" size="sm" aria-label={`View ${sub.subscriptionNumber || "subscription"}`} onClick={() => setSelectedId(sub.id)}><Eye size={14} /></Button>
                {canUpdate ? <Button variant="outline" size="sm" aria-label={`Edit ${sub.subscriptionNumber || "subscription"}`} onClick={() => editSubscription(sub)}><Pencil size={14} /></Button> : null}
                {canUpdate && ["ACTIVE", "TRIAL", "PAST_DUE"].includes(String(sub.status).toUpperCase()) ? <Button variant="outline" size="sm" disabled={statusMutation.isPending} aria-label={`Pause ${sub.subscriptionNumber || "subscription"}`} onClick={() => updateStatus(sub.id, "pause")}><Pause size={14} /></Button> : null}
                {canUpdate && ["PAUSED", "CANCELLED"].includes(String(sub.status).toUpperCase()) ? <Button variant="outline" size="sm" disabled={statusMutation.isPending} aria-label={`Reactivate ${sub.subscriptionNumber || "subscription"}`} onClick={() => updateStatus(sub.id, "reactivate")}><Play size={14} /></Button> : null}
                {canUpdate && !["CANCELLED", "EXPIRED"].includes(String(sub.status).toUpperCase()) ? <Button variant="outline" size="sm" disabled={statusMutation.isPending} aria-label={`Cancel ${sub.subscriptionNumber || "subscription"}`} onClick={() => updateStatus(sub.id, "cancel")}><XCircle size={14} /></Button> : null}
              </div>
            </div>
          ))}
          {!filtered.length && <div className="p-8 text-center text-sm text-muted-foreground">No subscriptions match these filters.</div>}
        </div>
        {(pageInfo?.totalPages || 0) > 1 ? <div className="mt-4 flex items-center justify-end gap-3"><Button variant="outline" disabled={page <= 1 || subscriptionsQuery.isFetching} onClick={() => setPage((current) => current - 1)}>Previous</Button><span className="text-sm text-muted-foreground">Page {pageInfo?.page || page} of {pageInfo?.totalPages}</span><Button variant="outline" disabled={!pageInfo?.hasNextPage || subscriptionsQuery.isFetching} onClick={() => setPage((current) => current + 1)}>Next</Button></div> : null}
        </>}
      </main>

      <Dialog open={Boolean(selectedId)} onOpenChange={(open) => !open && setSelectedId(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-5xl">
          <DialogHeader><DialogTitle>{detail?.subscriptionNumber || "Subscription"}</DialogTitle><DialogDescription>{detail?.client?.clientName || "Account"} · {detail?.planName}</DialogDescription></DialogHeader>
          {detailQuery.isLoading ? (
            <div className="py-12 text-center text-sm text-muted-foreground"><Loader2 className="mx-auto mb-3 animate-spin text-brand-active" size={26} />Loading subscription details...</div>
          ) : detailQuery.isError ? (
            <div className="rounded-lg border border-destructive p-6 text-center"><AlertCircle className="mx-auto mb-2 text-destructive" size={24} /><p className="font-medium">Unable to load subscription details</p><Button variant="outline" className="mt-3" onClick={() => detailQuery.refetch()}>Try Again</Button></div>
          ) : <Tabs defaultValue="overview">
            <TabsList className="flex w-full justify-start overflow-x-auto">{["Overview", "Invoices", "Account Payments", "Renewal Tasks", "Activity Timeline"].map((tab) => <TabsTrigger key={tab} value={tab.toLowerCase().replace(/\s+/g, "-")}>{tab}</TabsTrigger>)}</TabsList>
            <TabsContent value="overview" className="grid grid-cols-2 gap-3 pt-4 md:grid-cols-3">{["billingCycle", "status", "seats", "setupFee", "discountAmount", "taxRate", "paymentTerms", "startDate", "renewalDate"].map((key) => <div key={key} className="rounded-lg border border-border p-3"><p className="text-xs text-muted-foreground">{key}</p><p className="font-medium text-foreground">{key.includes("Date") ? dateLabel(detail?.[key]) : String(detail?.[key] ?? "-")}</p></div>)}</TabsContent>
            <TabsContent value="invoices" className="pt-4">{detail?.invoice ? <div className="rounded-lg border border-border p-4"><p className="font-medium">{detail.invoice.invoiceNumber}</p><p className="text-sm text-muted-foreground">{detail.invoice.status} · {money(detail.invoice.total)}</p></div> : <p className="text-sm text-muted-foreground">No invoice linked.</p>}</TabsContent>
            <TabsContent value="account-payments" className="space-y-3 pt-4"><p className="text-xs text-muted-foreground">Recent payments for this account, including other invoices.</p>{(detail?.payments || []).map((payment: any) => <div key={payment.id} className="rounded-lg border border-border p-4"><p className="font-medium">{money(payment.amount)} · {payment.paymentMethod}</p><p className="text-sm text-muted-foreground">{dateLabel(payment.paymentDate)} · {payment.reference || "No reference"}</p></div>)}</TabsContent>
            <TabsContent value="renewal-tasks" className="space-y-3 pt-4">{(detail?.renewalTasks || []).map((task: any) => <div key={task.id} className="rounded-lg border border-border p-4"><p className="font-medium">{task.title}</p><p className="text-sm text-muted-foreground">{task.status} · Due {dateLabel(task.dueDate)}</p></div>)}</TabsContent>
            <TabsContent value="activity-timeline" className="pt-4">{selectedId ? <ActivityTimeline entityType="CustomerSubscription" entityId={selectedId} includeRelated /> : null}</TabsContent>
          </Tabs>}
        </DialogContent>
      </Dialog>
      <Dialog open={createOpen} onOpenChange={(open) => { if (!createMutation.isPending) setCreateOpen(open); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl"><DialogHeader><DialogTitle>{editingId ? "Edit Subscription" : "New Subscription"}</DialogTitle><DialogDescription>{editingId ? "Update renewal details and account notes." : "Creating a subscription also creates its first draft invoice and an onboarding task."}</DialogDescription></DialogHeader>
          <div className="space-y-4">{!editingId ? <><div className="space-y-2"><Label>Find account</Label><Input value={accountSearch} onChange={(event) => setAccountSearch(event.target.value)} placeholder="Search by name or email" /><Select value={draft.clientId} onValueChange={(value) => setDraft((current) => ({ ...current, clientId: value }))}><SelectTrigger><SelectValue placeholder={accountsQuery.isLoading ? "Loading accounts..." : "Select account"} /></SelectTrigger><SelectContent>{(accountsQuery.data || []).map((account) => <SelectItem key={String(account.id)} value={String(account.id)}>{account.clientName || account.name || account.primaryEmail || account.id}</SelectItem>)}</SelectContent></Select>{accountsQuery.isError && <p className="text-sm text-destructive">Could not load accounts.</p>}</div>
            <div className="space-y-2"><Label>Pricing plan</Label><Select value={draft.pricingPlanId} onValueChange={(value) => setDraft((current) => ({ ...current, pricingPlanId: value }))}><SelectTrigger><SelectValue placeholder={plansQuery.isLoading ? "Loading plans..." : "Select plan"} /></SelectTrigger><SelectContent>{(plansQuery.data || []).filter((plan) => plan.isActive).map((plan) => <SelectItem key={plan.id} value={plan.id}>{plan.planName} · {money(plan.monthlyPrice)}/month</SelectItem>)}</SelectContent></Select>{plansQuery.isError && <p className="text-sm text-destructive">Could not load pricing plans.</p>}</div></> : null}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{!editingId ? <div className="space-y-2"><Label>Billing cycle</Label><Select value={draft.billingCycle} onValueChange={(value) => setDraft((current) => ({ ...current, billingCycle: value }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="MONTHLY">Monthly</SelectItem><SelectItem value="ANNUAL">Annual</SelectItem></SelectContent></Select></div> : null}<div className="space-y-2"><Label>Seats</Label><Input type="number" min={1} step={1} value={draft.seats} onChange={(event) => setDraft((current) => ({ ...current, seats: event.target.value }))} /></div>{editingId ? <div className="space-y-2"><Label>Renewal date</Label><Input type="date" value={draft.renewalDate} onChange={(event) => setDraft((current) => ({ ...current, renewalDate: event.target.value }))} /></div> : <div className="space-y-2"><Label>Start date</Label><Input type="date" value={draft.startDate} onChange={(event) => setDraft((current) => ({ ...current, startDate: event.target.value }))} /></div>}</div>
            <div className="space-y-2"><Label>Payment terms</Label><Input value={draft.paymentTerms} onChange={(event) => setDraft((current) => ({ ...current, paymentTerms: event.target.value }))} placeholder="Due on receipt" /></div><div className="space-y-2"><Label>Notes</Label><Textarea value={draft.notes} onChange={(event) => setDraft((current) => ({ ...current, notes: event.target.value }))} /></div>
          </div><DialogFooter><Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button><Button disabled={(!editingId && (!draft.clientId || !draft.pricingPlanId)) || createMutation.isPending} onClick={() => createMutation.mutate()}>{createMutation.isPending ? "Saving..." : editingId ? "Save changes" : "Create subscription"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={Boolean(cancelId)} onOpenChange={(open) => { if (!open) setCancelId(null); }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Cancel subscription?</AlertDialogTitle><AlertDialogDescription>This changes the subscription's billing status. Existing invoices and payments remain on the account.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Keep subscription</AlertDialogCancel><AlertDialogAction onClick={() => { if (cancelId) statusMutation.mutate({ id: cancelId, action: "cancel" }); setCancelId(null); }}>Cancel subscription</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    </div>
  );
}
