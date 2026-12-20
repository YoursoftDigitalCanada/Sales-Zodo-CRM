import { useEffect, useRef, useState, type ReactNode } from "react";

import { Card, CardHead, Chip, Field, Toggle } from "@/components/planora/tpl/ui";
import { TplAlert, TplLoading } from "@/pages/workspace-tpl/parts";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/use-toast";
import { aiRepApi } from "../services/ai-rep-service";
import { errorText } from "../ai-rep-format";
import type { AiRepSettings, CallingStatus, CallVoice, MessagingConnection, MetaStatus, WhatsAppTemplate } from "../types";
import { useAiRepAction } from "../components/useAiRep";
import { FieldGroup } from "../components/FieldGroup";
import { TemplateUse } from "../components/TemplateUse";
import { isUnapprovedMeta, purposeText, shadowedTemplates } from "../components/template-purpose";
import { TestSend } from "../components/MessagingSettings";
import { pauseSentence, STATE_LABEL, STATE_TONE, type ChannelLine } from "./channels-status";

const E164 = (n: string) => /^\+\d{7,15}$/.test(n.trim().replace(/[\s()-]/g, ""));
const SID_OK = (s: string) => /^AC[0-9a-fA-F]{32}$/.test(s.trim());
const NOT_ADMIN = "Only an owner or admin can change this.";
/* Number boxes keep an empty value while the user retypes (NaN fails the range checks) instead of snapping to 0. */
const numValue = (text: string) => (text.trim() === "" ? Number.NaN : Number(text));
const numText = (n: number) => (Number.isNaN(n) ? "" : n);
/* Long URLs and tokens wrap inside the card instead of running past its edge. */
const CODE_WRAP = { overflowWrap: "anywhere", minWidth: 0, flex: "1 1 220px" } as const;

function Head({ title, sub, line }: { title: string; sub: string; line?: ChannelLine }) {
  return (
    <CardHead title={title} sub={sub}>
      {line ? <Chip tone={STATE_TONE[line.state]}>{STATE_LABEL[line.state]}</Chip> : null}
    </CardHead>
  );
}
function Body({ admin, children }: { admin: boolean; children: ReactNode }) {
  return (
    <div className="wtp-pad ai-rep-form">
      {!admin ? <TplAlert tone="accent">{NOT_ADMIN} You can see the state here.</TplAlert> : null}
      {children}
    </div>
  );
}
function Retry({ error, onRetry, what }: { error: unknown; onRetry: () => void; what: string }) {
  return <TplAlert action={<button type="button" className="btn soft sm" onClick={onRetry}>Try again</button>}>Could not load {what}. {errorText(error)}</TplAlert>;
}
function Copy({ label, value, hint }: { label: string; value: string | null; hint?: string }) {
  const { toast } = useToast();
  return (
    <Field label={label} hint={hint}>
      <div className="ai-rep-plan-actions">
        <code style={CODE_WRAP}>{value ?? "Not available: the server has no public address set"}</code>
        {value ? (
          <button type="button" className="btn outline sm" aria-label={`Copy ${label}`} onClick={() => void navigator.clipboard?.writeText(value).then(() => toast({ title: "Copied" }), () => toast({ title: "Could not copy", variant: "destructive" }))}>Copy</button>
        ) : null}
      </div>
    </Field>
  );
}
/** A secret box: never shows the value. "Saved" plus Replace when one exists. */
function SecretField({ label, saved, value, onChange, disabled, hint, placeholder, savedCount = 0 }: { label: string; saved: boolean; value: string; onChange: (v: string) => void; disabled?: boolean; hint?: string; placeholder?: string; savedCount?: number }) {
  const [replacing, setReplacing] = useState(false);
  // After a save the parent clears what was typed: go back to "Saved" with Replace, not an empty box.
  const typed = useRef(false);
  useEffect(() => {
    if (!value && typed.current) setReplacing(false);
    typed.current = Boolean(value);
  }, [value]);
  // A successful save (the parent counts them) always closes the box, typed or not.
  useEffect(() => { if (savedCount > 0) setReplacing(false); }, [savedCount]);
  if (saved && !replacing && !value) {
    return (
      <Field label={label} hint={hint ?? "Saved. It cannot be shown again."}>
        <div className="ai-rep-plan-actions">
          <Chip tone="green">Saved</Chip>
          <button type="button" className="btn outline sm" disabled={disabled} onClick={() => setReplacing(true)} aria-label={`Replace ${label}`}>Replace</button>
        </div>
      </Field>
    );
  }
  return (
    <Field label={label} hint={hint}>
      <input type="password" value={value} onChange={(e) => onChange(e.target.value)} autoComplete="new-password" disabled={disabled} placeholder={placeholder} />
    </Field>
  );
}

