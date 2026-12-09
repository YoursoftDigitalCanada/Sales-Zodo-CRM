import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Card, CardHead, Chip, Toggle } from "@/components/planora/tpl/ui";
import { ago } from "@/components/planora/tpl/format";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/use-toast";
import { updateLead } from "@/features/leads";
import { aiRepApi } from "../services/ai-rep-service";
import { callResultLabel, callResultTone, durationText, errorText, eventLabel, isCallOpen, isLiveStatus, isValidTimeZone, nextActionName, outcomeLabel, statusLabel, statusTone, stepLabel } from "../ai-rep-format";
import { aiRepKeys, useAiRepAction, useAiRepEnabled } from "./useAiRep";
import { CallDetailDrawer } from "./CallDetailDrawer";
import "../ai-rep.css";

type Props = {
  leadId: string;
  leadName: string;
  hasEmail: boolean;
  timezone: string | null;
  doNotContact: boolean;
  canEdit: boolean;
  /** Called after "Do not contact" or the time zone is saved, with the saved values. */
  onSaved: (patch: { timezone?: string | null; doNotContact?: boolean }) => void;
};

const whenText = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";

/** "AI Sales Rep" card on the lead page: switch, status, next action, last events, do-not-contact and time zone. */
export function LeadAiCard({ leadId, leadName, hasEmail, timezone, doNotContact, canEdit, onSaved }: Props) {
  const enabled = useAiRepEnabled();
  const { toast } = useToast();
  const [tz, setTz] = useState(timezone ?? "");
  const [saving, setSaving] = useState(false);
  useEffect(() => setTz(timezone ?? ""), [timezone]);

  const info = useQuery({
    queryKey: ["ai-rep", "lead", leadId],
    queryFn: () => aiRepApi.forLead(leadId),
    enabled,
    retry: false,
  });
  const settingsQuery = useQuery({ queryKey: aiRepKeys.settings, queryFn: () => aiRepApi.getSettings(), staleTime: 60_000, enabled, retry: false });
  const callsOn = settingsQuery.data?.settings.callsEnabled === true;
  const calls = useQuery({
    queryKey: ["ai-rep", "calls", "lead", leadId],
    queryFn: () => aiRepApi.calls({ leadId, limit: 5 }),
    enabled,
    retry: false,
    refetchInterval: (q) => (q.state.data?.items.some(isCallOpen) ? 20_000 : false),
  });
  const [openCallId, setOpenCallId] = useState<string | null>(null);
  const doNotCall = useAiRepAction(() => aiRepApi.doNotCall(leadId), "Marked do not call");
  const enrollment = info.data?.enrollment ?? null;
  const live = isLiveStatus(enrollment?.status);

  const enroll = useAiRepAction(async () => {
    const { results } = await aiRepApi.enroll([leadId]);
    if (!results[0]?.enrolled) throw new Error(results[0]?.reason || "This lead could not be added.");
  }, "Added to the AI Sales Rep");
  const stop = useAiRepAction((id: string) => aiRepApi.stop(id), "Stopped");

  const saveField = async (patch: { timezone?: string | null; doNotContact?: boolean }, done: string) => {
    setSaving(true);
    try {
      await updateLead(leadId, patch);
      onSaved(patch);
      toast({ title: done });
    } catch (error) {
      toast({ title: "Could not save", description: errorText(error), variant: "destructive" });
      setTz(timezone ?? "");
    } finally {
      setSaving(false);
    }
  };

  const toggleRep = async (on: boolean) => {
    if (on) return enroll.mutate(undefined);
    if (!enrollment) return;
    if (await confirmDialog(`Stop the AI Sales Rep for ${leadName}? It will send nothing more to them.`, { title: "Stop for this lead", confirmLabel: "Stop", destructive: true })) {
      stop.mutate(enrollment.id);
    }
  };

  const toggleDnc = async (on: boolean) => {
    const ok = on
      ? await confirmDialog(`Mark ${leadName} as do not contact? The AI Sales Rep will stop and send nothing more to them.`, { title: "Do not contact", confirmLabel: "Mark do not contact", destructive: true })
      : await confirmDialog(`Remove do not contact for ${leadName}? The AI Sales Rep may contact them again.`, { title: "Remove do not contact", confirmLabel: "Remove" });
    if (!ok) return;
    await saveField({ doNotContact: on }, on ? "Marked do not contact" : "Do not contact removed");
    void info.refetch();
  };

  const markDoNotCall = async () => {
    if (await confirmDialog(`Never call ${leadName} again? The AI Sales Rep will skip every call to their number. Emails are not affected.`, { title: "Do not call", confirmLabel: "Do not call", destructive: true })) {
      doNotCall.mutate(undefined);
    }
  };

  const saveTimezone = () => {
    const value = tz.trim();
    if (value === (timezone ?? "")) return;
    if (value && !isValidTimeZone(value)) {
      toast({ title: "Not a valid time zone", description: "Use a name such as America/Toronto.", variant: "destructive" });
      return;
    }
    void saveField({ timezone: value || null }, value ? "Time zone saved" : "Time zone cleared");
  };

  // Hidden while the feature is off, unless the lead is already marked do not contact.
  if (!enabled && !doNotContact) return null;

  const events = (info.data?.events ?? []).slice(0, 5);
  const busy = enroll.isPending || stop.isPending;

  return (
    <Card d={330} className="ai-rep-lead-card">
      <CardHead title="AI Sales Rep" sub="Writes and follows up by email for you">
        {enabled && canEdit ? (
          <Toggle on={live} onChange={(on: boolean) => !busy && void toggleRep(on)} label="AI Sales Rep for this lead" />
        ) : null}
      </CardHead>

      {enabled ? (
        <>
          {enrollment ? (
            <dl className="lp-kv">
              <div><dt>Status</dt><dd><Chip tone={statusTone(enrollment.status)}>{statusLabel(enrollment.status)}</Chip></dd></div>
              <div><dt>Step</dt><dd>{stepLabel(enrollment.step, enrollment.emailSteps)}</dd></div>
              {enrollment.product ? <div><dt>Product</dt><dd>{enrollment.product}</dd></div> : null}
              {enrollment.status === "ACTIVE" && enrollment.nextActionAt ? <div><dt>Next action</dt><dd>{nextActionName(enrollment.nextActionType)} · {whenText(enrollment.nextActionAt)}</dd></div> : null}
              {outcomeLabel(enrollment.outcome) ? <div><dt>Outcome</dt><dd>{outcomeLabel(enrollment.outcome)}</dd></div> : null}
            </dl>
          ) : (
            <p className="lp-muted">
              {info.isLoading ? "Loading…" : doNotContact ? "Not added. This lead is marked do not contact." : hasEmail ? "Not added yet. Switch it on to start." : "This lead has no email address, so it cannot be added yet."}
            </p>
          )}
          {events.length ? (
            <ul className="ai-rep-lead-events">
              {events.map((event) => (
                <li key={event.id}>
                  <strong>{eventLabel(event.type)}</strong>
                  <span>{event.summary}</span>
                  <small>{ago(event.createdAt)}</small>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="ai-rep-lead-calls">
            <strong>Calls</strong>
            {calls.isLoading ? (
              <p className="lp-muted">Loading calls…</p>
            ) : calls.isError ? (
              <p className="lp-muted" role="alert">Could not load calls. <button type="button" className="btn ghost sm" onClick={() => void calls.refetch()}>Try again</button></p>
            ) : calls.data && calls.data.items.length ? (
              <ul className="ai-rep-calls-list">
                {calls.data.items.map((call) => (
                  <li key={call.id}>
                    <div className="top">
                      <Chip tone={callResultTone(call)}>{isCallOpen(call) && call.status === "DIALING" ? "Call in progress" : callResultLabel(call)}</Chip>
                      <small>{durationText(call.durationSeconds)} · {whenText(call.startedAt)}</small>
                      <button type="button" className="btn ghost sm" onClick={() => setOpenCallId(call.id)}>Details</button>
                    </div>
                    {call.summary ? <p>{call.summary}</p> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="lp-muted">
                {callsOn ? "No calls yet for this lead." : "No calls yet. Phone calls are switched off in the AI Sales Rep settings."}
              </p>
            )}
            {canEdit && calls.data?.phone ? (
              calls.data.phone.suppressed ? (
                <Chip tone="red">Do not call is on</Chip>
              ) : calls.data.phone.hasPhone ? (
                <button type="button" className="btn outline sm" disabled={doNotCall.isPending} onClick={() => void markDoNotCall()}>
                  {doNotCall.isPending ? "Saving…" : "Do not call"}
                </button>
              ) : (
                <small className="lp-muted">No phone number on this lead.</small>
              )
            ) : null}
          </div>
          <Link className="btn sm ghost" to="/ai/sales-rep">Open the AI Sales Rep page</Link>
          <CallDetailDrawer callId={openCallId} onClose={() => setOpenCallId(null)} />
        </>
      ) : null}

      <div className="ai-rep-lead-fields">
        {/* A div, not a label: a label would pass clicks on the text to the switch and flip the flag by accident. */}
        <div className="ai-rep-lead-dnc">
          <span>
            <strong>Do not contact</strong>
            <small>Blocks every AI message to this lead.</small>
          </span>
          {canEdit ? <Toggle on={doNotContact} onChange={(on: boolean) => !saving && void toggleDnc(on)} label="Do not contact" /> : <Chip tone={doNotContact ? "red" : "muted"}>{doNotContact ? "On" : "Off"}</Chip>}
        </div>
        <label className="ai-rep-lead-tz">
          <strong>Time zone</strong>
          <input
            type="text"
            value={tz}
            disabled={!canEdit || saving}
            placeholder="America/Toronto (blank uses the company time zone)"
            onChange={(event) => setTz(event.target.value)}
            onBlur={saveTimezone}
            onKeyDown={(event) => event.key === "Enter" && (event.target as HTMLInputElement).blur()}
          />
        </label>
      </div>
    </Card>
  );
}
