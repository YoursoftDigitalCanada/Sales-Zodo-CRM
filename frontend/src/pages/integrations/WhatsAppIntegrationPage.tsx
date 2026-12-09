import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  Crown,
  Lock,
  MessageSquare,
  PlugZap,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { WhatsAppConnectionCard } from "@/features/whatsapp/components/WhatsAppConnectionCard";
import { WhatsAppConnectionModal } from "@/features/whatsapp/components/WhatsAppConnectionModal";
import { useWhatsAppIntegration } from "@/features/whatsapp/use-whatsapp-integration";
import { type WhatsAppConnection } from "@/features/whatsapp/whatsapp-store";
import { aiRepApi } from "@/features/ai-rep/services/ai-rep-service";
import { TestSend } from "@/features/ai-rep/components/MessagingSettings";
import { errorText } from "@/features/ai-rep/ai-rep-format";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { TplAlert, TplLoading } from "@/pages/workspace-tpl/parts";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

const providerCards = [
  {
    id: "meta" as const,
    title: "Connect via Meta",
    subtitle: "Recommended",
    description: "Direct integration using WhatsApp Business Cloud API",
    accent: "from-success/15 via-brand-hover to-card",
    points: ["Direct Meta credentials", "Cloud API workflow", "Fastest path for approved numbers"],
  },
  {
    id: "twilio" as const,
    title: "Connect via Twilio",
    subtitle: "Provider option",
    description: "Use Twilio to connect your WhatsApp Business number",
    accent: "from-info/15 via-primary/10 to-card",
    points: ["Twilio-hosted sending", "Existing Twilio billing", "Ideal for teams already on Twilio"],
  },
];

const planCopy = {
  basic: {
    label: "Basic Plan",
    badge: "Locked",
    color: "bg-destructive/10 text-destructive border-destructive/10",
    headline: "WhatsApp is disabled on Basic.",
    description: "Upgrade to Standard or Premium to connect your own WhatsApp Business provider and unlock CRM chat.",
  },
  standard: {
    label: "Standard Plan",
    badge: "Available",
    color: "bg-info/10 text-info border-info/10",
    headline: "Connect one WhatsApp number.",
    description: "Connect your own WhatsApp Business number through Twilio. Your team replies from a lead's page, and the AI Sales Rep can use the same number.",
  },
  premium: {
    label: "Premium Plan",
    badge: "Available",
    color: "bg-primary/10 text-primary border-primary/10",
    headline: "Connect one WhatsApp number.",
    description: "Each account connects one WhatsApp number. Your team replies from a lead's page, and the AI Sales Rep can use the same number.",
  },
};

