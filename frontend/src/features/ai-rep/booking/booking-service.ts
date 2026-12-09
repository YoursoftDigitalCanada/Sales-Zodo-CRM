// Meeting booking: the owner's availability and meetings (signed in), and the public booking page (no sign-in).
import api from "@/lib/axios";

export interface Availability {
  enabled: boolean;
  timezone: string;
  workingDays: number[];
  startTime: string;
  endTime: string;
  meetingMinutes: number;
  bufferMinutes: number;
  minNoticeHours: number;
  maxDaysAhead: number;
  meetingTitle: string;
  link: string;
}
export type AvailabilityPatch = Partial<Omit<Availability, "link">>;
export interface AvailabilityResponse {
  availability: Availability;
  bookingEnabled: boolean;
  /** Whether anyone in the workspace has switched booking hours on (the AI can only book on hours that are on). */
  workspaceHoursOn?: boolean;
  own: boolean;
  canManageTeam: boolean;
}

export type MeetingStatus = "BOOKED" | "CANCELLED";
export type MeetingSource = "LINK" | "EMAIL" | "SMS" | "WHATSAPP" | "OWNER" | "CALL";
export interface Meeting {
  id: string;
  startsAt: string;
  endsAt: string;
  status: MeetingStatus;
  source: MeetingSource;
  channel: "EMAIL" | "SMS" | "WHATSAPP" | null;
  guestName: string;
  guestEmail: string | null;
  guestPhone: string | null;
  note: string | null;
  leadId: string | null;
  leadName: string | null;
  ownerUserId: string;
  ownerName: string;
  rescheduledCount: number;
  cancelledBy: string | null;
  createdAt: string;
}
export type MeetingScope = "upcoming" | "past" | "all";
export interface TimeSlot {
  startsAt: string;
  endsAt: string;
}
export interface SlotsResponse {
  timezone: string;
  meetingMinutes?: number;
  slots: TimeSlot[];
}

const unwrap = (response: any) => response.data?.data ?? response.data;

export const bookingApi = {
  async availability(): Promise<AvailabilityResponse> {
    return unwrap(await api.get("/ai-rep/booking/availability"));
  },
  async saveAvailability(patch: AvailabilityPatch): Promise<{ availability: Availability }> {
    return unwrap(await api.put("/ai-rep/booking/availability", patch));
  },
  async regenerateLink(): Promise<{ availability: Availability }> {
    return unwrap(await api.post("/ai-rep/booking/availability/regenerate-link"));
  },
  async meetings(params: { scope?: MeetingScope; leadId?: string; limit?: number } = {}): Promise<Meeting[]> {
    const data = unwrap(await api.get("/ai-rep/booking/meetings", { params }));
    return Array.isArray(data) ? data : data?.meetings ?? [];
  },
  async cancel(id: string): Promise<{ meeting: Meeting }> {
    return unwrap(await api.post(`/ai-rep/booking/meetings/${encodeURIComponent(id)}/cancel`));
  },
  async slotsFor(id: string): Promise<SlotsResponse> {
    return unwrap(await api.get(`/ai-rep/booking/meetings/${encodeURIComponent(id)}/slots`));
  },
  async reschedule(id: string, startsAt: string): Promise<{ meeting: Meeting }> {
    return unwrap(await api.post(`/ai-rep/booking/meetings/${encodeURIComponent(id)}/reschedule`, { startsAt }));
  },
};

// ── Public page ────────────────────────────────────────────────────────────
export interface PublicPage {
  businessName: string;
  hostName: string;
  title: string;
  meetingMinutes: number;
  timezone: string;
}
export interface PublicMeeting extends PublicPage {
  guestName: string;
  startsAt: string;
  endsAt: string;
  status: MeetingStatus;
  canChange: boolean;
  bookingOpen: boolean;
  manageToken?: string;
}
export interface BookInput {
  startsAt: string;
  name: string;
  email: string;
  phone?: string;
  timezone?: string;
  note?: string;
  ref?: string;
}
/** An answer the page can act on: a taken time comes with other times. */
export class PublicBookingError extends Error {
  constructor(message: string, readonly code: string, readonly status: number, readonly alternatives: TimeSlot[] = []) {
    super(message);
  }
}

const base = (token: string) => `/public/booking/${encodeURIComponent(token)}`;
const manage = (token: string) => `/public/booking/manage/${encodeURIComponent(token)}`;

async function call<T>(run: () => Promise<any>): Promise<T> {
  try {
    return unwrap(await run());
  } catch (error: any) {
    const body = error?.response?.data;
    if (body && typeof body === "object" && error.response) {
      throw new PublicBookingError(body.message || "Something went wrong. Try again.", body.code || "ERROR", error.response.status, body.alternatives ?? []);
    }
    throw new PublicBookingError("Could not reach the server. Check your connection and try again.", "NETWORK", 0);
  }
}

export const publicBookingApi = {
  page: (token: string) => call<PublicPage>(() => api.get(base(token))),
  slots: (token: string, params: { tz?: string; from?: string } = {}) => call<SlotsResponse>(() => api.get(`${base(token)}/slots`, { params })),
  book: (token: string, input: BookInput) => call<PublicMeeting>(() => api.post(`${base(token)}/book`, input)),
  meeting: (token: string) => call<PublicMeeting>(() => api.get(manage(token))),
  meetingSlots: (token: string) => call<SlotsResponse>(() => api.get(`${manage(token)}/slots`)),
  move: (token: string, startsAt: string) => call<PublicMeeting>(() => api.post(`${manage(token)}/reschedule`, { startsAt })),
  cancel: (token: string) => call<PublicMeeting>(() => api.post(`${manage(token)}/cancel`)),
  icsUrl: (token: string) => `${String(api.defaults.baseURL || "/api/v1").replace(/\/+$/, "")}${manage(token)}/ics`,
};
