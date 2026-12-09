// The Results tab of the AI Sales Rep: what the AI did and what came of it, for a date range. Owner or admin only.
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardHead, Chip, Field, Modal, Segmented } from "@/components/planora/tpl/ui";
import { Bars, Funnel } from "@/components/planora/tpl/Charts";
import { Icon, TplAlert, TplEmpty, TplKpis, TplLoading } from "@/pages/workspace-tpl/parts";
import { useToast } from "@/components/ui/use-toast";
import { errorText } from "../ai-rep-format";
import { downloadCsv } from "./reports-csv";
import { channelName, countText, isEmptyReport, resultsKeys, durationText, hourText, moneyText, NOT_MEASURED, outcomeName, pctText, sourceName, toolName, WEEKDAYS } from "./reports-format";
import { reportsApi, type ReportSettings, type ResultsReport } from "./reports-service";

type Preset = "7" | "30" | "90" | "custom";
const PRESETS = [
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "custom", label: "Custom" },
];

function shiftDay(day: string, by: number): string | undefined {
  if (!DAY_RE.test(day)) return undefined;
  return new Date(Date.parse(`${day}T00:00:00Z`) + by * 86_400_000).toISOString().slice(0, 10);
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function Metric({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="ai-rep-metric">
      <span>{label}</span>
      <strong className={value === NOT_MEASURED ? "ai-rep-notmeasured" : undefined}>{value}</strong>
      {note ? <small>{note}</small> : null}
    </div>
  );
}

function PricesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const client = useQueryClient();
  const { toast } = useToast();
  const query = useQuery({ queryKey: resultsKeys.settings, queryFn: () => reportsApi.settings(), enabled: open, retry: false });
  const [draft, setDraft] = useState<ReportSettings | null>(null);
  useEffect(() => {
    if (query.data) setDraft(query.data);
  }, [query.data]);
  const save = useMutation({
    mutationFn: (s: ReportSettings) => reportsApi.saveSettings(s),
    onSuccess: () => {
      toast({ title: "Prices saved" });
      void client.invalidateQueries({ queryKey: ["ai-rep", "reports"] });
      onClose();
    },
    onError: (e) => toast({ title: "Could not save", description: errorText(e), variant: "destructive" }),
  });

  const price = (key: keyof ReportSettings["prices"], label: string, unit: string) => (
    <Field label={`${label} (${unit})`} hint="Leave empty if you do not want it counted">
      <input
        inputMode="decimal"
        value={draft?.prices[key] === null || draft?.prices[key] === undefined ? "" : String(draft.prices[key])}
        aria-label={`${label} price`}
        onChange={(e) => {
          const raw = e.target.value.trim();
          if (draft) setDraft({ ...draft, prices: { ...draft.prices, [key]: raw === "" ? null : Number(raw) } });
        }}
      />
    </Field>
  );
  const bad = (v: number | null | undefined) => v !== null && v !== undefined && (!Number.isFinite(v) || v < 0 || v > 100000);
  const pctOk = (v: number) => Number.isFinite(v) && v >= 0.001 && v <= 1;
  const valid = Boolean(draft) && /^[A-Za-z]{3}$/.test(draft!.currency) && !Object.values(draft!.prices).some(bad) && pctOk(draft!.warn.email) && pctOk(draft!.warn.message);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Prices and warning levels"
      sub="Used for the cost estimate and the opt-out warnings"
      icon="gear"
      footer={
        <>
          <button type="button" className="btn outline" onClick={onClose}>Cancel</button>
          <button type="button" className="btn accent" disabled={!valid || save.isPending} onClick={() => draft && save.mutate({ ...draft, currency: draft.currency.toUpperCase() })}>{save.isPending ? "Saving…" : "Save"}</button>
        </>
      }
    >
      {query.isError ? <TplAlert>Could not load the prices. {errorText(query.error)}</TplAlert> : null}
      {!draft && !query.isError ? <TplLoading label="Loading…" /> : null}
      {draft ? (
        <div className="ai-rep-form">
          <Field label="Currency" hint="A 3-letter code, for example USD">
            <input value={draft.currency} maxLength={3} aria-label="Currency" onChange={(e) => setDraft({ ...draft, currency: e.target.value.toUpperCase() })} />
          </Field>
          <div className="ai-rep-grid">
            {price("email", "Email", "per email")}
            {price("callMinute", "Calls", "per minute")}
            {price("sms", "SMS", "per message")}
            {price("whatsapp", "WhatsApp", "per message")}
          </div>
          <div className="ai-rep-grid">
            <Field label="Warn when email opt-outs pass (%)" hint="Default 2">
              <input inputMode="decimal" aria-label="Email warning level" value={String(Math.round(draft.warn.email * 1000) / 10)} onChange={(e) => setDraft({ ...draft, warn: { ...draft.warn, email: Number(e.target.value) / 100 } })} />
            </Field>
            <Field label="Warn when call and message opt-outs pass (%)" hint="Default 3">
              <input inputMode="decimal" aria-label="Message warning level" value={String(Math.round(draft.warn.message * 1000) / 10)} onChange={(e) => setDraft({ ...draft, warn: { ...draft.warn, message: Number(e.target.value) / 100 } })} />
            </Field>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}

const HIDDEN: React.CSSProperties = { position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" };

/** An answer-rate bar chart with its values written out for screen readers (the bars are plain shapes). Days or hours with no calls are left out, never drawn as 0%. */
function AnswerChart({ title, points }: { title: string; points: Array<{ label: string; rate: number | null; placed: number }> }) {
  const data = points.map((p) => ({ label: p.label, v: Math.round((p.rate ?? 0) * 100) }));
  return (
    <div>
      <strong>{title}</strong>
      <Bars data={data} height={150} format={(v: number) => `${v}% answered`} highlight={-1} />
      <table style={HIDDEN}>
        <caption>{title}: share of calls answered</caption>
        <thead><tr><th>Time</th><th>Calls</th><th>Answered</th></tr></thead>
        <tbody>{points.map((p) => <tr key={p.label}><td>{p.label}</td><td>{p.placed}</td><td>{pctText(p.rate)}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

export function ResultsTab() {
  const [preset, setPreset] = useState<Preset>("30");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [pricesOpen, setPricesOpen] = useState(false);

  const spanDays = DAY_RE.test(from) && DAY_RE.test(to) ? Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1 : 0;
  const tooLong = spanDays > 366;
  const customOk = DAY_RE.test(from) && DAY_RE.test(to) && from <= to && !tooLong;
  const params = useMemo(() => (preset === "custom" ? (customOk ? { from, to } : null) : { days: Number(preset) }), [preset, from, to, customOk]);
  const key = params ? JSON.stringify(params) : "none";
  const query = useQuery({
    queryKey: resultsKeys.results(key),
    queryFn: () => reportsApi.results(params!),
    enabled: params !== null,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const r = query.data;

  const filters = (
    <Card d={0}>
      <div className="wtp-pad wtp-row ai-rep-range">
        <Segmented items={PRESETS} value={preset} onChange={(v: Preset) => setPreset(v)} label="Period" />
        {preset === "custom" ? (
          <>
            <Field label="From">
              <input type="date" aria-label="From date" value={from} max={to || undefined} min={to ? shiftDay(to, -365) : undefined} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <Field label="To" hint={from && to && from > to ? "Must not be before the start" : tooLong ? "The period can be at most 366 days. Choose a shorter one." : undefined}>
              <input type="date" aria-label="To date" value={to} min={from || undefined} max={from ? shiftDay(from, 365) : undefined} onChange={(e) => setTo(e.target.value)} />
            </Field>
          </>
        ) : null}
        <span className="grow" />
        <button type="button" className="btn outline sm" onClick={() => setPricesOpen(true)}><Icon name="gear" size={14} /> Prices</button>
        <button type="button" className="btn accent sm" disabled={!r} onClick={() => r && downloadCsv(r)}><Icon name="download" size={14} /> Export CSV</button>
      </div>
    </Card>
  );

  let body;
  if (tooLong && preset === "custom") {
    body = <TplAlert tone="amber">That period is {spanDays} days. Results cover at most 366 days at a time, so choose a shorter period.</TplAlert>;
  } else if (params === null) {
    body = <TplEmpty icon="calendar" title="Choose the dates" body="Pick a start and an end date to see the results." />;
  } else if (query.isLoading) {
    body = <TplLoading label="Counting the results…" />;
  } else if (query.isError || !r) {
    body = (
      <TplAlert action={<button type="button" className="btn soft sm" onClick={() => void query.refetch()}>Try again</button>}>
        Could not load the results. {errorText(query.error)}
      </TplAlert>
    );
  } else if (isEmptyReport(r)) {
    body = <TplEmpty icon="chart" title="Nothing happened in this period" body={`No leads were enrolled and the AI took no action between ${r.range.from} and ${r.range.to}. Try a longer period.`} />;
  } else {
    body = <ResultsBody r={r} />;
  }

  return (
    <div className="wtp-stack" data-testid="results-tab">
      {filters}
      {r ? <small className="ai-rep-range-note">{r.range.from} to {r.range.to} · {r.range.days} day{r.range.days === 1 ? "" : "s"} · times in {r.range.timezone.replace(/_/g, " ")}</small> : null}
      {body}
      <PricesModal open={pricesOpen} onClose={() => setPricesOpen(false)} />
    </div>
  );
}

function ResultsBody({ r }: { r: ResultsReport }) {
  const c = r.channels;
  const stages = r.funnel.stages;
  const get = (k: string) => stages.find((s) => s.key === k);
  const tiles = [
    { id: "enrolled", label: "Leads enrolled", value: get("enrolled")?.count ?? 0, icon: "users", tone: "accent" },
    { id: "replied", label: "Replied or answered", value: get("replied")?.count ?? 0, icon: "mail", tone: "accent", note: pctText(get("replied")?.pctOfEnrolled ?? null) + " of enrolled" },
    { id: "meetings", label: "Meetings booked", value: get("meetingBooked")?.count ?? 0, icon: "calendar", tone: "green", note: `${r.meetings.bookedOnCalls} on calls` },
    { id: "actions", label: "Actions the AI took", value: r.timeSaved.actions, icon: "sparkle", tone: "green", note: "emails, calls, messages, meetings" },
  ];
  const warnings = r.optOuts.filter((o) => o.warning);
  const hours = r.time.byHour;
  const days = r.time.byWeekday;
  const anyCalls = c.calls.placed > 0;
  const sentSteps = r.steps.filter((s) => s.sent > 0);

  return (
    <>
      <TplKpis tiles={tiles} cols={4} />
      {warnings.length ? (
        <TplAlert tone="amber">
          Opt-outs are above the warning level for {warnings.map((w) => `${channelName(w.channel)} (${pctText(w.rate)}, limit ${pctText(w.threshold)})`).join(", ")}. Look at the wording and who you contact.
        </TplAlert>
      ) : null}

      <Card d={60} data-testid="results-funnel">
        <CardHead title="Funnel" sub={r.funnel.note} />
        <div className="wtp-pad">
          <Funnel data={stages.map((s) => ({ label: s.label, v: s.count }))} />
          <div className="ai-rep-scroll"><table className="ai-rep-table">
            <thead><tr><th>Stage</th><th>Leads</th><th>Of enrolled</th><th>Of previous stage</th></tr></thead>
            <tbody>
              {stages.map((s) => (
                <tr key={s.key}><td>{s.label}</td><td>{countText(s.count)}</td><td>{pctText(s.pctOfEnrolled)}</td><td>{s.key === "enrolled" ? "—" : pctText(s.pctOfPrevious)}</td></tr>
              ))}
            </tbody>
          </table></div>
        </div>
      </Card>

      <div className="ai-rep-cards">
        <Card d={100} data-testid="results-email">
          <CardHead title="Email" sub="Sent in the period" />
          <div className="wtp-pad ai-rep-metrics">
            <Metric label="Sent" value={countText(c.email.sent)} note={`${countText(c.email.autoReplies)} automatic replies`} />
            <Metric label="Open rate" value={pctText(c.email.openRate)} note={c.email.tracked > 0 ? `${c.email.opened} of ${c.email.tracked} tracked` : "No tracked emails"} />
            <Metric label="Reply rate" value={pctText(c.email.replyRate)} note={`${c.email.leadsReplied} of ${c.email.leadsEmailed} leads`} />
          </div>
        </Card>
        <Card d={140} data-testid="results-calls">
          <CardHead title="Calls" sub="Calls that reached a result" />
          <div className="wtp-pad ai-rep-metrics">
            <Metric label="Placed" value={countText(c.calls.placed)} />
            <Metric label="Answer rate" value={pctText(c.calls.answerRate)} note={`${c.calls.answered} answered`} />
            <Metric label="Average length" value={durationText(c.calls.averageSeconds)} note={`${c.calls.totalMinutes} min in all`} />
          </div>
          {Object.keys(c.calls.outcomes).length ? (
            <ul className="wtp-list wtp-pad">
              {Object.entries(c.calls.outcomes).map(([k, v]) => (
                <li key={k} className="wtp-item"><span>{outcomeName(k)}</span><strong>{v}</strong></li>
              ))}
            </ul>
          ) : null}
        </Card>
        <Card d={180} data-testid="results-messages">
          <CardHead title="Messages" sub="SMS and WhatsApp" />
          <div className="wtp-pad ai-rep-metrics">
            {(["sms", "whatsapp"] as const).map((k) => (
              <div key={k} className="ai-rep-metric-group">
                <strong>{k === "sms" ? "SMS" : "WhatsApp"}</strong>
                <Metric label="Sent" value={countText(c[k].sent)} />
                <Metric label="Delivery rate" value={pctText(c[k].deliveryRate)} />
                <Metric label="Reply rate" value={pctText(c[k].replyRate)} note={`${c[k].leadsReplied} of ${c[k].leadsMessaged} leads`} />
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card d={220} data-testid="results-products">
        <CardHead title="By product pitched" sub="Leads enrolled in the period, by the product the AI chose" />
        {r.products.length === 0 ? (
          <div className="wtp-pad"><TplEmpty icon="note" title="No products yet" body="Products show here once leads are enrolled." /></div>
        ) : (
          <div className="wtp-pad ai-rep-scroll">
            <table className="ai-rep-table">
              <thead><tr><th>Product</th><th>Enrolled</th><th>Contacted</th><th>Reply rate</th><th>Interested</th><th>Meetings</th></tr></thead>
              <tbody>
                {r.products.map((p, i) => (
                  <tr key={`${p.product ?? "none"}-${i}`}>
                    <td>{p.product ?? "No product chosen"}</td><td>{p.enrolled}</td><td>{p.contacted}</td><td>{pctText(p.replyRate)}</td><td>{p.interested} ({pctText(p.interestedRate)})</td><td>{p.meetings}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card d={260} data-testid="results-steps">
        <CardHead title="Which step gets the replies" sub="Each reply is credited to the message or call just before it" />
        <div className="wtp-pad">
          {sentSteps.length === 0 ? (
            <TplEmpty icon="send" title="No steps yet" body="Steps show here once the AI has contacted leads in this period." />
          ) : (
            <>
              <Bars data={sentSteps.map((s) => ({ label: `${channelName(s.channel)} ${s.step}`, v: s.replies }))} height={160} format={(v: number) => `${v} replies`} highlight={-1} />
              <div className="ai-rep-scroll"><table className="ai-rep-table">
                <thead><tr><th>Step</th><th>Sent</th><th>Replies</th><th>Reply rate</th></tr></thead>
                <tbody>
                  {sentSteps.map((s) => (
                    <tr key={`${s.channel}-${s.step}`}><td>{channelName(s.channel)} {s.step}</td><td>{s.sent}</td><td>{s.replies}</td><td>{pctText(s.replyRate)}</td></tr>
                  ))}
                </tbody>
              </table></div>
            </>
          )}
        </div>
      </Card>

      <Card d={300} data-testid="results-time">
        <CardHead title="When calls are answered" sub="In the lead's own local time" />
        <div className="wtp-pad">
          {!anyCalls ? (
            <TplEmpty icon="clock" title="No calls yet" body="The best hours show here once the AI has called leads." />
          ) : (
            <div className="ai-rep-cards">
              <AnswerChart title="By hour of day" points={hours.filter((h) => h.placed > 0).map((h) => ({ label: hourText(h.hour), rate: h.answerRate, placed: h.placed }))} />
              <AnswerChart title="By weekday" points={days.filter((d) => d.placed > 0 && d.answerRate !== null).map((d) => ({ label: WEEKDAYS[d.weekday], rate: d.answerRate, placed: d.placed }))} />
            </div>
          )}
        </div>
      </Card>

      <Card d={340} data-testid="results-optouts">
        <CardHead title="Opt-outs" sub="Leads who asked to stop, as a share of the leads contacted" />
        <div className="wtp-pad ai-rep-scroll">
          <table className="ai-rep-table">
            <thead><tr><th>Channel</th><th>Contacted</th><th>Opted out</th><th>Rate</th><th>Warning level</th><th /></tr></thead>
            <tbody>
              {r.optOuts.map((o) => (
                <tr key={o.channel}>
                  <td>{channelName(o.channel)}</td><td>{o.contacted}</td><td>{o.optedOut}</td><td>{pctText(o.rate)}</td><td>{pctText(o.threshold)}</td>
                  <td>{o.warning ? <Chip tone="red">Above the level</Chip> : o.rate === null ? <Chip tone="muted">No contacts</Chip> : <Chip tone="green">OK</Chip>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="ai-rep-cards">
        <Card d={380} data-testid="results-meetings">
          <CardHead title="Meetings" sub="Booked in the period" />
          <div className="wtp-pad ai-rep-metrics">
            <Metric label="Booked" value={countText(r.meetings.booked)} />
            <Metric label="Cancelled" value={countText(r.meetings.cancelled)} />
          </div>
          {Object.keys(r.meetings.bySource).length ? (
            <ul className="wtp-list wtp-pad">
              {Object.entries(r.meetings.bySource).map(([k, v]) => <li key={k} className="wtp-item"><span>{sourceName(k)}</span><strong>{v}</strong></li>)}
            </ul>
          ) : null}
        </Card>
        <Card d={420} data-testid="results-tools">
          <CardHead title="Lookups during calls" sub="What the AI checked while talking" />
          {r.callTools.total === 0 ? (
            <div className="wtp-pad"><TplEmpty icon="search" title="None in this period" /></div>
          ) : (
            <ul className="wtp-list wtp-pad">
              {r.callTools.byTool.map((t) => <li key={t.tool} className="wtp-item"><span>{toolName(t.tool)}</span><strong>{t.succeeded} of {t.count}</strong></li>)}
              {r.callTools.followUps > 0 ? <li className="wtp-item"><span>Needed a person to follow up</span><strong>{r.callTools.followUps}</strong></li> : null}
            </ul>
          )}
        </Card>
      </div>

      <Card d={460} data-testid="results-cost">
        <CardHead title="Cost estimate" sub="An estimate, not an invoice">
          <Chip tone="amber">Estimate</Chip>
        </CardHead>
        <div className="wtp-pad ai-rep-scroll">
          <table className="ai-rep-table">
            <thead><tr><th>Item</th><th>Quantity</th><th>Price</th><th>Amount</th></tr></thead>
            <tbody>
              {r.cost.lines.map((l) => (
                <tr key={l.key}>
                  <td>{l.label}</td>
                  <td>{l.quantity === null ? NOT_MEASURED : `${countText(l.quantity)} ${l.unit}${l.quantity === 1 ? "" : "s"}`}</td>
                  <td>{l.price === null ? (l.key === "tokens" ? NOT_MEASURED : "Not entered") : moneyText(l.price, r.cost.currency)}</td>
                  <td>{l.amount === null && l.price === null && l.quantity !== null && l.key !== "tokens" ? "Add a price" : moneyText(l.amount, r.cost.currency)}</td>
                </tr>
              ))}
              <tr><td><strong>Total (estimate)</strong></td><td /><td /><td><strong>{moneyText(r.cost.total, r.cost.currency)}</strong></td></tr>
            </tbody>
          </table>
          <small>{r.cost.note}</small>
        </div>
      </Card>

      <Card d={500} data-testid="results-saved">
        <CardHead title="Work the AI did" sub={`${r.timeSaved.actions} actions in the period`} />
        <ul className="wtp-list wtp-pad">
          {r.timeSaved.breakdown.filter((b) => b.count > 0).map((b) => <li key={b.key} className="wtp-item"><span>{b.label}</span><strong>{b.count}</strong></li>)}
        </ul>
      </Card>
    </>
  );
}
