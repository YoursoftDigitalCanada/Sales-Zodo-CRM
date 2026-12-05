import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useToast } from "@/components/ui/use-toast";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";

/**
 * The top bar's "New Inspection" action (route-actions.ts fires `zodo:inspections-create`).
 * Opens the same form as the list's own button; /inspections/new is guarded by leads.create.
 */
export function useInspectionCreateAction() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const canCreateInspections = useCanPerformAction("leads", "create");

  useEffect(() => {
    const onCreate = () => {
      if (!canCreateInspections) {
        toast({ title: "Access denied", description: "You do not have permission to create inspections.", variant: "destructive" });
        return;
      }
      navigate("/inspections/new");
    };
    window.addEventListener("zodo:inspections-create", onCreate);
    return () => window.removeEventListener("zodo:inspections-create", onCreate);
  }, [canCreateInspections, navigate, toast]);
}
