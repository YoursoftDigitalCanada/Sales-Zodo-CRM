import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Card, CardHead, Chip } from "@/components/planora/tpl/ui";
import { TplAlert, TplLoading } from "@/pages/workspace-tpl/parts";
import { usePermissionSnapshot } from "@/hooks/usePermissionAccess";
import { aiRepApi } from "../services/ai-rep-service";
import { errorText } from "../ai-rep-format";
import { useAiRepSettings } from "../components/useAiRep";
import { channelChecklist, overallState, STATE_LABEL, STATE_TONE } from "./channels-status";
import { AutomationCard, CallingCard, SmsCard, TwilioCard, WhatsAppCard } from "./ChannelCards";
// The page is reached from Settings without visiting an AI Sales Rep page first, so it loads the styles itself.
import "../ai-rep.css";

/** Settings, "Channels & AI": one guided page to connect your own Twilio, WhatsApp and AI calling. */
export function ChannelsAiPage() {
  const { isOwnerOrAdmin } = usePermissionSnapshot();
  const admin = Boolean(isOwnerOrAdmin);
  const settingsQ = useAiRepSettings();
  // Only an owner or admin may read these routes, so nobody else triggers a request.
  const twilioQ = useQuery({ queryKey: ["ai-rep", "channels", "twilio"], queryFn: () => aiRepApi.messagingConnection(), enabled: admin, retry: false });
  const metaQ = useQuery({ queryKey: ["ai-rep", "channels", "meta"], queryFn: () => aiRepApi.metaStatus(), enabled: admin, retry: false });
  const templatesQ = useQuery({ queryKey: ["ai-rep", "channels", "templates"], queryFn: () => aiRepApi.templates(), enabled: admin, retry: false });
  const callingQ = useQuery({ queryKey: ["ai-rep", "channels", "calling"], queryFn: () => aiRepApi.callingStatus(), enabled: admin, retry: false });

  if (settingsQ.isLoading) return <TplLoading label="Loading channels…" />;
  if (settingsQ.isError && isModuleDisabled(settingsQ.error)) {
    // Retrying can never help here: the workspace's plan does not include the AI Sales Assistant,
    // which these channels belong to. Say so, and point the owner at the place that changes it.
    return (
      <Card d={0}>
        <CardHead title="Channels & AI aren't on for this workspace" sub="WhatsApp, SMS, Twilio and AI calling are part of the AI Sales Assistant, which isn't included in your current plan." />
        <p className="muted" style={{ marginBottom: 16 }}>
          {admin
            ? "Upgrade the plan or turn on the AI Sales Assistant from Billing, then come back here to connect your own Twilio and WhatsApp numbers."
            : "Ask your workspace owner or an admin to turn on the AI Sales Assistant for this workspace."}
        </p>
        {admin ? (
          <Link to="/settings/billing" className="btn accent sm">
            Open Billing
          </Link>
        ) : null}
      </Card>
    );
  }
  if (settingsQ.isError || !settingsQ.data) {
    return <TplAlert action={<button type="button" className="btn soft sm" onClick={() => void settingsQ.refetch()}>Try again</button>}>Could not load the settings. {errorText(settingsQ.error)}</TplAlert>;
  }
  const settings = settingsQ.data.settings;
  const lines = channelChecklist({ settings, twilio: twilioQ.data, meta: metaQ.data, calling: callingQ.data });
  const line = (id: string) => lines.find((l) => l.id === id);
  const overall = overallState(lines);
  const loading = admin && (twilioQ.isLoading || metaQ.isLoading || callingQ.isLoading);

  return (
    <div className="wtp-stack ai-rep-settings">
      <Card d={60}>
        <CardHead title="Channels & AI" sub="Connect your own Twilio number, WhatsApp number and AI calling. Every channel stays off until you switch it on.">
          <Chip tone={STATE_TONE[overall]}>{STATE_LABEL[overall]}</Chip>
        </CardHead>
        <div className="wtp-pad">
          {!admin ? <TplAlert tone="accent">Only an owner or admin can set up channels. Ask one of them to open this page.</TplAlert> : null}
          {loading ? <TplLoading label="Checking your channels…" /> : (
            <ul className="wtp-list" aria-label="Set-up checklist">
              {lines.map((l) => (
                <li key={l.id} className="wtp-item" data-testid={`check-${l.id}`}>
                  <div><strong>{l.label}</strong><small>{l.reason}</small></div>
                  <Chip tone={STATE_TONE[l.state]}>{STATE_LABEL[l.state]}</Chip>
                </li>
              ))}
            </ul>
          )}
          <p className="lp-muted">Also see the <Link to="/ai/sales-rep">AI Sales Rep</Link> page for plans and conversations.</p>
        </div>
      </Card>
      <TwilioCard admin={admin} query={twilioQ} line={line("twilio")} />
      <SmsCard admin={admin} settings={settings} twilio={twilioQ.data} templates={templatesQ.data?.items ?? []} line={line("sms")} />
      <WhatsAppCard admin={admin} settings={settings} twilio={twilioQ.data} meta={metaQ} templates={templatesQ} line={line("whatsapp")} />
      <CallingCard admin={admin} query={callingQ} twilio={twilioQ.data} line={line("calling")} />
      <AutomationCard admin={admin} settings={settings} line={line("automation")} />
    </div>
  );
}

/** The API answers 403 MODULE_DISABLED when the workspace's plan does not include this module. */
function isModuleDisabled(error: unknown): boolean {
  const data = (error as { response?: { status?: number; data?: { code?: string; error?: { code?: string }; message?: string } } })?.response;
  const code = data?.data?.code || data?.data?.error?.code;
  return code === "MODULE_DISABLED" || (data?.status === 403 && /module is not enabled/i.test(data?.data?.message || ""));
}
