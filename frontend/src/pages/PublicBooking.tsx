// The public booking page (no sign-in): pick a free time, enter your details, get a confirmation. The same page, in
// "manage" mode, lets the person who booked move or cancel their meeting. Phone first: one column, large tap targets.
import { FormEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  PublicBookingError,
  publicBookingApi,
  type PublicMeeting,
  type PublicPage,
  type SlotsResponse,
  type TimeSlot,
} from "@/features/ai-rep/booking/booking-service";
import { browserZone, dateTimeLabel, dayLabel, dayShort, groupByDay, minutesLabel, timeLabel, validZone, zoneName, zoneOptions } from "@/features/ai-rep/booking/booking-format";

type Mode = "book" | "manage";

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="page-shell" data-testid="public-booking">
      <div className="mx-auto w-full max-w-xl px-3 py-6 sm:py-10">{children}</div>
    </main>
  );
}

function Panel({ children }: { children: React.ReactNode }) {
  return <section className="rounded-2xl border border-border/60 bg-card p-4 shadow-sm sm:p-6">{children}</section>;
}

function Notice({ tone = "error", children, action }: { tone?: "error" | "info"; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl p-3 text-sm ${tone === "error" ? "bg-destructive/10 text-destructive" : "bg-muted text-foreground"}`}>
      <span>{children}</span>
      {action}
    </div>
  );
}

function Unavailable({ message }: { message: string }) {
  return (
    <Shell>
      <Panel>
        <h1 className="text-xl font-bold text-foreground">This page is not available</h1>
        <p className="mt-2 text-sm text-muted-foreground">{message}</p>
      </Panel>
    </Shell>
  );
}

const fail = (error: unknown): string => (error instanceof PublicBookingError ? error.message : "Something went wrong. Try again.");

export default function PublicBookingPage({ mode }: { mode: Mode }) {
  const { token = "" } = useParams();
  return mode === "manage" ? <ManageView token={token} /> : <BookView token={token} />;
}

// ── Pick a time ────────────────────────────────────────────────────────────
/**
 * Free times. `enabled` false waits (e.g. until the guest opens "Pick another time"); `zoneDependent`
 * false stops a reload on every time-zone change when the server ignores the zone.
 */
function useSlots(load: (zone: string) => Promise<SlotsResponse>, zone: string, { enabled = true, zoneDependent = true }: { enabled?: boolean; zoneDependent?: boolean } = {}) {
  const [data, setData] = useState<SlotsResponse | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(enabled);
  const zoneRef = useRef(zone);
  zoneRef.current = zone;
  const zoneKey = zoneDependent ? zone : "";
  const run = useCallback(() => {
    setLoading(true);
    setError("");
    load(zoneKey || zoneRef.current)
      .then((r) => setData(r))
      .catch((e) => setError(fail(e)))
      .finally(() => setLoading(false));
  }, [load, zoneKey]);
  useEffect(() => {
    if (enabled) run();
  }, [enabled, run]);
  return { data, error, loading, reload: run, replace: (slots: TimeSlot[]) => setData((d) => (d ? { ...d, slots } : { timezone: zone, slots })) };
}

function TimePicker({ slots, zone, picked, onPick }: { slots: TimeSlot[]; zone: string; picked: TimeSlot | null; onPick: (slot: TimeSlot) => void }) {
  const days = useMemo(() => groupByDay(slots, zone), [slots, zone]);
  const [dayKey, setDayKey] = useState<string>("");
  const current = days.find((d) => d.key === dayKey) ?? days[0];
  const baseId = useId();
  if (!current) return null;
  const tabId = (key: string) => `${baseId}-tab-${key}`;
  const panelId = `${baseId}-panel`;
  return (
    <div>
      <div
        className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2"
        role="tablist"
        aria-label="Days with free times"
        onKeyDown={(e) => {
          const keys: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1 };
          const index = days.findIndex((d) => d.key === current.key);
          let next = index;
          if (e.key in keys) next = Math.min(days.length - 1, Math.max(0, index + keys[e.key]));
          else if (e.key === "Home") next = 0;
          else if (e.key === "End") next = days.length - 1;
          else return;
          e.preventDefault();
          const list = e.currentTarget;
          setDayKey(days[next].key);
          requestAnimationFrame(() => (list.querySelectorAll('[role="tab"]')[next] as HTMLElement | undefined)?.focus());
        }}
      >
        {days.map((d) => {
          const s = dayShort(d.iso, zone);
          const active = d.key === current.key;
          return (
            <button key={d.key} id={tabId(d.key)} type="button" role="tab" aria-selected={active} aria-controls={panelId} tabIndex={active ? 0 : -1} onClick={() => setDayKey(d.key)} className={`min-h-14 min-w-16 shrink-0 rounded-xl px-3 py-2 text-center text-sm font-semibold ${active ? "bg-pl-accent text-white" : "bg-muted text-foreground"}`}>
              <span className="block text-xs font-medium opacity-80">{s.weekday}</span>
              <span className="block text-base">{s.day}</span>
              <span className="block text-xs font-medium opacity-80">{s.month}</span>
            </button>
          );
        })}
      </div>
      <div id={panelId} role="tabpanel" aria-labelledby={tabId(current.key)}>
      <p className="mt-3 text-sm font-semibold text-foreground">{dayLabel(current.iso, zone)}</p>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {current.slots.map((s) => (
          <button key={s.startsAt} type="button" aria-pressed={picked?.startsAt === s.startsAt} onClick={() => onPick(s)} className={`min-h-11 rounded-xl px-3 text-sm font-semibold ${picked?.startsAt === s.startsAt ? "bg-pl-accent text-white" : "bg-card text-foreground shadow-[inset_0_0_0_1.5px_var(--pl-line-2)]"}`}>
            {timeLabel(s.startsAt, zone)}
          </button>
        ))}
      </div>
      </div>
    </div>
  );
}

function ZonePicker({ zone, onChange, extra }: { zone: string; onChange: (z: string) => void; extra?: string }) {
  return (
    <div className="mt-3">
      <Label htmlFor="booking-zone">Times shown in</Label>
      <select id="booking-zone" value={zone} onChange={(e) => onChange(e.target.value)} className="mt-1 h-11 w-full rounded-xl border border-border bg-card px-3 text-sm">
        {zoneOptions([zone, extra]).map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}
      </select>
    </div>
  );
}

// ── Book ───────────────────────────────────────────────────────────────────
function BookView({ token }: { token: string }) {
  const [search] = useSearchParams();
  const ref = search.get("ref") || undefined;
  const [page, setPage] = useState<PublicPage | null>(null);
  const [pageError, setPageError] = useState<PublicBookingError | null>(null);
  const [zone, setZone] = useState(browserZone());
  const [picked, setPicked] = useState<TimeSlot | null>(null);
  const [form, setForm] = useState({ name: "", email: "", phone: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<PublicMeeting | null>(null);

  useEffect(() => {
    publicBookingApi.page(token).then(setPage).catch((e) => setPageError(e instanceof PublicBookingError ? e : new PublicBookingError(fail(e), "ERROR", 0)));
  }, [token]);

  const load = useCallback((z: string) => publicBookingApi.slots(token, { tz: z }), [token]);
  const slots = useSlots(load, zone);
  const list = slots.data?.slots ?? [];

  if (pageError) return <Unavailable message={pageError.status === 404 ? "This booking link is not available. Ask the person who sent it for a new one." : pageError.message} />;
  if (!page) return <Shell><Panel><p role="status" className="text-sm text-muted-foreground">Loading…</p></Panel></Shell>;

  if (done) {
    return (
      <Shell>
        <Panel>
          <h1 className="text-xl font-bold text-foreground">You are booked</h1>
          <p className="mt-2 text-sm text-foreground">{page.title} with {page.hostName || page.businessName}</p>
          <p className="mt-1 text-base font-semibold text-foreground" data-testid="booked-time">{dateTimeLabel(done.startsAt, zone)} <span className="text-sm font-normal text-muted-foreground">{zoneName(done.startsAt, zone)}</span></p>
          <p className="mt-3 text-sm text-muted-foreground">A confirmation is on its way to {form.email}.</p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            {done.manageToken ? <Button asChild variant="outline" size="lg"><a href={publicBookingApi.icsUrl(done.manageToken)}>Add to calendar</a></Button> : null}
            {done.manageToken ? <Button asChild variant="outline" size="lg"><a href={`/book/manage/${encodeURIComponent(done.manageToken)}`}>Change or cancel</a></Button> : null}
          </div>
        </Panel>
      </Shell>
    );
  }

  const valid = form.name.trim().length > 0 && /^\S+@\S+\.\S+$/.test(form.email.trim());
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!picked || !valid || busy) return;
    setBusy(true);
    setError("");
    try {
      const meeting = await publicBookingApi.book(token, { startsAt: picked.startsAt, name: form.name.trim(), email: form.email.trim(), ...(form.phone.trim() ? { phone: form.phone.trim() } : {}), ...(form.note.trim() ? { note: form.note.trim() } : {}), timezone: validZone(zone) ?? undefined, ref });
      setDone(meeting);
    } catch (e) {
      if (e instanceof PublicBookingError && e.code === "SLOT_TAKEN") {
        slots.replace(e.alternatives);
        setPicked(null);
        setError("That time was just taken. Please pick another.");
      } else setError(fail(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell>
      <Panel>
        <p className="text-sm font-medium text-muted-foreground">{page.businessName}</p>
        <h1 className="mt-1 text-xl font-bold text-foreground">{page.title}{page.hostName ? ` with ${page.hostName}` : ""}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{minutesLabel(page.meetingMinutes)}</p>
        <ZonePicker zone={zone} onChange={(z) => { setZone(z); setPicked(null); }} extra={page.timezone} />

        <div className="mt-4">
          {slots.loading ? <p role="status" className="text-sm text-muted-foreground">Finding free times…</p> : null}
          {slots.error ? <Notice action={<Button type="button" size="sm" variant="outline" onClick={slots.reload}>Try again</Button>}>Could not load the free times. {slots.error}</Notice> : null}
          {!slots.loading && !slots.error && list.length === 0 ? <Notice tone="info">There are no free times right now. Please check back later.</Notice> : null}
          {!slots.loading && list.length > 0 ? <TimePicker slots={list} zone={zone} picked={picked} onPick={(s) => { setPicked(s); setError(""); }} /> : null}
        </div>

        {error ? <Notice>{error}</Notice> : null}

        {picked ? (
          <form onSubmit={submit} className="mt-5 space-y-3" aria-label="Your details">
            <p className="text-sm font-semibold text-foreground">{dateTimeLabel(picked.startsAt, zone)} {zoneName(picked.startsAt, zone)}</p>
            <div>
              <Label htmlFor="bk-name">Your name</Label>
              <Input id="bk-name" required maxLength={120} autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="h-11" />
            </div>
            <div>
              <Label htmlFor="bk-email">Email</Label>
              <Input id="bk-email" required type="email" maxLength={254} autoComplete="email" inputMode="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="h-11" />
            </div>
            <div>
              <Label htmlFor="bk-phone">Phone (optional)</Label>
              <Input id="bk-phone" type="tel" maxLength={40} autoComplete="tel" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="h-11" />
            </div>
            <div>
              <Label htmlFor="bk-note">Anything we should know? (optional)</Label>
              <Textarea id="bk-note" maxLength={1000} rows={3} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </div>
            <Button type="submit" size="lg" className="w-full" disabled={!valid || busy}>{busy ? "Booking…" : "Confirm booking"}</Button>
          </form>
        ) : null}
      </Panel>
    </Shell>
  );
}

// ── Change or cancel ───────────────────────────────────────────────────────
function ManageView({ token }: { token: string }) {
  const [meeting, setMeeting] = useState<PublicMeeting | null>(null);
  const [loadError, setLoadError] = useState<PublicBookingError | null>(null);
  const [zone, setZone] = useState(browserZone());
  const [moving, setMoving] = useState(false);
  const [picked, setPicked] = useState<TimeSlot | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    publicBookingApi.meeting(token).then(setMeeting).catch((e) => setLoadError(e instanceof PublicBookingError ? e : new PublicBookingError(fail(e), "ERROR", 0)));
  }, [token]);

  const load = useCallback(() => publicBookingApi.meetingSlots(token), [token]);
  // Only fetched once the guest asks to move, and not again on a zone change (these slots ignore the zone).
  const slots = useSlots(load, zone, { enabled: moving, zoneDependent: false });

  if (loadError) return <Unavailable message={loadError.status === 404 ? "This link is not valid. Use the link in your confirmation message." : loadError.message} />;
  if (!meeting) return <Shell><Panel><p role="status" className="text-sm text-muted-foreground">Loading…</p></Panel></Shell>;

  const cancelled = meeting.status === "CANCELLED";
  const move = async () => {
    if (!picked || busy) return;
    setBusy(true);
    setError("");
    try {
      setMeeting(await publicBookingApi.move(token, picked.startsAt));
      setMoving(false);
      setPicked(null);
      setNotice("Your meeting was moved. A new confirmation is on its way.");
    } catch (e) {
      if (e instanceof PublicBookingError && e.code === "SLOT_TAKEN") {
        slots.replace(e.alternatives);
        setPicked(null);
        setError("That time was just taken. Please pick another.");
      } else setError(fail(e));
    } finally {
      setBusy(false);
    }
  };
  const cancel = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      setMeeting(await publicBookingApi.cancel(token));
      setConfirmCancel(false);
      setNotice("Your meeting was cancelled.");
    } catch (e) {
      setError(fail(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell>
      <Panel>
        <p className="text-sm font-medium text-muted-foreground">{meeting.businessName}</p>
        <h1 className="mt-1 text-xl font-bold text-foreground">{cancelled ? "Meeting cancelled" : "Your meeting"}</h1>
        <p className="mt-2 text-sm text-foreground">{meeting.title}{meeting.hostName ? ` with ${meeting.hostName}` : ""}</p>
        <p className={`mt-1 text-base font-semibold ${cancelled ? "text-muted-foreground line-through" : "text-foreground"}`} data-testid="meeting-time">
          {dateTimeLabel(meeting.startsAt, zone)} <span className="text-sm font-normal text-muted-foreground">{zoneName(meeting.startsAt, zone)}</span>
        </p>
        <ZonePicker zone={zone} onChange={setZone} extra={meeting.timezone} />
        {notice ? <Notice tone="info">{notice}</Notice> : null}
        {error ? <Notice>{error}</Notice> : null}

        {!cancelled && !meeting.canChange ? <Notice tone="info">This meeting has already started, so it can no longer be changed here.</Notice> : null}

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <Button asChild variant="outline" size="lg"><a href={publicBookingApi.icsUrl(token)}>{cancelled ? "Download cancellation" : "Add to calendar"}</a></Button>
          {meeting.canChange && meeting.bookingOpen ? <Button type="button" variant="outline" size="lg" onClick={() => { setMoving((m) => !m); setPicked(null); setNotice(""); setError(""); }}>{moving ? "Keep this time" : "Pick another time"}</Button> : null}
          {meeting.canChange && !confirmCancel ? <Button type="button" variant="outline" size="lg" onClick={() => { setConfirmCancel(true); setNotice(""); setError(""); }}>Cancel meeting</Button> : null}
        </div>
        {meeting.canChange && !meeting.bookingOpen ? <p className="mt-3 text-sm text-muted-foreground">New times are not being offered right now. You can still cancel.</p> : null}

        {confirmCancel ? (
          <Notice action={
            <span className="flex gap-2">
              <Button type="button" size="sm" disabled={busy} onClick={() => void cancel()}>{busy ? "Cancelling…" : "Yes, cancel it"}</Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setConfirmCancel(false)}>Keep it</Button>
            </span>
          }>Cancel this meeting?</Notice>
        ) : null}

        {moving ? (
          <div className="mt-5">
            {slots.loading ? <p role="status" className="text-sm text-muted-foreground">Finding free times…</p> : null}
            {slots.error ? <Notice action={<Button type="button" size="sm" variant="outline" onClick={slots.reload}>Try again</Button>}>Could not load the free times. {slots.error}</Notice> : null}
            {!slots.loading && !slots.error && (slots.data?.slots.length ?? 0) === 0 ? <Notice tone="info">There are no other free times right now.</Notice> : null}
            {slots.data && slots.data.slots.length > 0 ? <TimePicker slots={slots.data.slots} zone={zone} picked={picked} onPick={setPicked} /> : null}
            {picked ? <Button type="button" size="lg" className="mt-4 w-full" disabled={busy} onClick={() => void move()}>{busy ? "Moving…" : `Move to ${dateTimeLabel(picked.startsAt, zone)}`}</Button> : null}
          </div>
        ) : null}
      </Panel>
    </Shell>
  );
}