// ── 1. Twilio account ───────────────────────────────────────────────────────
export function TwilioCard({ admin, query, line }: { admin: boolean; query: { data?: MessagingConnection; isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown }; line?: ChannelLine }) {
  const saved = query.data && query.data.connected ? query.data : null;
  const [sid, setSid] = useState("");
  const [token, setToken] = useState("");
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [saves, setSaves] = useState(0);
  useEffect(() => { if (saved?.accountSid) setSid(saved.accountSid); }, [saved?.accountSid]);
  const save = useAiRepAction(
    () => aiRepApi.saveMessagingConnection({ accountSid: sid.trim(), ...(token.trim() ? { authToken: token.trim() } : {}), smsFrom: saved?.smsFrom ?? null, whatsappFrom: saved?.whatsappFrom ?? null, messagingServiceSid: saved?.messagingServiceSid ?? null }),
    "Twilio account saved",
  );
  const remove = useAiRepAction(() => aiRepApi.removeMessagingConnection(), "Twilio account removed");
  const removeIt = async () => {
    if (await confirmDialog("Remove your Twilio account from the CRM? SMS and Twilio WhatsApp are switched off. Emails, Meta WhatsApp and AI calling are not affected.", { title: "Remove the Twilio account", confirmLabel: "Remove", destructive: true })) remove.mutate(undefined, { onSuccess: () => { setSid(""); setToken(""); setResult(null); } });
  };
  const needToken = !saved?.hasAuthToken && !token.trim();
  const canSave = admin && SID_OK(sid) && !needToken && !save.isPending;
  const test = async () => {
    setTesting(true);
    try { setResult(await aiRepApi.testMessagingConnection()); void query.refetch(); } catch (e) { setResult({ ok: false, message: errorText(e) }); } finally { setTesting(false); }
  };
  return (
    <Card d={120}>
      <Head title="1. Twilio account" sub="Your own Twilio account sends your SMS and Twilio WhatsApp" line={line} />
      <Body admin={admin}>
        {query.isLoading ? <TplLoading label="Loading the account…" /> : query.isError ? <Retry error={query.error} what="the Twilio account" onRetry={() => void query.refetch()} /> : (
          <>
            {!saved ? <p className="lp-muted">Nothing connected yet. Find your Account SID and Auth Token on the Twilio console home page.</p> : null}
            {saved?.lastError ? <TplAlert tone="amber">Last problem: {saved.lastError}</TplAlert> : null}
            <div className="ai-rep-grid">
              <Field label="Account SID" hint={sid && !SID_OK(sid) ? "Starts with AC and has 34 characters" : "Starts with AC"}>
                <input value={sid} onChange={(e) => setSid(e.target.value)} placeholder="AC…" autoComplete="off" disabled={!admin} aria-invalid={Boolean(sid) && !SID_OK(sid)} />
              </Field>
              <SecretField label="Auth token" saved={Boolean(saved?.hasAuthToken)} savedCount={saves} value={token} onChange={setToken} disabled={!admin} hint={needToken ? "Needed with the account SID" : undefined} />
            </div>
            <div className="ai-rep-plan-actions">
              <button type="button" className="btn accent sm" disabled={!canSave} title={admin ? undefined : NOT_ADMIN} onClick={() => save.mutate(undefined, { onSuccess: () => { setToken(""); setResult(null); setSaves((n) => n + 1); } })}>{save.isPending ? "Saving…" : "Save account"}</button>
              <button type="button" className="btn outline sm" disabled={!admin || !saved || testing} onClick={() => void test()}>{testing ? "Testing…" : "Test account"}</button>
              {saved ? <button type="button" className="btn ghost sm" disabled={!admin || remove.isPending} onClick={() => void removeIt()}>Remove account</button> : null}
            </div>
            {result ? <TplAlert tone={result.ok ? "green" : "red"}>{result.message}</TplAlert> : null}
          </>
        )}
      </Body>
    </Card>
  );
}

