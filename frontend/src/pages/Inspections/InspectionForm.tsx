import React from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import { ArrowLeft, ClipboardList } from "lucide-react";
import InspectionEditor from "@/components/inspections/InspectionEditor";
import { ensureInspectionReportFile } from "@/features/leads/utils/ensure-inspection-report-file";
import { getCompanyProfile } from "@/features/settings/services/settings-service";

const InspectionForm = () => {
    const navigate = useNavigate();
    const { toast } = useToast();

    return (
        <div className="min-h-full">
            <header className="crm-module-header sticky top-0 z-10 border-b border-sunken bg-card">
                <div className="flex items-center justify-between px-4 py-3 sm:px-6 lg:px-8">
                    <div className="flex items-center gap-3">
                        <Button
                            variant="ghost"
                            size="sm"
                            className="gap-1.5 rounded-lg text-muted-foreground hover:text-foreground"
                            onClick={() => navigate("/inspections")}
                        >
                            <ArrowLeft size={16} />
                            Back
                        </Button>
                        <div className="h-6 w-px bg-border" />
                        <h1 className="flex items-center gap-2 text-lg font-bold text-foreground">
                            <ClipboardList size={20} className="text-primary" />
                            New Inspection
                        </h1>
                    </div>
                </div>
            </header>

            <div className="page-shell max-w-[1280px]">
                <div className="rounded-card border border-border bg-card p-4 shadow-sm sm:p-6">
                    <InspectionEditor
                        onSuccess={async (inspection) => {
                            try {
                                const companyProfile = await getCompanyProfile();
                                await ensureInspectionReportFile({
                                    inspection,
                                    companyProfile,
                                    reuseExisting: true,
                                });
                            } catch {
                                toast({
                                    title: "Inspection saved",
                                    description: "The inspection was saved, but the PDF report could not be generated yet.",
                                    variant: "destructive",
                                });
                            }

                            navigate(`/inspections/${inspection.id}`);
                        }}
                        onCancel={() => navigate("/inspections")}
                    />
                </div>
            </div>
        </div>
    );
};

export default InspectionForm;
