// The owner's own booking hours and public link.
import { useEffect, useRef, useState } from "react";
import { Card, CardHead, Field, Toggle } from "@/components/planora/tpl/ui";
import { TplAlert, TplLoading } from "@/pages/workspace-tpl/parts";
import { useToast } from "@/components/ui/use-toast";
import { errorText } from "../ai-rep-format";
import { FieldGroup } from "../components/FieldGroup";
import { bookingApi, type Availability } from "./booking-service";
import { DAY_NAMES, minutesLabel, windowValid, zoneOptions } from "./booking-format";
import { useAvailability, useBookingAction } from "./useBooking";

export function AvailabilityForm({ d = 0 }: { d?: number }) {
  const query = useAvailability();
  const { toast } = useToast();
  const stored = query.data?.availability;
  const [draft, setDraft] = useState<Availability | null>(null);
  const [confirmNew, setConfirmNew] = useState(false);
  // The server's copy replaces the form, except when only the link changed while the person has unsaved edits: then the
  // edits stay and just the link is updated.
  const lastStored = useRef<Availability | null>(null);
  useEffect(() => {
    if (!stored) return;
    const previous = lastStored.current;
    lastStored.current = stored;
    setDraft((current) => {
      if (!current || !previous) return stored;
      const sameHours = JSON.stringify({ ...previous, link: "" }) === JSON.stringify({ ...stored, link: "" });
      const edited = JSON.stringify({ ...current, link: "" }) !== JSON.stringify({ ...previous, link: "" });
      return sameHours && edited ? { ...current, link: stored.link } : stored;
    });
  }, [stored]);

  const save = useBookingAction((a: Availability) => {
    const { link: _link, ...patch } = a;
    void _link;
    return bookingApi.saveAvailability(patch);
  }, "Availability saved");
  const renew = useBookingAction(() => bookingApi.regenerateLink(), "New link made. The old one no longer works");

  if (query.isLoading || !draft) {
    return query.isError ? (
      <TplAlert action={<button type="button" className="btn soft sm" onClick={() => void query.refetch()}>Try again</button>}>
        Could not load your availability. {errorText(query.error)}
      </TplAlert>
    ) : (
      <TplLoading label="Loading your availability…" />
    );
  }

  const set = <K extends keyof Availability>(key: K, value: Availability[K]) => setDraft({ ...draft, [key]: value });
  // An emptied field stays empty while the person retypes (NaN fails the range checks, so Save waits).
  const num = (v: string) => (v === "" || Number.isNaN(Number(v)) ? Number.NaN : Math.trunc(Number(v)));
  const shown = (n: number) => (Number.isNaN(n) ? "" : n);
  const windowOk = windowValid(draft.startTime, draft.endTime);
  const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const windowMinutes = windowOk ? toMinutes(draft.endTime) - toMinutes(draft.startTime) : 0;
  const lengthInRange = draft.meetingMinutes >= 10 && draft.meetingMinutes <= 180;
  const lengthFits = !windowOk || !lengthInRange || draft.meetingMinutes <= windowMinutes;
  const lengthOk = lengthInRange && lengthFits;
  const bufferOk = draft.bufferMinutes >= 0 && draft.bufferMinutes <= 120;
  const noticeOk = draft.minNoticeHours >= 0 && draft.minNoticeHours <= 336;
  const aheadOk = draft.maxDaysAhead >= 1 && draft.maxDaysAhead <= 60;
  const titleOk = draft.meetingTitle.trim().length > 0 && draft.meetingTitle.length <= 80;
  const valid = windowOk && lengthOk && bufferOk && noticeOk && aheadOk && titleOk && draft.workingDays.length > 0;
  const dirty = JSON.stringify({ ...draft, link: "" }) !== JSON.stringify({ ...stored, link: "" });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(draft.link);
      toast({ title: "Link copied" });
    } catch {
      toast({ title: "Could not copy", description: "Select the link and copy it by hand.", variant: "destructive" });
    }
  };

  return (
    <div className="wtp-stack">
      <Card d={d}>
        <CardHead title="Your booking link" sub="Share it anywhere. Visitors pick a free time and it lands in your calendar" />
        <div className="wtp-pad ai-rep-form">
          <div className="ai-rep-switch">
            <div>
              <strong>Accept bookings</strong>
              <small>{draft.enabled ? "The link is live." : "Off. The link shows “not available”."}</small>
            </div>
            <Toggle on={draft.enabled} onChange={(on: boolean) => set("enabled", on)} label="Accept bookings on your link" />
          </div>
          <Field label="Link" hint={dirty && stored?.enabled !== draft.enabled ? "Save to apply the switch" : "Anyone with the link can book. Make a new one if it spreads further than you want"}>
            <input readOnly value={draft.link} aria-label="Your booking link" onFocus={(e) => e.currentTarget.select()} />
          </Field>
          <div className="wtp-row">
            <button type="button" className="btn outline sm" onClick={() => void copy()}>Copy link</button>
            <a className="btn outline sm" href={draft.link} target="_blank" rel="noreferrer">Open it</a>
            {confirmNew ? (
              <>
                <span className="ai-rep-note" role="note">The old link stops working straight away. Anyone who has it will see “not available”.</span>
                <button type="button" className="btn accent sm" disabled={renew.isPending} onClick={() => renew.mutate(undefined, { onSettled: () => setConfirmNew(false) })}>{renew.isPending ? "Making…" : "Yes, make a new link"}</button>
                <button type="button" className="btn outline sm" onClick={() => setConfirmNew(false)}>Keep this one</button>
              </>
            ) : (
              <button type="button" className="btn outline sm" onClick={() => setConfirmNew(true)}>Make a new link</button>
            )}
          </div>
        </div>
      </Card>

      <Card d={d + 60}>
        <CardHead title="When you can meet" sub="Times are in your time zone below" />
        <div className="wtp-pad ai-rep-form">
          <Field label="Time zone">
            <select value={draft.timezone} onChange={(e) => set("timezone", e.target.value)} aria-label="Time zone">
              {zoneOptions([draft.timezone]).map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}
            </select>
          </Field>
          <FieldGroup label="Days">
            <div className="ai-rep-days">
              {DAY_NAMES.map((label, day) => {
                const on = draft.workingDays.includes(day);
                return (
                  <button key={label} type="button" className={on ? "btn accent sm" : "btn outline sm"} aria-pressed={on} onClick={() => set("workingDays", on ? draft.workingDays.filter((x) => x !== day) : [...draft.workingDays, day].sort())}>
                    {label}
                  </button>
                );
              })}
            </div>
          </FieldGroup>
          <div className="ai-rep-grid">
            <Field label="From">
              <input type="time" value={draft.startTime} onChange={(e) => set("startTime", e.target.value)} aria-invalid={!windowOk} />
            </Field>
            <Field label="Until" hint={windowOk ? undefined : "Must be later than the start"}>
              <input type="time" value={draft.endTime} onChange={(e) => set("endTime", e.target.value)} aria-invalid={!windowOk} />
            </Field>
          </div>
          <div className="ai-rep-grid">
            <Field label="Meeting length (minutes)" hint={lengthOk ? minutesLabel(draft.meetingMinutes) : !lengthInRange ? "10 to 180" : `Longer than your hours (${minutesLabel(windowMinutes)}), so nobody could book`}>
              <input type="number" min={10} max={180} step={5} value={shown(draft.meetingMinutes)} onChange={(e) => set("meetingMinutes", num(e.target.value))} aria-invalid={!lengthOk} />
            </Field>
            <Field label="Break between meetings (minutes)" hint={bufferOk ? undefined : "0 to 120"}>
              <input type="number" min={0} max={120} step={5} value={shown(draft.bufferMinutes)} onChange={(e) => set("bufferMinutes", num(e.target.value))} aria-invalid={!bufferOk} />
            </Field>
          </div>
          <div className="ai-rep-grid">
            <Field label="Notice needed (hours)" hint={noticeOk ? "Nobody can book sooner than this" : "0 to 336"}>
              <input type="number" min={0} max={336} value={shown(draft.minNoticeHours)} onChange={(e) => set("minNoticeHours", num(e.target.value))} aria-invalid={!noticeOk} />
            </Field>
            <Field label="How far ahead (days)" hint={aheadOk ? undefined : "1 to 60"}>
              <input type="number" min={1} max={60} value={shown(draft.maxDaysAhead)} onChange={(e) => set("maxDaysAhead", num(e.target.value))} aria-invalid={!aheadOk} />
            </Field>
          </div>
          <Field label="Meeting name" hint={titleOk ? "Shown to the visitor, for example Intro call" : "1 to 80 characters"}>
            <input value={draft.meetingTitle} maxLength={80} onChange={(e) => set("meetingTitle", e.target.value)} aria-invalid={!titleOk} />
          </Field>
        </div>
        <div className="wtp-pad wtp-row">
          <button type="button" className="btn accent" disabled={!valid || !dirty || save.isPending} onClick={() => save.mutate(draft)}>{save.isPending ? "Saving…" : "Save availability"}</button>
          {dirty ? <button type="button" className="btn outline" onClick={() => stored && setDraft(stored)}>Undo changes</button> : null}
        </div>
      </Card>
    </div>
  );
}