// ── 2. SMS ──────────────────────────────────────────────────────────────────
export function SmsCard({ admin, settings, twilio, line, templates }: { admin: boolean; settings: AiRepSettings; twilio?: MessagingConnection; line?: ChannelLine; templates: WhatsAppTemplate[] }) {
  const saved = twilio && twilio.connected ? twilio : null;
  const [from, setFrom] = useState("");
  const [service, setService] = useState("");
  const [start, setStart] = useState(settings.messageStart);
  const [end, setEnd] = useState(settings.messageEnd);
  const [perLead, setPerLead] = useState(settings.maxMessagesPerLeadPerDay);
  const [perDay, setPerDay] = useState(settings.maxMessagesPerDay);
  const { toast } = useToast();
  useEffect(() => { setFrom(saved?.smsFrom ?? ""); setService(saved?.messagingServiceSid ?? ""); }, [saved?.smsFrom, saved?.messagingServiceSid]);
  // Each box follows only its own saved value, so saving one card never wipes what is typed, unsaved, in another.
  useEffect(() => setStart(settings.messageStart), [settings.messageStart]);
  useEffect(() => setEnd(settings.messageEnd), [settings.messageEnd]);
  useEffect(() => setPerLead(settings.maxMessagesPerLeadPerDay), [settings.maxMessagesPerLeadPerDay]);
  useEffect(() => setPerDay(settings.maxMessagesPerDay), [settings.maxMessagesPerDay]);
  const saveSender = useAiRepAction(
    () => aiRepApi.saveMessagingConnection({ accountSid: saved?.accountSid ?? null, smsFrom: from.trim() || null, whatsappFrom: saved?.whatsappFrom ?? null, messagingServiceSid: service.trim() || null }),
    "SMS sender saved",
  );
  const patch = useAiRepAction((p: Partial<AiRepSettings>) => aiRepApi.updateSettings(p), "SMS settings saved");
  const fromOk = !from.trim() || E164(from);
  const serviceOk = !service.trim() || /^MG[0-9a-fA-F]{32}$/.test(service.trim());
  const hoursOk = Boolean(start) && Boolean(end) && start < end;
  const capsOk = Number.isInteger(perLead) && perLead >= 1 && perLead <= 10 && Number.isInteger(perDay) && perDay >= 1 && perDay <= 5000;
  const senderSet = Boolean(saved && (saved.smsFrom || saved.messagingServiceSid));
  const clearing = senderSet && !from.trim() && !service.trim();
  const senderChanged = (from.trim() || null) !== (saved?.smsFrom ?? null) || (service.trim() || null) !== (saved?.messagingServiceSid ?? null);
  const saveSenderIt = async () => {
    if (clearing && !(await confirmDialog("Clear the SMS sender? SMS is switched off until you save a number again.", { title: "Clear the SMS sender", confirmLabel: "Clear it", destructive: true }))) return;
    saveSender.mutate(undefined);
  };
  const flip = async (key: "smsEnabled" | "smsIndiaDltConfirmed", on: boolean) => {
    if (key === "smsIndiaDltConfirmed" && on && !(await confirmDialog("Confirm your SMS sender is registered for India (DLT). Without it carriers block the messages.", { title: "India SMS registration", confirmLabel: "Yes, it is registered" }))) return;
    patch.mutate({ [key]: on });
  };
  return (
    <Card d={160}>
      <Head title="2. SMS" sub="Text messages from your own number" line={line} />
      <Body admin={admin}>
        {!saved ? <TplAlert tone="accent">Connect your Twilio account in step 1 first.</TplAlert> : null}
        <div className="ai-rep-grid">
          <Field label="SMS number" hint={fromOk ? "With country code, for example +14165550123" : "Write it like +14165550123"}>
            <input value={from} onChange={(e) => setFrom(e.target.value)} placeholder="+1…" autoComplete="off" disabled={!admin || !saved} aria-invalid={!fromOk} />
          </Field>
          <Field label="or Messaging Service SID" hint={serviceOk ? "Optional, starts with MG" : "Starts with MG and has 34 characters"}>
            <input value={service} onChange={(e) => setService(e.target.value)} placeholder="MG…" autoComplete="off" disabled={!admin || !saved} aria-invalid={!serviceOk} />
          </Field>
        </div>
        <div className="ai-rep-plan-actions">
          <button type="button" className="btn accent sm" disabled={!admin || !saved || !fromOk || !serviceOk || !senderChanged || saveSender.isPending} onClick={() => void saveSenderIt()}>{saveSender.isPending ? "Saving…" : "Save SMS sender"}</button>
        </div>
        <div className="ai-rep-switch">
          <div><strong>Send SMS</strong><small>{settings.smsEnabled ? "On." : senderSet ? "Off. No SMS is sent." : "Needs a saved SMS number or service first."}</small></div>
          <Toggle on={settings.smsEnabled} onChange={(on: boolean) => void flip("smsEnabled", on)} disabled={!admin || patch.isPending || (!settings.smsEnabled && !senderSet)} label="Send SMS" />
        </div>
        <div className="ai-rep-switch">
          <div><strong>SMS to India is registered (DLT)</strong><small>{settings.smsIndiaDltConfirmed ? "Yes. SMS to +91 numbers may be sent." : "No. SMS to +91 numbers is never sent."}</small></div>
          <Toggle on={settings.smsIndiaDltConfirmed} onChange={(on: boolean) => void flip("smsIndiaDltConfirmed", on)} disabled={!admin || patch.isPending} label="SMS to India is registered" />
        </div>
        <div className="ai-rep-grid">
          <Field label="Messaging starts"><input type="time" value={start} onChange={(e) => setStart(e.target.value)} disabled={!admin} aria-invalid={!hoursOk} /></Field>
          <Field label="Messaging ends" hint={hoursOk ? "Lead's local time" : "Must be later than the start"}><input type="time" value={end} onChange={(e) => setEnd(e.target.value)} disabled={!admin} aria-invalid={!hoursOk} /></Field>
        </div>
        <div className="ai-rep-grid">
          <Field label="Most per lead per day" hint={capsOk ? "1 to 10" : "Whole numbers: 1 to 10 per lead, 1 to 5000 a day"}><input type="number" min={1} max={10} value={numText(perLead)} onChange={(e) => setPerLead(numValue(e.target.value))} disabled={!admin} /></Field>
          <Field label="Most per day, all leads" hint="1 to 5000"><input type="number" min={1} max={5000} value={numText(perDay)} onChange={(e) => setPerDay(numValue(e.target.value))} disabled={!admin} /></Field>
        </div>
        <div className="ai-rep-plan-actions">
          <button type="button" className="btn accent sm" disabled={!admin || !hoursOk || !capsOk || patch.isPending} onClick={() => patch.mutate({ messageStart: start, messageEnd: end, maxMessagesPerLeadPerDay: perLead, maxMessagesPerDay: perDay })}>{patch.isPending ? "Saving…" : "Save hours and limits"}</button>
        </div>
        {admin && senderSet ? <TestSend templates={templates} toast={toast} only="SMS" /> : null}
      </Body>
    </Card>
  );
}

