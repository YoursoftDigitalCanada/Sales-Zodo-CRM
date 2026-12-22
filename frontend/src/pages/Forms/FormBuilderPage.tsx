import React, { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useLocation } from "react-router-dom";
import { useToast } from "@/components/ui/use-toast";
import { useHasPermission } from "@/hooks/usePermissionAccess";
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
import TplIcon from "@/components/planora/tpl/Icon";
import { Avatar as TAvatar, Card, CardHead, Chip, Empty, Field, PageHead, Progress as TProgress, Select as TSelect, Toggle } from "@/components/planora/tpl/ui";
import { Donut } from "@/components/planora/tpl/Charts";
import { hueOf } from "@/components/planora/tpl/format";
import { KpiRow, SRC_COLORS, TplError, TplLoading, TplPage } from "../Leads/tpl-kit";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { API_BASE_URL } from "@/services/api/config";
import { useUnsavedChangesGuard } from "@/hooks/useUnsavedChangesGuard";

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

const NON_INPUT_FIELD_TYPES = ["section_heading", "divider"];

/** Client-side checks before save/publish. Returns a list of problems (empty when valid). */
export function validateFormForSave(form: Pick<FormBuilderForm, "name" | "fields">): string[] {
  const problems: string[] = [];
  if (!form.name?.trim()) problems.push("Give the form a name.");
  const seen = new Map<string, string>();
  for (const field of form.fields) {
    if (NON_INPUT_FIELD_TYPES.includes(field.type)) continue;
    const label = field.label?.trim() || "Untitled field";
    const internal = field.internalName?.trim() || "";
    if (!internal) problems.push(`"${label}" needs an internal name.`);
    else if (seen.has(internal.toLowerCase())) problems.push(`"${label}" and "${seen.get(internal.toLowerCase())}" use the same internal name "${internal}".`);
    else seen.set(internal.toLowerCase(), label);
    if (isChoiceField(field.type) && !(field.options || []).length) problems.push(`"${label}" needs at least one choice.`);
  }
  return problems;
}

