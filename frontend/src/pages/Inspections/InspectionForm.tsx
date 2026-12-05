import { useNavigate } from "react-router-dom";
import { useToast } from "@/components/ui/use-toast";
import { Icon, TplCard, TplPage } from "@/pages/field/TplPage";
import InspectionEditor from "@/components/inspections/InspectionEditor";
import { ensureInspectionReportFile } from "@/features/leads/utils/ensure-inspection-report-file";
import { getCompanyProfile } from "@/features/settings/services/settings-service";

const InspectionForm = () => {
    const navigate = useNavigate();
    const { toast } = useToast();

    return (
        <TplPage
            page="/inspections"
            eyebrow="Inspections"
            title="New Inspection"
            sub="Capture the roof condition, photos and findings. A PDF report is generated when you save."
            actions={
                <button type="button" className="btn outline" onClick={() => navigate("/inspections")}>
                    <Icon name="arrowLeft" size={17} />
                    Back
                </button>
            }
        >
            <div className="fw-legacy">
                <TplCard>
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
                </TplCard>
            </div>
        </TplPage>
    );
};

export default InspectionForm;
