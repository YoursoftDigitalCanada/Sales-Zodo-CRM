import { useCallback, useEffect, useState } from "react";
import { Download, Upload } from "lucide-react";
import api from "@/lib/axios";
import { Button } from "@/components/ui/button";
import { CrmPageHeader } from "@/components/crm/CrmPageHeader";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import { usePageCreateEvent } from "@/hooks/usePageCreateEvent";
import { getEmployees } from "@/features/users";
import { getLeadSources } from "@/features/leads/services/lead-sources-service";
import { LeadImportDialog } from "@/pages/Leads/LeadImportDialog";
import type { ImportOption } from "@/features/leads/lead-import-review";

export default function DataImportPage() {
  const canAssignLeads = useCanPerformAction("leads", "assign");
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

  // Top header "Import Data" dispatches this event; the in-page button stays
  // as the mobile-only fallback (command bar is hidden below md).
  usePageCreateEvent("zodo:data-import-create", () => setOpen(true));

  return <main className="page-shell">
    <CrmPageHeader
      page="/data-import"
      actions={
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={downloadTemplate}><Download className="h-4 w-4 mr-2" />Download template</Button>
          <Button onClick={() => setOpen(true)} className="md:hidden"><Upload className="h-4 w-4 mr-2" />Import leads</Button>
        </div>
      }
    />
    <LeadImportDialog open={open} onOpenChange={setOpen} employees={employees} leadSources={leadSources} canAssignLeads={canAssignLeads} onImported={async () => undefined} resolveTagIdsByNames={resolveTagIdsByNames} />
  </main>;
}
