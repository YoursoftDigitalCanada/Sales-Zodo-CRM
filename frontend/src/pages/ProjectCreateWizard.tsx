import { useParams } from "react-router-dom";
import { ProjectWizard } from "@/components/projects/ProjectWizard";

const ProjectCreateWizardPage = () => {
  const { id: editId } = useParams<{ id: string }>();
  const isEditMode = Boolean(editId);

  return (
    <div className="min-h-full">
      <div className="mx-auto max-w-7xl space-y-6 px-4 py-5 md:px-6 md:py-6">
        <div className="rounded-md border border-border bg-gradient-to-r from-primary/15 via-card to-primary/15 px-4 py-4">
          <h1 className="crm-toolbar-title">
            {isEditMode ? "Edit Roofing Project" : "New Roofing Project"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {isEditMode
              ? "Update the project details, crew assignment, cost forecast, and schedule."
              : "Capture project scope, crew assignment, cost forecast, and schedule in one guided workflow."}
          </p>
        </div>
        <ProjectWizard editId={editId} />
      </div>
    </div>
  );
};

export default ProjectCreateWizardPage;
