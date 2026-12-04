import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/use-toast";
import { WorkspaceMetric } from "@/components/crm/WorkspaceUi";
import { CrmPageHeader } from "@/components/crm/CrmPageHeader";
import { createEmailTemplate, getEmailTemplates, updateEmailTemplate } from "@/features/engagement/services/engagement-service";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import { usePageCreateEvent } from "@/hooks/usePageCreateEvent";
import { AlertCircle, CheckCircle2, Copy, LayoutTemplate, Loader2, Mail, Pencil, Plus, Tags } from "lucide-react";

const categories = ["Cold Outreach", "Demo Follow-up", "Proposal Follow-up", "Renewal", "Re-engagement"];
const variables = ["contactName", "companyName", "repName", "proposalLink", "planName"];
const emptyTemplate = { templateName: "", subject: "", body: "", category: "Cold Outreach", isActive: true };

function preview(text: string) {
  return variables.reduce((value, variable) => value.split(`{{${variable}}}`).join({
    contactName: "Alex",
    companyName: "North Star Software",
    repName: "Zodo Sales",
    proposalLink: "[proposal link]",
    planName: "Professional",
  }[variable] || variable), text || "");
}

export default function EmailTemplatesPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const canCreateTemplates = useCanPerformAction("email_templates", "create");
  const canUpdateTemplates = useCanPerformAction("email_templates", "update");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<any>(emptyTemplate);
  const templatesQuery = useQuery({ queryKey: ["email-templates"], queryFn: () => getEmailTemplates() });
  const saveMutation = useMutation({
    mutationFn: () => {
      if (!String(form.templateName || "").trim() || !String(form.subject || "").trim() || !String(form.body || "").trim()) {
        throw new Error("Template name, subject, and body are required.");
      }
      const payload = { templateName: form.templateName.trim(), subject: form.subject.trim(), body: form.body.trim(), category: form.category, isActive: form.isActive, variables };
      return form.id ? updateEmailTemplate(form.id, payload) : createEmailTemplate(payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["email-templates"] });
      setOpen(false);
      toast({ title: "Template saved" });
    },
    onError: (error: any) => toast({ title: "Template save failed", description: error?.response?.data?.message || error?.message, variant: "destructive" }),
  });
  const statusMutation = useMutation({
    mutationFn: (template: any) => updateEmailTemplate(template.id, { isActive: !template.isActive }),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["email-templates"] }); toast({ title: "Template status updated" }); },
    onError: (error: any) => toast({ title: "Status update failed", description: error?.response?.data?.message || error?.message, variant: "destructive" }),
  });

  useEffect(() => { if (!open) setForm(emptyTemplate); }, [open]);

  const edit = (template?: any) => {
    setForm(template || emptyTemplate);
    setOpen(true);
  };
  // Top header "New Template" dispatches this event; the in-page button stays
  // as the mobile-only fallback (command bar is hidden below md).
  usePageCreateEvent("zodo:email-templates-create", () => {
    if (canCreateTemplates) edit();
  });
  const templates = templatesQuery.data || [];

  return (
    <div className="min-h-full">
      <main className="page-shell">
        <CrmPageHeader page="/email-templates" actions={canCreateTemplates ? <Button onClick={() => edit()} className="gap-2 bg-primary hover:bg-brand-active md:hidden"><Plus size={16} />New Template</Button> : undefined} />
        {templatesQuery.isError && <div role="alert" className="rounded-md border border-destructive bg-card p-4 text-sm text-destructive"><AlertCircle className="mr-2 inline" size={16} />Templates could not be loaded. <Button variant="link" onClick={() => templatesQuery.refetch()}>Try again</Button></div>}
        {templatesQuery.isLoading && <div className="py-8 text-center text-sm text-muted-foreground"><Loader2 className="mx-auto mb-2 animate-spin" size={22} />Loading templates...</div>}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <WorkspaceMetric title="Total Templates" value={templates.length} icon={LayoutTemplate} />
          <WorkspaceMetric title="Active" value={templates.filter((item) => item.isActive).length} icon={CheckCircle2} tone="green" delay={0.04} />
          <WorkspaceMetric title="Categories" value={new Set(templates.map((item) => item.category)).size} icon={Tags} tone="blue" delay={0.08} />
          <WorkspaceMetric title="Variables" value={variables.length} icon={Mail} tone="amber" delay={0.12} />
        </div>
        <div className="grid gap-4 md:grid-cols-2">
        {!templatesQuery.isError && templates.map((template) => (
          <div key={template.id} className="rounded-card border border-border bg-card p-5">
            <div className="flex items-start justify-between gap-3">
              <div><h2 className="font-semibold text-foreground">{template.templateName}</h2><p className="mt-1 text-sm text-muted-foreground">{template.subject}</p></div>
              {canUpdateTemplates && <Button variant="ghost" size="icon" onClick={() => edit(template)} aria-label={`Edit ${template.templateName}`}><Pencil size={16} /></Button>}
            </div>
            <div className="mt-3 flex gap-2"><Badge variant="outline">{template.category}</Badge><Badge variant="outline">{template.isActive ? "Active" : "Inactive"}</Badge></div>
            <div className="mt-4 rounded-md bg-background p-3 text-sm text-muted-foreground whitespace-pre-wrap">{preview(template.body).slice(0, 260)}</div>
            <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={async () => { try { await navigator.clipboard.writeText(`${template.subject}\n\n${template.body}`); toast({ title: "Template copied" }); } catch { toast({ title: "Could not copy template", variant: "destructive" }); } }}><Copy size={14} className="mr-2" />Copy draft</Button>{canUpdateTemplates && <Button size="sm" variant="outline" disabled={statusMutation.isPending} onClick={() => statusMutation.mutate(template)}>{template.isActive ? "Deactivate" : "Activate"}</Button>}</div>
          </div>
        ))}
        {!templatesQuery.isLoading && !templatesQuery.isError && !templates.length && <div className="rounded-md border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground md:col-span-2"><Mail className="mx-auto mb-3 text-primary" />Create your first reusable sales email template.</div>}
        </div>
      </main>
      <Dialog open={open && (form.id ? canUpdateTemplates : canCreateTemplates)} onOpenChange={(nextOpen) => {
        if (!nextOpen || (form.id ? canUpdateTemplates : canCreateTemplates)) setOpen(nextOpen);
      }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{form.id ? "Edit Template" : "Create Template"}</DialogTitle>
            <DialogDescription>Create reusable, tenant-scoped email content for sales outreach and follow-up.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2"><Label>Template Name</Label><Input value={form.templateName} onChange={(e) => setForm((c: any) => ({ ...c, templateName: e.target.value }))} /></div>
            <div className="space-y-2"><Label>Category</Label><Select value={form.category} onValueChange={(value) => setForm((c: any) => ({ ...c, category: value }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{categories.map((category) => <SelectItem key={category} value={category}>{category}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-2 md:col-span-2"><Label>Subject</Label><Input value={form.subject} onChange={(e) => setForm((c: any) => ({ ...c, subject: e.target.value }))} /></div>
            <div className="space-y-2 md:col-span-2"><Label>Body</Label><Textarea rows={10} value={form.body} onChange={(e) => setForm((c: any) => ({ ...c, body: e.target.value }))} placeholder="Hi {{contactName}}, ..." /></div>
            <label className="md:col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(form.isActive)} onChange={(event) => setForm((current: any) => ({ ...current, isActive: event.target.checked }))} />Active</label>
            <div className="md:col-span-2 rounded-lg bg-background p-3 text-sm text-muted-foreground"><p className="font-medium text-foreground">Sample preview</p><p className="mt-2 whitespace-pre-wrap">{preview(form.body)}</p></div>
          </div>
          <DialogFooter><Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending || !String(form.templateName || "").trim() || !String(form.subject || "").trim() || !String(form.body || "").trim()} className="bg-primary hover:bg-brand-active">{saveMutation.isPending ? "Saving..." : "Save Template"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