export default function WhatsAppIntegrationPage() {
  const { toast } = useToast();
  const { access, connections, plan, isLoading, isError, error, refetch } = useWhatsAppIntegration();
  const [metaOpen, setMetaOpen] = useState(false);
  const [twilioOpen, setTwilioOpen] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const templates = useQuery({ queryKey: ["ai-rep", "templates"], queryFn: () => aiRepApi.templates(), enabled: testOpen, retry: false });

  const currentPlan = planCopy[plan];
  const limitReached = connections.length >= access.maxNumbers;

  const planHighlights = useMemo(
    () => [
      {
        label: "Connected numbers",
        value: access.enabled ? `${connections.length}/${access.maxNumbers}` : "0/0",
        icon: PlugZap,
      },
      {
        label: "WhatsApp status",
        value: connections.length === 0 ? "Not connected" : connections[0].status === "paused" ? "Paused" : "Connected",
        icon: ShieldCheck,
      },
      {
        label: "Who can send",
        value: "Your team and the AI Sales Rep",
        icon: MessageSquare,
      },
      {
        label: "Provider",
        value: "Twilio",
        icon: Bot,
      },
    ],
    [access, connections],
  );

  const handleConnect = () => {
    void refetch();
    toast({
      title: "WhatsApp connected",
      description: "The account was saved. Add your approved templates and turn WhatsApp on in AI Sales Rep settings.",
    });
  };

  const handleDisconnect = async (connection: WhatsAppConnection) => {
    if (
      !(await confirmDialog("Remove the messaging account? WhatsApp and SMS will be switched off. Emails and calls are not affected.", {
        title: "Disconnect WhatsApp",
        confirmLabel: "Disconnect",
        destructive: true,
      }))
    ) {
      return;
    }
    try {
      await aiRepApi.removeMessagingConnection();
      await refetch();
      toast({ title: "WhatsApp disconnected", description: `${connection.phoneNumber} has been removed from this workspace.` });
    } catch (err) {
      toast({ title: "Could not disconnect", description: errorText(err), variant: "destructive" });
    }
  };

  const handleRefreshSync = async (connection: WhatsAppConnection) => {
    try {
      const result = await aiRepApi.testMessagingConnection();
      await refetch();
      toast({
        title: result.ok ? "Connection checked" : "The account did not answer",
        description: result.ok ? `${connection.phoneNumber}: ${result.message}` : result.message,
        variant: result.ok ? undefined : "destructive",
      });
    } catch (err) {
      toast({ title: "Could not check the connection", description: errorText(err), variant: "destructive" });
    }
  };

  const handleSendTestMessage = () => setTestOpen(true);

  return (
    <div className="min-h-full">
      <div className="page-shell max-w-[1400px]">
        <div className="space-y-4">
          <section className="surface-card overflow-hidden">
            <div className="grid gap-8 px-6 py-7 lg:grid-cols-[1.45fr,0.85fr] lg:px-8 lg:py-8">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.28em] text-brand-active">
                  Settings / Integrations / WhatsApp
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <h1 className="page-title">
                    WhatsApp Integration
                  </h1>
                  <Badge
                    variant="outline"
                    className={cn("rounded-full border px-3 py-1 text-xs font-semibold", currentPlan.color)}
                  >
                    {currentPlan.label}
                  </Badge>
                </div>
                <p className="mt-4 max-w-2xl text-[13px] leading-6 text-muted-foreground">
                  Connect your WhatsApp Business account and chat with leads directly inside CRM.
                </p>
                <p className="mt-2 max-w-2xl text-[13px] leading-6 text-muted-foreground">
                  Using your own Meta (WhatsApp Cloud API) number, SMS or AI calling? Set them up in{" "}
                  <Link to="/settings/channels" className="font-medium text-brand-active underline">Settings, Channels &amp; AI</Link>.
                </p>
              </div>

              <div className="rounded-card border border-border bg-subtle p-5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-foreground">Workspace access</p>
                    <p className="mt-1 text-sm text-muted-foreground">{currentPlan.headline}</p>
                  </div>
                  {plan === "premium" ? (
                    <Crown className="text-primary" />
                  ) : plan === "basic" ? (
                    <Lock className="text-destructive" />
                  ) : (
                    <ShieldCheck className="text-brand-active" />
                  )}
                </div>
                <p className="mt-3 text-sm leading-6 text-muted-foreground">
                  {currentPlan.description}
                </p>
                <div className="mt-5 grid gap-3 sm:grid-cols-2">
                  {planHighlights.map((item) => (
                    <div
                      key={item.label}
                      className="rounded-2xl border border-border bg-card p-4"
                    >
                      <div className="flex items-center gap-2 text-brand-active">
                        <item.icon size={16} />
                        <span className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                          {item.label}
                        </span>
                      </div>
                      <p className="mt-3 text-sm font-medium text-foreground">{item.value}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>

          <Alert className="rounded-card border-warning/10 bg-warning/10 px-5 py-4 text-warning [&>svg]:text-warning">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle className="text-sm font-semibold">We do not provide WhatsApp numbers.</AlertTitle>
            <AlertDescription className="text-sm leading-6">
              Connect your own WhatsApp Business API through Meta or Twilio. Messaging charges are billed by your provider, not by Zodo CRM.
            </AlertDescription>
          </Alert>

          <section className="grid gap-6 xl:grid-cols-[1.35fr,0.65fr]">
            <div className="rounded-card border border-border bg-card p-6 shadow-card">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.24em] text-brand-active">
                    Provider selection
                  </p>
                  <h2 className="mt-2 text-lg font-semibold text-foreground">
                    Choose your WhatsApp provider
                  </h2>
                </div>
                <p className="text-sm text-muted-foreground">One WhatsApp number per account. To use a different number, disconnect the current one first.</p>
              </div>

              <div className="mt-6 grid gap-4 lg:grid-cols-2">
                {providerCards.map((card) => {
                  const disabled = !access.enabled || limitReached;

                  return (
                    <div
                      key={card.id}
                      className={cn(
                        "rounded-card border border-border bg-gradient-to-br p-5",
                        card.accent,
                      )}
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <div className="inline-flex items-center gap-2 rounded-full border border-card/70 bg-card px-3 py-1 text-xs font-semibold text-foreground">
                            {card.subtitle}
                          </div>
                          <h3 className="mt-4 text-xl font-semibold text-foreground">
                            {card.title}
                          </h3>
                          <p className="mt-2 text-sm leading-6 text-muted-foreground">
                            {card.description}
                          </p>
                        </div>
                        <PlugZap className="text-brand-active" />
                      </div>

                      <div className="mt-5 space-y-2">
                        {card.points.map((point) => (
                          <div
                            key={point}
                            className="flex items-start gap-2 text-sm text-muted-foreground"
                          >
                            <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-success" />
                            <span>{point}</span>
                          </div>
                        ))}
                      </div>

                      {card.id === "meta" ? (
                        <p className="mt-6 text-sm text-muted-foreground">Not available yet. Connect through Twilio instead.</p>
                      ) : (
                        <Button
                          type="button"
                          className="mt-6 h-11 rounded-xl bg-brand-active px-5 text-primary-foreground hover:bg-success disabled:bg-muted-foreground"
                          disabled={disabled}
                          onClick={() => setTwilioOpen(true)}
                        >
                          Connect Twilio
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-card border border-border bg-card p-6 shadow-card">
              <p className="text-xs font-semibold uppercase tracking-[0.24em] text-brand-active">
                Plan-aware access
              </p>
              <h2 className="mt-2 text-lg font-semibold text-foreground">
                What this workspace can do
              </h2>
              <div className="mt-5 space-y-4">
                <div className="rounded-2xl border border-border bg-background p-4">
                  <p className="text-sm font-medium text-foreground">Basic</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    WhatsApp integration disabled until plan upgrade.
                  </p>
                </div>
                <div className="rounded-2xl border border-border bg-background p-4">
                  <p className="text-sm font-medium text-foreground">Standard</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    One WhatsApp number. Your team replies from a lead's page, and the AI Sales Rep can use the number.
                  </p>
                </div>
                <div className="rounded-2xl border border-border bg-background p-4">
                  <p className="text-sm font-medium text-foreground">Premium</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    The same: one WhatsApp number per account.
                  </p>
                </div>
              </div>

              {!access.enabled ? (
                <div className="mt-5 rounded-2xl border border-destructive/10 bg-destructive/10 p-4">
                  <p className="font-medium text-destructive">Upgrade required</p>
                  <p className="mt-1 text-sm text-destructive">
                    Switch to Standard or Premium before you connect a provider-owned WhatsApp number.
                  </p>
                </div>
              ) : limitReached ? (
                <div className="mt-5 rounded-2xl border border-warning/10 bg-warning/10 p-4">
                  <p className="font-medium text-warning">One number per account</p>
                  <p className="mt-1 text-sm text-warning">
                    This account already has a WhatsApp number. Connecting another would replace it, so disconnect the current number first (you are asked to confirm).
                  </p>
                </div>
              ) : (
                <div className="mt-5 rounded-2xl border border-success/30 bg-success/10 p-4">
                  <p className="font-medium text-brand-active">Ready to connect</p>
                  <p className="mt-1 text-sm text-brand-active">
                    Your workspace can connect a provider-owned WhatsApp Business number right now.
                  </p>
                </div>
              )}
            </div>
          </section>

          <section className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.24em] text-brand-active">
                  Connection status
                </p>
                <h2 className="mt-2 text-lg font-semibold text-foreground">
                  Active WhatsApp numbers
                </h2>
              </div>
              <p className="text-sm text-muted-foreground">
                {connections.length > 0
                  ? "1 connected number (one per account)"
                  : "No active provider connection yet"}
              </p>
            </div>

            {isLoading ? (
              <div className="pl-tpl"><TplLoading label="Loading the connection…" /></div>
            ) : isError ? (
              <div className="pl-tpl">
                <TplAlert action={<button type="button" className="btn soft sm" onClick={() => void refetch()}>Try again</button>}>
                  Could not load the connection. {errorText(error)}
                </TplAlert>
              </div>
            ) : connections.length > 0 ? (
              <div className="grid gap-4">
                {connections.map((connection) => (
                  <WhatsAppConnectionCard
                    key={connection.id}
                    connection={connection}
                    onDisconnect={handleDisconnect}
                    onRefreshSync={handleRefreshSync}
                    onSendTestMessage={handleSendTestMessage}
                  />
                ))}
              </div>
            ) : (
              <div className="rounded-card border border-dashed border-border bg-card px-6 py-10 text-center shadow-card">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-success/10 text-brand-active">
                  <MessageSquare />
                </div>
                <h3 className="mt-4 text-xl font-semibold text-foreground">
                  No WhatsApp connection yet
                </h3>
                <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
                  Connect Meta or Twilio to activate WhatsApp messaging inside your CRM chat module. Once connected, the button on lead and client profiles becomes available instantly.
                </p>
              </div>
            )}
          </section>

          <section className="grid gap-6 xl:grid-cols-[1.1fr,0.9fr]">
            <div className="rounded-card border border-border bg-card p-6 shadow-card">
              <p className="text-xs font-semibold uppercase tracking-[0.24em] text-brand-active">
                Chat module preview
              </p>
              <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-foreground">
                    Lead and client actions
                  </h2>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">
                    WhatsApp only becomes clickable when a provider is connected and the lead has a phone number.
                  </p>
                </div>
                <Badge variant="outline" className="border-success/10 bg-success/10 text-success">
                  Right-side chat panel
                </Badge>
              </div>

              <div className="mt-6 rounded-card border border-border bg-subtle p-5">
                <p className="text-sm leading-6 text-muted-foreground">
                  Open a lead and press WhatsApp in its header: the conversation with that lead opens in a side panel, with emails, calls and messages together, and a box to write your own reply. On a client record the button explains that conversations are kept on the lead.
                </p>
              </div>
            </div>

            <div className="rounded-card border border-border bg-card p-6 shadow-card">
              <p className="text-xs font-semibold uppercase tracking-[0.24em] text-brand-active">
                Smart behaviors
              </p>
              <h2 className="mt-2 text-lg font-semibold text-foreground">
                CRM-ready message handling
              </h2>

              <div className="mt-6 space-y-4">
                {[
                  {
                    icon: Sparkles,
                    title: "Incoming number matching",
                    copy: "A message from a known number is attached to that lead conversation automatically.",
                  },
                  {
                    icon: ArrowUpRight,
                    title: "New lead creation",
                    copy: "A message from an unknown number is stored and your admins are told. Nobody answers it, and no lead is guessed.",
                  },
                  {
                    icon: Bot,
                    title: "Timeline sync",
                    copy: "Every message sent or received is kept on the lead and shows in its conversation.",
                  },
                ].map((item) => (
                  <div
                    key={item.title}
                    className="rounded-2xl border border-border bg-background p-4"
                  >
                    <div className="flex items-start gap-3">
                      <div className="rounded-2xl bg-card p-3 text-brand-active shadow-sm">
                        <item.icon size={18} />
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-foreground">{item.title}</p>
                        <p className="mt-1 text-sm leading-6 text-muted-foreground">{item.copy}</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-6 rounded-card border border-border bg-section-dark p-5 text-white">
                <div className="flex items-center gap-2">
                  <ShieldCheck size={18} />
                  <p className="text-sm font-semibold">Provider-owned billing</p>
                </div>
                <p className="mt-2 text-sm leading-6 text-white/80">
                  Messaging charges remain with Meta or Twilio. Zodo CRM only provides the workspace UI and message management experience.
                </p>
              </div>
            </div>
          </section>
        </div>
      </div>

      <WhatsAppConnectionModal
        provider="meta"
        open={metaOpen}
        onOpenChange={setMetaOpen}
        onConnect={handleConnect}
      />
      <WhatsAppConnectionModal
        provider="twilio"
        open={twilioOpen}
        onOpenChange={setTwilioOpen}
        onConnect={handleConnect}
      />
      <Dialog open={testOpen} onOpenChange={setTestOpen}>
        <DialogContent className="max-w-lg rounded-card">
          <DialogHeader>
            <DialogTitle>Send a test message</DialogTitle>
            <DialogDescription>Sends one real message to the number you type.</DialogDescription>
          </DialogHeader>
          <div className="pl-tpl">
            {templates.isLoading ? (
              <TplLoading label="Loading templates…" />
            ) : templates.isError ? (
              <TplAlert action={<button type="button" className="btn soft sm" onClick={() => void templates.refetch()}>Try again</button>}>
                Could not load the templates. {errorText(templates.error)}
              </TplAlert>
            ) : (
              <TestSend templates={templates.data?.items ?? []} toast={toast} />
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
