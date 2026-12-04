import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CrmPageHeaderMeta } from "@/components/crm/CrmPageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/use-toast";
import { createPricingPlan, getPricingPlans, updatePricingPlan } from "@/features/billing/services/billing-service";
import { useHasPermission } from "@/hooks/usePermissionAccess";
import { usePageCreateEvent } from "@/hooks/usePageCreateEvent";
import { AlertCircle, CheckCircle2, Loader2, Pencil, Plus, Tags } from "lucide-react";

const money = (value: unknown) => new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" }).format(Number(value || 0));

const emptyPlan = { planName: "", monthlyPrice: "", annualPrice: "", setupFee: "", seatLimit: "", includedFeatures: "", isActive: true };

export default function PricingPlansPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const canCreate = useHasPermission("pricing_plans.create");
  const canUpdate = useHasPermission("pricing_plans.update");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<any>(emptyPlan);
  const plansQuery = useQuery({ queryKey: ["pricing-plans"], queryFn: () => getPricingPlans() });
  const saveMutation = useMutation({
    mutationFn: () => {
      if ((form.id && !canUpdate) || (!form.id && !canCreate)) {
        throw new Error(`You do not have permission to ${form.id ? "update" : "create"} pricing plans.`);
      }
      const payload = { ...form, includedFeatures: String(form.includedFeatures || "").split("\n").map((item) => item.trim()).filter(Boolean), seatLimit: form.seatLimit ? Number(form.seatLimit) : null };
      return form.id ? updatePricingPlan(form.id, payload) : createPricingPlan(payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["pricing-plans"] });
      setOpen(false);
      toast({ title: "Pricing plan saved" });
    },
    onError: (error: any) => toast({ title: "Save failed", description: error?.response?.data?.message || error?.message, variant: "destructive" }),
  });

  const edit = (plan?: any) => {
    const allowed = plan ? canUpdate : canCreate;
    if (!allowed) {
      toast({ title: "Permission required", description: `You cannot ${plan ? "update" : "create"} pricing plans.`, variant: "destructive" });
      return;
    }
    setForm(plan ? { ...plan, includedFeatures: (plan.includedFeatures || []).join("\n") } : emptyPlan);
    setOpen(true);
  };

  const handleSave = () => {
    const allowed = form.id ? canUpdate : canCreate;
    if (!allowed) {
      toast({ title: "Permission required", description: `You cannot ${form.id ? "update" : "create"} pricing plans.`, variant: "destructive" });
      return;
    }
    if (!String(form.planName || "").trim()) {
      toast({ title: "Plan name is required", variant: "destructive" });
      return;
    }
    for (const key of ["monthlyPrice", "annualPrice", "setupFee"] as const) {
      if (!/^\d+(?:\.\d{1,2})?$/.test(String(form[key] || "0"))) {
        toast({ title: "Invalid price", description: "Prices must be non-negative amounts with at most two decimal places.", variant: "destructive" });
        return;
      }
    }
    if (form.seatLimit && (!Number.isInteger(Number(form.seatLimit)) || Number(form.seatLimit) < 1)) {
      toast({ title: "Invalid seat limit", description: "Enter a positive whole number or leave this field empty.", variant: "destructive" });
      return;
    }
    saveMutation.mutate();
  };

  useEffect(() => {
    if (!open) setForm(emptyPlan);
  }, [open]);

  // Top header "New Plan" dispatches this event; the in-page buttons stay as
  // the mobile-only fallback (command bar is hidden below md).
  usePageCreateEvent("zodo:pricing-plans-create", () => {
    if (canCreate) edit();
  });

  return (
    <div className="min-h-screen bg-background">
      <div className="crm-page-header sticky top-0 z-30 mx-4 mt-4 md:mx-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <CrmPageHeaderMeta page="/pricing-plans" />
          {canCreate ? <Button onClick={() => edit()} className="gap-2 bg-brand-active hover:bg-success md:hidden"><Plus size={16} />New Plan</Button> : null}
        </div>
      </div>
      <main className="grid grid-cols-2 gap-4 px-4 py-6 sm:px-6 md:grid-cols-3 lg:px-8">
        {plansQuery.isLoading ? (
          <div className="col-span-full rounded-lg border border-border bg-card p-12 text-center text-sm text-muted-foreground md:col-span-3"><Loader2 className="mx-auto mb-3 animate-spin text-brand-active" size={28} />Loading pricing plans...</div>
        ) : plansQuery.isError ? (
          <div className="col-span-full rounded-lg border border-red-200 bg-card p-8 text-center md:col-span-3"><AlertCircle className="mx-auto mb-3 text-red-500" size={28} /><p className="font-medium text-foreground">Pricing plans could not be loaded</p><p className="mt-1 text-sm text-muted-foreground">{(plansQuery.error as any)?.response?.data?.message || (plansQuery.error as Error)?.message || "Please try again."}</p><Button variant="outline" className="mt-4" onClick={() => plansQuery.refetch()}>Try Again</Button></div>
        ) : (plansQuery.data || []).length === 0 ? (
          <div className="col-span-full rounded-lg border border-dashed border-border bg-card p-12 text-center md:col-span-3"><Tags className="mx-auto mb-3 text-muted-foreground" size={30} /><p className="font-medium text-foreground">No pricing plans yet</p><p className="mt-1 text-sm text-muted-foreground">Create a reusable subscription package for your sales team.</p>{canCreate ? <Button className="mt-4 md:hidden" onClick={() => edit()}><Plus className="mr-2" size={16} />New Plan</Button> : null}</div>
        ) : (plansQuery.data || []).map((plan) => (
          <div key={plan.id} className="rounded-lg border border-border bg-card p-5">
            <div className="flex items-start justify-between"><div><h2 className="text-lg font-semibold text-foreground">{plan.planName}</h2><Badge variant="outline" className={plan.isActive ? "mt-2 border-emerald-200 bg-emerald-50 text-emerald-700" : "mt-2"}>{plan.isActive ? "Active" : "Inactive"}</Badge></div>{canUpdate ? <Button variant="ghost" size="icon" aria-label={`Edit ${plan.planName}`} onClick={() => edit(plan)}><Pencil size={16} /></Button> : null}</div>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <div className="rounded-lg bg-background p-3"><p className="text-xs text-muted-foreground">Monthly</p><p className="font-semibold">{money(plan.monthlyPrice)}</p></div>
              <div className="rounded-lg bg-background p-3"><p className="text-xs text-muted-foreground">Annual</p><p className="font-semibold">{money(plan.annualPrice)}</p></div>
              <div className="rounded-lg bg-background p-3"><p className="text-xs text-muted-foreground">Setup Fee</p><p className="font-semibold">{money(plan.setupFee)}</p></div>
              <div className="rounded-lg bg-background p-3"><p className="text-xs text-muted-foreground">Seats</p><p className="font-semibold">{plan.seatLimit || "Unlimited"}</p></div>
            </div>
            <div className="mt-4 space-y-2">{(plan.includedFeatures || []).map((feature: string) => <p key={feature} className="flex items-center gap-2 text-sm text-muted-foreground"><CheckCircle2 size={14} className="text-brand-active" />{feature}</p>)}</div>
          </div>
        ))}
      </main>
      <Dialog open={open} onOpenChange={(nextOpen) => { if (!saveMutation.isPending) setOpen(nextOpen); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{form.id ? "Edit Plan" : "Create Plan"}</DialogTitle><DialogDescription>Configure recurring prices, setup fees, seat limits, and included Sales CRM features.</DialogDescription></DialogHeader>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2 md:col-span-2"><Label>Plan Name</Label><Input value={form.planName} onChange={(e) => setForm((c: any) => ({ ...c, planName: e.target.value }))} /></div>
            <div className="space-y-2"><Label>Monthly Price</Label><Input type="number" min="0" step="0.01" value={form.monthlyPrice} onChange={(e) => setForm((c: any) => ({ ...c, monthlyPrice: e.target.value }))} /></div>
            <div className="space-y-2"><Label>Annual Price</Label><Input type="number" min="0" step="0.01" value={form.annualPrice} onChange={(e) => setForm((c: any) => ({ ...c, annualPrice: e.target.value }))} /></div>
            <div className="space-y-2"><Label>Setup Fee</Label><Input type="number" min="0" step="0.01" value={form.setupFee} onChange={(e) => setForm((c: any) => ({ ...c, setupFee: e.target.value }))} /></div>
            <div className="space-y-2"><Label>Seat Limit</Label><Input type="number" min="1" step="1" value={form.seatLimit || ""} onChange={(e) => setForm((c: any) => ({ ...c, seatLimit: e.target.value }))} /></div>
            <div className="space-y-2 md:col-span-2"><Label>Included Features</Label><Textarea rows={5} value={form.includedFeatures} onChange={(e) => setForm((c: any) => ({ ...c, includedFeatures: e.target.value }))} placeholder="One feature per line" /></div>
            <label className="md:col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(form.isActive)} onChange={(event) => setForm((current: any) => ({ ...current, isActive: event.target.checked }))} />Available for new subscriptions</label>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setOpen(false)} disabled={saveMutation.isPending}>Cancel</Button><Button onClick={handleSave} disabled={saveMutation.isPending || !String(form.planName || "").trim()} className="bg-brand-active hover:bg-success">{saveMutation.isPending ? <Loader2 className="mr-2 animate-spin" size={16} /> : null}Save Plan</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