// ── 3. WhatsApp ─────────────────────────────────────────────────────────────
export function WhatsAppCard({ admin, settings, twilio, meta, templates, line }: {
  admin: boolean; settings: AiRepSettings; twilio?: MessagingConnection;
  meta: { data?: MetaStatus; isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown };
  templates: { data?: { items: WhatsAppTemplate[] }; isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown };
  line?: ChannelLine;
}) {
  const { toast } = useToast();
  const provider = meta.data?.provider ?? "TWILIO";
  // What the owner has picked on this page. The server only switches to Meta once Meta is saved and verified, so the
  // Meta form must be reachable before that: it shows for the picked option, and the switch follows a good Save or Test.
  const [choice, setChoice] = useState<"TWILIO" | "META">(provider);
  useEffect(() => setChoice(provider), [provider]);
  const m = meta.data && meta.data.configured ? meta.data : null;
  const t = twilio && twilio.connected ? twilio : null;
  const [waba, setWaba] = useState("");
  const [phoneId, setPhoneId] = useState("");
  const [token, setToken] = useState("");
  const [secret, setSecret] = useState("");
  const [waFrom, setWaFrom] = useState("");
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);
  useEffect(() => { if (m) { setWaba(m.wabaId); setPhoneId(m.phoneNumberId); } }, [m?.wabaId, m?.phoneNumberId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setWaFrom(t?.whatsappFrom ?? ""); }, [t?.whatsappFrom]);

  const setProvider = useAiRepAction((p: "TWILIO" | "META") => aiRepApi.setWhatsAppProvider(p), "WhatsApp provider changed");
  const switchTo = async (p: "TWILIO" | "META"): Promise<boolean> => {
    if (settings.whatsappEnabled && !(await confirmDialog("Changing the provider switches WhatsApp off until you turn it on again.", { title: "Change WhatsApp provider", confirmLabel: "Change provider" }))) return false;
    setProvider.mutate(p);
    return true;
  };
  const chooseProvider = async (p: "TWILIO" | "META") => {
    if (!admin || p === choice) return;
    setChoice(p);
    // Meta can be switched to only when it is saved and verified; until then the form is shown and the switch waits for it.
    if (p === "META" && m?.status !== "CONNECTED") return;
    if (p !== provider && !(await switchTo(p))) setChoice(provider);
  };
  const saveMeta = useAiRepAction(() => aiRepApi.saveMeta({ wabaId: waba.trim(), phoneNumberId: phoneId.trim(), ...(token.trim() ? { accessToken: token.trim() } : {}), ...(secret.trim() ? { appSecret: secret.trim() } : {}) }), "Meta details saved");
  const rotate = useAiRepAction(() => aiRepApi.rotateMetaVerifyToken(), "New verify token created");
  const rotateToken = async () => {
    if (await confirmDialog("Create a new verify token? The old one stops working, so paste the new token into Meta's Verify token box before Meta checks the webhook again.", { title: "New verify token", confirmLabel: "Create new token" })) rotate.mutate(undefined);
  };
  const [metaSaves, setMetaSaves] = useState(0);
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const [offNote, setOffNote] = useState(false);
  const sync = useAiRepAction(() => aiRepApi.syncMetaTemplates(), "Templates synced");
  const runSync = () => sync.mutate(undefined, { onSuccess: (r) => {
    const x = r as { total: number; approved: number; created: number; removed: number };
    setSyncNote(`Meta lists ${x.total} template${x.total === 1 ? "" : "s"}, ${x.approved} approved and usable.${x.created ? ` ${x.created} new.` : ""}${x.removed ? ` ${x.removed} no longer listed.` : ""}`);
  } });
  const saveTwilioWa = useAiRepAction(() => aiRepApi.saveMessagingConnection({ accountSid: t?.accountSid ?? null, smsFrom: t?.smsFrom ?? null, whatsappFrom: waFrom.trim() || null, messagingServiceSid: t?.messagingServiceSid ?? null }), "WhatsApp sender saved");
  const patch = useAiRepAction((p: Partial<AiRepSettings>) => aiRepApi.updateSettings(p), "WhatsApp setting saved");
  const idsOk = /^\d{5,30}$/.test(waba.trim()) && /^\d{5,30}$/.test(phoneId.trim());
  const tokenNeeded = !m?.hasAccessToken && !token.trim();
  const secretNeeded = !m?.hasAppSecret && !secret.trim();
  const canSaveMeta = admin && idsOk && !tokenNeeded && !secretNeeded && !saveMeta.isPending;
  const waFromOk = !waFrom.trim() || E164(waFrom);
  const runTest = async () => {
    setTesting(true);
    try {
      const out = await aiRepApi.testMeta();
      setResult(out);
      void meta.refetch();
      if (out.ok && choice === "META" && provider !== "META") await switchTo("META");
    } catch (e) { setResult({ ok: false, message: errorText(e) }); } finally { setTesting(false); }
  };
  const removeMeta = async () => {
    if (await confirmDialog("Remove the Meta connection? WhatsApp through Meta stops until you connect again.", { title: "Remove Meta WhatsApp", confirmLabel: "Remove", destructive: true })) {
      try { await aiRepApi.removeMeta(); toast({ title: "Meta connection removed" }); void meta.refetch(); } catch (e) { toast({ title: "Could not remove it", description: errorText(e), variant: "destructive" }); }
    }
  };
  const ready = provider === "META" ? m?.status === "CONNECTED" : Boolean(t?.whatsappFrom);
  const items = (templates.data?.items ?? []).filter((x) => (x.provider ?? "TWILIO") === (choice === "META" ? "META" : "TWILIO"));
  const shadowed = shadowedTemplates(items);

  return (
    <Card d={200}>
      <Head title="3. WhatsApp" sub="Choose how your WhatsApp number is connected" line={line} />
      <Body admin={admin}>
        <FieldGroup label="WhatsApp provider" hint="Each business uses its own number. You can change this later.">
          <div className="ai-rep-plan-actions" role="radiogroup" aria-label="WhatsApp provider">
            {(["TWILIO", "META"] as const).map((p) => (
              <button key={p} type="button" role="radio" aria-checked={choice === p} className={`btn ${choice === p ? "accent" : "outline"} sm`} disabled={!admin || setProvider.isPending} onClick={() => void chooseProvider(p)}>
                {p === "TWILIO" ? "Twilio" : "Meta (WhatsApp Cloud API)"}
              </button>
            ))}
          </div>
        </FieldGroup>

        {meta.isLoading ? <TplLoading label="Loading WhatsApp…" /> : meta.isError ? <Retry error={meta.error} what="WhatsApp" onRetry={() => void meta.refetch()} /> : choice === "TWILIO" ? (
          <>
            {!t ? <TplAlert tone="accent">Connect your Twilio account in step 1 first.</TplAlert> : null}
            <Field label="WhatsApp number" hint={waFromOk ? "The WhatsApp sender approved on your Twilio account" : "Write it like +14165550123"}>
              <input value={waFrom} onChange={(e) => setWaFrom(e.target.value)} placeholder="+1…" autoComplete="off" disabled={!admin || !t} aria-invalid={!waFromOk} />
            </Field>
            <div className="ai-rep-plan-actions">
              <button type="button" className="btn accent sm" disabled={!admin || !t || !waFromOk || !waFrom.trim() || saveTwilioWa.isPending} onClick={() => saveTwilioWa.mutate(undefined)}>{saveTwilioWa.isPending ? "Saving…" : "Save WhatsApp number"}</button>
            </div>
            {t ? <Copy label="Incoming message address (webhook)" value={t.webhookUrls.inbound} hint="Enter this as the webhook for messages on your Twilio WhatsApp sender" /> : null}
          </>
        ) : (
          <>
            {provider !== "META" ? <TplAlert tone="accent">WhatsApp keeps using Twilio until Meta is saved and verified here. Then it switches to Meta.</TplAlert> : null}
            <ol className="ai-rep-steps">
              <li>In Meta Business settings, create a System User and generate a permanent access token with the whatsapp_business_management and whatsapp_business_messaging permissions.</li>
              <li>Copy your WhatsApp Business Account ID and the Phone number ID from WhatsApp Manager, and the App Secret from your Meta app (Settings, Basic).</li>
              <li>Paste them below and press Save, then Test connection.</li>
              <li>In your Meta app, open WhatsApp, Configuration. Paste the Callback URL and the Verify token shown below, then subscribe to the messages field.</li>
              <li>Press Sync templates. Only templates Meta has approved can be used.</li>
            </ol>
            <div className="ai-rep-grid">
              <Field label="WhatsApp Business Account ID" hint={waba && !/^\d{5,30}$/.test(waba.trim()) ? "Digits only" : undefined}><input value={waba} onChange={(e) => setWaba(e.target.value)} autoComplete="off" disabled={!admin} aria-invalid={Boolean(waba) && !/^\d{5,30}$/.test(waba.trim())} /></Field>
              <Field label="Phone number ID" hint={phoneId && !/^\d{5,30}$/.test(phoneId.trim()) ? "Digits only" : "One number belongs to one business"}><input value={phoneId} onChange={(e) => setPhoneId(e.target.value)} autoComplete="off" disabled={!admin} aria-invalid={Boolean(phoneId) && !/^\d{5,30}$/.test(phoneId.trim())} /></Field>
            </div>
            <div className="ai-rep-grid">
              <SecretField label="Access token" saved={Boolean(m?.hasAccessToken)} savedCount={metaSaves} value={token} onChange={setToken} disabled={!admin} hint={tokenNeeded ? "Needed" : undefined} />
              <SecretField label="App secret" saved={Boolean(m?.hasAppSecret)} savedCount={metaSaves} value={secret} onChange={setSecret} disabled={!admin} hint={secretNeeded ? "Needed to check that messages really come from Meta" : undefined} />
            </div>
            <div className="ai-rep-plan-actions">
              <button type="button" className="btn accent sm" disabled={!canSaveMeta} title={admin ? undefined : NOT_ADMIN} onClick={() => saveMeta.mutate(undefined, { onSuccess: (saved) => { setToken(""); setSecret(""); setResult(null); setMetaSaves((n) => n + 1); setOffNote((saved as { whatsappSwitchedOff?: boolean } | undefined)?.whatsappSwitchedOff === true); if (choice === "META" && provider !== "META" && (saved as { status?: string } | undefined)?.status === "CONNECTED") void switchTo("META"); } })}>{saveMeta.isPending ? "Checking with Meta…" : "Save"}</button>
              <button type="button" className="btn outline sm" disabled={!admin || !m || testing} onClick={() => void runTest()}>{testing ? "Testing…" : "Test connection"}</button>
              {m ? <button type="button" className="btn ghost sm" disabled={!admin} onClick={() => void removeMeta()}>Remove</button> : null}
            </div>
            {m?.status === "CONNECTED" ? <TplAlert tone="green">Connected{m.displayNumber ? ` as ${m.displayNumber}` : ""}.</TplAlert> : null}
            {m?.lastError ? <TplAlert tone="amber">{m.lastError}</TplAlert> : null}
            {result ? <TplAlert tone={result.ok ? "green" : "red"}>{result.message}</TplAlert> : null}
            {meta.data ? <Copy label="Callback URL" value={meta.data.webhookUrl} hint="The same address for every business. Your Verify token and App secret tell us which business a message is for." /> : null}
            {m ? (
              <Field label="Verify token" hint="Paste this in Meta's Verify token box">
                <div className="ai-rep-plan-actions">
                  <code style={CODE_WRAP}>{m.verifyToken}</code>
                  <button type="button" className="btn outline sm" aria-label="Copy Verify token" onClick={() => void navigator.clipboard?.writeText(m.verifyToken).then(() => toast({ title: "Copied" }), () => toast({ title: "Could not copy", variant: "destructive" }))}>Copy</button>
                  <button type="button" className="btn ghost sm" disabled={!admin || rotate.isPending} onClick={() => void rotateToken()}>New token</button>
                </div>
              </Field>
            ) : null}
          </>
        )}

        <FieldGroup label="Message templates" hint={choice === "META" ? "WhatsApp only lets a business start a chat with a template Meta approved." : "Add Twilio templates on the WhatsApp page (Content SID)."}>
          {choice === "META" ? (
            <div className="ai-rep-plan-actions">
              <button type="button" className="btn outline sm" disabled={!admin || !m || m.status !== "CONNECTED" || sync.isPending} onClick={runSync}>{sync.isPending ? "Syncing…" : "Sync templates"}</button>
            </div>
          ) : null}
          {offNote ? <TplAlert tone="amber">The phone number id changed, so WhatsApp was switched off. Test the connection, then switch WhatsApp on again.</TplAlert> : null}
          {syncNote ? <TplAlert tone="green">{syncNote}</TplAlert> : null}
          {shadowed.size > 0 ? <TplAlert tone="amber">Two templates are on for the same purpose and language. The newest is used first; the one marked "Not used" is never picked. Switch it off to tidy up.</TplAlert> : null}
          {templates.isLoading ? <TplLoading label="Loading templates…" /> : templates.isError ? <Retry error={templates.error} what="templates" onRetry={() => void templates.refetch()} /> : items.length === 0 ? (
            <p className="lp-muted">{choice === "META" ? "No templates yet. Connect, then press Sync templates." : "No templates yet. Without one, the plan sends SMS instead of WhatsApp."}</p>
          ) : (
            <ul className="wtp-list">
              {items.map((x) => (
                <li key={x.id} className="wtp-item">
                  <div><strong>{x.name}</strong><small>{purposeText(x)} · {x.language}</small></div>
                  <Chip tone={isUnapprovedMeta(x) || shadowed.has(x.id) ? "amber" : x.active ? "green" : "muted"}>{isUnapprovedMeta(x) ? (x.providerStatus ?? "").toLowerCase() : shadowed.has(x.id) ? "Not used" : x.active ? "In use" : "Off"}</Chip>
                  {x.provider === "META" ? <TemplateUse template={x} all={items} disabled={!admin} /> : null}
                </li>
              ))}
            </ul>
          )}
        </FieldGroup>

        <div className="ai-rep-switch">
          <div><strong>Send WhatsApp</strong><small>{settings.whatsappEnabled ? "On. Approved templates start a chat; free text only answers within 24 hours." : ready ? "Off. No WhatsApp message is sent." : "Needs a working connection first."}</small></div>
          <Toggle on={settings.whatsappEnabled} onChange={(on: boolean) => patch.mutate({ whatsappEnabled: on })} disabled={!admin || patch.isPending || (!settings.whatsappEnabled && !ready)} label="Send WhatsApp" />
        </div>
        {admin && ready ? <TestSend templates={items} toast={toast} only="WHATSAPP" /> : null}
      </Body>
    </Card>
  );
}

