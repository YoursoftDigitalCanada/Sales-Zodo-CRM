import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "@/lib/axios";
import { Card, CardHead } from "@/components/planora/tpl/ui";
import { Icon, TplHead, TplKpis, TplPage } from "@/pages/workspace-tpl/parts";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import { useToast } from "@/components/ui/use-toast";
import { getEmployees } from "@/features/users";
import { getLeadSources } from "@/features/leads/services/lead-sources-service";
import { LeadImportDialog } from "@/pages/Leads/LeadImportDialog";
import { pickTagColor } from "@/pages/Leads/tag-color";
import type { ImportOption } from "@/features/leads/lead-import-review";

export default function DataImportPage() {
  const { toast } = useToast();
  const canAssignLeads = useCanPerformAction("leads", "assign");
  const canImportLeads = useCanPerformAction("leads", "import");
  const [open, setOpen] = useState(false);
  const [employees, setEmployees] = useState<ImportOption[]>([]);
  const [leadSources, setLeadSources] = useState<ImportOption[]>([]);
  const [lookupState, setLookupState] = useState<"loading" | "ready" | "error">("loading");
  // Which lookup failed, so its KPI tile shows "—" instead of a misleading 0 (UX-720).
  const [failedLookups, setFailedLookups] = useState<{ sources: boolean; reps: boolean }>({ sources: false, reps: false });
  const [lastImport, setLastImport] = useState<{ imported: number; failed: number; duplicates: number } | null>(null);

  /* Lead sources and reps feed the import dialog's pickers. A failure is shown (with a retry)
     instead of being reported as "0 sources" / "0 reps". */
  const loadLookups = useCallback(async () => {
    setLookupState("loading");
    const [employeeResult, sourceResult] = await Promise.allSettled([
      canAssignLeads ? getEmployees() : Promise.resolve([]),
      getLeadSources({ limit: 100 }),
    ]);
    if (employeeResult.status === "fulfilled") {
      const employeeData = employeeResult.value;
      setEmployees((Array.isArray(employeeData) ? employeeData : []).map((employee: any) => ({
        id: String(employee.id),
        name: `${employee.user?.firstName || ""} ${employee.user?.lastName || ""}`.trim() || employee.email || "Employee",
      })));
    }
    if (sourceResult.status === "fulfilled") {
      const sourceData = sourceResult.value;
      setLeadSources((Array.isArray(sourceData) ? sourceData : []).map((source: any) => ({ id: String(source.id), name: String(source.name || "") })));
    }
    setFailedLookups({ sources: sourceResult.status === "rejected", reps: employeeResult.status === "rejected" });
    setLookupState(employeeResult.status === "rejected" || sourceResult.status === "rejected" ? "error" : "ready");
  }, [canAssignLeads]);

  useEffect(() => {
    void loadLookups();
  }, [loadLookups]);

  /* The top bar's "Import Data" action. */
  useEffect(() => {
    const onImport = () => {
      if (!canImportLeads) {
        toast({ title: "Access denied", description: "You do not have permission to import leads.", variant: "destructive" });
        return;
      }
      setOpen(true);
    };
    window.addEventListener("zodo:data-import-start", onImport);
    return () => window.removeEventListener("zodo:data-import-start", onImport);
  }, [canImportLeads, toast]);

  const resolveTagIdsByNames = useCallback(async (names: string[]) => {
    if (!names.length) return;
    const response = await api.get("/tags/all");
    const tags = (response.data?.data || response.data || []) as ImportOption[];
    const known = new Set(tags.map((tag) => tag.name.trim().toLowerCase()));
    for (const name of names) {
      if (known.has(name.trim().toLowerCase())) continue;
      await api.post("/tags", { name, color: pickTagColor(name) });
      known.add(name.trim().toLowerCase());
    }
  }, []);

  const downloadTemplate = () => {
    const csv = "First Name,Last Name,Email,Phone,Company Name,Lead Source,Assigned Rep,Job Title,Industry,Use Case,Notes\nJane,Doe,jane@example.com,+1 416-555-0100,Example Co,,,Owner,,,Requested a demo\n";
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "zodo-lead-import-template.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  const steps = [
    { icon: "download", title: "Download the template", body: "Start from the CSV columns Zodo understands: name, email, phone, company, source, rep and notes." },
    { icon: "upload", title: "Upload your file", body: "Upload a CSV, Excel (.xlsx), JSON or PDF export from your old CRM. Columns are matched automatically and you can adjust them." },
    { icon: "checkCircle", title: "Review and import", body: "Check duplicates, sources, reps and tags before anything is saved, then import the leads in one go." },
  ];

  return (
    <TplPage rootClass="wtp-import">
      <TplHead page="/data-import">
        <button type="button" className="btn outline" onClick={downloadTemplate}>
          <Icon name="download" size={17} /> Download template
        </button>
        <button type="button" className="btn accent" onClick={() => setOpen(true)}>
          <Icon name="upload" size={17} /> Import leads
        </button>
      </TplHead>

      <TplKpis
        cols={3}
        tiles={[
          { id: "sources", label: "Lead sources", value: lookupState === "loading" ? "…" : failedLookups.sources ? "—" : leadSources.length, icon: "layers", tone: "accent", note: lookupState === "loading" ? "loading…" : failedLookups.sources ? "couldn't be loaded" : "available to map imported leads" },
          { id: "reps", label: "Assignable reps", value: !canAssignLeads ? "—" : lookupState === "loading" ? "…" : failedLookups.reps ? "—" : employees.length, icon: "users", tone: "green", note: canAssignLeads ? (lookupState === "loading" ? "loading…" : failedLookups.reps ? "couldn't be loaded" : "can receive imported leads") : "you can't assign leads" },
          { id: "format", label: "Accepted formats", value: "CSV, XLSX", icon: "file", tone: "amber", note: "also JSON and PDF" },
        ]}
      />

      {lookupState === "error" && (
        <div role="alert" className="wtp-row" style={{ marginBottom: 16, padding: "12px 16px", border: "1px solid hsl(var(--destructive) / 0.4)", borderRadius: 12, alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <span style={{ flex: 1, minWidth: 220 }}>Lead sources or reps could not be loaded, so the import can't offer them as defaults.</span>
          <button type="button" className="btn outline" onClick={() => void loadLookups()}>Retry</button>
        </div>
      )}

      {lastImport && (
        <div role="status" className="wtp-row" style={{ marginBottom: 16, padding: "12px 16px", border: "1px solid hsl(var(--border))", borderRadius: 12, alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <span style={{ flex: 1, minWidth: 220 }}>
            Last import: {lastImport.imported} lead{lastImport.imported === 1 ? "" : "s"} imported, {lastImport.failed} failed, {lastImport.duplicates} duplicate{lastImport.duplicates === 1 ? "" : "s"} handled.
          </span>
          <Link to="/leads" className="btn outline">View leads</Link>
        </div>
      )}

      <Card d={420}>
        <CardHead title="How importing works" sub="Bring leads from spreadsheets or another CRM in three steps." />
        <ol className="wtp-list">
          {steps.map((step, i) => (
            <li key={step.title} className="wtp-item rv" style={{ "--i": i + 1 }}>
              <span className="ct-kpi-ic" style={{ "--kc": "var(--accent)" }}>
                <Icon name={step.icon} size={19} stroke={2} />
              </span>
              <div>
                <strong>{i + 1}. {step.title}</strong>
                <small>{step.body}</small>
              </div>
            </li>
          ))}
        </ol>
        <div className="wtp-row" style={{ marginTop: 18 }}>
          <button type="button" className="btn accent" onClick={() => setOpen(true)}>
            <Icon name="upload" size={17} /> Start import
          </button>
          <button type="button" className="btn ghost" onClick={downloadTemplate}>
            <Icon name="download" size={17} /> CSV template
          </button>
        </div>
      </Card>

      <LeadImportDialog open={open} onOpenChange={setOpen} employees={employees} leadSources={leadSources} canAssignLeads={canAssignLeads} onImported={async (result) => { if (result) setLastImport(result); }} resolveTagIdsByNames={resolveTagIdsByNames} />
    </TplPage>
  );
}
