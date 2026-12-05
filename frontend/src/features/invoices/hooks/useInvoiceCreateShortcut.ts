import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useToast } from "@/components/ui/use-toast";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";

export const INVOICE_CREATE_EVENT = "zodo:invoice-create";

/**
 * Shell top bar "Create Invoice": opens the invoice creator, or explains why it can't.
 * Mounted by every invoice route whose top bar shows that action.
 */
export function useInvoiceCreateShortcut() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const canCreateInvoices = useCanPerformAction("invoices", "create");

  useEffect(() => {
    const onCreate = () => {
      if (!canCreateInvoices) {
        toast({ title: "Access denied", description: "You do not have permission to create invoices.", variant: "destructive" });
        return;
      }
      navigate("/invoice/create");
    };
    window.addEventListener(INVOICE_CREATE_EVENT, onCreate);
    return () => window.removeEventListener(INVOICE_CREATE_EVENT, onCreate);
  }, [canCreateInvoices, navigate, toast]);
}
