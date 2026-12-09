import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardHead, Chip, Field, Select, Toggle } from "@/components/planora/tpl/ui";
import { TplAlert, TplLoading } from "@/pages/workspace-tpl/parts";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/use-toast";
import { aiRepApi } from "../services/ai-rep-service";
import { errorText, PURPOSE_LABELS } from "../ai-rep-format";
import type { AiRepSettings, AiRepTemplatePurpose, MessagingChannel, WhatsAppTemplate } from "../types";
import { aiRepKeys, useAiRepAction } from "./useAiRep";
import { FieldGroup } from "./FieldGroup";
import { TemplateUse } from "./TemplateUse";
import { purposeText } from "./template-purpose";

const VARIABLES = [
  { value: "LEAD_FIRST_NAME", label: "The lead's first name" },
  { value: "REP_NAME", label: "The owner's first name" },
  { value: "BUSINESS_NAME", label: "The business name" },
  { value: "PRODUCT", label: "The product" },
];
const PURPOSES = (Object.keys(PURPOSE_LABELS) as AiRepTemplatePurpose[]).map((value) => ({ value, label: PURPOSE_LABELS[value] }));
const SID = /^HX[0-9a-fA-F]{32}$/;
const placeholders = (text: string) => Math.max(0, ...[...text.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1])));
const whenText = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");

function pick(s: AiRepSettings) {
  return {
    smsEnabled: s.smsEnabled,
    whatsappEnabled: s.whatsappEnabled,
    smsIndiaDltConfirmed: s.smsIndiaDltConfirmed,
    requireMessagingConsent: s.requireMessagingConsent,
    messageStart: s.messageStart,
    messageEnd: s.messageEnd,
    maxMessagesPerLeadPerDay: s.maxMessagesPerLeadPerDay,
    maxMessagesPerDay: s.maxMessagesPerDay,
  };
}

