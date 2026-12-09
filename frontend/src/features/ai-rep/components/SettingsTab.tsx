import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Card, CardHead, Field, Segmented, Toggle } from "@/components/planora/tpl/ui";
import { TplAlert, TplLoading } from "@/pages/workspace-tpl/parts";
import { usePermissionSnapshot } from "@/hooks/usePermissionAccess";
import { aiRepApi } from "../services/ai-rep-service";
import { errorText, extendGaps, gapsValid, knowledgeMissing, missingText, parseGaps } from "../ai-rep-format";
import type { AiRepMode, AiRepSettings } from "../types";
import { useAiRepAction, useAiRepSettings } from "./useAiRep";
import { FieldGroup } from "./FieldGroup";
import { CallsSettings } from "./CallsSettings";
import { MessagingSettings } from "./MessagingSettings";
import { MeetingsSettings } from "./MeetingsSettings";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function SettingsTab() {
  const query = useAiRepSettings();
  const { isOwnerOrAdmin } = usePermissionSnapshot();
  const settings = query.data?.settings;
  const [draft, setDraft] = useState<AiRepSettings | null>(null);
  const [gaps, setGaps] = useState("");
  useEffect(() => {
    if (settings) {
      setDraft(settings);
      setGaps(settings.stepGapDays.join(", "));
    }
  }, [settings]);

  const save = useAiRepAction((patch: Partial<AiRepSettings>) => aiRepApi.updateSettings(patch), "Settings saved");
  const pauseAll = useAiRepAction((paused: boolean) => (paused ? aiRepApi.pauseAll() : aiRepApi.resumeAll()), "Updated");

  if (query.isLoading || !draft) {
    return query.isError ? (
      <TplAlert action={<button type="button" className="btn soft sm" onClick={() => void query.refetch()}>Try again</button>}>
        Could not load settings. {errorText(query.error)}
      </TplAlert>
    ) : (
      <TplLoading label="Loading settings…" />
    );
  }

  const readOnly = !isOwnerOrAdmin;
  const missing = knowledgeMissing(draft.knowledge);
  const set = <K extends keyof AiRepSettings>(key: K, value: AiRepSettings[K]) => setDraft({ ...draft, [key]: value });
  const parsedGaps = parseGaps(gaps);
  const gapsOk = gapsValid(parsedGaps, draft.emailSteps);
  const windowOk = draft.quietStart < draft.quietEnd;
  const canSave = !readOnly && gapsOk && windowOk && draft.sendDays.length > 0 && !save.isPending;

  const onSteps = (n: number) => {
    const steps = Math.min(6, Math.max(1, n || 1));
    const base = parseGaps(gaps) ?? draft.stepGapDays;
    const next = extendGaps(base, steps);
    setDraft({ ...draft, emailSteps: steps });
    setGaps(next.join(", "));
  };

  const toggleEnabled = (on: boolean) => {
    if (readOnly) return;
    set("enabled", on);
    save.mutate({ enabled: on }, { onError: () => settings && setDraft(settings) });
  };

  const onSave = () => {
    save.mutate({
      mode: draft.mode,
      autoAssignNewLeads: draft.autoAssignNewLeads,
      emailSteps: draft.emailSteps,
      stepGapDays: parsedGaps ?? undefined,
      quietStart: draft.quietStart,
      quietEnd: draft.quietEnd,
      sendDays: [...draft.sendDays].sort(),
      maxPerLeadPerDay: draft.maxPerLeadPerDay,
      maxPerTenantPerDay: draft.maxPerTenantPerDay,
      allowPersonalEmails: draft.allowPersonalEmails,
    });
  };

  return (
    <div className="wtp-stack ai-rep-settings">
      <TplAlert tone="accent">Connect your own WhatsApp, SMS and AI calling in <Link to="/settings/channels">Settings, Channels &amp; AI</Link>.</TplAlert>
      {readOnly ? <TplAlert tone="accent">Only an owner or admin can change these settings. You can see them here.</TplAlert> : null}

      <Card d={200}>
        <CardHead title="AI Sales Rep" sub="Switch it on to start working your leads" />
        <div className="wtp-pad ai-rep-form">
          <div className="ai-rep-switch">
            <div>
              <strong>Switched on</strong>
              <small>{draft.enabled ? "Working on assigned leads." : missing.length ? `Fill in the business knowledge first. ${missingText(missing)}` : "Off. Nothing is sent."}</small>
            </div>
            <Toggle on={draft.enabled} onChange={toggleEnabled} disabled={readOnly || save.isPending} label="Switch AI Sales Rep on or off" />
          </div>
          <div className="ai-rep-switch">
            <div>
              <strong>Pause everything</strong>
              <small>Stops all sending for every lead until you resume. Nothing is lost.</small>
            </div>
            <Toggle on={draft.paused} onChange={(on: boolean) => !readOnly && pauseAll.mutate(on)} disabled={readOnly || pauseAll.isPending} label="Pause everything" />
          </div>
        </div>
      </Card>

      <Card d={260}>
        <CardHead title="How it works" sub="Mode, number of emails and when they go" />
        <fieldset className="wtp-pad ai-rep-form" disabled={readOnly}>
          <FieldGroup label="Mode" hint="Approve first: you read the first email to each lead before it goes. Autopilot: it sends by itself.">
            <Segmented
              items={[{ value: "APPROVE_FIRST", label: "Approve first" }, { value: "AUTOPILOT", label: "Autopilot" }]}
              value={draft.mode}
              onChange={(v: AiRepMode) => set("mode", v)}
              label="Mode"
            />
          </FieldGroup>
          <div className="ai-rep-grid">
            <Field label="Number of emails" hint="1 to 6">
              <input type="number" min={1} max={6} value={draft.emailSteps} onChange={(e) => onSteps(Number(e.target.value))} />
            </Field>
            <Field label="Days from the first email" hint={gapsOk ? "One number per email, first is 0, each larger than the last" : `Enter ${draft.emailSteps} increasing numbers, starting at 0, up to 60`}>
              <input value={gaps} onChange={(e) => setGaps(e.target.value)} aria-invalid={!gapsOk} placeholder="0, 3, 7, 12" />
            </Field>
          </div>
          <div className="ai-rep-grid">
            <Field label="Sending starts" hint="Lead's local time">
              <input type="time" value={draft.quietStart} onChange={(e) => set("quietStart", e.target.value)} />
            </Field>
            <Field label="Sending ends" hint={windowOk ? undefined : "Must be later than the start"}>
              <input type="time" value={draft.quietEnd} onChange={(e) => set("quietEnd", e.target.value)} aria-invalid={!windowOk} />
            </Field>
          </div>
          <FieldGroup label="Sending days">
            <div className="ai-rep-days">
              {DAYS.map((label, day) => {
                const on = draft.sendDays.includes(day);
                return (
                  <button
                    key={label}
                    type="button"
                    className={on ? "btn accent sm" : "btn outline sm"}
                    aria-pressed={on}
                    onClick={() => set("sendDays", on ? draft.sendDays.filter((d) => d !== day) : [...draft.sendDays, day])}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </FieldGroup>
        </fieldset>
      </Card>

      <Card d={320}>
        <CardHead title="Limits and leads" sub="Keep it careful while you build trust" />
        <fieldset className="wtp-pad ai-rep-form" disabled={readOnly}>
          <div className="ai-rep-grid">
            <Field label="Most emails per lead per day">
              <input type="number" min={1} max={10} value={draft.maxPerLeadPerDay} onChange={(e) => set("maxPerLeadPerDay", Number(e.target.value))} />
            </Field>
            <Field label="Most emails per day, all leads">
              <input type="number" min={1} max={1000} value={draft.maxPerTenantPerDay} onChange={(e) => set("maxPerTenantPerDay", Number(e.target.value))} />
            </Field>
          </div>
          <div className="ai-rep-switch">
            <div>
              <strong>Assign new leads automatically</strong>
              <small>Every new lead with an email and an owner is added.</small>
            </div>
            <Toggle on={draft.autoAssignNewLeads} onChange={(on: boolean) => !readOnly && set("autoAssignNewLeads", on)} label="Assign new leads automatically" />
          </div>
          <div className="ai-rep-switch">
            <div>
              <strong>Allow personal email addresses</strong>
              <small>Gmail, Yahoo and similar. Off by default.</small>
            </div>
            <Toggle on={draft.allowPersonalEmails} onChange={(on: boolean) => !readOnly && set("allowPersonalEmails", on)} label="Allow personal email addresses" />
          </div>
        </fieldset>
        {!readOnly ? (
          <div className="wtp-pad wtp-row">
            <button type="button" className="btn accent" disabled={!canSave} onClick={onSave}>{save.isPending ? "Saving…" : "Save settings"}</button>
          </div>
        ) : null}
      </Card>

      <CallsSettings settings={settings!} readOnly={readOnly} />
      <MessagingSettings settings={settings!} readOnly={readOnly} />
      <MeetingsSettings settings={settings!} readOnly={readOnly} />
    </div>
  );
}
