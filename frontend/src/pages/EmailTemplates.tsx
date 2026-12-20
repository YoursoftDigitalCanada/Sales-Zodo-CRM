import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/use-toast";
import { Card, Chip } from "@/components/planora/tpl/ui";
import { Icon, TplAlert, TplEmpty, TplHead, TplKpis, TplLoading, TplPage } from "@/pages/workspace-tpl/parts";
import { createEmailTemplate, getEmailTemplates, updateEmailTemplate } from "@/features/engagement/services/engagement-service";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";

const categories = ["Cold Outreach", "Demo Follow-up", "Proposal Follow-up", "Renewal", "Re-engagement"];
const variables = ["contactName", "companyName", "repName", "proposalLink", "planName"];
const emptyTemplate = { templateName: "", subject: "", body: "", category: "Cold Outreach", isActive: true };

const PREVIEW_LENGTH = 260;

/** Card preview: cut at a word boundary with an ellipsis when the body is longer. */
function excerpt(text: string) {
  const body = String(text || "");
  if (body.length <= PREVIEW_LENGTH) return body;
  const cut = body.slice(0, PREVIEW_LENGTH);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > PREVIEW_LENGTH * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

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

  // The form is reset when the dialog opens (edit / New Template), not on close, so the title
  // doesn't flip to "Create Template" during the closing animation.

  /* The top bar's "New Template" action. */
  useEffect(() => {
    const onCreate = () => {
      if (!canCreateTemplates) {
        toast({ title: "Access denied", description: "You do not have permission to create email templates.", variant: "destructive" });
        return;
      }
      setForm(emptyTemplate);
      setOpen(true);
    };
    window.addEventListener("zodo:email-templates-create", onCreate);
    return () => window.removeEventListener("zodo:email-templates-create", onCreate);
  }, [canCreateTemplates, toast]);

  const edit = (template?: any) => {
    setForm(template || emptyTemplate);
    setOpen(true);
  };
  const templates = templatesQuery.data || [];
  const kpiLoading = templatesQuery.isLoading;
  const categoryOptions = form.category && !categories.includes(form.category) ? [form.category, ...categories] : categories;
  const missing = [
    !String(form.templateName || "").trim() && "name",
    !String(form.subject || "").trim() && "subject",
    !String(form.body || "").trim() && "body",
  ].filter(Boolean) as string[];
  const insertVariable = (variable: string) =>
    setForm((c: any) => ({ ...c, body: `${c.body || ""}${c.body && !/\s$/.test(c.body) ? " " : ""}{{${variable}}}` }));

  const copyDraft = async (template: any) => {
    try {
      await navigator.clipboard.writeText(`${template.subject}\n\n${template.body}`);
      toast({ title: "Template copied" });
    } catch {
      toast({ title: "Could not copy template", variant: "destructive" });
    }
  };

  return (
    <>
      <TplPage rootClass="wtp-templates">
        <TplHead page="/email-templates">
          {canCreateTemplates ? (
            <button type="button" className="btn accent" onClick={() => edit()}>
              <Icon name="plus" size={17} /> New Template
            </button>
          ) : null}
        </TplHead>
        {templatesQuery.isError ? (
          <TplAlert action={<button type="button" className="btn sm outline" onClick={() => templatesQuery.refetch()}>Try again</button>}>
            Templates could not be loaded.
          </TplAlert>
        ) : null}
        <TplKpis
          tiles={[
            { id: "total", label: "Total Templates", value: kpiLoading ? "—" : templates.length, icon: "layers", tone: "accent", note: "reusable sales emails" },
            { id: "active", label: "Active", value: kpiLoading ? "—" : templates.filter((item) => item.isActive).length, icon: "checkCircle", tone: "green", note: "available to reps" },
            { id: "cats", label: "Categories", value: kpiLoading ? "—" : new Set(templates.map((item) => item.category)).size, icon: "tag", tone: "blue", note: "outreach stages covered" },
            { id: "vars", label: "Variables", value: variables.length, icon: "mail", tone: "amber", note: "merge fields per email" },
          ]}
        />
        {templatesQuery.isLoading ? (
          <Card d={420}>
            <TplLoading label="Loading templates..." />
          </Card>
        ) : null}
        {!templatesQuery.isLoading && !templatesQuery.isError && !templates.length ? (
          <Card d={420}>
            <TplEmpty
              icon="mail"
              title="No templates yet"
              body="Create your first reusable sales email template."
              action={canCreateTemplates ? <button type="button" className="btn accent sm" onClick={() => edit()}><Icon name="plus" size={15} /> New Template</button> : null}
            />
          </Card>
        ) : null}
        {!templatesQuery.isError && templates.length ? (
          <div className="wtp-grid">
            {templates.map((template, i) => (
              <Card key={template.id} d={420 + i * 60} className="wtp-tpl-card">
                <header className="card-head">
                  <div>
                    <h3>{template.templateName}</h3>
                    <p>{template.subject}</p>
                  </div>
                  {canUpdateTemplates ? (
                    <div className="card-actions">
                      <button type="button" className="btn ghost sm" onClick={() => edit(template)} aria-label={`Edit ${template.templateName}`}>
                        <Icon name="pencil" size={16} />
                      </button>
                    </div>
                  ) : null}
                </header>
                <div className="wtp-row">
                  <Chip tone="accent">{template.category}</Chip>
                  <Chip tone={template.isActive ? "green" : "muted"} dot>{template.isActive ? "Active" : "Inactive"}</Chip>
                </div>
                <div className="wtp-box wtp-prose" style={{ marginTop: 14 }}>{excerpt(template.body)}</div>
                <div className="wtp-row" style={{ marginTop: 14 }}>
                  <button type="button" className="btn sm outline" onClick={() => copyDraft(template)}>
                    <Icon name="copy" size={15} /> Copy draft
                  </button>
                  {canUpdateTemplates ? (
                    <button type="button" className="btn sm outline" disabled={statusMutation.isPending} onClick={() => statusMutation.mutate(template)}>
                      {template.isActive ? "Deactivate" : "Activate"}
                    </button>
                  ) : null}
                </div>
              </Card>
            ))}
          </div>
        ) : null}
      </TplPage>
      <Dialog open={open && (form.id ? canUpdateTemplates : canCreateTemplates)} onOpenChange={(nextOpen) => {
        if (!nextOpen || (form.id ? canUpdateTemplates : canCreateTemplates)) setOpen(nextOpen);
      }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{form.id ? "Edit Template" : "Create Template"}</DialogTitle>
            <DialogDescription>Create reusable, tenant-scoped email content for sales outreach and follow-up.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2"><Label htmlFor="tpl-name">Template Name <span className="text-destructive">*</span></Label><Input id="tpl-name" required aria-required="true" value={form.templateName} onChange={(e) => setForm((c: any) => ({ ...c, templateName: e.target.value }))} /></div>
            <div className="space-y-2"><Label htmlFor="tpl-category">Category</Label><Select value={form.category} onValueChange={(value) => setForm((c: any) => ({ ...c, category: value }))}><SelectTrigger id="tpl-category"><SelectValue placeholder="Select category" /></SelectTrigger><SelectContent>{categoryOptions.map((category) => <SelectItem key={category} value={category}>{category}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-2 md:col-span-2"><Label htmlFor="tpl-subject">Subject <span className="text-destructive">*</span></Label><Input id="tpl-subject" required aria-required="true" value={form.subject} onChange={(e) => setForm((c: any) => ({ ...c, subject: e.target.value }))} /></div>
            <div className="space-y-2 md:col-span-2"><Label htmlFor="tpl-body">Body <span className="text-destructive">*</span></Label><Textarea id="tpl-body" required aria-required="true" aria-describedby="tpl-vars" rows={10} value={form.body} onChange={(e) => setForm((c: any) => ({ ...c, body: e.target.value }))} placeholder="Hi {{contactName}}, ..." />
              <div id="tpl-vars" className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>Merge fields (click to insert):</span>
                {variables.map((variable) => (
                  <button key={variable} type="button" className="btn ghost sm" onClick={() => insertVariable(variable)}>{`{{${variable}}}`}</button>
                ))}
              </div></div>
            <label className="md:col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(form.isActive)} onChange={(event) => setForm((current: any) => ({ ...current, isActive: event.target.checked }))} />Active</label>
            <div className="md:col-span-2 rounded-lg bg-background p-3 text-sm text-muted-foreground"><p className="font-medium text-foreground">Sample preview</p><p className="mt-2 whitespace-pre-wrap">{preview(form.body)}</p></div>
          </div>
          <DialogFooter className="items-center gap-2">{missing.length ? <p className="text-xs text-muted-foreground sm:mr-auto">* Required. Add a {missing.join(", ")} to save.</p> : null}<Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending || missing.length > 0} className="bg-primary hover:bg-brand-active">{saveMutation.isPending ? "Saving..." : "Save Template"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