// ── 4. AI calling ───────────────────────────────────────────────────────────
export function CallingCard({ admin, query, twilio, line }: { admin: boolean; query: { data?: CallingStatus; isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown }; twilio?: MessagingConnection; line?: ChannelLine }) {
  const st = query.data;
  const { toast } = useToast();
  const [sid, setSid] = useState("");
  const [token, setToken] = useState("");
  const [num, setNum] = useState("");
  const [useSms, setUseSms] = useState(false);
  const [mine, setMine] = useState("");
  const [greeting, setGreeting] = useState("");
  const turnOn = useAiRepAction(() => aiRepApi.turnOnCalling(greeting.trim() ? { greetingName: greeting.trim() } : {}), "AI calling turned on");
  const reconnect = useAiRepAction(() => aiRepApi.reconnectCalling(), "AI calling reconnected");
  const off = useAiRepAction(() => aiRepApi.turnOffCalling(), "AI calling turned off");
  const connect = useAiRepAction(() => aiRepApi.connectCallNumber(useSms ? { phoneNumber: num.trim(), useSmsAccount: true } : { accountSid: sid.trim(), authToken: token.trim(), phoneNumber: num.trim() }), "Number connected");
  const [notice, setNotice] = useState<{ tone: "green" | "amber"; text: string } | null>(null);
  const disconnect = useAiRepAction(() => aiRepApi.disconnectCallNumber(), "Number disconnected");
  const runDisconnect = () => disconnect.mutate(undefined, { onSuccess: (r) => {
    const out = r as { webhooksRestored?: boolean } | undefined;
    setNotice(out?.webhooksRestored === false
      ? { tone: "amber", text: "The number was disconnected, but its webhooks could not be put back on your Twilio number. Open the Twilio console, Phone Numbers, open the number and set its voice and messaging webhooks to what you used before, or the number may keep sending calls to the old address." }
      : { tone: "green", text: "The number was disconnected and its Twilio settings were put back." });
  } });
  const testCall = useAiRepAction(() => aiRepApi.testCall(mine.trim()), "Test call requested");
  const runTestCall = () => testCall.mutate(undefined, { onSuccess: (r) => {
    const out = r as { placed?: boolean; message?: string } | undefined;
    setNotice(out?.placed === false
      ? { tone: "amber", text: out.message || "The platform did not confirm that a call was started. Check the readiness list and try again." }
      : { tone: "green", text: "The test call is on its way. Answer your phone." });
  }, onError: () => toast({ title: "Test call failed", variant: "destructive" }) });
  const voice = useAiRepAction((v: CallVoice) => aiRepApi.setCallVoice(v), "Voice changed");
  const hasSms = Boolean(st?.smsTwilioAccount) || Boolean(twilio && twilio.connected && twilio.hasAuthToken);
  const numOk = E164(num);
  const credsOk = useSms ? hasSms : SID_OK(sid) && token.trim().length >= 16;
  const r = st?.readiness;
  const turnOff = async () => {
    if (await confirmDialog("Turn off AI calling? The AI stops calling leads and your number is disconnected from the calling service.", { title: "Turn off AI calling", confirmLabel: "Turn off", destructive: true })) off.mutate(undefined);
  };
  const reconnectIt = async () => {
    if (await confirmDialog("Reconnect creates new keys for the calling service. Do this only if calling stopped working.", { title: "Reconnect AI calling", confirmLabel: "Reconnect" })) reconnect.mutate(undefined);
  };
  const dropNumber = async () => {
    if (await confirmDialog("Disconnect your number from AI calling? Calls stop until you connect a number again.", { title: "Disconnect number", confirmLabel: "Disconnect", destructive: true })) runDisconnect();
  };
  return (
    <Card d={240}>
      <Head title="4. AI calling" sub="The AI phones leads from your own Twilio number" line={line} />
      <Body admin={admin}>
        {query.isLoading ? <TplLoading label="Loading AI calling…" /> : query.isError ? <Retry error={query.error} what="AI calling" onRetry={() => void query.refetch()} /> : !st?.available ? (
          <TplAlert tone="accent">{st?.notAvailableMessage || "AI calling is not available on this server yet."}</TplAlert>
        ) : (
          <>
            {!st.connected ? (
              <>
                <p className="lp-muted">One click sets up the calling service for your business. Then you connect your own Twilio number.</p>
                <Field label="Name the AI says when it greets (optional)" hint="Defaults to your company name"><input value={greeting} onChange={(e) => setGreeting(e.target.value)} maxLength={80} disabled={!admin} /></Field>
                <div className="ai-rep-plan-actions">
                  <button type="button" className="btn accent sm" disabled={!admin || turnOn.isPending} title={admin ? undefined : NOT_ADMIN} onClick={() => turnOn.mutate(undefined)}>{turnOn.isPending ? "Turning on…" : "Turn on AI calling"}</button>
                </div>
              </>
            ) : (
              <>
                {notice ? <TplAlert tone={notice.tone}>{notice.text}</TplAlert> : null}
                {st.pause?.paused ? <TplAlert tone="amber">{pauseSentence(st.pause.kind)}{st.pause.since ? ` (since ${new Date(st.pause.since).toLocaleDateString()})` : ""}</TplAlert> : null}
                {!r && !st.readinessError ? <TplAlert tone="amber" action={<button type="button" className="btn soft sm" disabled={!admin || reconnect.isPending} onClick={() => void reconnectIt()}>Reconnect</button>}>Calling is not set up on the platform. Press Reconnect to set it up again.</TplAlert> : null}
                <div className="ai-rep-conn-status"><strong>Readiness</strong><Chip tone={r?.canPlaceCalls ? "green" : "amber"}>{r ? (r.canPlaceCalls ? "Ready to call" : "Not ready") : "Needs attention"}</Chip></div>
                {st.readinessError ? <TplAlert tone="amber" action={<button type="button" className="btn soft sm" onClick={() => void query.refetch()}>Check again</button>}>{st.readinessError}</TplAlert> : null}
                {r ? (
                  <ul className="wtp-list">
                    <li className="wtp-item"><div><strong>Calling number</strong><small>{r.outboundNumber ?? "Not connected yet"}</small></div></li>
                    {r.plan ? <li className="wtp-item"><div><strong>Plan</strong><small>{r.plan}{r.trialEndsAt ? ` · trial ends ${new Date(r.trialEndsAt).toLocaleDateString()}` : ""}</small></div></li> : null}
                    {r.problems.map((p, i) => <li key={i} className="wtp-item"><div><strong>To fix</strong><small>{p}</small></div></li>)}
                  </ul>
                ) : null}

                <FieldGroup label="Connect your Twilio number" hint="The Auth Token is passed to the calling service and is not stored here.">
                  {hasSms ? (
                    <label className="ai-rep-switch"><span>Use the Twilio account already connected for SMS{st.smsTwilioAccount ? ` (${st.smsTwilioAccount.accountSid})` : ""}</span><Toggle on={useSms} onChange={(on: boolean) => setUseSms(on)} disabled={!admin} label="Use the SMS Twilio account" /></label>
                  ) : null}
                  {!useSms ? (
                    <div className="ai-rep-grid">
                      <Field label="Account SID" hint={sid && !SID_OK(sid) ? "Starts with AC and has 34 characters" : undefined}><input value={sid} onChange={(e) => setSid(e.target.value)} placeholder="AC…" autoComplete="off" disabled={!admin} aria-invalid={Boolean(sid) && !SID_OK(sid)} /></Field>
                      <Field label="Auth token"><input type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="new-password" disabled={!admin} /></Field>
                    </div>
                  ) : null}
                  <Field label="Twilio phone number" hint={num && !numOk ? "Write it like +14165550123" : "The number the AI calls from"}><input value={num} onChange={(e) => setNum(e.target.value)} placeholder="+1…" autoComplete="off" disabled={!admin} aria-invalid={Boolean(num) && !numOk} /></Field>
                  <div className="ai-rep-plan-actions">
                    <button type="button" className="btn accent sm" disabled={!admin || !numOk || !credsOk || connect.isPending} onClick={() => connect.mutate(undefined, { onSuccess: (res) => {
                      setToken(""); setSid("");
                      const out = res as { previousCleanup?: string | null; previousNumber?: string | null } | undefined;
                      setNotice(out?.previousCleanup === "failed"
                        ? { tone: "amber", text: `The new number is connected, but the previous number${out.previousNumber ? ` ${out.previousNumber}` : ""} could not be put back: its webhooks may still point at the old address. Open the Twilio console, Phone Numbers, open that number and set its voice and messaging webhooks to what you used before.` }
                        : null);
                    } })}>{connect.isPending ? "Connecting…" : "Connect number"}</button>
                    {r?.hasOutboundNumber ? <button type="button" className="btn ghost sm" disabled={!admin || disconnect.isPending} onClick={() => void dropNumber()}>Disconnect number</button> : null}
                  </div>
                </FieldGroup>

                {r?.callVoice ? (
                  <FieldGroup label="AI voice" hint="Used from the next call. Make a test call below to hear it.">
                    <div className="ai-rep-plan-actions" role="radiogroup" aria-label="AI voice">
                      {([["cedar", "Male"], ["marin", "Female"]] as const).map(([v, label]) => {
                        const chosen = (voice.isPending ? voice.variables : r.callVoice) === v;
                        return (
                          <button key={v} type="button" role="radio" aria-checked={chosen} className={`btn ${chosen ? "accent" : "outline"} sm`} disabled={!admin || voice.isPending} title={admin ? undefined : NOT_ADMIN} onClick={() => { if (!chosen) voice.mutate(v); }}>{label}</button>
                        );
                      })}
                    </div>
                  </FieldGroup>
                ) : null}

                <FieldGroup label="Test call to my phone" hint="The AI calls the number you type. At most 5 test calls an hour.">
                  <div className="ai-rep-plan-actions">
                    <input aria-label="Your phone number" value={mine} onChange={(e) => setMine(e.target.value)} placeholder="+1…" autoComplete="off" disabled={!admin} aria-invalid={Boolean(mine) && !E164(mine)} />
                    <button type="button" className="btn outline sm" disabled={!admin || !E164(mine) || !r?.canPlaceCalls || testCall.isPending} onClick={runTestCall}>{testCall.isPending ? "Calling…" : "Test call to my phone"}</button>
                  </div>
                </FieldGroup>

                <div className="ai-rep-plan-actions">
                  <button type="button" className="btn outline sm" disabled={!admin || reconnect.isPending} onClick={() => void reconnectIt()}>Reconnect</button>
                  <button type="button" className="btn ghost sm" disabled={!admin || off.isPending} onClick={() => void turnOff()}>Turn off AI calling</button>
                </div>
              </>
            )}
          </>
        )}
      </Body>
    </Card>
  );
}

