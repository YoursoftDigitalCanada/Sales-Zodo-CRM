import { useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardHead, Chip, Select, Toggle } from "@/components/planora/tpl/ui";
import { ago } from "@/components/planora/tpl/format";
import { TplAlert, TplEmpty, TplLoading } from "@/pages/workspace-tpl/parts";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/use-toast";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import { aiRepApi } from "../services/ai-rep-service";
import { errorText, messageErrorText } from "../ai-rep-format";
import type { ConversationItem, LeadChannelState, MessagingChannel } from "../types";
import { aiRepKeys } from "./useAiRep";
import "../ai-rep.css";

const LIMIT = { SMS: 300, WHATSAPP: 600 } as const;
const channelName = (c: string) => (c === "SMS" ? "SMS" : c === "WHATSAPP" ? "WhatsApp" : c === "CALL" ? "Call" : "Email");

const STATUS_TEXT: Record<string, string> = { ATTEMPTING: "Sending", QUEUED: "Queued", SENT: "Sent", DELIVERED: "Delivered", READ: "Read", FAILED: "Failed", RECEIVED: "Received" };
const statusTone = (s: string) => (s === "FAILED" ? "red" : s === "DELIVERED" || s === "READ" ? "green" : "muted");

const whoText = (item: ConversationItem) => {
  if (item.direction === "INBOUND") return "Lead";
  if (item.kind === "MESSAGE") return item.sentBy === "USER" ? "A person" : "AI Sales Rep";
  return item.kind === "CALL" ? "AI Sales Rep" : "Us";
};

/** Why a person cannot write on this channel right now, or null when they can. */
function cannotWrite(channel: MessagingChannel, state: LeadChannelState, hasNumber: boolean, doNotContact: boolean, requireConsent = false): string | null {
  const name = channelName(channel);
  if (!hasNumber) return "This lead has no phone number.";
  if (doNotContact) return "This lead is marked do not contact.";
  if (!state.enabled) return `${name} is switched off in AI Sales Rep settings.`;
  if (!state.senderSet) return `No ${name} number is set up.`;
  if (state.paused) return `${name} is paused after repeated provider errors. It resumes by itself.`;
  if (state.optedOut) return `The lead replied STOP on ${name}.`;
  if (state.blockedByUser) return `${name} is blocked for this lead.`;
  if (state.wrongNumber) return `The number was reported as not valid on ${name}.`;
  // The server's rule for a person's reply: a recorded consent, or the lead has written on this channel first.
  if (requireConsent && !state.consent.given && !state.repliedBefore) return `No ${name} consent is recorded for this lead. Record it above, or wait until the lead writes to you.`;
  if (channel === "WHATSAPP" && !state.windowOpen) return "WhatsApp only allows free text within 24 hours of the lead's last message. Use an approved template (the plan sends one) or SMS.";
  return null;
}

/** "WhatsApp and SMS" card on the lead page: consent, per-channel blocks, one conversation, and a person's own reply. */
export function LeadMessagesCard({ leadId, canEdit }: { leadId: string; canEdit: boolean }) {
  const canView = useCanPerformAction("sales_assistant", "view");
  const summary = useQuery({ queryKey: [...aiRepKeys.all, "messaging-summary"], queryFn: () => aiRepApi.messagingSummary(), enabled: canView, retry: false, staleTime: 60_000 });
  const connected = canView && summary.data?.connected === true;
  if (!canView || summary.isLoading) return null;
  // The lead page works without it, but a failed check must not look like "not connected": say so, and let the user retry.
  if (summary.isError) {
    return (
      <Card d={280}>
        <div className="wtp-pad">
          <TplAlert action={<button type="button" className="btn soft sm" onClick={() => void summary.refetch()}>Try again</button>}>
            Could not check WhatsApp and SMS. {errorText(summary.error)}
          </TplAlert>
        </div>
      </Card>
    );
  }
  if (!connected) return null;
  return <Inner leadId={leadId} canEdit={canEdit} />;
}

