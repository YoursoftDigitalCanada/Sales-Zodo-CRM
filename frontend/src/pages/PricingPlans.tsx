import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CSSProperties } from "react";
import { Card } from "@/components/planora/tpl/ui";
import { Button, FinCard, FinChip, FinEmpty, FinHead, FinKpis, FinLoading, FinPage, Icon } from "./finance-tpl/kit";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/use-toast";
import { createPricingPlan, getPricingPlans, updatePricingPlan } from "@/features/billing/services/billing-service";
import { useHasPermission } from "@/hooks/usePermissionAccess";
import { Loader2 } from "lucide-react";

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
      // Send only the fields the billing service accepts; blank prices mean 0 (the backend rejects empty strings).
      const amount = (value: unknown) => (String(value ?? "").trim() === "" ? "0" : String(value).trim());
      const payload = {
        planName: String(form.planName || "").trim(),
        monthlyPrice: amount(form.monthlyPrice),
        annualPrice: amount(form.annualPrice),
        setupFee: amount(form.setupFee),
        seatLimit: form.seatLimit ? Number(form.seatLimit) : null,
        includedFeatures: String(form.includedFeatures || "").split("\n").map((item) => item.trim()).filter(Boolean),
        isActive: Boolean(form.isActive),
      };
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

  /* Shell top bar "New Plan" */
  useEffect(() => {
    const onCreate = () => {
      if (!canCreate) {
        toast({ title: "Access denied", description: "You do not have permission to create pricing plans.", variant: "destructive" });
        return;
      }
      setForm(emptyPlan);
      setOpen(true);
    };
    window.addEventListener("zodo:pricing-plans-create", onCreate);
    return () => window.removeEventListener("zodo:pricing-plans-create", onCreate);
  }, [canCreate, toast]);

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

  // The form is reset when the dialog opens (edit() / New Plan), not on close, so the
  // "Edit Plan" title and fields don't flip to an empty "Create Plan" during the close animation.

  const plans = plansQuery.data || [];
  const sellablePlans = plans.filter((plan: any) => plan.isActive);
  const activePlans = sellablePlans.length;
  // Price KPIs only consider plans that are available for new subscriptions.
  const lowestMonthly = sellablePlans.length ? Math.min(...sellablePlans.map((plan: any) => Number(plan.monthlyPrice || 0))) : null;
  const highestMonthly = sellablePlans.length ? Math.max(...sellablePlans.map((plan: any) => Number(plan.monthlyPrice || 0))) : null;

  return (
    <>
    <FinPage>
      <FinHead page="/pricing-plans">
        {canCreate ? (
          <Button onClick={() => edit()}>
            <Icon name="plus" size={17} /> New Plan
          </Button>
        ) : null}
      </FinHead>

      {plansQuery.isLoading ? (
        <FinCard>
          <FinLoading label="Loading pricing plans..." />
        </FinCard>
      ) : plansQuery.isError ? (
        <FinCard>
          <FinEmpty
            icon="info"
            title="Pricing plans could not be loaded"
            body={(plansQuery.error as any)?.response?.data?.message || (plansQuery.error as Error)?.message || "Please try again."}
            action={<Button variant="outline" size="sm" onClick={() => plansQuery.refetch()}>Try Again</Button>}
          />
        </FinCard>
      ) : plans.length === 0 ? (
        <FinCard>
          <FinEmpty
            icon="tag"
            title="No pricing plans yet"
            body="Create a reusable subscription package for your sales team."
            action={canCreate ? <Button size="sm" onClick={() => edit()}><Icon name="plus" size={15} />New Plan</Button> : null}
          />
        </FinCard>
      ) : (
        <>
          <FinKpis
            tiles={[
              { id: "plans", label: "Pricing plans", value: plans.length, icon: "tag", note: "packages your team can sell" },
              { id: "active", label: "Available", value: activePlans, icon: "checkCircle", tone: "var(--green)", note: "open for new subscriptions" },
              { id: "from", label: "Starting at", value: lowestMonthly === null ? "-" : money(lowestMonthly), icon: "dollar", tone: "var(--amber)", note: lowestMonthly === null ? "no plans available for sale" : "lowest available monthly price" },
              { id: "top", label: "Top tier", value: highestMonthly === null ? "-" : money(highestMonthly), icon: "crown", tone: "var(--pink)", note: highestMonthly === null ? "no plans available for sale" : "highest available monthly price" },
            ]}
          />
          <div className="fin-grid-3 fin-plans">
            {plans.map((plan: any, i: number) => (
              <Card key={plan.id} className={plan.isActive ? "st-card st-plan" : "st-card st-plan fin-plan-off"} d={460 + i * 60}>
                <span className="st-plan-glow" aria-hidden="true" />
                <div className="st-plan-head rv" style={{ "--i": 0 } as CSSProperties}>
                  <FinChip tone={plan.isActive ? "green" : "neutral"}>{plan.isActive ? "Active" : "Inactive"}</FinChip>
                  {canUpdate ? (
                    <Button variant="ghost" size="icon" aria-label={`Edit ${plan.planName}`} onClick={() => edit(plan)}>
                      <Icon name="pencil" size={16} />
                    </Button>
                  ) : null}
                </div>
                <h3 className="rv" style={{ "--i": 1 } as CSSProperties}>{plan.planName}</h3>
                <p className="st-plan-price rv" style={{ "--i": 2 } as CSSProperties}>
                  <strong>{money(plan.monthlyPrice)}</strong>
                  <span>/ month</span>
                </p>
                <dl className="fin-dl rv" style={{ "--i": 3 } as CSSProperties}>
                  <div><small>Annual</small><strong>{money(plan.annualPrice)}</strong></div>
                  <div><small>Setup Fee</small><strong>{money(plan.setupFee)}</strong></div>
                  <div><small>Seats</small><strong>{plan.seatLimit || "Unlimited"}</strong></div>
                </dl>
                {(plan.includedFeatures || []).length ? (
                  <ul className="st-plan-feat rv" style={{ "--i": 4 } as CSSProperties}>
                    {(plan.includedFeatures || []).map((feature: string) => (
                      <li key={feature}>
                        <Icon name="check" size={14} stroke={2.6} /> {feature}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </Card>
            ))}
          </div>
        </>
      )}
    </FinPage>
      <Dialog open={open} onOpenChange={(nextOpen) => { if (!saveMutation.isPending) setOpen(nextOpen); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{form.id ? "Edit Plan" : "Create Plan"}</DialogTitle><DialogDescription>Configure recurring prices, setup fees, seat limits, and included Sales CRM features. Fields marked * are required.</DialogDescription></DialogHeader>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2 md:col-span-2"><Label htmlFor="plan-name">Plan Name <span aria-hidden="true" className="text-destructive">*</span></Label><Input id="plan-name" required aria-required="true" value={form.planName} onChange={(e) => setForm((c: any) => ({ ...c, planName: e.target.value }))} /></div>
            <div className="space-y-2"><Label htmlFor="plan-monthly-price">Monthly Price</Label><Input id="plan-monthly-price" type="number" min="0" step="0.01" value={form.monthlyPrice} onChange={(e) => setForm((c: any) => ({ ...c, monthlyPrice: e.target.value }))} /></div>
            <div className="space-y-2"><Label htmlFor="plan-annual-price">Annual Price</Label><Input id="plan-annual-price" type="number" min="0" step="0.01" value={form.annualPrice} onChange={(e) => setForm((c: any) => ({ ...c, annualPrice: e.target.value }))} /></div>
            <div className="space-y-2"><Label htmlFor="plan-setup-fee">Setup Fee</Label><Input id="plan-setup-fee" type="number" min="0" step="0.01" value={form.setupFee} onChange={(e) => setForm((c: any) => ({ ...c, setupFee: e.target.value }))} /></div>
            <div className="space-y-2"><Label htmlFor="plan-seat-limit">Seat Limit</Label><Input id="plan-seat-limit" type="number" min="1" step="1" value={form.seatLimit || ""} onChange={(e) => setForm((c: any) => ({ ...c, seatLimit: e.target.value }))} /></div>
            <div className="space-y-2 md:col-span-2"><Label htmlFor="plan-features">Included Features</Label><Textarea id="plan-features" rows={5} value={form.includedFeatures} onChange={(e) => setForm((c: any) => ({ ...c, includedFeatures: e.target.value }))} placeholder="One feature per line" /></div>
            <label className="md:col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(form.isActive)} onChange={(event) => setForm((current: any) => ({ ...current, isActive: event.target.checked }))} />Available for new subscriptions</label>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setOpen(false)} disabled={saveMutation.isPending}>Cancel</Button><Button onClick={handleSave} disabled={saveMutation.isPending} className="bg-brand-active hover:bg-success">{saveMutation.isPending ? <Loader2 className="mr-2 animate-spin" size={16} /> : null}Save Plan</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
