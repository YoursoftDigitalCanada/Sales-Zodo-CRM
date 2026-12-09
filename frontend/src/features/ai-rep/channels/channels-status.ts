import type { AiRepSettings, CallingStatus, MessagingConnection, MetaStatus } from "../types";

export type ChannelState = "off" | "attention" | "ready";
export interface ChannelLine {
  id: "twilio" | "sms" | "whatsapp" | "calling" | "automation";
  label: string;
  state: ChannelState;
  reason: string;
}

export const STATE_LABEL: Record<ChannelState, string> = { off: "Not set up", attention: "Needs attention", ready: "Ready" };
export const STATE_TONE: Record<ChannelState, string> = { off: "muted", attention: "amber", ready: "green" };

interface Inputs {
  settings: AiRepSettings | undefined;
  twilio: MessagingConnection | undefined;
  meta: MetaStatus | undefined;
  calling: CallingStatus | undefined;
}

/** Pure: turns what the server says into one line per card. Never reads a secret, only whether it is saved. */
export const pauseSentence = (kind: string | null | undefined): string =>
  kind === "TWILIO_ACCOUNT_PROBLEM"
    ? "AI calling is paused: Twilio account problem. Fix it in the Twilio console, then connect your number again."
    : "AI calling is paused: the calling service could not be reached; it retries automatically.";

export function channelChecklist({ settings, twilio, meta, calling }: Inputs): ChannelLine[] {
  const t = twilio && twilio.connected ? twilio : null;
  const provider = meta?.provider ?? "TWILIO";
  const lines: ChannelLine[] = [];

  lines.push(
    !t
      ? { id: "twilio", label: "Twilio account", state: "off", reason: "No Twilio account is connected yet." }
      : t.lastError
        ? { id: "twilio", label: "Twilio account", state: "attention", reason: `Twilio's last answer was a problem: ${t.lastError}` }
        : { id: "twilio", label: "Twilio account", state: "ready", reason: "Account saved." },
  );

  const smsSender = Boolean(t && (t.smsFrom || t.messagingServiceSid));
  lines.push(
    !smsSender
      ? { id: "sms", label: "SMS", state: "off", reason: "Needs a connected Twilio account and an SMS number." }
      : t?.sms.paused
        ? { id: "sms", label: "SMS", state: "attention", reason: "SMS paused after repeated failures. It restarts by itself when Twilio answers." }
        : !settings?.smsEnabled
          ? { id: "sms", label: "SMS", state: "attention", reason: "A number is saved but SMS is switched off." }
          : { id: "sms", label: "SMS", state: "ready", reason: "SMS is on." },
  );

  if (provider === "META") {
    if (!meta || !meta.configured) lines.push({ id: "whatsapp", label: "WhatsApp (Meta)", state: "off", reason: "Meta details are not saved yet." });
    else if (meta.status === "PROBLEM") lines.push({ id: "whatsapp", label: "WhatsApp (Meta)", state: "attention", reason: meta.lastError || "Meta did not accept the saved details." });
    else if (meta.signatureProblem) lines.push({ id: "whatsapp", label: "WhatsApp (Meta)", state: "attention", reason: `Needs attention: no verified message has arrived from Meta ${meta.lastVerifiedWebhookAt ? `since ${new Date(meta.lastVerifiedWebhookAt).toLocaleDateString()}` : "yet"}. Check the app secret you saved.` });
    else if (meta.status !== "CONNECTED") lines.push({ id: "whatsapp", label: "WhatsApp (Meta)", state: "attention", reason: "Saved but not verified. Press Test connection." });
    else if (!settings?.whatsappEnabled) lines.push({ id: "whatsapp", label: "WhatsApp (Meta)", state: "attention", reason: "Connected but WhatsApp is switched off." });
    else lines.push({ id: "whatsapp", label: "WhatsApp (Meta)", state: "ready", reason: "WhatsApp is on." });
  } else if (!t || !t.whatsappFrom) {
    lines.push({ id: "whatsapp", label: "WhatsApp (Twilio)", state: "off", reason: "Needs a connected Twilio account and a WhatsApp sender." });
  } else if (t.whatsapp.paused) {
    lines.push({ id: "whatsapp", label: "WhatsApp (Twilio)", state: "attention", reason: "WhatsApp paused after repeated failures." });
  } else if (!settings?.whatsappEnabled) {
    lines.push({ id: "whatsapp", label: "WhatsApp (Twilio)", state: "attention", reason: "A sender is saved but WhatsApp is switched off." });
  } else lines.push({ id: "whatsapp", label: "WhatsApp (Twilio)", state: "ready", reason: "WhatsApp is on." });

  if (!calling || !calling.available) lines.push({ id: "calling", label: "AI calling", state: "off", reason: calling?.notAvailableMessage || "AI calling is not available on this server yet." });
  else if (!calling.connected) lines.push({ id: "calling", label: "AI calling", state: "off", reason: "AI calling is not turned on." });
  else if (calling.pause?.paused) lines.push({ id: "calling", label: "AI calling", state: "attention", reason: pauseSentence(calling.pause.kind) });
  else if (calling.readinessError) lines.push({ id: "calling", label: "AI calling", state: "attention", reason: calling.readinessError });
  else if (!calling.readiness) lines.push({ id: "calling", label: "AI calling", state: "attention", reason: "Calling is not set up on the platform. Press Reconnect." });
  else if (!calling.readiness.canPlaceCalls) lines.push({ id: "calling", label: "AI calling", state: "attention", reason: calling.readiness.problems[0] || "Not ready to place calls yet. Connect your Twilio number." });
  else if (!settings?.callsEnabled) lines.push({ id: "calling", label: "AI calling", state: "attention", reason: "Ready, but calls are switched off in the plan." });
  else lines.push({ id: "calling", label: "AI calling", state: "ready", reason: "Calls are on." });

  const channelsOn = [settings?.smsEnabled, settings?.whatsappEnabled, settings?.callsEnabled].some(Boolean);
  lines.push(
    !settings?.enabled
      ? { id: "automation", label: "Automation", state: "off", reason: "The AI Sales Rep is switched off." }
      : settings.paused
        ? { id: "automation", label: "Automation", state: "attention", reason: "Everything is paused." }
        : !channelsOn
          ? { id: "automation", label: "Automation", state: "attention", reason: "On, but only email is allowed. Switch a channel on above." }
          : { id: "automation", label: "Automation", state: "ready", reason: "On." },
  );
  return lines;
}

export function overallState(lines: ChannelLine[]): ChannelState {
  if (lines.some((l) => l.state === "attention")) return "attention";
  // Nothing is wrong. It is Ready only when something works AND the AI Sales Rep is switched on; otherwise it is simply not set up.
  const automationReady = lines.find((l) => l.id === "automation")?.state === "ready";
  return automationReady && lines.some((l) => l.state === "ready") ? "ready" : "off";
}
