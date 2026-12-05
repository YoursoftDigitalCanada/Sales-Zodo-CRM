import { AlertTriangle, Check } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { Toast, ToastClose, ToastDescription, ToastProvider, ToastTitle, ToastViewport } from "@/components/ui/toast";

// Template toasts (components/ui.jsx › Toasts): icon tile, title + line, action, close.
export function Toaster() {
  const { toasts } = useToast();

  return (
    <ToastProvider>
      {toasts.map(function ({ id, title, description, action, ...props }) {
        const danger = props.variant === "destructive";
        return (
          <Toast key={id} {...props}>
            <span className="pl-toast-ic" aria-hidden="true">
              {danger ? <AlertTriangle /> : <Check />}
            </span>
            <div className="pl-toast-txt">
              {title && <ToastTitle>{title}</ToastTitle>}
              {description && <ToastDescription>{description}</ToastDescription>}
            </div>
            {action}
            <ToastClose />
          </Toast>
        );
      })}
      <ToastViewport />
    </ToastProvider>
  );
}
