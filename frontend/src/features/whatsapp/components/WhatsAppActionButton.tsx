import { useId, useMemo, useState, type ComponentProps, type KeyboardEvent } from "react";
import { MessageCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useWhatsAppIntegration } from "@/features/whatsapp/use-whatsapp-integration";
import { WhatsAppChatSheet } from "@/features/whatsapp/components/WhatsAppChatSheet";

interface WhatsAppActionButtonProps {
  contactName: string;
  phoneNumber?: string | null;
  /** The lead whose conversation opens. Without one (a client record) the button explains where to go. */
  leadId?: string | null;
  className?: string;
  label?: string;
  variant?: ComponentProps<typeof Button>["variant"];
  size?: ComponentProps<typeof Button>["size"];
}

export function WhatsAppActionButton({
  contactName,
  phoneNumber,
  leadId,
  className,
  label = "WhatsApp",
  variant = "outline",
  size = "sm",
}: WhatsAppActionButtonProps) {
  const [open, setOpen] = useState(false);
  const [hintOpen, setHintOpen] = useState(false);
  const hintId = useId();
  const { access, primaryConnection } = useWhatsAppIntegration();

  const disabledReason = useMemo(() => {
    if (!phoneNumber) {
      return "Add a phone number to start a WhatsApp conversation.";
    }
    if (!leadId) {
      return "WhatsApp conversations are kept on the lead's page. Open the lead to message them.";
    }
    if (!access.enabled) {
      return "WhatsApp integration is available on Standard and Premium plans.";
    }
    if (!primaryConnection) {
      return "Connect WhatsApp in Settings to use this feature.";
    }
    return null;
  }, [access.enabled, leadId, phoneNumber, primaryConnection]);

  const button = (
    <Button
      type="button"
      variant={variant}
      size={size}
      disabled={Boolean(disabledReason)}
      onClick={() => setOpen(true)}
      className={cn(
        "gap-1.5 rounded-lg border-border text-xs font-medium text-foreground hover:bg-background",
        // A disabled button swallows taps and cannot take focus: the wrapper around it carries the explanation.
        disabledReason && "pointer-events-none",
        !disabledReason && "hover:border-success/40 hover:text-brand-active",
        className,
      )}
    >
      <MessageCircle className={disabledReason ? "text-muted-foreground" : "text-success"} />
      {label}
    </Button>
  );

  return (
    <>
      {disabledReason ? (
        <span className="relative inline-flex">
          <Tooltip>
            <TooltipTrigger asChild>
              <span
                role="group"
                tabIndex={0}
                aria-label={`${label}: not available. ${disabledReason}`}
                aria-describedby={hintId}
                aria-expanded={hintOpen}
                className="inline-flex rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-active/40"
                onClick={() => setHintOpen((v) => !v)}
                onBlur={() => setHintOpen(false)}
                onKeyDown={(e: KeyboardEvent) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setHintOpen((v) => !v);
                  } else if (e.key === "Escape") {
                    setHintOpen(false);
                  }
                }}
              >
                {button}
              </span>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs text-xs">
              {disabledReason}
            </TooltipContent>
          </Tooltip>
          <span
            id={hintId}
            role="note"
            hidden={!hintOpen}
            className="absolute right-0 top-full z-20 mt-1 w-64 rounded-md border border-border bg-popover p-2 text-xs text-popover-foreground shadow-md"
          >
            {disabledReason}
          </span>
        </span>
      ) : (
        button
      )}

      {primaryConnection && phoneNumber && leadId ? (
        <WhatsAppChatSheet
          open={open}
          onOpenChange={setOpen}
          contactName={contactName}
          phoneNumber={phoneNumber}
          leadId={leadId}
          connection={primaryConnection}
          allowTeamAssignment={access.teamAssignment}
          allowAutomation={access.automation}
        />
      ) : null}
    </>
  );
}
