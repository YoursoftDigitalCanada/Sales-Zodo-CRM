// The Results tab data: one report for a date range, and the prices behind the cost estimate. Owner or admin only.
import api from "@/lib/axios";

export type Rate = number | null; // 0..1, or null when it cannot be measured ("not measured")

export interface FunnelStage {
  key: "enrolled" | "contacted" | "replied" | "interested" | "meetingBooked" | "won";
  label: string;
  count: number;
  pctOfEnrolled: Rate;
  pctOfPrevious: Rate;
}
export interface ProductRow {
  product: string | null;
  enrolled: number;
  contacted: number;
  replied: number;
  interested: number;
  meetings: number;
  replyRate: Rate;
  interestedRate: Rate;
}
export interface StepRow {
  channel: string;
  step: number;
  sent: number;
  replies: number;
  replyRate: Rate;
}
export interface TimeBucket {
  placed: number;
  answered: number;
  answerRate: Rate;
}
export interface MessageStats {
  sent: number;
  delivered: number;
  failed: number;
  deliveryRate: Rate;
  leadsMessaged: number;
  leadsReplied: number;
  replyRate: Rate;
}
export type OptOutChannel = "EMAIL" | "CALL" | "SMS" | "WHATSAPP";
export interface ResultsReport {
  range: { from: string; to: string; timezone: string; days: number };
  funnel: { stages: FunnelStage[]; note: string };
  channels: {
    email: { sent: number; autoReplies: number; tracked: number; opened: number; openRate: Rate; leadsEmailed: number; leadsReplied: number; replyRate: Rate };
    calls: { placed: number; answered: number; answerRate: Rate; averageSeconds: number | null; totalMinutes: number; outcomes: Record<string, number> };
    sms: MessageStats;
    whatsapp: MessageStats;
  };
  products: ProductRow[];
  steps: StepRow[];
  time: { byHour: Array<TimeBucket & { hour: number }>; byWeekday: Array<TimeBucket & { weekday: number }> };
  optOuts: Array<{ channel: OptOutChannel; contacted: number; optedOut: number; rate: Rate; threshold: number; warning: boolean }>;
  meetings: { booked: number; cancelled: number; bySource: Record<string, number>; bookedOnCalls: number };
  callTools: { total: number; succeeded: number; byTool: Array<{ tool: string; count: number; succeeded: number }>; followUps: number };
  cost: {
    estimate: true;
    currency: string;
    lines: Array<{ key: string; label: string; quantity: number | null; unit: string; price: number | null; amount: number | null }>;
    total: number | null;
    tokens: null;
    note: string;
  };
  timeSaved: { actions: number; breakdown: Array<{ key: string; label: string; count: number }> };
}

export interface ReportSettings {
  currency: string;
  prices: { email: number | null; callMinute: number | null; sms: number | null; whatsapp: number | null };
  warn: { email: number; message: number };
}

const unwrap = (response: any) => response.data?.data || response.data;

export const reportsApi = {
  async results(range: { from?: string; to?: string; days?: number } = {}): Promise<ResultsReport> {
    return unwrap(await api.get("/ai-rep/reports/results", { params: range }));
  },
  async settings(): Promise<ReportSettings> {
    return unwrap(await api.get("/ai-rep/reports/settings")).settings;
  },
  async saveSettings(settings: ReportSettings): Promise<ReportSettings> {
    return unwrap(await api.put("/ai-rep/reports/settings", settings)).settings;
  },
};
