// A complete sample report for the screen and CSV tests.
import type { ResultsReport } from "./reports-service";

export function sampleReport(over: Partial<ResultsReport> = {}): ResultsReport {
  return {
    range: { from: "2026-12-01", to: "2026-12-07", timezone: "America/Toronto", days: 7 },
    funnel: {
      note: "Leads enrolled in the period.",
      stages: [
        { key: "enrolled", label: "Enrolled", count: 40, pctOfEnrolled: 1, pctOfPrevious: null },
        { key: "contacted", label: "Contacted", count: 30, pctOfEnrolled: 0.75, pctOfPrevious: 0.75 },
        { key: "replied", label: "Replied or answered", count: 12, pctOfEnrolled: 0.3, pctOfPrevious: 0.4 },
        { key: "interested", label: "Interested", count: 6, pctOfEnrolled: 0.15, pctOfPrevious: 0.5 },
        { key: "meetingBooked", label: "Meeting booked", count: 3, pctOfEnrolled: 0.075, pctOfPrevious: 0.5 },
        { key: "won", label: "Won", count: 1, pctOfEnrolled: 0.025, pctOfPrevious: 0.3333 },
      ],
    },
    channels: {
      email: { sent: 50, autoReplies: 4, tracked: 20, opened: 10, openRate: 0.5, leadsEmailed: 30, leadsReplied: 9, replyRate: 0.3 },
      calls: { placed: 10, answered: 4, answerRate: 0.4, averageSeconds: 95, totalMinutes: 7, outcomes: { INTERESTED: 2, NOT_INTERESTED: 1 } },
      sms: { sent: 0, delivered: 0, failed: 0, deliveryRate: null, leadsMessaged: 0, leadsReplied: 0, replyRate: null },
      whatsapp: { sent: 8, delivered: 6, failed: 1, deliveryRate: 0.75, leadsMessaged: 8, leadsReplied: 2, replyRate: 0.25 },
    },
    products: [
      { product: "Roof repair", enrolled: 25, contacted: 20, replied: 8, interested: 4, meetings: 2, replyRate: 0.4, interestedRate: 0.16 },
      { product: null, enrolled: 15, contacted: 10, replied: 4, interested: 2, meetings: 1, replyRate: 0.4, interestedRate: 0.1333 },
    ],
    steps: [
      { channel: "EMAIL", step: 1, sent: 30, replies: 6, replyRate: 0.2 },
      { channel: "EMAIL", step: 2, sent: 20, replies: 3, replyRate: 0.15 },
      { channel: "CALL", step: 1, sent: 10, replies: 4, replyRate: 0.4 },
    ],
    time: {
      byHour: Array.from({ length: 24 }, (_, hour) => ({ hour, placed: hour === 10 ? 6 : hour === 15 ? 4 : 0, answered: hour === 10 ? 3 : hour === 15 ? 1 : 0, answerRate: hour === 10 ? 0.5 : hour === 15 ? 0.25 : null })),
      byWeekday: Array.from({ length: 7 }, (_, weekday) => ({ weekday, placed: weekday === 4 ? 10 : 0, answered: weekday === 4 ? 4 : 0, answerRate: weekday === 4 ? 0.4 : null })),
    },
    optOuts: [
      { channel: "EMAIL", contacted: 30, optedOut: 3, rate: 0.1, threshold: 0.02, warning: true },
      { channel: "CALL", contacted: 10, optedOut: 0, rate: 0, threshold: 0.03, warning: false },
      { channel: "SMS", contacted: 0, optedOut: 0, rate: null, threshold: 0.03, warning: false },
      { channel: "WHATSAPP", contacted: 8, optedOut: 0, rate: 0, threshold: 0.03, warning: false },
    ],
    meetings: { booked: 3, cancelled: 1, bySource: { EMAIL: 1, CALL: 2 }, bookedOnCalls: 2 },
    callTools: { total: 5, succeeded: 4, byTool: [{ tool: "get_product_info", count: 3, succeeded: 3 }, { tool: "book_meeting", count: 2, succeeded: 1 }], followUps: 1 },
    cost: {
      estimate: true,
      currency: "USD",
      lines: [
        { key: "email", label: "Emails", quantity: 50, unit: "email", price: 0.01, amount: 0.5 },
        { key: "calls", label: "Calls", quantity: 7, unit: "minute", price: null, amount: null },
        { key: "tokens", label: "AI model tokens", quantity: null, unit: "token", price: null, amount: null },
      ],
      total: 0.5,
      tokens: null,
      note: "An estimate from the prices you entered.",
    },
    timeSaved: { actions: 80, breakdown: [{ key: "emails", label: "Emails written and sent", count: 50 }, { key: "calls", label: "Calls", count: 10 }] },
    ...over,
  };
}

export function emptyReport(): ResultsReport {
  const r = sampleReport();
  r.funnel.stages = r.funnel.stages.map((s) => ({ ...s, count: 0, pctOfEnrolled: null, pctOfPrevious: null }));
  r.channels.email = { sent: 0, autoReplies: 0, tracked: 0, opened: 0, openRate: null, leadsEmailed: 0, leadsReplied: 0, replyRate: null };
  r.channels.calls = { placed: 0, answered: 0, answerRate: null, averageSeconds: null, totalMinutes: 0, outcomes: {} };
  r.channels.whatsapp = { ...r.channels.sms };
  r.products = [];
  r.steps = [];
  r.meetings = { booked: 0, cancelled: 0, bySource: {}, bookedOnCalls: 0 };
  r.callTools = { total: 0, succeeded: 0, byTool: [], followUps: 0 };
  r.timeSaved = { actions: 0, breakdown: [] };
  return r;
}
