import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useLocation } from "react-router-dom";
import { ArrowLeft, BarChart3, Copy, Download, Eye, FileText, GripVertical, Plus, Save, Send, Trash2, Upload, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/use-toast";
import { useHasPermission } from "@/hooks/usePermissionAccess";
import { usePageCreateEvent } from "@/hooks/usePageCreateEvent";
import {
  archiveForm,
  createForm,
  deleteFormSubmission,
  downloadFormSubmissions,
  duplicateForm,
  FormBuilderField,
  FormBuilderForm,
  getForm,
  getFormAnalytics,
  getForms,
  getFormSubmissions,
  getFormsSummary,
  publishForm,
  updateForm,
} from "@/features/forms/services/forms-service";
import { getLeadSources, LeadSourceEntity } from "@/features/leads/services/lead-sources-service";
import { CrmPageHeader } from "@/components/crm/CrmPageHeader";

const FIELD_TYPES = [
  "text", "textarea", "email", "phone", "number", "url", "date", "time", "address",
  "dropdown", "radio", "checkbox_group", "multi_select", "hidden", "section_heading", "divider",
] as const;

const CRM_MAPPINGS = [
  ["none", "No mapping"],
  ["fullName", "Full Name"],
  ["firstName", "First Name"],
  ["lastName", "Last Name"],
  ["email", "Email"],
  ["phone", "Phone"],
  ["companyName", "Company"],
  ["website", "Website"],
  ["address", "Address"],
  ["notes", "Notes"],
  ["potentialValue", "Potential Value"],
];

const CHOICE_FIELD_TYPES = ["dropdown", "radio", "checkbox_group", "multi_select"] as const;

function isChoiceField(type: FormBuilderField["type"]) {
  return (CHOICE_FIELD_TYPES as readonly string[]).includes(type);
}

function defaultOptions(type: FormBuilderField["type"], currentOptions?: FormBuilderField["options"]) {
  if (!isChoiceField(type)) return [];
  return currentOptions?.length
    ? currentOptions
    : [
        { id: crypto.randomUUID(), label: "Option 1", value: "option_1" },
        { id: crypto.randomUUID(), label: "Option 2", value: "option_2" },
      ];
}

function labelsToOptions(value: string) {
  return value
    .split("\n")
    .map((label) => label.trim())
    .filter(Boolean)
    .map((label, index) => ({
      id: crypto.randomUUID(),
      label,
      value: label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || `option_${index + 1}`,
    }));
}

const defaultField = (type: FormBuilderField["type"] = "text", index = 0): FormBuilderField => ({
  id: crypto.randomUUID(),
  type,
  label: type === "textarea" ? "Message" : "New Field",
  internalName: `field_${Date.now()}`,
  required: false,
  width: "FULL",
  options: defaultOptions(type),
  order: index,
});

function publicFormUrl(publicId: string) {
  return `${window.location.origin}/forms/${publicId}`;
}

function apiEmbedUrl(publicId: string) {
  const apiOrigin = import.meta.env.VITE_API_URL || "https://salesapi.zodo.ca/api/v1";
  return `${String(apiOrigin).replace(/\/$/, "")}/public/forms/${publicId}/embed.js`;
}

export default function FormBuilderPage() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { toast } = useToast();
  const canCreate = useHasPermission("forms.create");
  const canUpdate = useHasPermission("forms.update");
  const canPublish = useHasPermission("forms.publish");
  const canViewSubmissions = useHasPermission("forms.submissions.view");
  const canViewAnalytics = useHasPermission("forms.analytics.view");
  const canDelete = useHasPermission("forms.delete");
  const isNew = location.pathname.endsWith("/new");
  const isSubmissions = location.pathname.endsWith("/submissions");
  const isAnalytics = location.pathname.endsWith("/analytics");
  const [forms, setForms] = useState<FormBuilderForm[]>([]);
  const [form, setForm] = useState<FormBuilderForm | null>(null);
  const [submissions, setSubmissions] = useState<any[]>([]);
  const [analytics, setAnalytics] = useState<any>(null);
  const [summary, setSummary] = useState<any>(null);
  const [leadSources, setLeadSources] = useState<LeadSourceEntity[]>([]);
  const [selectedSubmission, setSelectedSubmission] = useState<any>(null);
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const canEditForm = isNew ? canCreate : canUpdate;

  const selectedField = useMemo(() => form?.fields.find((field) => field.id === selectedFieldId) || form?.fields[0], [form, selectedFieldId]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (isNew) {
        setForm({
          id: "",
          name: "New Lead Capture Form",
          description: "",
          status: "DRAFT",
          thankYouMessage: "Thanks for your submission. We will be in touch soon.",
          publicId: "",
          slug: "",
          fields: [
            { id: "full-name", type: "text", label: "Full Name", internalName: "full_name", required: true, crmMapping: "fullName", width: "FULL", order: 0 },
            { id: "email", type: "email", label: "Email", internalName: "email", required: true, crmMapping: "email", width: "HALF", order: 1 },
            { id: "phone", type: "phone", label: "Phone", internalName: "phone", required: true, crmMapping: "phone", width: "HALF", order: 2 },
            { id: "company", type: "text", label: "Company", internalName: "company", required: true, crmMapping: "companyName", width: "FULL", order: 3 },
            { id: "message", type: "textarea", label: "Message", internalName: "message", required: false, crmMapping: "notes", width: "FULL", order: 4 },
          ],
          settings: {},
          spamProtection: { honeypot: true },
          notificationEmails: [],
          assignmentRules: {},
          duplicateHandling: "FLAG_DUPLICATE",
          submissionCount: 0,
          viewCount: 0,
          conversionRate: 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
        setLoading(false);
        return;
      }
      if (id) {
        const nextForm = await getForm(id);
        setForm(nextForm);
        setSelectedFieldId(nextForm.fields[0]?.id || null);
        if (isSubmissions) {
          const result = await getFormSubmissions(id);
          setSubmissions(result.data || []);
        }
        if (isAnalytics) {
          setAnalytics(await getFormAnalytics(id));
        }
      } else {
        const result = await getForms({ limit: 100 });
        setForms(result.data || []);
        setSummary(null);
        if (canViewAnalytics) {
          void getFormsSummary()
            .then(setSummary)
            .catch((error) => {
              console.warn("Form analytics summary could not be loaded", error);
              setSummary(null);
            });
        }
      }
    } catch (error: any) {
      toast({ title: "Forms unavailable", description: error?.response?.data?.message || "Could not load forms.", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [canViewAnalytics, id, isAnalytics, isNew, isSubmissions, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!id && !isNew) return;
    void getLeadSources({ isActive: true, limit: 100 })
      .then(setLeadSources)
      .catch((error) => {
        console.warn("Lead sources could not be loaded for form mapping", error);
        setLeadSources([]);
      });
  }, [id, isNew]);

  function updateLocal(patch: Partial<FormBuilderForm>) {
    if (!canEditForm) return;
    setForm((current) => current ? { ...current, ...patch } : current);
  }

  function updateField(fieldId: string, patch: Partial<FormBuilderField>) {
    if (!canEditForm) return;
    setForm((current) => current ? {
      ...current,
      fields: current.fields.map((field) => field.id === fieldId ? { ...field, ...patch } : field),
    } : current);
  }

  function updateFieldType(field: FormBuilderField, type: FormBuilderField["type"]) {
    updateField(field.id, {
      type,
      options: defaultOptions(type, field.options),
      crmMapping: isChoiceField(type) && field.crmMapping === "potentialValue" ? null : field.crmMapping,
    });
  }

  function addField(type: FormBuilderField["type"]) {
    if (!canEditForm) return;
    setForm((current) => {
      if (!current) return current;
      const field = defaultField(type, current.fields.length);
      setSelectedFieldId(field.id);
      return { ...current, fields: [...current.fields, field] };
    });
  }

  function moveField(fieldId: string, direction: -1 | 1) {
    if (!canEditForm) return;
    setForm((current) => {
      if (!current) return current;
      const index = current.fields.findIndex((field) => field.id === fieldId);
      const nextIndex = index + direction;
      if (index < 0 || nextIndex < 0 || nextIndex >= current.fields.length) return current;
      const fields = [...current.fields];
      const [field] = fields.splice(index, 1);
      fields.splice(nextIndex, 0, field);
      return { ...current, fields: fields.map((item, order) => ({ ...item, order })) };
    });
  }

  async function save() {
    if (!form || !canEditForm) return;
    setSaving(true);
    try {
      const payload = {
        name: form.name,
        description: form.description || null,
        leadSourceId: form.leadSourceId || null,
        thankYouMessage: form.thankYouMessage,
        redirectUrl: form.redirectUrl || null,
        fields: form.fields,
        settings: form.settings,
        spamProtection: form.spamProtection,
        notificationEmails: form.notificationEmails,
        assignmentRules: form.assignmentRules,
        duplicateHandling: form.duplicateHandling,
        submissionLimit: form.submissionLimit || null,
      };
      const saved = form.id ? await updateForm(form.id, payload) : await createForm(payload);
      setForm(saved);
      toast({ title: "Form saved", description: "Your form builder changes are saved." });
      if (!form.id) navigate(`/leads/sources/forms/${saved.id}/edit`, { replace: true });
    } catch (error: any) {
      toast({ title: "Save failed", description: error?.response?.data?.message || "Could not save form.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  async function publish() {
    if (!form?.id || !canPublish) return;
    try {
      const saved = await publishForm(form.id);
      setForm(saved);
      toast({ title: "Form published", description: "The hosted form and embed codes are active." });
    } catch (error: any) {
      toast({ title: "Publish failed", description: error?.response?.data?.message || "Could not publish form.", variant: "destructive" });
    }
  }

  async function duplicate(itemId: string) {
    if (!canCreate) return;
    try {
      await duplicateForm(itemId);
      await load();
      toast({ title: "Form duplicated" });
    } catch (error: any) {
      toast({ title: "Duplicate failed", description: error?.response?.data?.message || "Could not duplicate form.", variant: "destructive" });
    }
  }

  async function archive() {
    if (!form?.id || !canUpdate) return;
    try {
      const saved = await archiveForm(form.id);
      setForm(saved);
      toast({ title: "Form archived" });
    } catch (error: any) {
      toast({ title: "Archive failed", description: error?.response?.data?.message || "Could not archive form.", variant: "destructive" });
    }
  }

  async function exportSubmissions() {
    if (!form?.id || !canViewSubmissions) return;
    try {
      await downloadFormSubmissions(form.id, `${form.slug || "form"}-submissions.csv`);
    } catch (error: any) {
      toast({ title: "Export failed", description: error?.response?.data?.message || "Could not export submissions.", variant: "destructive" });
    }
  }

  async function removeSubmission(submissionId: string) {
    if (!form?.id || !canDelete) return;
    if (!window.confirm("Delete this form submission? The linked lead will not be deleted.")) return;
    try {
      await deleteFormSubmission(form.id, submissionId);
      setSelectedSubmission((current: any) => current?.id === submissionId ? null : current);
      await load();
      toast({ title: "Submission deleted" });
    } catch (error: any) {
      toast({ title: "Delete failed", description: error?.response?.data?.message || "Could not delete submission.", variant: "destructive" });
    }
  }

  function copy(value: string) {
    void navigator.clipboard.writeText(value);
    toast({ title: "Copied" });
  }

  // Top header "Create Form" dispatches this event; the in-page button stays
  // as the mobile-only fallback (command bar is hidden below md).
  usePageCreateEvent("zodo:forms-create", () => {
    if (!id && !isNew && canCreate) navigate("/leads/sources/forms/new");
  });

  if (loading) return <div className="p-6 text-sm text-muted-foreground">Loading forms...</div>;

  if (!id && !isNew) {
    return (
      <main className="space-y-6 p-4 sm:p-6">
        <CrmPageHeader
          page="/leads/sources/forms"
          title="Form Builder"
          actions={canCreate && (
            <Button asChild className="rounded-xl bg-primary text-primary-foreground hover:bg-brand-active md:hidden">
              <Link to="/leads/sources/forms/new"><Plus className="mr-2 h-4 w-4" />New Form</Link>
            </Button>
          )}
        />

        <div className={`grid grid-cols-2 gap-3 ${canViewAnalytics ? "sm:grid-cols-3" : "sm:grid-cols-1"}`}>
          <Metric label="Forms" value={summary?.forms || forms.length} icon={FileText} />
          {canViewAnalytics && <Metric label="Submissions" value={summary?.submissions || 0} icon={Users} />}
          {canViewAnalytics && <Metric label="Top Form" value={summary?.topForms?.[0]?.name || "None yet"} icon={BarChart3} />}
        </div>

        <div className="overflow-x-auto rounded-2xl border bg-card">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-background text-left text-xs uppercase text-muted-foreground">
              <tr><th className="p-4">Form</th><th>Status</th><th>Views</th><th>Submissions</th><th>Conversion</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {forms.map((item) => (
                <tr key={item.id} className="border-t">
                  <td className="p-4"><p className="font-semibold text-foreground">{item.name}</p><p className="text-xs text-muted-foreground">{item.description}</p></td>
                  <td><Badge variant={item.status === "PUBLISHED" ? "default" : "secondary"}>{item.status}</Badge></td>
                  <td>{item.viewCount}</td>
                  <td>{item.submissionCount}</td>
                  <td>{Number(item.conversionRate || 0).toFixed(1)}%</td>
                  <td className="space-x-2">
                    <Button asChild size="sm" variant="outline"><Link to={canUpdate ? `/leads/sources/forms/${item.id}/edit` : `/leads/sources/forms/${item.id}`}>{canUpdate ? "Edit" : "View"}</Link></Button>
                    {canViewSubmissions && <Button asChild size="sm" variant="outline"><Link to={`/leads/sources/forms/${item.id}/submissions`}>Submissions</Link></Button>}
                    {canCreate && <Button size="sm" variant="ghost" onClick={() => void duplicate(item.id)}>Duplicate</Button>}
                  </td>
                </tr>
              ))}
              {!forms.length && <tr><td colSpan={6} className="p-8 text-center text-muted-foreground">No forms yet. Create your first lead capture form.</td></tr>}
            </tbody>
          </table>
        </div>
      </main>
    );
  }

  if (isSubmissions && form) {
    return (
      <main className="space-y-5 p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Header title={`${form.name} Submissions`} back={`/leads/sources/forms/${form.id}/edit`} />
          <Button variant="outline" onClick={() => void exportSubmissions()}><Download className="mr-2 h-4 w-4" />Export CSV</Button>
        </div>
        <div className="overflow-x-auto rounded-2xl border bg-card">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-background text-left text-xs uppercase text-muted-foreground">
              <tr><th className="p-4">Submitted</th><th>Status</th><th>Name</th><th>Email</th><th>Phone</th><th>Lead</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {submissions.map((item) => (
                <Fragment key={item.id}>
                  <tr className="border-t">
                    <td className="p-4">{new Date(item.submittedAt).toLocaleString()}</td>
                    <td><Badge variant="secondary">{item.status}</Badge></td>
                    <td>{item.lead ? `${item.lead.firstName} ${item.lead.lastName}` : String(item.mappedLeadData?.fullName || "")}</td>
                    <td>{item.lead?.email || String(item.mappedLeadData?.email || "")}</td>
                    <td>{item.lead?.phone || String(item.mappedLeadData?.phone || "")}</td>
                    <td>{item.leadId ? <Link className="text-primary" to={`/leads/${item.leadId}`}>Open lead</Link> : "-"}</td>
                    <td className="space-x-2 whitespace-nowrap">
                      <Button size="sm" variant="ghost" onClick={() => setSelectedSubmission((current: any) => current?.id === item.id ? null : item)}>View</Button>
                      {canDelete && <Button size="sm" variant="ghost" className="text-destructive" onClick={() => void removeSubmission(item.id)}>Delete</Button>}
                    </td>
                  </tr>
                  {selectedSubmission?.id === item.id && (
                    <tr className="border-t bg-background"><td colSpan={7} className="p-4"><pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-xl border bg-card p-4 text-xs">{JSON.stringify({ submittedData: item.submittedData, mappedLeadData: item.mappedLeadData, unmappedData: item.unmappedData, tracking: item.tracking }, null, 2)}</pre></td></tr>
                  )}
                </Fragment>
              ))}
              {!submissions.length && <tr><td colSpan={7} className="p-8 text-center text-muted-foreground">No submissions yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </main>
    );
  }

  if (isAnalytics && form) {
    return (
      <main className="space-y-5 p-4 sm:p-6">
        <Header title={`${form.name} Analytics`} back={`/leads/sources/forms/${form.id}/edit`} />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Metric label="Views" value={form.viewCount} icon={Eye} />
          <Metric label="Submissions" value={form.submissionCount} icon={Send} />
          <Metric label="Conversion" value={`${Number(form.conversionRate || 0).toFixed(1)}%`} icon={BarChart3} />
        </div>
        <div className="rounded-2xl border bg-card p-5">
          <h2 className="font-semibold">Status breakdown</h2>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(analytics?.byStatus || []).map((item: any) => <Metric key={item.status} label={item.status} value={item.count} icon={FileText} />)}
          </div>
        </div>
      </main>
    );
  }

  if (!form) return null;

  return (
    <main className="space-y-5 p-4 sm:p-6">
      <Header title={isNew ? "New Form" : form.name} back="/leads/sources/forms" />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <section className="space-y-4">
          <div className="rounded-2xl border bg-card p-5">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2"><Label>Name</Label><Input disabled={!canEditForm} value={form.name} onChange={(e) => updateLocal({ name: e.target.value })} /></div>
              <div className="space-y-2"><Label>Duplicate handling</Label><Select disabled={!canEditForm} value={form.duplicateHandling} onValueChange={(value: any) => updateLocal({ duplicateHandling: value })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="FLAG_DUPLICATE">Flag duplicate</SelectItem><SelectItem value="IGNORE">Ignore duplicate</SelectItem><SelectItem value="UPDATE_EXISTING">Update existing</SelectItem><SelectItem value="CREATE_NEW">Create new</SelectItem></SelectContent></Select></div>
              <div className="space-y-2"><Label>Lead source</Label><Select disabled={!canEditForm} value={form.leadSourceId || "none"} onValueChange={(value) => updateLocal({ leadSourceId: value === "none" ? null : value })}><SelectTrigger><SelectValue placeholder="Select lead source" /></SelectTrigger><SelectContent><SelectItem value="none">No linked source</SelectItem>{leadSources.map((source) => <SelectItem key={String(source.id)} value={String(source.id)}>{source.name || "Unnamed source"}</SelectItem>)}</SelectContent></Select></div>
              <div className="space-y-2"><Label>Redirect URL (optional)</Label><Input disabled={!canEditForm} type="url" value={form.redirectUrl || ""} onChange={(e) => updateLocal({ redirectUrl: e.target.value || null })} placeholder="https://example.com/thank-you" /></div>
              <div className="space-y-2 md:col-span-2"><Label>Description</Label><Textarea disabled={!canEditForm} value={form.description || ""} onChange={(e) => updateLocal({ description: e.target.value })} /></div>
              <div className="space-y-2 md:col-span-2"><Label>Thank you message</Label><Textarea disabled={!canEditForm} value={form.thankYouMessage} onChange={(e) => updateLocal({ thankYouMessage: e.target.value })} /></div>
              <div className="space-y-2 md:col-span-2"><Label>Submission notification emails</Label><Input disabled={!canEditForm} value={(form.notificationEmails || []).join(", ")} onChange={(e) => updateLocal({ notificationEmails: e.target.value.split(",").map((email) => email.trim()).filter(Boolean) })} placeholder="sales@example.com, manager@example.com" /></div>
            </div>
          </div>

          <div className="rounded-2xl border bg-card p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold text-foreground">Fields</h2>
              <Select disabled={!canEditForm} onValueChange={(value: FormBuilderField["type"]) => addField(value)}>
                <SelectTrigger className="w-[220px]"><SelectValue placeholder="Add field" /></SelectTrigger>
                <SelectContent>{FIELD_TYPES.map((type) => <SelectItem key={type} value={type}>{type.replaceAll("_", " ")}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              {form.fields.map((field, index) => (
                <button key={field.id} type="button" onClick={() => setSelectedFieldId(field.id)} className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left ${selectedField?.id === field.id ? "border-primary bg-primary/5" : "bg-card"}`}>
                  <GripVertical className="h-4 w-4 text-muted-foreground" />
                  <div className="min-w-0 flex-1"><p className="font-medium">{field.label}</p><p className="text-xs text-muted-foreground">{field.type} · {field.crmMapping || "unmapped"}</p></div>
                  {canEditForm && <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); moveField(field.id, -1); }} disabled={index === 0}>Up</Button>}
                  {canEditForm && <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); moveField(field.id, 1); }} disabled={index === form.fields.length - 1}>Down</Button>}
                </button>
              ))}
            </div>
          </div>

          <Preview form={form} />
        </section>

        <aside className="space-y-4">
          <div className="rounded-2xl border bg-card p-5">
            <h2 className="mb-4 font-semibold">Field Settings</h2>
            {selectedField ? (
              <div className="space-y-3">
                <div className="space-y-2"><Label>Label</Label><Input disabled={!canEditForm} value={selectedField.label} onChange={(e) => updateField(selectedField.id, { label: e.target.value })} /></div>
                <div className="space-y-2">
                  <Label>Field type</Label>
                  <Select disabled={!canEditForm} value={selectedField.type} onValueChange={(value: FormBuilderField["type"]) => updateFieldType(selectedField, value)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{FIELD_TYPES.map((type) => <SelectItem key={type} value={type}>{type.replaceAll("_", " ")}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-2"><Label>Internal name</Label><Input disabled={!canEditForm} value={selectedField.internalName} onChange={(e) => updateField(selectedField.id, { internalName: e.target.value })} /></div>
                <div className="space-y-2"><Label>Placeholder</Label><Input disabled={!canEditForm} value={selectedField.placeholder || ""} onChange={(e) => updateField(selectedField.id, { placeholder: e.target.value })} /></div>
                <div className="space-y-2"><Label>CRM mapping</Label><Select disabled={!canEditForm} value={selectedField.crmMapping || "none"} onValueChange={(value: any) => updateField(selectedField.id, { crmMapping: value === "none" ? null : value })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{CRM_MAPPINGS.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div>
                <label className="flex items-center gap-2 text-sm"><Checkbox disabled={!canEditForm} checked={Boolean(selectedField.required)} onCheckedChange={(checked) => updateField(selectedField.id, { required: Boolean(checked) })} />Required</label>
                {isChoiceField(selectedField.type) ? (
                  <div className="space-y-2">
                    <Label>Choices</Label>
                    <Textarea
                      value={(selectedField.options || []).map((option) => option.label).join("\n")}
                      disabled={!canEditForm}
                      onChange={(e) => updateField(selectedField.id, { options: labelsToOptions(e.target.value) })}
                      placeholder="One option per line"
                      rows={5}
                    />
                    <p className="text-xs text-muted-foreground">Add one choice per line. Example: Technology, Retail, Healthcare.</p>
                  </div>
                ) : null}
                {canEditForm && <Button variant="destructive" onClick={() => updateLocal({ fields: form.fields.filter((field) => field.id !== selectedField.id) })}><Trash2 className="mr-2 h-4 w-4" />Delete field</Button>}
              </div>
            ) : <p className="text-sm text-muted-foreground">Select a field to edit it.</p>}
          </div>

          <div className="rounded-2xl border bg-card p-5">
            <h2 className="mb-4 font-semibold">Publish</h2>
            <div className="space-y-3">
              {canEditForm && <Button onClick={save} disabled={saving} className="w-full rounded-xl bg-primary text-primary-foreground hover:bg-brand-active"><Save className="mr-2 h-4 w-4" />Save</Button>}
              {canPublish && <Button onClick={publish} disabled={!form.id || form.status === "PUBLISHED"} variant="outline" className="w-full rounded-xl"><Upload className="mr-2 h-4 w-4" />Publish</Button>}
              {form.publicId && (
                <div className="space-y-2 text-xs">
                  <Label>Hosted URL</Label>
                  <CodeCopy value={publicFormUrl(form.publicId)} onCopy={copy} />
                  <Label>Iframe embed</Label>
                  <CodeCopy value={`<iframe src="${publicFormUrl(form.publicId)}" style="width:100%;min-height:620px;border:0;" loading="lazy"></iframe>`} onCopy={copy} />
                  <Label>JavaScript embed</Label>
                  <CodeCopy value={`<script src="${apiEmbedUrl(form.publicId)}"></script>`} onCopy={copy} />
                </div>
              )}
              {form.id && canViewSubmissions && <Button asChild variant="ghost" className="w-full"><Link to={`/leads/sources/forms/${form.id}/submissions`}>View submissions</Link></Button>}
              {form.id && canViewAnalytics && <Button asChild variant="ghost" className="w-full"><Link to={`/leads/sources/forms/${form.id}/analytics`}>View analytics</Link></Button>}
              {form.id && canUpdate && <Button variant="ghost" className="w-full text-destructive" onClick={() => void archive()}>Archive</Button>}
            </div>
          </div>
        </aside>
      </div>
    </main>
  );
}

function Header({ title, back }: { title: string; back: string }) {
  return <div className="flex items-center gap-3"><Button asChild variant="ghost" size="icon"><Link to={back}><ArrowLeft className="h-4 w-4" /></Link></Button><div><p className="text-sm font-semibold text-primary">Form Builder</p><h1 className="crm-toolbar-title">{title}</h1></div></div>;
}

function Metric({ label, value, icon: Icon }: { label: string; value: any; icon: any }) {
  return <div className="rounded-2xl border bg-card p-4"><div className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary"><Icon className="h-4 w-4" /></div><p className="text-xs uppercase text-muted-foreground">{label}</p><p className="mt-1 truncate text-xl font-bold text-foreground">{value}</p></div>;
}

function CodeCopy({ value, onCopy }: { value: string; onCopy: (value: string) => void }) {
  return <div className="flex items-center gap-2"><Input readOnly value={value} className="font-mono text-[11px]" /><Button size="icon" variant="outline" onClick={() => onCopy(value)}><Copy className="h-4 w-4" /></Button></div>;
}

function Preview({ form }: { form: FormBuilderForm }) {
  return (
    <div className="rounded-2xl border bg-card p-5">
      <h2 className="mb-4 font-semibold">Live Preview</h2>
      <div className="mx-auto max-w-2xl rounded-2xl border bg-background p-5">
        <h3 className="text-xl font-bold">{form.name}</h3>
        {form.description && <p className="mt-1 text-sm text-muted-foreground">{form.description}</p>}
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {form.fields.map((field) => <PreviewField key={field.id} field={field} />)}
        </div>
        <Button className="mt-5 rounded-xl bg-primary text-primary-foreground">Submit</Button>
      </div>
    </div>
  );
}

function PreviewField({ field }: { field: FormBuilderField }) {
  const className = field.width === "HALF" ? "" : "sm:col-span-2";
  if (field.type === "section_heading") return <h4 className={`${className} font-semibold`}>{field.label}</h4>;
  if (field.type === "divider") return <hr className={className} />;
  if (field.type === "hidden") return null;

  return (
    <div className={className}>
      <Label>{field.label}{field.required && <span className="text-destructive"> *</span>}</Label>
      {field.type === "textarea" ? (
        <Textarea placeholder={field.placeholder || ""} />
      ) : ["dropdown", "radio"].includes(field.type) ? (
        <Select>
          <SelectTrigger><SelectValue placeholder={field.placeholder || "Select an option"} /></SelectTrigger>
          <SelectContent>{(field.options || []).map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
        </Select>
      ) : ["checkbox_group", "multi_select"].includes(field.type) ? (
        <div className="mt-2 space-y-2 rounded-xl border bg-card p-3">
          {(field.options || []).map((option) => (
            <label key={option.value} className="flex items-center gap-2 text-sm"><Checkbox />{option.label}</label>
          ))}
        </div>
      ) : (
        <Input placeholder={field.placeholder || ""} type={field.type === "phone" ? "tel" : field.type === "address" ? "text" : field.type} />
      )}
      {field.helpText && <p className="mt-1 text-xs text-muted-foreground">{field.helpText}</p>}
    </div>
  );
}
