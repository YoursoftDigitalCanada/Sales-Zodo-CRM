import { useCallback, useEffect, useState } from "react";
import api from "@/lib/axios";
import { Card, CardHead } from "@/components/planora/tpl/ui";
import { Icon, TplHead, TplKpis, TplPage } from "@/pages/workspace-tpl/parts";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import { useToast } from "@/components/ui/use-toast";
import { getEmployees } from "@/features/users";
import { getLeadSources } from "@/features/leads/services/lead-sources-service";
import { LeadImportDialog } from "@/pages/Leads/LeadImportDialog";
import type { ImportOption } from "@/features/leads/lead-import-review";

export default function DataImportPage() {
  const { toast } = useToast();
  const canAssignLeads = useCanPerformAction("leads", "assign");
  const canImportLeads = useCanPerformAction("leads", "import");
  const [open, setOpen] = useState(false);
  const [employees, setEmployees] = useState<ImportOption[]>([]);
  const [leadSources, setLeadSources] = useState<ImportOption[]>([]);

  useEffect(() => {
    void Promise.all([
      canAssignLeads ? getEmployees().catch(() => []) : Promise.resolve([]),
      getLeadSources({ limit: 100 }).catch(() => []),
    ]).then(([employeeData, sourceData]) => {
      setEmployees((Array.isArray(employeeData) ? employeeData : []).map((employee: any) => ({
        id: String(employee.id),
        name: `${employee.user?.firstName || ""} ${employee.user?.lastName || ""}`.trim() || employee.email || "Employee",
      })));
      setLeadSources((Array.isArray(sourceData) ? sourceData : []).map((source: any) => ({ id: String(source.id), name: String(source.name || "") })));
    });
  }, [canAssignLeads]);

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
      await api.post("/tags", { name, color: "hsl(var(--info))" });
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
    { icon: "upload", title: "Upload your file", body: "Drop a CSV or spreadsheet export from your old CRM. Columns are matched automatically and you can adjust them." },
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
          { id: "sources", label: "Lead sources", value: leadSources.length, icon: "layers", tone: "accent", note: "available to map imported leads" },
          { id: "reps", label: "Assignable reps", value: canAssignLeads ? employees.length : "—", icon: "users", tone: "green", note: canAssignLeads ? "can receive imported leads" : "you can't assign leads" },
          { id: "format", label: "Accepted format", value: "CSV", icon: "file", tone: "amber", note: "with a header row" },
        ]}
      />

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

      <LeadImportDialog open={open} onOpenChange={setOpen} employees={employees} leadSources={leadSources} canAssignLeads={canAssignLeads} onImported={async () => undefined} resolveTagIdsByNames={resolveTagIdsByNames} />
    </TplPage>
  );
}
