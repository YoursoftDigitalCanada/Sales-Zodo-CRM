import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Bot,
  CheckCircle2,
  Crown,
  Lock,
  Mail,
  MessageSquare,
  PhoneCall,
  PlugZap,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { WhatsAppActionButton } from "@/features/whatsapp/components/WhatsAppActionButton";
import { WhatsAppChatSheet } from "@/features/whatsapp/components/WhatsAppChatSheet";
import { WhatsAppConnectionCard } from "@/features/whatsapp/components/WhatsAppConnectionCard";
import { WhatsAppConnectionModal } from "@/features/whatsapp/components/WhatsAppConnectionModal";
import { useWhatsAppIntegration } from "@/features/whatsapp/use-whatsapp-integration";
import {
  disconnectWhatsAppConnection,
  refreshWhatsAppSync,
  saveWhatsAppConnection,
  type WhatsAppConnection,
} from "@/features/whatsapp/whatsapp-store";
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
    badge: "Manual messaging",
    color: "bg-info/10 text-info border-info/10",
    headline: "Connect one WhatsApp number.",
    description: "Perfect for sales teams that want provider-owned WhatsApp messaging inside CRM without automations.",
  },
  premium: {
    label: "Premium Plan",
    badge: "Automation ready",
    color: "bg-primary/10 text-primary border-primary/10",
    headline: "Run WhatsApp at full scale.",
    description: "Premium unlocks multiple numbers, team assignment, analytics, and automation-ready messaging workflows.",
  },
};

export default function WhatsAppIntegrationPage() {
  const { toast } = useToast();
  const { access, connections, plan } = useWhatsAppIntegration();
  const [metaOpen, setMetaOpen] = useState(false);
  const [twilioOpen, setTwilioOpen] = useState(false);
  const [testChatOpen, setTestChatOpen] = useState(false);
  const [activeTestConnection, setActiveTestConnection] = useState<WhatsAppConnection | null>(null);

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
        label: "Messaging mode",
        value: access.manualMessagingOnly ? "Manual only" : "Manual + automation",
        icon: MessageSquare,
      },
      {
        label: "Team assignment",
        value: access.teamAssignment ? "Enabled" : "Premium only",
        icon: Users,
      },
      {
        label: "Analytics",
        value: access.analytics ? "Enabled" : "Premium only",
        icon: BarChart3,
      },
    ],
    [access, connections.length],
  );

  const handleConnect = (connection: WhatsAppConnection) => {
    if (!access.enabled) {
      toast({
        title: "Upgrade required",
        description: "WhatsApp integration is available on Standard and Premium plans.",
        variant: "destructive",
      });
      return;
    }

    if (limitReached) {
      toast({
        title: "Connection limit reached",
        description:
          access.maxNumbers === 1
            ? "Your Standard plan supports one WhatsApp number."
            : `Your workspace already uses ${access.maxNumbers} WhatsApp numbers.`,
        variant: "destructive",
      });
      return;
    }

    const alreadyExists = connections.some(
      (existing) =>
        existing.provider === connection.provider &&
        existing.phoneNumber === connection.phoneNumber,
    );

    if (alreadyExists) {
      toast({
        title: "Number already connected",
        description: `${connection.phoneNumber} is already active in this workspace.`,
      });
      return;
    }

    saveWhatsAppConnection(connection);
    toast({
      title: "WhatsApp connected",
      description: `${connection.phoneNumber} is now ready inside CRM chat.`,
    });
  };

  const handleDisconnect = (connection: WhatsAppConnection) => {
    disconnectWhatsAppConnection(connection.id);
    toast({
      title: "WhatsApp disconnected",
      description: `${connection.phoneNumber} has been removed from this workspace.`,
    });
  };

  const handleRefreshSync = (connection: WhatsAppConnection) => {
    refreshWhatsAppSync(connection.id);
    toast({
      title: "Sync refreshed",
      description: `${connection.phoneNumber} was refreshed successfully.`,
    });
  };

  const handleSendTestMessage = (connection: WhatsAppConnection) => {
    refreshWhatsAppSync(connection.id);
    setActiveTestConnection(connection);
    setTestChatOpen(true);
    toast({
      title: "Test chat opened",
      description: "You can simulate an outbound WhatsApp message from the CRM panel.",
    });
  };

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
                <p className="text-sm text-muted-foreground">Upgrade anytime to unlock more numbers and automation.</p>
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

                      <Button
                        type="button"
                        className="mt-6 h-11 rounded-xl bg-brand-active px-5 text-primary-foreground hover:bg-success disabled:bg-muted-foreground"
                        disabled={disabled}
                        onClick={() =>
                          card.id === "meta" ? setMetaOpen(true) : setTwilioOpen(true)
                        }
                      >
                        {card.id === "meta" ? "Connect Meta" : "Connect Twilio"}
                      </Button>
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
                    One WhatsApp number and manual messaging from CRM records.
                  </p>
                </div>
                <div className="rounded-2xl border border-border bg-background p-4">
                  <p className="text-sm font-medium text-foreground">Premium</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Multiple numbers, automation support, team assignment, and analytics.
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
                  <p className="font-medium text-warning">Connection cap reached</p>
                  <p className="mt-1 text-sm text-warning">
                    Disconnect an existing number or upgrade your plan for more capacity.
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
                  ? `${connections.length} connected number${connections.length === 1 ? "" : "s"}`
                  : "No active provider connection yet"}
              </p>
            </div>

            {connections.length > 0 ? (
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
                    WhatsApp only becomes clickable when a provider is connected. The same button now lives inside lead and client profile headers.
                  </p>
                </div>
                <Badge variant="outline" className="border-success/10 bg-success/10 text-success">
                  Right-side chat panel
                </Badge>
              </div>

              <div className="mt-6 rounded-card border border-border bg-subtle p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-foreground">Priya Sharma</p>
                    <p className="mt-1 text-sm text-muted-foreground">Lead • +91 98765 43210</p>
                  </div>
                  <Badge variant="outline" className="border-border bg-card text-muted-foreground">
                    CRM profile actions
                  </Badge>
                </div>

                <div className="mt-5 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-auto rounded-lg border-border px-3 py-2 text-xs font-medium text-foreground"
                  >
                    <PhoneCall className="text-primary" />
                    Call
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-auto rounded-lg border-border px-3 py-2 text-xs font-medium text-foreground"
                  >
                    <Mail className="text-primary" />
                    Email
                  </Button>
                  <WhatsAppActionButton
                    contactName="Priya Sharma"
                    phoneNumber="+919876543210"
                    className="h-auto px-3 py-2"
                  />
                </div>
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
                    copy: "Known WhatsApp numbers attach to existing leads or clients automatically.",
                  },
                  {
                    icon: ArrowUpRight,
                    title: "New lead creation",
                    copy: "Unknown numbers can create a new lead record so the team never loses context.",
                  },
                  {
                    icon: Bot,
                    title: "Timeline sync",
                    copy: "Every inbound and outbound message is designed to live inside the CRM activity timeline.",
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
      <WhatsAppChatSheet
        open={testChatOpen}
        onOpenChange={setTestChatOpen}
        contactName="Zodo Test Lead"
        phoneNumber={activeTestConnection?.phoneNumber ?? "+919999999999"}
        connection={activeTestConnection}
        allowTeamAssignment={access.teamAssignment}
        allowAutomation={access.automation}
      />
    </div>
  );
}
