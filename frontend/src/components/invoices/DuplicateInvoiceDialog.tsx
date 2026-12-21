import { Copy, FilePenLine } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

export const duplicateInvoiceDraftPath = (invoiceId: string) =>
  `/invoice/create?duplicateOf=${encodeURIComponent(invoiceId)}`;

type Props = {
  open: boolean;
  invoiceNumber?: string | null;
  onOpenChange: (open: boolean) => void;
  /** Create the copy right away (POST /invoices). */
  onSaveNow: () => void;
  /** Open the create form prefilled from the original; nothing is created until the user saves. */
  onOpenDraft: () => void;
};

/** UX-399: let the user choose how to duplicate an invoice. */
export function DuplicateInvoiceDialog({ open, invoiceNumber, onOpenChange, onSaveNow, onOpenDraft }: Props) {
  const choose = (action: () => void) => {
    onOpenChange(false);
    action();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[460px] rounded-2xl">
        <DialogHeader>
          <DialogTitle>Duplicate invoice</DialogTitle>
          <DialogDescription>
            {`How do you want to copy ${invoiceNumber || "this invoice"}? Both use the next invoice number, today's date and the original's reminder setting.`}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <button
            type="button"
            className="flex items-start gap-3 rounded-xl border border-border bg-card p-4 text-left transition-colors hover:bg-muted/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            onClick={() => choose(onSaveNow)}
          >
            <Copy size={18} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
            <span>
              <span className="block text-sm font-semibold text-foreground">Save copy now</span>
              <span className="mt-1 block text-xs text-muted-foreground">
                Creates the duplicate as a draft invoice right away.
              </span>
            </span>
          </button>
          <button
            type="button"
            className="flex items-start gap-3 rounded-xl border border-border bg-card p-4 text-left transition-colors hover:bg-muted/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            onClick={() => choose(onOpenDraft)}
          >
            <FilePenLine size={18} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
            <span>
              <span className="block text-sm font-semibold text-foreground">Open as draft to review</span>
              <span className="mt-1 block text-xs text-muted-foreground">
                Opens a prefilled invoice form. Nothing is saved until you click Save.
              </span>
            </span>
          </button>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