function Inner({ leadId, canEdit }: { leadId: string; canEdit: boolean }) {
  const client = useQueryClient();
  const { toast } = useToast();
  const state = useQuery({ queryKey: [...aiRepKeys.all, "lead-messaging", leadId], queryFn: () => aiRepApi.leadMessaging(leadId), retry: false, refetchInterval: 30_000 });
  const convo = useInfiniteQuery({
    queryKey: [...aiRepKeys.all, "conversation", leadId],
    queryFn: ({ pageParam }) => aiRepApi.conversation(leadId, { before: pageParam, limit: 20 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    retry: false,
    refetchInterval: 20_000,
  });
  const refresh = () => void client.invalidateQueries({ queryKey: aiRepKeys.all });
  const items = (convo.data?.pages ?? []).flatMap((p) => p.items);

  const [busy, setBusy] = useState<string | null>(null);
  const act = async (key: string, run: () => Promise<unknown>, done: string) => {
    setBusy(key);
    try {
      await run();
      toast({ title: done });
      refresh();
    } catch (error) {
      toast({ title: "Could not do that", description: errorText(error), variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };
  const setConsent = (channel: MessagingChannel, on: boolean) =>
    act(`consent-${channel}`, () => aiRepApi.setConsent(leadId, { [channel === "SMS" ? "sms" : "whatsapp"]: on, source: "added by a user" }), on ? "Consent recorded" : "Consent removed");
  const block = async (channel: MessagingChannel, blocked: boolean) => {
    if (blocked && !(await confirmDialog(`Stop all ${channelName(channel)} messages to this lead? The AI will not message them on ${channelName(channel)}. You can undo this.`, { title: `Do not message on ${channelName(channel)}`, confirmLabel: "Block", destructive: true }))) return;
    await act(`block-${channel}`, () => aiRepApi.doNotMessage(leadId, channel, blocked), blocked ? "Blocked" : "Allowed again");
  };

  // Composer
  const [channel, setChannel] = useState<MessagingChannel>("SMS");
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const s = state.data;
  const channelState = s ? (channel === "SMS" ? s.sms : s.whatsapp) : null;
  const blockReason = s && channelState ? cannotWrite(channel, channelState, s.hasNumber, s.doNotContact, s.requireConsent) : null;
  const tooLong = text.trim().length > LIMIT[channel];
  const canSend = canEdit && Boolean(text.trim()) && !tooLong && !blockReason && !sending;
  const send = async () => {
    if (!canSend) return;
    setSending(true);
    try {
      const r = await aiRepApi.sendMessage(leadId, { channel, text: text.trim(), clientKey: crypto.randomUUID() });
      toast({ title: "Message sent", description: r.note ?? (s?.enrollment ? "The AI Sales Rep is paused on this lead until you resume it." : undefined) });
      setText("");
      refresh();
    } catch (error) {
      toast({ title: "Could not send", description: errorText(error), variant: "destructive" });
    } finally {
      setSending(false);
    }
  };

  const channelRow = (c: MessagingChannel, cs: LeadChannelState) => (
    <div className="ai-rep-switch" key={c}>
      <div>
        <strong>{channelName(c)}</strong>
        <small>
          {cs.consent.given ? `Agreed${cs.consent.at ? ` on ${new Date(cs.consent.at).toLocaleDateString()}` : ""}${cs.consent.source ? ` (${cs.consent.source})` : ""}` : s?.requireConsent ? "No consent recorded: the AI will not message this lead here." : "No consent recorded."}
          {cs.optedOut ? " The lead replied STOP." : ""}
          {cs.blockedByUser ? " Blocked by a user." : ""}
          {cs.wrongNumber ? " Number reported as not valid." : ""}
        </small>
      </div>
      <Toggle on={cs.consent.given} onChange={(on: boolean) => void setConsent(c, on)} disabled={!canEdit || busy !== null} label={`${channelName(c)} consent`} />
      <button type="button" className="btn ghost sm" disabled={!canEdit || busy !== null || !s?.hasNumber} onClick={() => void block(c, !cs.blockedByUser)}>
        {cs.blockedByUser ? "Allow again" : "Do not message"}
      </button>
    </div>
  );

  return (
    <Card d={280}>
      <CardHead title="WhatsApp and SMS" sub="One conversation across email, calls and messages">
        {s?.enrollment ? <Chip tone={s.enrollment.status === "PAUSED" ? "amber" : "muted"}>AI: {s.enrollment.status.toLowerCase().replace(/_/g, " ")}</Chip> : null}
      </CardHead>
      <div className="wtp-pad ai-rep-form">
        {state.isLoading ? <TplLoading label="Loading…" /> : null}
        {state.isError ? <TplAlert action={<button type="button" className="btn soft sm" onClick={() => void state.refetch()}>Try again</button>}>Could not load the consent settings. {errorText(state.error)}</TplAlert> : null}
        {s ? (
          <>
            {!s.hasNumber ? <TplAlert tone="amber">This lead has no phone number, so no message can be sent.</TplAlert> : null}
            {channelRow("SMS", s.sms)}
            {channelRow("WHATSAPP", s.whatsapp)}
          </>
        ) : null}

        {convo.isLoading ? <TplLoading label="Loading the conversation…" /> : null}
        {convo.isError && items.length === 0 ? <TplAlert action={<button type="button" className="btn soft sm" onClick={() => void convo.refetch()}>Try again</button>}>Could not load the conversation. {errorText(convo.error)}</TplAlert> : null}
        {!convo.isLoading && !convo.isError && items.length === 0 ? <TplEmpty icon="chat" title="No conversation yet" body="Emails, calls and messages with this lead will show here, newest first." /> : null}
        {items.length > 0 ? (
          <ul className="wtp-list ai-rep-convo" aria-label="Conversation">
            {items.map((item) => (
              <li key={`${item.kind}-${item.id}`} className={`wtp-item ai-rep-convo-${item.direction === "INBOUND" ? "in" : "out"}`}>
                <div>
                  <strong>{channelName(item.channel)} · {whoText(item)}{item.title ? `: ${item.title}` : ""}</strong>
                  {item.text ? <p className="ai-rep-convo-text">{item.text}</p> : null}
                  {item.restricted ? <small>The subject and text are visible only in the owner's mailbox.</small> : null}
                  <small>
                    {ago(new Date(item.at).getTime())}
                    {item.status === "FAILED" ? ` · ${messageErrorText(item.errorCode)}${item.errorCode && item.errorCode !== "UNCONFIRMED" ? ` (code ${item.errorCode})` : ""}` : ""}
                  </small>
                </div>
                {item.kind === "MESSAGE" ? <Chip tone={statusTone(item.status)}>{STATUS_TEXT[item.status] ?? item.status}</Chip> : null}
              </li>
            ))}
          </ul>
        ) : null}
        {convo.isError && items.length > 0 ? <TplAlert tone="amber" action={<button type="button" className="btn soft sm" onClick={() => void convo.fetchNextPage()}>Try again</button>}>Could not load older items. {errorText(convo.error)}</TplAlert> : null}
        {convo.hasNextPage ? (
          <div className="ai-rep-plan-actions">
            <button type="button" className="btn outline sm" disabled={convo.isFetchingNextPage} onClick={() => void convo.fetchNextPage()}>{convo.isFetchingNextPage ? "Loading…" : "Show older"}</button>
          </div>
        ) : null}

        {s && canEdit ? (
          <div className="ai-rep-form">
            <Select value={channel} options={[{ value: "SMS", label: "SMS" }, { value: "WHATSAPP", label: "WhatsApp" }]} label="Send on" block onChange={(v: string) => setChannel(v as MessagingChannel)} />
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} placeholder={`Write a ${channelName(channel)} message`} aria-label="Message" aria-invalid={tooLong} />
            <small className="field-hint" style={tooLong ? { color: "var(--red)" } : undefined}>
              {blockReason ?? `${text.trim().length} of ${LIMIT[channel]} characters. Sending pauses the AI Sales Rep on this lead until you resume it.`}
            </small>
            <div className="ai-rep-plan-actions">
              <button type="button" className="btn accent sm" disabled={!canSend} onClick={() => void send()}>{sending ? "Sending…" : "Send"}</button>
            </div>
          </div>
        ) : null}
      </div>
    </Card>
  );
}
