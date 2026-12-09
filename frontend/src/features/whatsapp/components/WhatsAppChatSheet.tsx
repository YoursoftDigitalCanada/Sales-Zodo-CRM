import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { LeadMessagesCard } from "@/features/ai-rep/components";
import type { WhatsAppConnection } from "@/features/whatsapp/whatsapp-store";

interface WhatsAppChatSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contactName: string;
  phoneNumber: string;
  /** The lead this conversation belongs to: messages are kept on the lead. */
  leadId: string;
  connection?: WhatsAppConnection | null;
  canSend?: boolean;
  allowTeamAssignment?: boolean;
  allowAutomation?: boolean;
}

/** The real conversation with a lead (email, calls, WhatsApp and SMS together), with the person's own reply box. */
export function WhatsAppChatSheet({ open, onOpenChange, contactName, phoneNumber, leadId, canSend = true }: WhatsAppChatSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{contactName}</SheetTitle>
          <SheetDescription>{phoneNumber}</SheetDescription>
        </SheetHeader>
        <div className="pl-tpl mt-4">
          <LeadMessagesCard leadId={leadId} canEdit={canSend} />
        </div>
      </SheetContent>
    </Sheet>
  );
}
