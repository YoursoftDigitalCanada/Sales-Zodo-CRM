import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardHead, Chip, Field, Select, Toggle } from "@/components/planora/tpl/ui";
import { TplAlert, TplLoading } from "@/pages/workspace-tpl/parts";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/use-toast";
import { API_BASE_URL } from "@/services/api";
import { aiRepApi } from "../services/ai-rep-service";
import { baseUrlProblem, DEFAULT_CALL_PLAN, DEFAULT_MESSAGING_PLAN, errorText, planProblem, PURPOSE_LABELS } from "../ai-rep-format";
import type { AiRepPlanStep, AiRepSettings } from "../types";
import { aiRepKeys, useAiRepAction } from "./useAiRep";
import { FieldGroup } from "./FieldGroup";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const CHANNELS = [
  { value: "EMAIL", label: "Email" },
  { value: "CALL", label: "Call" },
  { value: "WHATSAPP", label: "WhatsApp (SMS if not possible)" },
  { value: "SMS", label: "SMS only" },
];
const PURPOSES = Object.entries(PURPOSE_LABELS).map(([value, label]) => ({ value, label }));
const isMessage = (channel: string) => channel === "WHATSAPP" || channel === "SMS";
const MAX_STEPS = 12;
const THREE_FAILURES = 3;

const whenText = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";

/** The address the AI calling service posts results to. */
function resultAddress(path: string): string {
  const base = /^https?:\/\//i.test(API_BASE_URL) ? API_BASE_URL : window.location.origin;
  try {
    return new URL(path, base).toString();
  } catch {
    return path;
  }
}

