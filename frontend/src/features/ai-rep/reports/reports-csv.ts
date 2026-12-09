// CSV export of the Results tab. A cell that a spreadsheet could read as a formula (it starts with = + - @, a tab or a
// carriage return) gets a leading apostrophe, so nothing a lead typed (a product name, a company) can run in Excel.
import type { ResultsReport } from "./reports-service";

const FORMULA_START = /^[=+\-@\t\r]/;

/** One safe CSV cell: formula characters neutralised, quotes doubled, the cell quoted when it needs to be. */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  // Numbers are written as they are (a negative number is a number, not a formula); only text is neutralised.
  if (typeof value !== "number" && FORMULA_START.test(text)) text = `'${text}`;
  if (typeof value === "number" && !Number.isFinite(value)) text = "";
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const csvLine = (cells: unknown[]): string => cells.map(csvCell).join(",");

const pct = (r: number | null): string | number => (r === null ? "not measured" : Math.round(r * 1000) / 10);

/** The whole report as one CSV: a section per block, a blank line between them. */
export function buildResultsCsv(report: ResultsReport): string {
  const out: string[] = [];
  const section = (title: string, header: string[], rows: unknown[][]) => {
    if (out.length) out.push("");
    out.push(csvLine([title]));
    out.push(csvLine(header));
    for (const row of rows) out.push(csvLine(row));
  };
  out.push(csvLine(["AI Sales Rep results", `${report.range.from} to ${report.range.to}`, report.range.timezone]));
  section("Funnel", ["Stage", "Leads", "% of enrolled", "% of previous stage"], report.funnel.stages.map((s) => [s.label, s.count, pct(s.pctOfEnrolled), pct(s.pctOfPrevious)]));
  const c = report.channels;
  section(
    "Email",
    ["Sent", "Automatic replies", "Tracked", "Opened", "Open rate %", "Leads emailed", "Leads replied", "Reply rate %"],
    [[c.email.sent, c.email.autoReplies, c.email.tracked, c.email.opened, pct(c.email.openRate), c.email.leadsEmailed, c.email.leadsReplied, pct(c.email.replyRate)]],
  );
  section(
    "Calls",
    ["Placed", "Answered", "Answer rate %", "Average seconds", "Total minutes"],
    [[c.calls.placed, c.calls.answered, pct(c.calls.answerRate), c.calls.averageSeconds ?? "not measured", c.calls.totalMinutes]],
  );
  section("Call outcomes", ["Outcome", "Calls"], Object.entries(c.calls.outcomes).map(([k, v]) => [k, v]));
  section(
    "Messages",
    ["Channel", "Sent", "Delivered", "Failed", "Delivery rate %", "Leads messaged", "Leads replied", "Reply rate %"],
    (["sms", "whatsapp"] as const).map((k) => [k === "sms" ? "SMS" : "WhatsApp", c[k].sent, c[k].delivered, c[k].failed, pct(c[k].deliveryRate), c[k].leadsMessaged, c[k].leadsReplied, pct(c[k].replyRate)]),
  );
  section(
    "By product",
    ["Product", "Enrolled", "Contacted", "Replied", "Interested", "Meetings", "Reply rate %", "Interested rate %"],
    report.products.map((p) => [p.product ?? "(none chosen)", p.enrolled, p.contacted, p.replied, p.interested, p.meetings, pct(p.replyRate), pct(p.interestedRate)]),
  );
  section("By step", ["Channel", "Step", "Sent", "Replies", "Reply rate %"], report.steps.map((s) => [s.channel, s.step, s.sent, s.replies, pct(s.replyRate)]));
  section("Calls by hour (lead local time)", ["Hour", "Placed", "Answered", "Answer rate %"], report.time.byHour.filter((b) => b.placed > 0).map((b) => [b.hour, b.placed, b.answered, pct(b.answerRate)]));
  const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  section("Calls by weekday (lead local time)", ["Weekday", "Placed", "Answered", "Answer rate %"], report.time.byWeekday.filter((b) => b.placed > 0).map((b) => [days[b.weekday], b.placed, b.answered, pct(b.answerRate)]));
  section("Opt-outs", ["Channel", "Contacted", "Opted out", "Rate %", "Warning level %", "Above warning level"], report.optOuts.map((o) => [o.channel, o.contacted, o.optedOut, pct(o.rate), Math.round(o.threshold * 1000) / 10, o.warning ? "yes" : "no"]));
  section("Meetings", ["Booked", "Cancelled", "Booked on calls"], [[report.meetings.booked, report.meetings.cancelled, report.meetings.bookedOnCalls]]);
  section("Meetings by source", ["Source", "Meetings"], Object.entries(report.meetings.bySource).map(([k, v]) => [k, v]));
  section("Lookups during calls", ["Tool", "Used", "Answered"], report.callTools.byTool.map((t) => [t.tool, t.count, t.succeeded]));
  section(
    `Cost estimate (${report.cost.currency})`,
    ["Item", "Quantity", "Unit", "Price", "Amount"],
    [...report.cost.lines.map((l) => [l.label, l.quantity ?? "not measured", l.unit, l.price ?? "not entered", l.amount ?? "not measured"]), ["Total (estimate)", "", "", "", report.cost.total ?? "not measured"]],
  );
  section("Actions the AI took", ["Action", "Count"], [...report.timeSaved.breakdown.map((b) => [b.label, b.count]), ["Total", report.timeSaved.actions]]);
  return out.join("\r\n") + "\r\n";
}

export function csvFileName(report: Pick<ResultsReport, "range">): string {
  return `ai-sales-rep-results-${report.range.from}-to-${report.range.to}.csv`;
}

/** Starts the download in the browser (a Blob, no server round trip). */
export function downloadCsv(report: ResultsReport): void {
  const blob = new Blob(["﻿" + buildResultsCsv(report)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = csvFileName(report);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
