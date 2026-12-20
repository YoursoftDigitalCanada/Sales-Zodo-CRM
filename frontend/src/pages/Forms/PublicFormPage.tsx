import { FormEvent, useEffect, useMemo, useState } from "react";
import { isAxiosError } from "axios";
import { useParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { getPublicForm, recordPublicFormView, submitPublicForm, type FormBuilderField, type PublicForm } from "@/features/forms/services/forms-service";

type PublicFormValue = string | string[];

export default function PublicFormPage() {
  const { publicId } = useParams();
  const [form, setForm] = useState<PublicForm | null>(null);
  const [values, setValues] = useState<Record<string, PublicFormValue>>({});
  const [honeypot, setHoneypot] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const tracking = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return {
      utm_source: params.get("utm_source") || "",
      utm_medium: params.get("utm_medium") || "",
      utm_campaign: params.get("utm_campaign") || "",
      utm_term: params.get("utm_term") || "",
      utm_content: params.get("utm_content") || "",
      referrerUrl: document.referrer || "",
      landingPageUrl: window.location.href,
    };
  }, []);

  useEffect(() => {
    if (!publicId) return;
    setLoading(true);
    getPublicForm(publicId)
      .then((data) => {
        setForm(data);
        const defaults: Record<string, PublicFormValue> = {};
        (data.fields || []).forEach((field: FormBuilderField) => {
          if (typeof field.defaultValue === "string") defaults[field.internalName] = field.defaultValue;
          if (Array.isArray(field.defaultValue) && field.defaultValue.every((value) => typeof value === "string")) {
            defaults[field.internalName] = field.defaultValue;
          }
        });
        setValues(defaults);
        void recordPublicFormView(publicId);
      })
      .catch(() => setLoadError("This form is not available."))
      .finally(() => setLoading(false));
  }, [publicId]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!publicId || !form) return;
    const missing = (form.fields || [])
      // file_upload can't be filled in here (it renders as "not available"), so it never counts as missing.
      .filter((field: FormBuilderField) => field.required && !["section_heading", "divider", "hidden", "file_upload"].includes(field.type))
      .filter((field: FormBuilderField) => {
        const value = values[field.internalName];
        return value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);
      });
    if (missing.length) {
      setSubmitError(`Complete the required field${missing.length === 1 ? "" : "s"}: ${missing.map((field: FormBuilderField) => field.label).join(", ")}.`);
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const result = await submitPublicForm(publicId, { data: values, tracking, honeypot });
      if (result.redirectUrl) {
        window.location.href = result.redirectUrl;
        return;
      }
      setSuccessMessage(result.thankYouMessage || form.thankYouMessage || "Thanks for your submission.");
      setValues({});
    } catch (error) {
      const message = isAxiosError<{ message?: string }>(error) ? error.response?.data?.message : undefined;
      setSubmitError(message || "Please check the form and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <Shell><p className="text-sm text-muted-foreground">Loading form...</p></Shell>;
  if (!form) return <Shell><p className="text-sm text-muted-foreground">{loadError || "Form unavailable."}</p></Shell>;
  if (successMessage) return <Shell><div className="rounded-2xl border bg-card p-8 text-center"><h1 className="text-2xl font-bold text-foreground">{successMessage}</h1></div></Shell>;

  return (
    <Shell>
      <form onSubmit={submit} className="rounded-2xl border bg-card p-5 shadow-sm sm:p-8">
        <h1 className="text-2xl font-bold text-foreground">{form.name}</h1>
        {form.description && <p className="mt-2 text-sm text-body-text">{form.description}</p>}
        <input tabIndex={-1} autoComplete="off" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} className="hidden" aria-hidden="true" name="company_website" />
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {(form.fields || []).map((field: FormBuilderField) => (
            <PublicField key={field.id} field={field} value={values[field.internalName]} onChange={(value) => setValues((current) => ({ ...current, [field.internalName]: value }))} />
          ))}
        </div>
        {submitError && <p role="alert" className="mt-4 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{submitError}</p>}
        <Button disabled={submitting} className="mt-6 rounded-xl bg-primary px-6 text-white hover:bg-brand-active">
          {submitting ? "Submitting..." : "Submit"}
        </Button>
      </form>
    </Shell>
  );
}

function PublicField({ field, value, onChange }: { field: FormBuilderField; value?: PublicFormValue; onChange: (value: PublicFormValue) => void }) {
  if (field.type === "section_heading") return <h2 className="sm:col-span-2 text-lg font-semibold text-foreground">{field.label}</h2>;
  if (field.type === "divider") return <hr className="sm:col-span-2" />;
  if (field.type === "hidden") return null;
  if (field.type === "file_upload") {
    return <p className="sm:col-span-2 text-sm text-destructive">{field.label}: file upload is not available for this form.</p>;
  }
  const className = field.width === "HALF" ? "" : "sm:col-span-2";
  const required = Boolean(field.required);
  const textValue = typeof value === "string" ? value : "";
  const controlId = `public-form-${field.id}`;
  const labelId = `${controlId}-label`;
  const helpId = field.helpText ? `${controlId}-help` : undefined;
  const isGroup = ["checkbox_group", "multi_select"].includes(field.type);

  return (
    <div className={className}>
      {isGroup ? (
        <p id={labelId} className="text-sm font-medium leading-none">{field.label}{required && <span className="text-destructive"> *</span>}</p>
      ) : (
        <Label id={labelId} htmlFor={controlId}>{field.label}{required && <span className="text-destructive"> *</span>}</Label>
      )}
      {field.type === "textarea" ? (
        <Textarea id={controlId} required={required} aria-describedby={helpId} placeholder={field.placeholder || ""} value={textValue} onChange={(e) => onChange(e.target.value)} />
      ) : ["dropdown", "radio"].includes(field.type) ? (
        <Select value={textValue} onValueChange={onChange} required={required}>
          <SelectTrigger id={controlId} aria-required={required || undefined} aria-describedby={helpId}><SelectValue placeholder={field.placeholder || "Select"} /></SelectTrigger>
          <SelectContent>{(field.options || []).map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
        </Select>
      ) : isGroup ? (
        <div role="group" aria-labelledby={labelId} aria-required={required || undefined} aria-describedby={helpId} className="mt-2 space-y-2">
          {(field.options || []).map((option) => {
            const selected = Array.isArray(value) ? value.includes(option.value) : false;
            return <label key={option.value} className="flex items-center gap-2 text-sm"><Checkbox checked={selected} onCheckedChange={(checked) => onChange(checked ? [...(Array.isArray(value) ? value : []), option.value] : (Array.isArray(value) ? value.filter((item) => item !== option.value) : []))} />{option.label}</label>;
          })}
        </div>
      ) : (
        <Input id={controlId} required={required} aria-describedby={helpId} type={field.type === "phone" ? "tel" : field.type === "address" ? "text" : field.type} placeholder={field.placeholder || ""} value={textValue} onChange={(e) => onChange(e.target.value)} />
      )}
      {field.helpText && <p id={helpId} className="mt-1 text-xs text-muted-foreground">{field.helpText}</p>}
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="page-shell"><div className="mx-auto max-w-3xl">{children}</div></main>;
}
