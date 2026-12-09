import { useEffect, useState } from "react";
import { Info } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { aiRepApi } from "@/features/ai-rep/services/ai-rep-service";
import { errorText } from "@/features/ai-rep/ai-rep-format";
import { getProviderLabel, type WhatsAppProvider } from "@/features/whatsapp/whatsapp-store";

interface WhatsAppConnectionModalProps {
  provider: WhatsAppProvider;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called after the server has saved the connection. */
  onConnect: () => void;
}

const fieldClass =
  "h-12 rounded-2xl border border-border bg-background px-4 text-sm text-foreground shadow-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-brand-active/20";

const NUMBER = /^\+\d{7,15}$/;

/** Saves the Twilio account and WhatsApp number on the server (the token is stored encrypted and never shown again). */
export function WhatsAppConnectionModal({ provider, open, onOpenChange, onConnect }: WhatsAppConnectionModalProps) {
  const [accountSid, setAccountSid] = useState("");
  const [authToken, setAuthToken] = useState("");
  const [number, setNumber] = useState("");
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState("");

  useEffect(() => {
    if (!open) {
      setAccountSid("");
      setAuthToken("");
      setNumber("");
      setServerError("");
    }
  }, [open]);

  const cleanNumber = number.trim().replace(/^whatsapp:/i, "").replace(/[\s()-]/g, "");
  const errors = {
    accountSid: accountSid.trim() && !/^AC[0-9a-fA-F]{32}$/.test(accountSid.trim()) ? "An account ID starts with AC and has 34 characters." : "",
    authToken: "",
    number: number.trim() && !NUMBER.test(cleanNumber) ? "Write the number with its country code, like +14165550123." : "",
  };
  const complete = Boolean(accountSid.trim() && authToken.trim() && cleanNumber);
  const canSave = complete && !errors.accountSid && !errors.number && !saving;

  const submit = async () => {
    if (!canSave) return;
    setSaving(true);
    setServerError("");
    try {
      await aiRepApi.saveMessagingConnection({ accountSid: accountSid.trim(), authToken: authToken.trim(), whatsappFrom: cleanNumber });
      onConnect();
      onOpenChange(false);
    } catch (error) {
      setServerError(errorText(error));
    } finally {
      setSaving(false);
    }
  };

  if (provider === "meta") {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-lg rounded-card">
          <DialogHeader>
            <DialogTitle>Connect WhatsApp via Meta</DialogTitle>
            <DialogDescription>A direct Meta connection is not available yet. Connect your WhatsApp number through Twilio instead.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" onClick={() => onOpenChange(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg rounded-card">
        <DialogHeader>
          <DialogTitle>Connect WhatsApp via {getProviderLabel(provider)}</DialogTitle>
          <DialogDescription>Use your Twilio account and its WhatsApp-enabled number.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <label className="text-sm font-medium text-foreground" htmlFor="wa-sid">Account ID</label>
            <Input id="wa-sid" className={fieldClass} placeholder="AC…" autoComplete="off" value={accountSid} aria-invalid={Boolean(errors.accountSid)} onChange={(e) => setAccountSid(e.target.value)} />
            {errors.accountSid ? <p className="mt-1 text-sm text-destructive">{errors.accountSid}</p> : null}
          </div>
          <div>
            <label className="text-sm font-medium text-foreground" htmlFor="wa-token">Auth token</label>
            <Input id="wa-token" type="password" className={fieldClass} autoComplete="new-password" value={authToken} onChange={(e) => setAuthToken(e.target.value)} />
          </div>
          <div>
            <label className="text-sm font-medium text-foreground" htmlFor="wa-number">WhatsApp number</label>
            <Input id="wa-number" className={fieldClass} placeholder="+14165550123" autoComplete="off" value={number} aria-invalid={Boolean(errors.number)} onChange={(e) => setNumber(e.target.value)} />
            {errors.number ? <p className="mt-1 text-sm text-destructive">{errors.number}</p> : null}
          </div>
          <div className="flex items-start gap-2 rounded-2xl border border-border bg-background p-3 text-sm text-muted-foreground">
            <Info className="mt-0.5 h-4 w-4 flex-shrink-0" />
            <span>The token is stored encrypted and is never shown again. After connecting, add your approved templates and turn WhatsApp on in AI Sales Rep settings.</span>
          </div>
          {serverError ? <p role="alert" className="text-sm text-destructive">{serverError}</p> : null}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="button" disabled={!canSave} onClick={() => void submit()}>{saving ? "Saving…" : "Connect"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