/** "WhatsApp and SMS" section of the Settings tab: account, on/off, consent rule, hours, limits, templates, test. */
export function MessagingSettings({ settings, readOnly }: { settings: AiRepSettings; readOnly: boolean }) {
  const { toast } = useToast();
  const connection = useQuery({ queryKey: [...aiRepKeys.all, "messaging-connection"], queryFn: () => aiRepApi.messagingConnection(), retry: false, enabled: !readOnly });
  const templates = useQuery({ queryKey: [...aiRepKeys.all, "templates"], queryFn: () => aiRepApi.templates(), retry: false, enabled: !readOnly });
  const saved = connection.data && connection.data.connected ? connection.data : null;

  // Account form: a saved token is never shown back.
  const [sid, setSid] = useState("");
  const [token, setToken] = useState("");
  const [smsFrom, setSmsFrom] = useState("");
  const [waFrom, setWaFrom] = useState("");
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);
  useEffect(() => {
    if (saved) {
      setSid(saved.accountSid ?? "");
      setSmsFrom(saved.smsFrom ?? "");
      setWaFrom(saved.whatsappFrom ?? "");
    }
  }, [saved?.accountSid, saved?.smsFrom, saved?.whatsappFrom]); // eslint-disable-line react-hooks/exhaustive-deps
  const saveConnection = useAiRepAction(
    () => aiRepApi.saveMessagingConnection({ accountSid: sid.trim() || null, ...(token.trim() ? { authToken: token.trim() } : {}), smsFrom: smsFrom.trim() || null, whatsappFrom: waFrom.trim() || null }),
    "Account saved",
  );
  const removeConnection = useAiRepAction(() => aiRepApi.removeMessagingConnection(), "Account removed");
  const credsNeeded = Boolean(sid.trim()) && !token.trim() && !saved?.hasAuthToken;
  const numbersOk = [smsFrom, waFrom].every((n) => !n.trim() || /^\+\d{7,15}$/.test(n.trim().replace(/[\s()-]/g, "")));
  const canSaveAccount = !saveConnection.isPending && numbersOk && !credsNeeded && (Boolean(smsFrom.trim()) || Boolean(waFrom.trim()) || Boolean(saved?.messagingServiceSid));

  // Settings draft: reset only when the saved values change, never because a switch moved.
  const [draft, setDraft] = useState(() => pick(settings));
  const savedKey = JSON.stringify({ ...pick(settings), smsEnabled: false, whatsappEnabled: false, smsIndiaDltConfirmed: false, requireMessagingConsent: false });
  useEffect(() => { setDraft((d) => ({ ...pick(settings), smsEnabled: d.smsEnabled, whatsappEnabled: d.whatsappEnabled, smsIndiaDltConfirmed: d.smsIndiaDltConfirmed, requireMessagingConsent: d.requireMessagingConsent })); }, [savedKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [switches, setSwitches] = useState({ smsEnabled: settings.smsEnabled, whatsappEnabled: settings.whatsappEnabled, smsIndiaDltConfirmed: settings.smsIndiaDltConfirmed, requireMessagingConsent: settings.requireMessagingConsent });
  useEffect(() => { setSwitches({ smsEnabled: settings.smsEnabled, whatsappEnabled: settings.whatsappEnabled, smsIndiaDltConfirmed: settings.smsIndiaDltConfirmed, requireMessagingConsent: settings.requireMessagingConsent }); }, [settings.smsEnabled, settings.whatsappEnabled, settings.smsIndiaDltConfirmed, settings.requireMessagingConsent]);
  const save = useAiRepAction((patch: Partial<AiRepSettings>) => aiRepApi.updateSettings(patch), "Messaging settings saved");

  const flip = (key: keyof typeof switches, on: boolean) => {
    if (readOnly) return;
    setSwitches((s) => ({ ...s, [key]: on }));
    save.mutate({ [key]: on } as Partial<AiRepSettings>, { onError: () => setSwitches((s) => ({ ...s, [key]: settings[key] })) });
  };
  const flipConsentRule = async (on: boolean) => {
    if (!on && !(await confirmDialog("Turn off the consent rule? The AI will then message leads who have no recorded consent, and you accept responsibility for that.", { title: "Message leads without recorded consent", confirmLabel: "Turn off the rule", destructive: true }))) return;
    flip("requireMessagingConsent", on);
  };

  const timesSet = Boolean(draft.messageStart) && Boolean(draft.messageEnd);
  const hoursOk = timesSet && draft.messageStart < draft.messageEnd;
  const leadCapOk = Number.isInteger(draft.maxMessagesPerLeadPerDay) && draft.maxMessagesPerLeadPerDay >= 1 && draft.maxMessagesPerLeadPerDay <= 10;
  const dayCapOk = Number.isInteger(draft.maxMessagesPerDay) && draft.maxMessagesPerDay >= 1 && draft.maxMessagesPerDay <= 5000;
  const canSave = !readOnly && hoursOk && leadCapOk && dayCapOk && !save.isPending;
  const onSave = () => canSave && save.mutate({ messageStart: draft.messageStart, messageEnd: draft.messageEnd, maxMessagesPerLeadPerDay: draft.maxMessagesPerLeadPerDay, maxMessagesPerDay: draft.maxMessagesPerDay });

  const runTest = async () => {
    setTesting(true);
    try {
      setTestResult(await aiRepApi.testMessagingConnection());
      void connection.refetch();
    } catch (error) {
      setTestResult({ ok: false, message: errorText(error) });
    } finally {
      setTesting(false);
    }
  };
  const removeIt = async () => {
    if (await confirmDialog("Remove the messaging account? WhatsApp and SMS will be switched off. Emails and calls are not affected.", { title: "Remove the account", confirmLabel: "Remove", destructive: true })) removeConnection.mutate(undefined);
  };

  const smsReady = Boolean(saved && (saved.smsFrom || saved.messagingServiceSid));
  const waReady = Boolean(saved?.whatsappFrom);
  const anyOn = settings.smsEnabled || settings.whatsappEnabled;
  const pausedText = [saved?.sms.paused ? "SMS" : "", saved?.whatsapp.paused ? "WhatsApp" : ""].filter(Boolean).join(" and ");

  return (
    <Card d={420}>
      <CardHead title="WhatsApp and SMS" sub="The AI messages leads who agreed to be messaged, between emails and calls">
        <Chip tone={anyOn ? "green" : "muted"}>{anyOn ? "Messaging on" : "Messaging off"}</Chip>
      </CardHead>

      <div className="wtp-pad ai-rep-form">
        {!saved && !readOnly && !connection.isLoading ? <TplAlert tone="accent">Messaging is off. Connect your Twilio account below to turn it on. Emails and calls work without it.</TplAlert> : null}
        {pausedText ? <TplAlert tone="amber">{pausedText} paused: the account failed 3 times in a row. Other channels continue. The CRM checks every 15 minutes and starts again by itself when the account answers.</TplAlert> : null}

        {readOnly ? (
          <p className="lp-muted">Only an owner or admin can see or change the messaging account.</p>
        ) : connection.isLoading ? (
          <TplLoading label="Loading the account…" />
        ) : connection.isError ? (
          <TplAlert action={<button type="button" className="btn soft sm" onClick={() => void connection.refetch()}>Try again</button>}>Could not load the account. {errorText(connection.error)}</TplAlert>
        ) : (
          <div className="ai-rep-conn">
            <div className="ai-rep-conn-status">
              <strong>Messaging account</strong>
              <Chip tone={saved ? (pausedText ? "amber" : "green") : "muted"}>{saved ? (pausedText ? "Paused" : "Saved") : "Not connected"}</Chip>
              {saved?.lastOkAt ? <small>Last worked {whenText(saved.lastOkAt)}</small> : null}
            </div>
            {saved?.lastError ? <small role="status">Last problem: {saved.lastError}</small> : null}
            {saved?.usesServerAccount ? <small>No token saved here: this workspace uses the server's own account{saved.serverAccountAvailable ? "" : ", which is not set up"}.</small> : null}
            <div className="ai-rep-grid">
              <Field label="Account ID (Twilio)" hint="Starts with AC">
                <input value={sid} onChange={(e) => setSid(e.target.value)} placeholder="AC…" autoComplete="off" />
              </Field>
              <Field label="Auth token" hint={saved?.hasAuthToken ? "A token is saved. Type a new one only to replace it." : credsNeeded ? "Needed with the account ID" : "From your Twilio account"}>
                <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder={saved?.hasAuthToken ? "Saved" : ""} autoComplete="new-password" aria-invalid={credsNeeded} />
              </Field>
            </div>
            <div className="ai-rep-grid">
              <Field label="SMS number" hint={numbersOk ? "With country code, for example +14165550123" : "Write it like +14165550123"}>
                <input value={smsFrom} onChange={(e) => setSmsFrom(e.target.value)} placeholder="+1…" autoComplete="off" aria-invalid={!numbersOk} />
              </Field>
              <Field label="WhatsApp number" hint="The WhatsApp sender approved on your account">
                <input value={waFrom} onChange={(e) => setWaFrom(e.target.value)} placeholder="+1…" autoComplete="off" aria-invalid={!numbersOk} />
              </Field>
            </div>
            {connection.data ? (
              <>
                <Field label="Incoming message address" hint="Enter this as the webhook for messages on your Twilio sender">
                  <code>{connection.data.webhookUrls.inbound ?? "Not available: the server has no public address set"}</code>
                </Field>
                <Field label="Delivery status address" hint="Messages carry their own status address; use this as the sender's status callback too">
                  <code>{connection.data.webhookUrls.status ?? "Not available: the server has no public address set"}</code>
                </Field>
              </>
            ) : null}
            <div className="ai-rep-plan-actions">
              <button type="button" className="btn accent sm" disabled={!canSaveAccount} onClick={() => saveConnection.mutate(undefined, { onSuccess: () => { setToken(""); setTestResult(null); } })}>
                {saveConnection.isPending ? "Saving…" : "Save account"}
              </button>
              <button type="button" className="btn outline sm" disabled={!saved || testing} onClick={() => void runTest()}>{testing ? "Testing…" : "Test account"}</button>
              {saved ? <button type="button" className="btn ghost sm" disabled={removeConnection.isPending} onClick={() => void removeIt()}>Remove</button> : null}
            </div>
            {testResult ? <TplAlert tone={testResult.ok ? "green" : "red"}>{testResult.message}</TplAlert> : null}
          </div>
        )}

        <div className="ai-rep-switch">
          <div>
            <strong>Send SMS</strong>
            <small>{settings.smsEnabled ? "On." : !readOnly && !smsReady ? "Needs a saved account with an SMS number first." : "Off. No SMS is sent."}</small>
          </div>
          <Toggle on={switches.smsEnabled} onChange={(on: boolean) => flip("smsEnabled", on)} disabled={readOnly || save.isPending || (!switches.smsEnabled && !smsReady)} label="Send SMS" />
        </div>
        <div className="ai-rep-switch">
          <div>
            <strong>Send WhatsApp</strong>
            <small>{settings.whatsappEnabled ? "On. Approved templates start a chat; free text only answers a message within 24 hours." : !readOnly && !waReady ? "Needs a saved account with a WhatsApp number first." : "Off. No WhatsApp message is sent."}</small>
          </div>
          <Toggle on={switches.whatsappEnabled} onChange={(on: boolean) => flip("whatsappEnabled", on)} disabled={readOnly || save.isPending || (!switches.whatsappEnabled && !waReady)} label="Send WhatsApp" />
        </div>
        <div className="ai-rep-switch">
          <div>
            <strong>Only message leads who agreed</strong>
            <small>{switches.requireMessagingConsent ? "On. A lead is messaged on a channel only when consent for it is recorded on the lead." : "Off. Leads with no recorded consent are messaged too, and you accept responsibility for that."}</small>
          </div>
          <Toggle on={switches.requireMessagingConsent} onChange={(on: boolean) => void flipConsentRule(on)} disabled={readOnly || save.isPending} label="Only message leads who agreed" />
        </div>
        <div className="ai-rep-switch">
          <div>
            <strong>SMS to numbers in India is registered (DLT)</strong>
            <small>{switches.smsIndiaDltConfirmed ? "Yes. SMS to +91 numbers may be sent." : "No. SMS to +91 numbers is never sent. WhatsApp is not affected."}</small>
          </div>
          <Toggle on={switches.smsIndiaDltConfirmed} onChange={(on: boolean) => flip("smsIndiaDltConfirmed", on)} disabled={readOnly || save.isPending} label="SMS to India is registered" />
        </div>

        <fieldset className="ai-rep-form" disabled={readOnly}>
          <div className="ai-rep-grid">
            <Field label="Messaging starts" hint={draft.messageStart ? "Lead's local time" : "Enter a time"}>
              <input type="time" value={draft.messageStart} onChange={(e) => setDraft({ ...draft, messageStart: e.target.value })} aria-invalid={!draft.messageStart} />
            </Field>
            <Field label="Messaging ends" hint={!draft.messageEnd ? "Enter a time" : hoursOk ? "Replies are sent every day within these hours; planned steps only on the send days" : draft.messageStart ? "Must be later than the start" : "Enter the start time first"}>
              <input type="time" value={draft.messageEnd} onChange={(e) => setDraft({ ...draft, messageEnd: e.target.value })} aria-invalid={!draft.messageEnd || !hoursOk} />
            </Field>
          </div>
          <div className="ai-rep-grid">
            <Field label="Most planned messages per lead per day" hint={leadCapOk ? "1 to 10, SMS and WhatsApp together. Answers to the lead do not count." : "Enter a whole number from 1 to 10"}>
              <input type="number" min={1} max={10} value={draft.maxMessagesPerLeadPerDay} onChange={(e) => setDraft({ ...draft, maxMessagesPerLeadPerDay: Number(e.target.value) })} aria-invalid={!leadCapOk} />
            </Field>
            <Field label="Most messages per day, all leads" hint={dayCapOk ? "1 to 5000" : "Enter a whole number from 1 to 5000"}>
              <input type="number" min={1} max={5000} value={draft.maxMessagesPerDay} onChange={(e) => setDraft({ ...draft, maxMessagesPerDay: Number(e.target.value) })} aria-invalid={!dayCapOk} />
            </Field>
          </div>
        </fieldset>
        {!readOnly ? (
          <div className="wtp-row">
            <button type="button" className="btn accent" disabled={!canSave} onClick={onSave}>{save.isPending ? "Saving…" : "Save messaging settings"}</button>
          </div>
        ) : null}

        {!readOnly ? <TemplatesSection query={templates} onChanged={() => void templates.refetch()} /> : null}
        {!readOnly && saved ? <TestSend templates={templates.data?.items ?? []} toast={toast} /> : null}
      </div>
    </Card>
  );
}

function TemplatesSection({ query, onChanged }: { query: ReturnType<typeof useQuery<{ items: WhatsAppTemplate[] }>>; onChanged: () => void }) {
  const [adding, setAdding] = useState(false);
  const [purpose, setPurpose] = useState<AiRepTemplatePurpose>("INTRO");
  const [name, setName] = useState("");
  const [contentSid, setContentSid] = useState("");
  const [language, setLanguage] = useState("en");
  const [preview, setPreview] = useState("");
  const [variables, setVariables] = useState<string[]>([]);
  const reset = () => { setAdding(false); setName(""); setContentSid(""); setLanguage("en"); setPreview(""); setVariables([]); };

  const used = placeholders(preview);
  const sidOk = SID.test(contentSid.trim());
  const varsOk = !preview.trim() || used === variables.length;
  const langOk = /^[a-z]{2,3}([_-][A-Za-z]{2})?$/.test(language.trim());
  const cleanName = name.replace(/\s+/g, " ").trim();
  const nameOk = cleanName.length > 0 && cleanName.length <= 80;
  const canAdd = sidOk && nameOk && varsOk && langOk;

  const create = useAiRepAction(
    () => aiRepApi.createTemplate({ purpose, name: cleanName, contentSid: contentSid.trim(), language: language.trim(), variables, preview: preview.trim() || null }),
    "Template added",
  );
  const toggle = useAiRepAction((t: WhatsAppTemplate) => aiRepApi.updateTemplate(t.id, { active: !t.active }), "Template updated");
  const remove = useAiRepAction((t: WhatsAppTemplate) => aiRepApi.deleteTemplate(t.id), "Template removed");
  const removeIt = async (t: WhatsAppTemplate) => {
    if (await confirmDialog(`Remove the template "${t.name}"? Plan steps for "${purposeText(t)}" will use SMS instead unless another template exists.`, { title: "Remove the template", confirmLabel: "Remove", destructive: true })) remove.mutate(t, { onSuccess: onChanged });
  };

  return (
    <FieldGroup label="WhatsApp templates" hint="WhatsApp only lets a business start a chat with a template approved by WhatsApp. Create it in your Twilio account, then paste its Content SID here.">
      {query.isLoading ? <TplLoading label="Loading templates…" /> : null}
      {query.isError ? <TplAlert action={<button type="button" className="btn soft sm" onClick={onChanged}>Try again</button>}>Could not load the templates. {errorText(query.error)}</TplAlert> : null}
      {query.data && query.data.items.length === 0 && !adding ? <p className="lp-muted">No templates yet. Without one, the plan sends SMS instead of WhatsApp.</p> : null}
      {query.data && query.data.items.length > 0 ? (
        <ul className="wtp-list">
          {query.data.items.map((t) => (
            <li key={t.id} className="wtp-item">
              <div>
                <strong>{t.name}</strong>
                <small>{purposeText(t)} · {t.language} · {t.provider === "META" ? `Meta${t.providerStatus ? ` (${t.providerStatus.toLowerCase()})` : ""}` : `${t.contentSid.slice(0, 8)}…`} · {t.variables.length} variable{t.variables.length === 1 ? "" : "s"}</small>
                {t.preview ? <small>{t.preview}</small> : null}
              </div>
              <Chip tone={t.active ? "green" : "muted"}>{t.active ? "In use" : "Off"}</Chip>
              {t.provider === "META" ? <TemplateUse template={t} onDone={onChanged} /> : <button type="button" className="btn outline sm" disabled={toggle.isPending} onClick={() => toggle.mutate(t, { onSuccess: onChanged })}>{t.active ? "Turn off" : "Turn on"}</button>}
              <button type="button" className="btn ghost sm" disabled={remove.isPending} onClick={() => void removeIt(t)}>Remove</button>
            </li>
          ))}
        </ul>
      ) : null}
      {adding ? (
        <div className="ai-rep-form">
          <div className="ai-rep-grid">
            <Field label="What it is for"><Select value={purpose} options={PURPOSES} label="Template purpose" block onChange={(v: string) => setPurpose(v as AiRepTemplatePurpose)} /></Field>
            <Field label="Name" hint={cleanName.length > 80 ? `At most 80 characters (this is ${cleanName.length})` : undefined}><input value={name} onChange={(e) => setName(e.target.value)} placeholder="intro_v1" autoComplete="off" aria-invalid={cleanName.length > 80} /></Field>
          </div>
          <div className="ai-rep-grid">
            <Field label="Content SID" hint={contentSid && !sidOk ? "Starts with HX and has 34 characters" : "From your Twilio account"}>
              <input value={contentSid} onChange={(e) => setContentSid(e.target.value)} placeholder="HX…" autoComplete="off" aria-invalid={Boolean(contentSid) && !sidOk} />
            </Field>
            <Field label="Language" hint={langOk ? undefined : "A code such as en or en_US"}>
              <input value={language} onChange={(e) => setLanguage(e.target.value)} autoComplete="off" aria-invalid={!langOk} />
            </Field>
          </div>
          <Field label="Template text (optional)" hint="As approved, with {{1}}, {{2}} where facts go. It is shown in the conversation.">
            <textarea value={preview} onChange={(e) => setPreview(e.target.value)} rows={3} maxLength={1024} />
          </Field>
          <FieldGroup label="What fills each placeholder" hint={varsOk ? undefined : `The text has ${used} placeholder${used === 1 ? "" : "s"}, so choose ${used} in the same order`}>
            {variables.map((v, i) => (
              <div className="ai-rep-plan-row" key={i}>
                <span>{`{{${i + 1}}}`}</span>
                <Select value={v} options={VARIABLES} label={`Placeholder ${i + 1}`} block onChange={(nv: string) => setVariables(variables.map((x, j) => (j === i ? nv : x)))} />
                <button type="button" className="btn ghost sm" onClick={() => setVariables(variables.filter((_, j) => j !== i))}>Remove</button>
              </div>
            ))}
            <div className="ai-rep-plan-actions">
              <button type="button" className="btn outline sm" disabled={variables.length >= 8} onClick={() => setVariables([...variables, "LEAD_FIRST_NAME"])}>Add a placeholder</button>
            </div>
          </FieldGroup>
          <div className="ai-rep-plan-actions">
            <button type="button" className="btn accent sm" disabled={!canAdd || create.isPending} onClick={() => create.mutate(undefined, { onSuccess: () => { reset(); onChanged(); } })}>{create.isPending ? "Adding…" : "Add template"}</button>
            <button type="button" className="btn ghost sm" onClick={reset}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="ai-rep-plan-actions">
          <button type="button" className="btn outline sm" onClick={() => setAdding(true)}>Add a template</button>
        </div>
      )}
    </FieldGroup>
  );
}

export function TestSend({ templates, toast, only }: { templates: WhatsAppTemplate[]; toast: ReturnType<typeof useToast>["toast"]; only?: MessagingChannel }) {
  const [channel, setChannel] = useState<MessagingChannel>(only ?? "SMS");
  const [to, setTo] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [sending, setSending] = useState(false);
  const active = templates.filter((t) => t.active && (!t.providerStatus || t.providerStatus === "APPROVED"));
  const numberOk = /^\+\d{7,15}$/.test(to.trim().replace(/[\s()-]/g, ""));
  const templateOk = channel === "SMS" || Boolean(templateId && active.some((t) => t.id === templateId));
  const send = async () => {
    setSending(true);
    try {
      const r = await aiRepApi.sendTestMessage({ channel, to: to.trim(), ...(channel === "WHATSAPP" ? { templateId } : {}) });
      toast({ title: "Test message sent", description: r.note });
    } catch (error) {
      toast({ title: "Could not send the test", description: errorText(error), variant: "destructive" });
    } finally {
      setSending(false);
    }
  };
  return (
    <FieldGroup label="Send a test to my number" hint="Sends one real message to the number you type. Use your own. At most 5 an hour.">
      <div className="ai-rep-grid">
        {only ? null : <Field label="Channel"><Select value={channel} options={[{ value: "SMS", label: "SMS" }, { value: "WHATSAPP", label: "WhatsApp" }]} label="Test channel" block onChange={(v: string) => setChannel(v as MessagingChannel)} /></Field>}
        <Field label="Your number" hint={to && !numberOk ? "Write it like +14165550123" : undefined}>
          <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="+1…" autoComplete="off" aria-invalid={Boolean(to) && !numberOk} />
        </Field>
      </div>
      {channel === "WHATSAPP" ? (
        <Field label="Template" hint={active.length === 0 ? "Add a template first" : undefined}>
          <Select value={templateId} options={active.map((t) => ({ value: t.id, label: `${t.name} (${purposeText(t)})` }))} label="Test template" block onChange={(v: string) => setTemplateId(v)} />
        </Field>
      ) : null}
      <div className="ai-rep-plan-actions">
        <button type="button" className="btn accent sm" disabled={!numberOk || !templateOk || sending} onClick={() => void send()}>{sending ? "Sending…" : "Send test message"}</button>
      </div>
    </FieldGroup>
  );
}