// ── 5. Automation ───────────────────────────────────────────────────────────
export function AutomationCard({ admin, settings, line }: { admin: boolean; settings: AiRepSettings; line?: ChannelLine }) {
  const [perCalls, setPerCalls] = useState(settings.maxCallsPerDay);
  const [perMsgs, setPerMsgs] = useState(settings.maxMessagesPerDay);
  const [perEmails, setPerEmails] = useState(settings.maxPerTenantPerDay);
  useEffect(() => { setPerCalls(settings.maxCallsPerDay); setPerMsgs(settings.maxMessagesPerDay); setPerEmails(settings.maxPerTenantPerDay); }, [settings.maxCallsPerDay, settings.maxMessagesPerDay, settings.maxPerTenantPerDay]);
  const save = useAiRepAction((p: Partial<AiRepSettings>) => aiRepApi.updateSettings(p), "Automation settings saved");
  const okNum = (n: number, max: number) => Number.isInteger(n) && n >= 1 && n <= max;
  const limitsOk = okNum(perCalls, 1000) && okNum(perMsgs, 5000) && okNum(perEmails, 5000);
  const chan = (on: boolean, label: string, key: keyof AiRepSettings, hint: string) => (
    <div className="ai-rep-switch">
      <div><strong>{label}</strong><small>{on ? "Allowed." : hint}</small></div>
      <Toggle on={on} onChange={(v: boolean) => save.mutate({ [key]: v } as Partial<AiRepSettings>)} disabled={!admin || save.isPending} label={label} />
    </div>
  );
  return (
    <Card d={280}>
      <Head title="5. Automation" sub="What the AI may do on its own" line={line} />
      <Body admin={admin}>
        <div className="ai-rep-switch">
          <div><strong>AI Sales Rep</strong><small>{settings.enabled ? "On. It follows up on leads you assign." : "Off. Nothing is sent or called."}</small></div>
          <Toggle on={settings.enabled} onChange={(v: boolean) => save.mutate({ enabled: v })} disabled={!admin || save.isPending} label="AI Sales Rep main switch" />
        </div>
        {chan(settings.smsEnabled, "Allow SMS", "smsEnabled", "Off. Needs the SMS card above to be ready.")}
        {chan(settings.whatsappEnabled, "Allow WhatsApp", "whatsappEnabled", "Off. Needs the WhatsApp card above to be ready.")}
        {chan(settings.callsEnabled, "Allow phone calls", "callsEnabled", "Off. Needs the AI calling card above to be ready.")}
        {chan(settings.autoAssignNewLeads, "Assign new leads automatically", "autoAssignNewLeads", "Off. You choose which leads the AI works on.")}
        <div className="ai-rep-grid">
          <Field label="Emails per day"><input type="number" min={1} max={5000} value={numText(perEmails)} onChange={(e) => setPerEmails(numValue(e.target.value))} disabled={!admin} /></Field>
          <Field label="Messages per day" hint="SMS and WhatsApp together"><input type="number" min={1} max={5000} value={numText(perMsgs)} onChange={(e) => setPerMsgs(numValue(e.target.value))} disabled={!admin} /></Field>
          <Field label="Calls per day" hint={limitsOk ? undefined : "Whole numbers, at least 1"}><input type="number" min={1} max={1000} value={numText(perCalls)} onChange={(e) => setPerCalls(numValue(e.target.value))} disabled={!admin} aria-invalid={!limitsOk} /></Field>
        </div>
        <div className="ai-rep-plan-actions">
          <button type="button" className="btn accent sm" disabled={!admin || !limitsOk || save.isPending} onClick={() => save.mutate({ maxPerTenantPerDay: perEmails, maxMessagesPerDay: perMsgs, maxCallsPerDay: perCalls })}>{save.isPending ? "Saving…" : "Save daily limits"}</button>
        </div>
        <p className="lp-muted">Plan steps, quiet hours and the email rules are on the AI Sales Rep page.</p>
      </Body>
    </Card>
  );
}


