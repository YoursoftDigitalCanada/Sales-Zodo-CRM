import { MessageSquare, RefreshCw, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  formatWhatsAppDate,
  type WhatsAppConnection,
} from "@/features/whatsapp/whatsapp-store";

interface WhatsAppConnectionCardProps {
  connection: WhatsAppConnection;
  onDisconnect: (connection: WhatsAppConnection) => void;
  onSendTestMessage: (connection: WhatsAppConnection) => void;
  onRefreshSync: (connection: WhatsAppConnection) => void;
}

export function WhatsAppConnectionCard({
  connection,
  onDisconnect,
  onSendTestMessage,
  onRefreshSync,
}: WhatsAppConnectionCardProps) {
  return (
    <div className="rounded-card border border-border bg-card p-6 shadow-card">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className={connection.status === "paused" ? "border-0 bg-warning/10 text-warning hover:bg-warning/10" : "border-0 bg-success/10 text-success hover:bg-success/10"}>
              {connection.status === "paused" ? "Paused" : "Connected"}
            </Badge>
            <Badge variant="outline" className="border-info/10 bg-info/10 text-info">
              {connection.providerLabel}
            </Badge>
          </div>

          <div>
            <p className="text-sm font-medium uppercase tracking-[0.24em] text-muted-foreground">
              WhatsApp Number
            </p>
            <h3 className="mt-2 text-2xl font-semibold text-foreground">
              {connection.phoneNumber}
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">{connection.descriptor}</p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-border bg-background p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                Provider
              </p>
              <p className="mt-2 text-sm font-medium text-foreground">
                {connection.providerLabel}
              </p>
            </div>
            <div className="rounded-2xl border border-border bg-background p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                Account last answered
              </p>
              <p className="mt-2 text-sm font-medium text-foreground">
                {formatWhatsAppDate(connection.lastSyncTime)}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row lg:flex-col">
          <Button
            type="button"
            onClick={() => onSendTestMessage(connection)}
            className="h-11 rounded-xl bg-brand-active px-5 text-primary-foreground hover:bg-success"
          >
            <MessageSquare />
            Send Test Message
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-11 rounded-xl border-border px-5"
            onClick={() => onRefreshSync(connection)}
          >
            <RefreshCw />
            Check Connection
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-11 rounded-xl border-destructive/10 px-5 text-destructive hover:bg-destructive/10 hover:text-destructive"
            onClick={() => onDisconnect(connection)}
          >
            <Trash2 />
            Disconnect
          </Button>
        </div>
      </div>
    </div>
  );
}