/** Labelled rows for a submission's stored data (falls back to the raw key). */
function dataRows(data: unknown, labels: Map<string, string>): Array<[string, string]> {
  if (!data || typeof data !== "object") return [];
  return Object.entries(data as Record<string, unknown>)
    .filter(([, value]) => value !== undefined && value !== null && value !== "")
    .map(([key, value]) => [labels.get(key) || key.replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2"), Array.isArray(value) ? value.join(", ") : typeof value === "object" ? JSON.stringify(value) : String(value)]);
}

function buildPayload(form: FormBuilderForm) {
  return {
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
}

function publicFormUrl(publicId: string) {
  return `${window.location.origin}/forms/${publicId}`;
}

function apiEmbedUrl(publicId: string) {
  return `${API_BASE_URL}/public/forms/${publicId}/embed.js`;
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
  const [loadError, setLoadError] = useState<string | null>(null);
  const [summaryFailed, setSummaryFailed] = useState(false);
  // Raw "Choices" textarea text while typing; options are derived from it, but the
  // text itself keeps blank lines and spaces until the textarea loses focus.
  const [choiceDraft, setChoiceDraft] = useState<{ fieldId: string; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  // The full reason a publish was refused; toasts cut long server messages off (NEW-040).
  const [publishError, setPublishError] = useState("");
  // Payload as last loaded/saved; the builder is "dirty" when what's on screen differs.
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);
  const canEditForm = isNew ? canCreate : canUpdate;

  const selectedField = useMemo(() => form?.fields.find((field) => field.id === selectedFieldId) || form?.fields[0], [form, selectedFieldId]);
  const isBuilderView = Boolean((id || isNew) && !isSubmissions && !isAnalytics);
  const dirty = Boolean(isBuilderView && canEditForm && form && savedSnapshot !== null && JSON.stringify(buildPayload(form)) !== savedSnapshot);
  const { navigate: guardedNavigate } = useUnsavedChangesGuard(dirty, {
    message: "You have unsaved changes to this form. Leave without saving and discard them?",
    onDiscard: () => setSavedSnapshot(null),
  });

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      if (isNew) {
        const draft: FormBuilderForm = {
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
        };
        setForm(draft);
        setSavedSnapshot(JSON.stringify(buildPayload(draft)));
        setLoading(false);
        return;
      }
      if (id) {
        const nextForm = await getForm(id);
        setForm(nextForm);
        setSavedSnapshot(JSON.stringify(buildPayload(nextForm)));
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
        setSummaryFailed(false);
        if (canViewAnalytics) {
          void getFormsSummary()
            .then(setSummary)
            .catch((error) => {
              console.warn("Form analytics summary could not be loaded", error);
              setSummary(null);
              setSummaryFailed(true);
            });
        }
      }
    } catch (error: any) {
      const message = error?.response?.status === 404
        ? "This form could not be found. It may have been deleted."
        : error?.response?.data?.message || "Could not load forms.";
      setLoadError(message);
      toast({ title: "Forms unavailable", description: message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [canViewAnalytics, id, isAnalytics, isNew, isSubmissions, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  /* The top bar's "Create Form" action goes where the page's own New Form link goes. */
  useEffect(() => {
    const onCreate = () => {
      if (!canCreate) {
        toast({ title: "Access denied", description: "You do not have permission to create forms.", variant: "destructive" });
        return;
      }
      if (isNew) return;
      navigate("/leads/sources/forms/new");
    };
    window.addEventListener("zodo:forms-create", onCreate);
    return () => window.removeEventListener("zodo:forms-create", onCreate);
  }, [canCreate, isNew, navigate, toast]);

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
      // Visitors never see a hidden field, so it can't be required or show a placeholder (NEW-051).
      ...(type === "hidden" ? { required: false, placeholder: null } : {}),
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


  function reportProblems(problems: string[]) {
    toast({
      title: "Fix the form before saving",
      description: problems.slice(0, 3).join(" ") + (problems.length > 3 ? ` (+${problems.length - 3} more)` : ""),
      variant: "destructive",
    });
  }

  async function save() {
    if (!form || !canEditForm) return;
    const problems = validateFormForSave(form);
    if (problems.length) {
      reportProblems(problems);
      return;
    }
    setSaving(true);
    try {
      const payload = buildPayload(form);
      const saved = form.id ? await updateForm(form.id, payload) : await createForm(payload);
      setForm(saved);
      setSavedSnapshot(JSON.stringify(buildPayload(saved)));
      toast({ title: "Form saved", description: "Your form builder changes are saved." });
      if (!form.id) void guardedNavigate(`/leads/sources/forms/${saved.id}/edit`, { replace: true });
    } catch (error: any) {
      toast({ title: "Save failed", description: error?.response?.data?.message || "Could not save form.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  async function publish() {
    if (!form?.id || !canPublish || publishing) return;
    if (canEditForm) {
      const problems = validateFormForSave(form);
      if (problems.length) {
        reportProblems(problems);
        return;
      }
    }
    setPublishing(true);
    setPublishError("");
    try {
      // Publish what is on screen: save pending builder edits first, then publish.
      if (canEditForm) await updateForm(form.id, buildPayload(form));
      const saved = await publishForm(form.id);
      setForm(saved);
      setSavedSnapshot(JSON.stringify(buildPayload(saved)));
      toast({ title: "Form published", description: "The hosted form and embed codes are active." });
    } catch (error: any) {
      const reason = error?.response?.data?.message || "Could not publish form.";
      setPublishError(reason);
      toast({ title: "Publish failed", description: "See the reason in the Publish card.", variant: "destructive" });
    } finally {
      setPublishing(false);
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
    const ok = await confirmDialog(
      form.status === "PUBLISHED"
        ? "Archive this form? It goes offline right away: the hosted page and every embed stop accepting submissions."
        : "Archive this form? It can no longer be published or receive submissions.",
      { title: "Archive form?", confirmLabel: "Archive form", destructive: true },
    );
    if (!ok) return;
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
      toast({ title: "Export ready", description: "Submissions downloaded as CSV." });
    } catch (error: any) {
      toast({ title: "Export failed", description: error?.response?.data?.message || "Could not export submissions.", variant: "destructive" });
    }
  }

  async function removeSubmission(submissionId: string) {
    if (!form?.id || !canDelete) return;
    if (!await confirmDialog("Delete this form submission? The linked lead will not be deleted.")) return;
    try {
      await deleteFormSubmission(form.id, submissionId);
      setSelectedSubmission((current: any) => current?.id === submissionId ? null : current);
      await load();
      toast({ title: "Submission deleted" });
    } catch (error: any) {
      toast({ title: "Delete failed", description: error?.response?.data?.message || "Could not delete submission.", variant: "destructive" });
    }
  }

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast({ title: "Copied" });
    } catch {
      toast({ title: "Copy blocked", description: "Your browser blocked clipboard access. Select the text and copy it manually.", variant: "destructive" });
    }
  }

  const statusTone = (status?: string) => (status === "PUBLISHED" ? "green" : status === "ARCHIVED" ? "muted" : "amber");

  if (loading) {
    return (
      <TplPage root="lp-page forms-page">
        <PageHead eyebrow="Lead sources" title="Form Builder" sub="Loading forms..." />
        <Card>
          <TplLoading rows={4} />
        </Card>
      </TplPage>
    );
  }

  if (!id && !isNew) {
    const topForm = summary?.topForms?.[0]?.name;
    return (
      <TplPage root="lp-page forms-page" testId="forms-list-page">
        <PageHead eyebrow="Lead sources" title="Form Builder" sub="Hosted and embeddable lead capture forms that create leads automatically.">
          <Link to="/leads/sources" className="btn outline">
            <TplIcon name="arrowLeft" size={16} /> Lead sources
          </Link>
          {canCreate ? (
            <Link to="/leads/sources/forms/new" className="btn accent">
              <TplIcon name="plus" size={17} stroke={2.4} /> New Form
            </Link>
          ) : null}
        </PageHead>

        <KpiRow
          cards={[
            {
              id: "forms",
              label: "Forms",
              icon: "file",
              value: summary?.forms || forms.length,
              // NEW-049: a failed load is unknown, not zero.
              ...(loadError ? { display: "—" } : {}),
              note: loadError ? "couldn't be loaded" : `${forms.filter((item) => item.status === "PUBLISHED").length} published`,
              color: "var(--accent)",
              bars: forms.slice(0, 10).map((item) => Number(item.submissionCount || 0)),
            },
            ...(canViewAnalytics
              ? [
                  {
                    id: "submissions",
                    label: "Submissions",
                    icon: "send",
                    value: Number(summary?.submissions || 0),
                    ...(loadError || summaryFailed ? { display: "—" } : {}),
                    note: loadError || summaryFailed ? "couldn't be loaded" : "All forms",
                    color: "var(--blue)",
                    bars: forms.slice(0, 10).map((item) => Number(item.viewCount || 0)),
                  },
                  {
                    id: "top",
                    label: "Top Form",
                    icon: "trophy",
                    value: 0,
                    display: loadError || summaryFailed ? "—" : topForm || "None yet",
                    note: loadError || summaryFailed ? "couldn't be loaded" : "Most submissions",
                    color: "var(--green)",
                  },
                ]
              : []),
          ]}
        />

        <Card className="ct-table-card" d={240}>
          <CardHead title={`All forms · ${forms.length}`} sub="Views, submissions and conversion for every form" />
          <div className="table-wrap">
            <table className="table ct-table">
              <thead>
                <tr>
                  <th>Form</th>
                  <th>Status</th>
                  <th className="num hide-sm">Views</th>
                  <th className="num">Submissions</th>
                  <th className="hide-md">Conversion</th>
                  <th className="td-menu" aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {forms.map((item, index) => {
                  const rate = Number(item.conversionRate || 0);
                  return (
                    <tr
                      key={item.id}
                      className="click"
                      style={{ "--i": index } as React.CSSProperties}
                      onClick={() => navigate(canUpdate ? `/leads/sources/forms/${item.id}/edit` : `/leads/sources/forms/${item.id}`)}
                    >
                      <td className="td-person">
                        <div className="person">
                          <span className="lp-ic">
                            <TplIcon name="file" size={16} />
                          </span>
                          <div>
                            <strong>{item.name}</strong>
                            <small>{item.description || "—"}</small>
                          </div>
                        </div>
                      </td>
                      <td>
                        <Chip tone={statusTone(item.status)} dot>
                          {item.status}
                        </Chip>
                      </td>
                      <td className="num hide-sm">{item.viewCount}</td>
                      <td className="num">{item.submissionCount}</td>
                      <td className="hide-md">
                        <span className="lp-score">
                          <TProgress value={Math.min(100, rate)} color="var(--accent)" thin />
                          <b>{rate.toFixed(1)}%</b>
                        </span>
                      </td>
                      <td className="td-menu" onClick={(event) => event.stopPropagation()}>
                        <span className="lp-acts">
                          <Link className="btn outline sm" to={canUpdate ? `/leads/sources/forms/${item.id}/edit` : `/leads/sources/forms/${item.id}`}>
                            {canUpdate ? "Edit" : "View"}
                          </Link>
                          {canViewSubmissions ? (
                            <Link className="btn ghost sm" to={`/leads/sources/forms/${item.id}/submissions`}>
                              Submissions
                            </Link>
                          ) : null}
                          {canCreate ? (
                            <button type="button" className="btn ghost sm" onClick={() => void duplicate(item.id)}>
                              Duplicate
                            </button>
                          ) : null}
                        </span>
                      </td>
                    </tr>
                  );
                })}
                {!forms.length && (
                  <tr>
                    <td colSpan={6}>
                      {loadError ? (
                        <TplError title="Forms could not be loaded." body={loadError} onRetry={() => void load()} />
                      ) : (
                        <Empty icon="file" title="No forms yet." body="Create your first lead capture form." />
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </TplPage>
    );
  }

  if (isSubmissions && form) {
    return (
      <TplPage root="lp-page forms-page" testId="form-submissions-page">
        <Header title={`${form.name} Submissions`} back={canUpdate ? `/leads/sources/forms/${form.id}/edit` : `/leads/sources/forms/${form.id}`}>
          <button type="button" className="btn outline" onClick={() => void exportSubmissions()}>
            <TplIcon name="download" size={16} /> Export CSV
          </button>
        </Header>
        <Card className="ct-table-card" d={200}>
          <CardHead title={`Submissions · ${submissions.length}`} sub="Every response to this form" />
          <div className="table-wrap">
            <table className="table ct-table">
              <thead>
                <tr>
                  <th>Submitted</th>
                  <th>Status</th>
                  <th>Name</th>
                  <th className="hide-sm">Email</th>
                  <th className="hide-md">Phone</th>
                  <th>Lead</th>
                  <th className="td-menu" aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {submissions.map((item, index) => {
                  const name = item.lead ? `${item.lead.firstName} ${item.lead.lastName}` : String(item.mappedLeadData?.fullName || "");
                  return (
                    <Fragment key={item.id}>
                      <tr style={{ "--i": index } as React.CSSProperties}>
                        <td className="muted nowrap">{new Date(item.submittedAt).toLocaleString()}</td>
                        <td>
                          <Chip tone="muted" dot>
                            {item.status}
                          </Chip>
                        </td>
                        <td>
                          <span className="person">
                            {name ? <TAvatar name={name} hue={hueOf(name)} size={30} /> : null}
                            <strong>{name || "—"}</strong>
                          </span>
                        </td>
                        <td className="hide-sm muted">{item.lead?.email || String(item.mappedLeadData?.email || "")}</td>
                        <td className="hide-md muted">{item.lead?.phone || String(item.mappedLeadData?.phone || "")}</td>
                        <td>{item.leadId ? <Link className="lp-link" to={`/leads/${item.leadId}`}>Open lead</Link> : "-"}</td>
                        <td className="td-menu">
                          <span className="lp-acts">
                            <button type="button" className="btn ghost sm" onClick={() => setSelectedSubmission((current: any) => current?.id === item.id ? null : item)}>
                              View
                            </button>
                            {canDelete ? (
                              <button type="button" className="btn ghost sm" style={{ color: "var(--red)" }} onClick={() => void removeSubmission(item.id)}>
                                Delete
                              </button>
                            ) : null}
                          </span>
                        </td>
                      </tr>
                      {selectedSubmission?.id === item.id && (
                        <tr>
                          <td colSpan={7}>
                            <SubmissionDetails item={item} fields={form?.fields || []} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
                {!submissions.length && (
                  <tr>
                    <td colSpan={7}>
                      <Empty icon="inbox" title="No submissions yet." />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </TplPage>
    );
  }

  if (isAnalytics && form) {
    const byStatus: Array<{ status: string; count: number }> = analytics?.byStatus || [];
    const statusTotal = byStatus.reduce((acc, item) => acc + Number(item.count || 0), 0);
    return (
      <TplPage root="lp-page forms-page" testId="form-analytics-page">
        <Header title={`${form.name} Analytics`} back={canUpdate ? `/leads/sources/forms/${form.id}/edit` : `/leads/sources/forms/${form.id}`} />
        <KpiRow
          cards={[
            { id: "views", label: "Views", icon: "eye", value: Number(form.viewCount || 0), color: "var(--blue)" },
            { id: "subs", label: "Submissions", icon: "send", value: Number(form.submissionCount || 0), color: "var(--accent)" },
            {
              id: "conv",
              label: "Conversion",
              icon: "chart",
              value: Number(form.conversionRate || 0),
              fmt: () => `${Number(form.conversionRate || 0).toFixed(1)}%`,
              color: "var(--green)",
              ring: Math.min(1, Number(form.conversionRate || 0) / 100),
            },
          ]}
        />
        <Card className="src-card" d={240}>
          <CardHead title="Status breakdown" sub="Submissions by processing status" />
          {byStatus.length ? (
            <div className="src-body" style={{ display: "flex", alignItems: "center", gap: 24, flexWrap: "wrap" }}>
              <Donut data={byStatus.map((item) => ({ name: item.status, v: Number(item.count || 0) }))} colors={SRC_COLORS} size={150} stroke={20}>
                <span className="donut-txt">
                  <small>Total</small>
                  <strong>{statusTotal}</strong>
                </span>
              </Donut>
              <ul className="src-legend">
                {byStatus.map((item, index) => (
                  <li key={item.status} style={{ "--i": index } as React.CSSProperties}>
                    <i className="sw" style={{ background: SRC_COLORS[index % SRC_COLORS.length] }} />
                    <span>{item.status}</span>
                    <b>{item.count}</b>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="lp-muted">No submissions to break down yet.</p>
          )}
        </Card>
      </TplPage>
    );
  }

  if (!form) {
    return (
      <TplPage root="lp-page forms-page" testId="form-builder-page">
        <Header title="Form Builder" back="/leads/sources/forms" />
        <Card>
          <TplError
            title="This form could not be loaded."
            body={loadError || "Check your connection and try again."}
            onRetry={() => void load()}
          />
        </Card>
      </TplPage>
    );
  }

  return (
    <TplPage root="lp-page forms-page" testId="form-builder-page">
      <Header title={isNew ? "New Form" : form.name} back="/leads/sources/forms">
        <Chip tone={statusTone(form.status)} dot>
          {form.status}
        </Chip>
        {canEditForm ? (
          <button type="button" className="btn accent" onClick={save} disabled={saving || publishing}>
            <TplIcon name={saving ? "refresh" : "check"} size={16} stroke={2.4} className={saving ? "spin" : undefined} /> Save
          </button>
        ) : null}
      </Header>
      <div className="lp-split rev">
        <section className="lp-stack">
          <Card className="st-card" d={160}>
            <CardHead title="Form details" sub="Name, routing and what happens after submit" />
            <div className="form">
              <div className="field-row">
                <Field label="Name">
                  <input className="input" disabled={!canEditForm} value={form.name} onChange={(e) => updateLocal({ name: e.target.value })} />
                </Field>
                <Field label="Duplicate handling">
                  <Pick
                    disabled={!canEditForm}
                    label="Duplicate handling"
                    value={form.duplicateHandling}
                    onChange={(value: any) => updateLocal({ duplicateHandling: value })}
                    options={[
                      { value: "FLAG_DUPLICATE", label: "Flag duplicate" },
                      { value: "IGNORE", label: "Ignore duplicate" },
                      { value: "UPDATE_EXISTING", label: "Update existing" },
                      { value: "CREATE_NEW", label: "Create new" },
                    ]}
                  />
                </Field>
              </div>
              <div className="field-row">
                <Field label="Lead source">
                  <Pick
                    disabled={!canEditForm}
                    label="Lead source"
                    value={form.leadSourceId || "none"}
                    onChange={(value: string) => updateLocal({ leadSourceId: value === "none" ? null : value })}
                    options={[{ value: "none", label: "No linked source" }, ...leadSources.map((source) => ({ value: String(source.id), label: source.name || "Unnamed source" }))]}
                  />
                </Field>
                <Field label="Redirect URL (optional)">
                  <input className="input" disabled={!canEditForm} type="url" value={form.redirectUrl || ""} onChange={(e) => updateLocal({ redirectUrl: e.target.value || null })} placeholder="https://example.com/thank-you" />
                </Field>
              </div>
              <Field label="Description">
                <textarea className="input" rows={3} disabled={!canEditForm} value={form.description || ""} onChange={(e) => updateLocal({ description: e.target.value })} />
              </Field>
              <Field label="Thank you message">
                <textarea className="input" rows={3} disabled={!canEditForm} value={form.thankYouMessage} onChange={(e) => updateLocal({ thankYouMessage: e.target.value })} />
              </Field>
              <Field label="Submission notification emails">
                <input
                  className="input"
                  disabled={!canEditForm}
                  value={(form.notificationEmails || []).join(", ")}
                  onChange={(e) => updateLocal({ notificationEmails: e.target.value.split(",").map((email) => email.trim()).filter(Boolean) })}
                  placeholder="sales@example.com, manager@example.com"
                />
              </Field>
            </div>
          </Card>

          <Card d={220}>
            <CardHead title="Fields" sub={`${form.fields.length} fields · click one to edit it`}>
              {canEditForm ? (
                <TSelect
                  value=""
                  label="Add field"
                  icon="plus"
                  align="right"
                  menuClassName="max-h-[min(60vh,420px)] overflow-y-auto overscroll-contain"
                  onChange={(value: FormBuilderField["type"]) => value && addField(value)}
                  options={[{ value: "", label: "Add field" }, ...FIELD_TYPES.map((type) => ({ value: type, label: type.replaceAll("_", " ") }))]}
                />
              ) : null}
            </CardHead>
            <ul className="lp-rows">
              {form.fields.map((field, index) => (
                <li key={field.id}>
                  <div
                    role="button"
                    tabIndex={0}
                    className="lp-row"
                    style={selectedField?.id === field.id ? { background: "var(--accent-soft)" } : undefined}
                    onClick={() => setSelectedFieldId(field.id)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setSelectedFieldId(field.id);
                      }
                    }}
                  >
                    <span className="lp-ic" style={{ width: 28, height: 28, borderRadius: 9 }}>
                      <TplIcon name="dots4" size={14} />
                    </span>
                    <span>
                      <strong>{field.label}</strong>
                      <small>
                        {field.type} · {field.crmMapping || "unmapped"}
                        {field.required ? " · required" : ""}
                      </small>
                    </span>
                    {canEditForm ? (
                      <>
                        <button type="button" className="icon-btn sm" aria-label={`Move ${field.label} up`} onClick={(e) => { e.stopPropagation(); moveField(field.id, -1); }} disabled={index === 0}>
                          <TplIcon name="arrowUp" size={15} />
                        </button>
                        <button type="button" className="icon-btn sm" aria-label={`Move ${field.label} down`} onClick={(e) => { e.stopPropagation(); moveField(field.id, 1); }} disabled={index === form.fields.length - 1}>
                          <TplIcon name="arrowDown" size={15} />
                        </button>
                      </>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </Card>

          <Preview form={form} />
        </section>

        <aside className="lp-stack">
          <Card className="st-card" d={200}>
            <CardHead title="Field settings" sub={selectedField ? selectedField.label : "Select a field"} />
            {selectedField ? (
              <div className="form">
                <Field label="Label">
                  <input className="input" disabled={!canEditForm} value={selectedField.label} onChange={(e) => updateField(selectedField.id, { label: e.target.value })} />
                </Field>
                <Field label="Field type">
                  <Pick
                    disabled={!canEditForm}
                    label="Field type"
                    value={selectedField.type}
                    onChange={(value: FormBuilderField["type"]) => updateFieldType(selectedField, value)}
                    menuClassName="max-h-[min(60vh,420px)] overflow-y-auto overscroll-contain"
                    options={FIELD_TYPES.map((type) => ({ value: type, label: type.replaceAll("_", " ") }))}
                  />
                </Field>
                <Field label="Internal name">
                  <input className="input" disabled={!canEditForm} value={selectedField.internalName} onChange={(e) => updateField(selectedField.id, { internalName: e.target.value })} />
                </Field>
                {selectedField.type !== "hidden" ? (
                  <Field label="Placeholder">
                    <input className="input" disabled={!canEditForm} value={selectedField.placeholder || ""} onChange={(e) => updateField(selectedField.id, { placeholder: e.target.value })} />
                  </Field>
                ) : null}
                {!NON_INPUT_FIELD_TYPES.includes(selectedField.type) && selectedField.type !== "hidden" ? (
                  <>
                    <Field label="Width">
                      <Pick
                        disabled={!canEditForm}
                        label="Width"
                        value={selectedField.width === "HALF" ? "HALF" : "FULL"}
                        onChange={(value: "FULL" | "HALF") => updateField(selectedField.id, { width: value })}
                        options={[{ value: "FULL", label: "Full width" }, { value: "HALF", label: "Half width" }]}
                      />
                    </Field>
                    <Field label="Help text">
                      <input className="input" disabled={!canEditForm} value={selectedField.helpText || ""} onChange={(e) => updateField(selectedField.id, { helpText: e.target.value || null })} placeholder="Shown under the field" />
                    </Field>
                  </>
                ) : null}
                {selectedField.type === "hidden" ? (
                  <Field label="Value" hint="Hidden fields submit this value with every response, e.g. a campaign name.">
                    <input className="input" disabled={!canEditForm} value={typeof selectedField.defaultValue === "string" ? selectedField.defaultValue : ""} onChange={(e) => updateField(selectedField.id, { defaultValue: e.target.value })} />
                  </Field>
                ) : null}
                <Field label="CRM mapping">
                  <Pick
                    disabled={!canEditForm}
                    label="CRM mapping"
                    value={selectedField.crmMapping || "none"}
                    onChange={(value: any) => updateField(selectedField.id, { crmMapping: value === "none" ? null : value })}
                    options={CRM_MAPPINGS.map(([value, label]) => ({ value, label }))}
                  />
                </Field>
                {selectedField.type !== "hidden" ? (
                  <div className="st-row slim">
                    <div>
                      <strong>Required</strong>
                      <small>Visitors must fill this in</small>
                    </div>
                    <span style={canEditForm ? undefined : { opacity: 0.5, pointerEvents: "none" }}>
                      <Toggle on={Boolean(selectedField.required)} onChange={(on: boolean) => updateField(selectedField.id, { required: on })} label="Required" />
                    </span>
                  </div>
                ) : null}
                {isChoiceField(selectedField.type) ? (
                  <Field label="Choices" hint="Add one choice per line. Example: Technology, Retail, Healthcare.">
                    <textarea
                      className="input"
                      value={
                        choiceDraft?.fieldId === selectedField.id
                          ? choiceDraft.text
                          : (selectedField.options || []).map((option) => option.label).join("\n")
                      }
                      disabled={!canEditForm}
                      onChange={(e) => {
                        const text = e.target.value;
                        setChoiceDraft({ fieldId: selectedField.id, text });
                        updateField(selectedField.id, { options: labelsToOptions(text) });
                      }}
                      onBlur={() => setChoiceDraft(null)}
                      placeholder="One option per line"
                      rows={5}
                    />
                  </Field>
                ) : null}
                {canEditForm ? (
                  <div className="st-actions">
                    <button type="button" className="btn danger" onClick={() => updateLocal({ fields: form.fields.filter((field) => field.id !== selectedField.id) })}>
                      <TplIcon name="trash" size={16} /> Delete field
                    </button>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="lp-muted">Select a field to edit it.</p>
            )}
          </Card>

          <Card className="st-card" d={260}>
            <CardHead title="Publish" sub={form.publicId ? "Hosted page and embed codes" : "Save, then publish to get embed codes"} />
            <div className="form">
              {canEditForm ? (
                <button type="button" className="btn accent" onClick={save} disabled={saving || publishing}>
                  <TplIcon name="check" size={16} stroke={2.4} /> Save
                </button>
              ) : null}
              {canPublish ? (
                <button type="button" className="btn outline" onClick={() => void publish()} disabled={!form.id || form.status === "PUBLISHED" || publishing || saving} aria-busy={publishing || undefined}>
                  <TplIcon name={publishing ? "refresh" : "upload"} size={16} className={publishing ? "spin" : undefined} /> {publishing ? "Publishing…" : "Publish"}
                </button>
              ) : null}
              {publishError ? (
                <p role="alert" className="text-sm text-[#af1d35] dark:text-destructive" style={{ margin: 0, overflowWrap: "anywhere" }}>
                  {publishError}
                </p>
              ) : null}
              {form.publicId ? (
                <>
                  <Field label="Hosted URL">
                    <CodeCopy value={publicFormUrl(form.publicId)} onCopy={copy} />
                  </Field>
                  <Field label="Iframe embed">
                    <CodeCopy value={`<iframe src="${publicFormUrl(form.publicId)}" style="width:100%;min-height:620px;border:0;" loading="lazy"></iframe>`} onCopy={copy} />
                  </Field>
                  <Field label="JavaScript embed">
                    <CodeCopy value={`<script src="${apiEmbedUrl(form.publicId)}"></script>`} onCopy={copy} />
                  </Field>
                </>
              ) : null}
              {form.id && canViewSubmissions ? (
                <Link className="btn ghost" to={`/leads/sources/forms/${form.id}/submissions`}>
                  <TplIcon name="inbox" size={16} /> View submissions
                </Link>
              ) : null}
              {form.id && canViewAnalytics ? (
                <Link className="btn ghost" to={`/leads/sources/forms/${form.id}/analytics`}>
                  <TplIcon name="chart" size={16} /> View analytics
                </Link>
              ) : null}
              {form.id && canUpdate ? (
                <button type="button" className="btn ghost" style={{ color: "var(--red)" }} onClick={() => void archive()}>
                  <TplIcon name="archive" size={16} /> Archive
                </button>
              ) : null}
            </div>
          </Card>
        </aside>
      </div>
    </TplPage>
  );
}

function Header({ title, back, children }: { title: string; back: string; children?: React.ReactNode }) {
  return (
    <>
      <div>
        <Link to={back} className="link-btn">
          <TplIcon name="arrowLeft" size={14} /> Back
        </Link>
      </div>
      <PageHead eyebrow="Form Builder" title={title}>
        {children}
      </PageHead>
    </>
  );
}

function SubmissionDetails({ item, fields }: { item: any; fields: FormBuilderField[] }) {
  const fieldLabels = new Map(fields.map((field) => [field.internalName, field.label]));
  const mappingLabels = new Map(CRM_MAPPINGS.map(([value, label]) => [value, label]));
  const sections: Array<[string, Array<[string, string]>]> = [
    ["Submitted answers", dataRows(item.submittedData, fieldLabels)],
    ["Lead fields", dataRows(item.mappedLeadData, mappingLabels)],
    ["Other answers", dataRows(item.unmappedData, fieldLabels)],
    ["Tracking", dataRows(item.tracking, new Map())],
  ];
  const visible = sections.filter(([, rows]) => rows.length);
  if (!visible.length) return <p className="lp-muted">No data was stored for this submission.</p>;
  return (
    <div style={{ display: "grid", gap: 14, maxHeight: 360, overflow: "auto" }}>
      {visible.map(([title, rows]) => (
        <div key={title}>
          <strong style={{ display: "block", marginBottom: 6 }}>{title}</strong>
          <dl className="lp-kv">
            {rows.map(([label, value], index) => (
              <div key={`${label}-${index}`}>
                <dt style={{ textTransform: "capitalize" }}>{label}</dt>
                <dd style={{ wordBreak: "break-word" }}>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}

/** Template Select, or a read-only input when the user cannot edit. */
function Pick({ value, options, onChange, label, disabled, menuClassName }: { value: string; options: Array<{ value: string; label: string }>; onChange: (value: any) => void; label: string; disabled?: boolean; menuClassName?: string }) {
  if (disabled) {
    return <input className="input" readOnly disabled value={options.find((option) => option.value === value)?.label ?? value} aria-label={label} />;
  }
  return <TSelect block value={value} options={options} onChange={onChange} label={label} menuClassName={menuClassName} />;
}

function CodeCopy({ value, onCopy }: { value: string; onCopy: (value: string) => void }) {
  return (
    <span style={{ display: "flex", gap: 8 }}>
      <input className="input" readOnly value={value} style={{ fontFamily: "var(--mono, monospace)", fontSize: 11 }} />
      <button type="button" className="icon-btn" aria-label="Copy" onClick={() => onCopy(value)}>
        <TplIcon name="copy" size={16} />
      </button>
    </span>
  );
}

function Preview({ form }: { form: FormBuilderForm }) {
  return (
    <Card d={280}>
      <CardHead title="Live preview" sub="How visitors see this form" />
      <div className="lp-quote" style={{ maxWidth: 680, margin: "0 auto", background: "var(--soft)" }}>
        <h3 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>{form.name}</h3>
        {form.description && <p className="lp-muted">{form.description}</p>}
        <div className="form" style={{ marginTop: 16, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))", gap: 12 }}>
          {form.fields.map((field) => <PreviewField key={field.id} field={field} />)}
        </div>
        <button type="button" className="btn accent" style={{ marginTop: 16 }} title="Preview only. Visitors submit from the hosted form." aria-disabled="true">
          Submit
        </button>
      </div>
    </Card>
  );
}

function PreviewField({ field }: { field: FormBuilderField }) {
  const span = field.width === "HALF" ? undefined : { gridColumn: "1 / -1" };
  if (field.type === "section_heading") return <h4 style={{ ...span, margin: 0, fontWeight: 700 }}>{field.label}</h4>;
  if (field.type === "divider") return <hr style={{ ...span, width: "100%", border: 0, borderTop: "1px solid var(--line)" }} />;
  if (field.type === "hidden") return null;

  const label = (
    <>
      {field.label}
      {field.required && <span style={{ color: "var(--red)" }}> *</span>}
    </>
  );
  return (
    <div style={span}>
      <Field label={label} hint={field.helpText || null}>
        {field.type === "textarea" ? (
          <textarea className="input" rows={3} placeholder={field.placeholder || ""} />
        ) : ["dropdown", "radio"].includes(field.type) ? (
          <select className="input" defaultValue="">
            <option value="" disabled>
              {field.placeholder || "Select an option"}
            </option>
            {(field.options || []).map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        ) : ["checkbox_group", "multi_select"].includes(field.type) ? (
          <span className="lp-chips" style={{ margin: 0 }}>
            {(field.options || []).map((option) => (
              <span key={option.value} className="filter-chip" style={{ gap: 6 }}>
                <input type="checkbox" aria-label={option.label} /> {option.label}
              </span>
            ))}
          </span>
        ) : (
          <input className="input" placeholder={field.placeholder || ""} type={field.type === "phone" ? "tel" : field.type === "address" ? "text" : field.type} />
        )}
      </Field>
    </div>
  );
}