/** "Calls" section of the Settings tab: connection, on/off, hours, limits and the plan. */
export function CallsSettings({ settings, readOnly }: { settings: AiRepSettings; readOnly: boolean }) {
  const { toast } = useToast();
  const connection = useQuery({ queryKey: [...aiRepKeys.all, "connection"], queryFn: () => aiRepApi.voiceConnection(), retry: false, enabled: !readOnly });

  // Connection form. Secrets are never shown back: a saved key only shows as "saved".
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [secret, setSecret] = useState("");
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const saved = connection.data && connection.data.connected ? connection.data : null;
  useEffect(() => { if (saved) setBaseUrl(saved.baseUrl); }, [saved?.baseUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveConnection = useAiRepAction(
    () => aiRepApi.saveVoiceConnection({ baseUrl: baseUrl.trim(), ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}), ...(secret.trim() ? { webhookSecret: secret.trim() } : {}) }),
    "Connection saved",
  );
  const removeConnection = useAiRepAction(() => aiRepApi.removeVoiceConnection(), "Connection removed");
  const [testing, setTesting] = useState(false);

  // Call settings draft.
  const [draft, setDraft] = useState(() => pick(settings));
  const [plan, setPlan] = useState<AiRepPlanStep[] | null>(settings.plan ?? null);
  // The form is reset only when the saved hours, limits or plan really change, never because the on/off switch moved.
  const savedKey = JSON.stringify([{ ...pick(settings), callsEnabled: false }, settings.plan ?? null]);
  useEffect(() => { setDraft((d) => ({ ...pick(settings), callsEnabled: d.callsEnabled })); setPlan(settings.plan ?? null); }, [savedKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // The switch has its own state: it changes (or reverts) on its own and never touches the form fields.
  const [switchOn, setSwitchOn] = useState(settings.callsEnabled);
  useEffect(() => { setSwitchOn(settings.callsEnabled); }, [settings.callsEnabled]);
  const save = useAiRepAction((patch: Partial<AiRepSettings>) => aiRepApi.updateSettings(patch), "Call settings saved");

  const hoursOk = draft.callStart < draft.callEnd;
  const problem = plan ? planProblem(plan) : null;
  const ready = Boolean(saved?.enabled) && Boolean(draft.voiceAgentId?.trim());
  const attemptsOk = Number.isInteger(draft.maxCallAttempts) && draft.maxCallAttempts >= 1 && draft.maxCallAttempts <= 10;
  const perDayOk = Number.isInteger(draft.maxCallsPerDay) && draft.maxCallsPerDay >= 1 && draft.maxCallsPerDay <= 1000;
  const canSave = !readOnly && hoursOk && draft.callDays.length > 0 && attemptsOk && perDayOk && !problem && !save.isPending;
  const addressProblem = baseUrl.trim() ? baseUrlProblem(baseUrl) : null;
  const paused = Boolean(saved && saved.failureCount >= THREE_FAILURES);

  const runTest = async () => {
    setTesting(true);
    try {
      setTestResult(await aiRepApi.testVoiceConnection());
      void connection.refetch();
    } catch (error) {
      setTestResult({ ok: false, message: errorText(error) });
    } finally {
      setTesting(false);
    }
  };

  const toggleCalls = (on: boolean) => {
    if (readOnly) return;
    setSwitchOn(on);
    save.mutate({ callsEnabled: on }, { onError: () => setSwitchOn(settings.callsEnabled) });
  };

  const onSave = () => {
    if (!canSave) return;
    save.mutate({
      voiceAgentId: draft.voiceAgentId?.trim() || null,
      callStart: draft.callStart,
      callEnd: draft.callEnd,
      callDays: [...draft.callDays].sort(),
      maxCallAttempts: draft.maxCallAttempts,
      maxCallsPerDay: draft.maxCallsPerDay,
      plan,
    });
  };

  const removeIt = async () => {
    if (await confirmDialog("Remove the connection? Calls will be switched off. Emails are not affected.", { title: "Remove the connection", confirmLabel: "Remove", destructive: true })) {
      removeConnection.mutate(undefined);
    }
  };

  const updateStep = (index: number, patch: Partial<AiRepPlanStep>) =>
    setPlan(
      (plan ?? []).map((s, i) => {
        if (i !== index) return s;
        const next = { ...s, ...patch };
        // A message step has a purpose; any other step has neither a purpose nor a condition.
        if (isMessage(next.channel)) return { ...next, purpose: next.purpose ?? "FOLLOW_UP" };
        const { purpose: _purpose, onlyIf: _onlyIf, ...rest } = next;
        return rest;
      }),
    );

  return (
    <Card d={380}>
      <CardHead title="Phone calls" sub="The AI phones leads between emails">
        <Chip tone={settings.callsEnabled ? "green" : "muted"}>{settings.callsEnabled ? "Calls on" : "Calls off"}</Chip>
      </CardHead>

      <div className="wtp-pad ai-rep-form">
        {!saved && !readOnly && !connection.isLoading ? (
          <TplAlert tone="accent">Calls are off. Connect the AI calling service below to turn them on. Emails work without it.</TplAlert>
        ) : null}
        {paused ? (
          <TplAlert tone="amber">
            Calls are paused because the AI calling service failed {saved?.failureCount} times in a row. Emails continue. Test the connection; when it answers, calls start again.
          </TplAlert>
        ) : null}

        {/* Connection: owners and admins only; the key is never shown. */}
        {readOnly ? (
          <p className="lp-muted">Only an owner or admin can see or change the connection.</p>
        ) : connection.isLoading ? (
          <TplLoading label="Loading the connection…" />
        ) : connection.isError ? (
          <TplAlert action={<button type="button" className="btn soft sm" onClick={() => void connection.refetch()}>Try again</button>}>
            Could not load the connection. {errorText(connection.error)}
          </TplAlert>
        ) : (
          <div className="ai-rep-conn">
            <div className="ai-rep-conn-status">
              <strong>Connection</strong>
              <Chip tone={saved ? (paused ? "amber" : "green") : "muted"}>{saved ? (paused ? "Paused" : "Saved") : "Not connected"}</Chip>
              {saved?.lastOkAt ? <small>Last worked {whenText(saved.lastOkAt)}</small> : null}
            </div>
            {saved?.lastError ? <small role="status">Last problem: {saved.lastError}</small> : null}
            <Field label="Address of the AI calling service" hint={addressProblem ?? "For example https://voice.example.com"}>
              <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://voice.example.com" autoComplete="off" aria-invalid={Boolean(addressProblem)} />
            </Field>
            <div className="ai-rep-grid">
              <Field label="API key" hint={saved?.hasApiKey ? "A key is saved. Type a new one only to replace it." : "From the AI calling service"}>
                <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={saved?.hasApiKey ? "Saved" : ""} autoComplete="new-password" />
              </Field>
              <Field label="Webhook secret" hint={saved?.hasWebhookSecret ? "A secret is saved. Type a new one only to replace it." : "Used to check that results really come from it"}>
                <input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={saved?.hasWebhookSecret ? "Saved" : ""} autoComplete="new-password" />
              </Field>
            </div>
            {connection.data ? (
              <Field label="Result address" hint="Enter this on the AI calling service so it can report each call back">
                <code>{resultAddress(connection.data.webhookPath)}</code>
              </Field>
            ) : null}
            <div className="ai-rep-plan-actions">
              <button
                type="button"
                className="btn accent sm"
                disabled={saveConnection.isPending || !baseUrl.trim() || Boolean(addressProblem) || (!saved && (!apiKey.trim() || !secret.trim()))}
                onClick={() => saveConnection.mutate(undefined, { onSuccess: () => { setApiKey(""); setSecret(""); setTestResult(null); } })}
              >
                {saveConnection.isPending ? "Saving…" : "Save connection"}
              </button>
              <button type="button" className="btn outline sm" disabled={!saved || testing} onClick={() => void runTest()}>{testing ? "Testing…" : "Test connection"}</button>
              {saved ? <button type="button" className="btn ghost sm" disabled={removeConnection.isPending} onClick={() => void removeIt()}>Remove</button> : null}
            </div>
            {testResult ? <TplAlert tone={testResult.ok ? "green" : "red"}>{testResult.message}</TplAlert> : null}
          </div>
        )}

        <div className="ai-rep-switch">
          <div>
            <strong>Make phone calls</strong>
            <small>
              {settings.callsEnabled
                ? "On. The plan below decides when each lead is called."
                : !readOnly && !ready
                  ? "Needs a saved connection and a voice agent first."
                  : "Off. No lead is called."}
            </small>
          </div>
          <Toggle on={switchOn} onChange={toggleCalls} disabled={readOnly || save.isPending || (!switchOn && !ready)} label="Make phone calls" />
        </div>

        <fieldset className="ai-rep-form" disabled={readOnly}>
          <Field label="Voice agent" hint="The agent on the AI calling service that makes the calls (its ID)">
            <input value={draft.voiceAgentId ?? ""} onChange={(e) => setDraft({ ...draft, voiceAgentId: e.target.value })} placeholder="Agent ID" autoComplete="off" />
          </Field>
          <div className="ai-rep-grid">
            <Field label="Calling starts" hint="Lead's local time">
              <input type="time" value={draft.callStart} onChange={(e) => setDraft({ ...draft, callStart: e.target.value })} />
            </Field>
            <Field label="Calling ends" hint={hoursOk ? undefined : "Must be later than the start"}>
              <input type="time" value={draft.callEnd} onChange={(e) => setDraft({ ...draft, callEnd: e.target.value })} aria-invalid={!hoursOk} />
            </Field>
          </div>
          <FieldGroup label="Calling days">
            <div className="ai-rep-days">
              {DAYS.map((label, day) => {
                const on = draft.callDays.includes(day);
                return (
                  <button
                    key={label}
                    type="button"
                    className={on ? "btn accent sm" : "btn outline sm"}
                    aria-pressed={on}
                    aria-label={`Call on ${label}`}
                    onClick={() => setDraft({ ...draft, callDays: on ? draft.callDays.filter((d) => d !== day) : [...draft.callDays, day] })}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </FieldGroup>
          <div className="ai-rep-grid">
            <Field label="Most call attempts per lead" hint={attemptsOk ? "1 to 10" : "Enter a whole number from 1 to 10"}>
              <input type="number" min={1} max={10} value={draft.maxCallAttempts} onChange={(e) => setDraft({ ...draft, maxCallAttempts: Number(e.target.value) })} aria-invalid={!attemptsOk} />
            </Field>
            <Field label="Most calls per day, all leads" hint={perDayOk ? "1 to 1000" : "Enter a whole number from 1 to 1000"}>
              <input type="number" min={1} max={1000} value={draft.maxCallsPerDay} onChange={(e) => setDraft({ ...draft, maxCallsPerDay: Number(e.target.value) })} aria-invalid={!perDayOk} />
            </Field>
          </div>

          <FieldGroup label="Plan" hint="Steps in order. Day is counted from the first email. A call is skipped, not failed, when a lead has no phone number, no known time zone or has asked not to be called.">
            {plan === null ? (
              <div className="ai-rep-plan">
                <p className="lp-muted">Emails only: built from the number of emails and days above.</p>
                <div className="ai-rep-plan-actions">
                  <button type="button" className="btn outline sm" onClick={() => setPlan(DEFAULT_CALL_PLAN.map((s) => ({ ...s })))}>Add calls to the plan</button>
                </div>
              </div>
            ) : (
              <div className="ai-rep-plan">
                {plan.map((step, index) => (
                  <div className="ai-rep-plan-row" key={index}>
                    <span>{index + 1}</span>
                    <Select value={step.channel} options={CHANNELS} label={`Step ${index + 1} type`} block onChange={(v: string) => updateStep(index, { channel: v as AiRepPlanStep["channel"] })} />
                    <input type="number" min={0} max={90} value={step.day} aria-label={`Step ${index + 1} day`} onChange={(e) => updateStep(index, { day: Number(e.target.value) })} />
                    <button type="button" className="btn ghost sm" aria-label={`Remove step ${index + 1}`} onClick={() => setPlan(plan.filter((_, i) => i !== index))}>Remove</button>
                    {isMessage(step.channel) ? (
                      <div className="ai-rep-plan-extra">
                        <Select value={step.purpose ?? "FOLLOW_UP"} options={PURPOSES} label={`Step ${index + 1} purpose`} block onChange={(v: string) => updateStep(index, { purpose: v as AiRepPlanStep["purpose"] })} />
                        <label className="ai-rep-check">
                          <input type="checkbox" checked={step.onlyIf === "LAST_CALL_UNANSWERED"} onChange={(e) => updateStep(index, { onlyIf: e.target.checked ? "LAST_CALL_UNANSWERED" : undefined })} /> only if the last call was not answered
                        </label>
                      </div>
                    ) : null}
                  </div>
                ))}
                {problem ? <small role="alert" className="field-hint" style={{ color: "var(--red)" }}>{problem}</small> : null}
                <div className="ai-rep-plan-actions">
                  <button
                    type="button"
                    className="btn outline sm"
                    disabled={plan.length >= MAX_STEPS}
                    onClick={() => setPlan([...plan, { channel: "EMAIL", day: (plan[plan.length - 1]?.day ?? -2) + 2 }])}
                  >
                    Add a step
                  </button>
                  <button type="button" className="btn ghost sm" onClick={() => setPlan(DEFAULT_CALL_PLAN.map((s) => ({ ...s })))}>Use the suggested plan</button>
                  <button type="button" className="btn ghost sm" onClick={() => setPlan(DEFAULT_MESSAGING_PLAN.map((s) => ({ ...s })))}>Use the plan with WhatsApp</button>
                  <button type="button" className="btn ghost sm" onClick={() => setPlan(null)}>Emails only</button>
                </div>
              </div>
            )}
          </FieldGroup>
        </fieldset>
      </div>

      {!readOnly ? (
        <div className="wtp-pad wtp-row">
          <button type="button" className="btn accent" disabled={!canSave} onClick={onSave}>{save.isPending ? "Saving…" : "Save call settings"}</button>
        </div>
      ) : null}
    </Card>
  );
}

function pick(s: AiRepSettings) {
  return {
    callsEnabled: s.callsEnabled,
    voiceAgentId: s.voiceAgentId,
    callStart: s.callStart,
    callEnd: s.callEnd,
    callDays: Array.isArray(s.callDays) ? s.callDays : [1, 2, 3, 4, 5],
    maxCallAttempts: s.maxCallAttempts,
    maxCallsPerDay: s.maxCallsPerDay,
  };
}
