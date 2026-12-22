// src/pages/Calendar.tsx
//
// Calendar and Meetings. A copy of the Planora template's Calendar page
// (template-reference/src/pages/Calendar.jsx) fed by the CRM calendar API.
// CRM features the template has no part for (day view, search and priority
// filters, schedule alerts, focus time, analytics, the full event form) live in
// template-styled extras: a Segmented option, a Popover, side cards and an
// analytics row.

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import "./calendar-planora.css";
import { useToast } from "@/components/ui/use-toast";
import AddressAutocompleteInput from "@/components/address/AddressAutocompleteInput";
import {
  createCalendarEvent,
  deleteCalendarEvent,
  getAllCalendarEvents,
  getCalendarEventById,
  type CalendarApiSurface,
  updateCalendarEvent,
} from "@/features/calendar";
import { getEmployees } from "@/features/users";
import { getAllClients, loadAllPages } from "@/features/clients/services/clients-service";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import api from "@/lib/axios";
import Icon from "@/components/planora/tpl/Icon";
import {
  Avatar,
  AvatarStack,
  Card,
  CardHead,
  Chip,
  CountUp,
  Delta,
  Drawer,
  Empty,
  Field,
  Menu,
  Modal,
  PageHead,
  Popover,
  Ring,
  SearchInput,
  Segmented,
  Select,
  Toggle,
} from "@/components/planora/tpl/ui";
import { Bars, Donut } from "@/components/planora/tpl/Charts";
import {
  DAYS,
  DAYS_LONG,
  MONTHS,
  MONTHS_LONG,
  addDays,
  ampm,
  ampmShort,
  cx,
  fromIsoDay,
  hhmm,
  isoDay,
  sameDay,
  startOfDay,
  startOfWeek,
} from "@/components/planora/tpl/format";
import { useNow } from "@/components/planora/tpl/hooks";
import { hueFrom } from "@/components/planora/utils";
import { loadFailureMessage } from "@/lib/load-error";

// ============================================
// TYPES
// ============================================

interface CalendarEvent {
  id: string;
  title: string;
  description?: string;
  start: Date;
  end: Date;
  allDay: boolean;
  type: "meeting" | "task" | "reminder" | "event" | "holiday" | "personal";
  category: string;
  color: string;
  location?: string;
  meetingLink?: string;
  attendees?: Attendee[];
  reminders?: Reminder[];
  attending?: "Yes" | "No" | "Maybe";
  referenceDoctype?: "CRM Lead" | "CRM Deal" | "CRM Organization" | "Contact" | "";
  referenceDocname?: string;
  recurrence?: RecurrenceRule;
  status: "scheduled" | "completed" | "cancelled";
  priority: "low" | "medium" | "high";
  createdBy: string;
  isPrivate: boolean;
  attachments?: string[];
  notes?: string;
  leadId?: string;
  clientId?: string;
}

interface Attendee {
  id: string;
  name: string;
  email: string;
  avatar?: string;
  status: "pending" | "accepted" | "declined" | "tentative";
}

interface Reminder {
  id: string;
  type: "notification" | "email";
  time: number; // minutes before event
}

interface RecurrenceRule {
  frequency: "daily" | "weekly" | "monthly" | "yearly";
  interval: number;
  endDate?: Date;
  daysOfWeek?: number[];
}

interface EventCategory {
  id: string;
  name: string;
  /** Saved with new events (the API stores a colour per event). */
  color: string;
  /** How the category shows on the page: a template token. */
  tone: string;
  icon: string;
}

// ============================================
// CONSTANTS
// ============================================

const eventCategories: EventCategory[] = [
  { id: "work", name: "Work", color: "#3B82F6", tone: "var(--accent)", icon: "briefcase" },
  { id: "meeting", name: "Meeting", color: "#8B5CF6", tone: "var(--blue)", icon: "users" },
  { id: "personal", name: "Personal", color: "#10B981", tone: "var(--green)", icon: "user" },
  { id: "client", name: "Client", color: "#F59E0B", tone: "var(--red)", icon: "building" },
  { id: "deadline", name: "Deadline", color: "#EF4444", tone: "var(--amber)", icon: "target" },
  { id: "holiday", name: "Holiday", color: "#EC4899", tone: "var(--pink)", icon: "gift" },
  { id: "travel", name: "Travel", color: "#5b4bd5", tone: "var(--teal)", icon: "globe" },
  { id: "training", name: "Training", color: "#84CC16", tone: "var(--c5)", icon: "star" },
];

const eventColors = [
  { id: "blue", color: "#3B82F6", name: "Blue" },
  { id: "purple", color: "#8B5CF6", name: "Purple" },
  { id: "green", color: "#10B981", name: "Green" },
  { id: "yellow", color: "#F59E0B", name: "Yellow" },
  { id: "red", color: "#EF4444", name: "Red" },
  { id: "pink", color: "#EC4899", name: "Pink" },
  { id: "teal", color: "#6637F4", name: "Teal" },
  { id: "orange", color: "#F97316", name: "Orange" },
];

const VIEWS = [
  { value: "month", label: "Month", icon: "grid" },
  { value: "week", label: "Week", icon: "board" },
  { value: "day", label: "Day", icon: "clock" },
  { value: "agenda", label: "Agenda", icon: "list" },
];
type ViewMode = "month" | "week" | "day" | "agenda";

const PRIORITIES = [
  { value: "all", label: "All" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
];

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Calendar event ids are UUIDs; the API rejects anything else with 422. */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const H0 = 8;
const H1 = 19;
const ROW = 52;
/** A working day, as the CRM has always counted focus time. */
const WORKDAY_H = 8;
const WEEK_TARGET_H = WORKDAY_H * 5;
const NAV_STAGGER = 0.32;

const toBackendEventType = (event: Partial<CalendarEvent>) => {
  if (event.type === "meeting") return "MEETING";
  if (event.type === "task") return "TASK";
  if (event.type === "reminder") return "REMINDER";
  if (event.type === "holiday") return "OUT_OF_OFFICE";
  if (event.type === "personal" && event.category === "travel") return "OUT_OF_OFFICE";
  if (event.category === "holiday" || event.category === "travel") return "OUT_OF_OFFICE";
  return "OTHER";
};

const fromBackendEventType = (eventType?: string | null, category?: string | null): CalendarEvent["type"] => {
  const normalizedType = String(eventType || "").toUpperCase();
  const normalizedCategory = String(category || "").toLowerCase();
  if (normalizedType === "MEETING" || normalizedType === "CALL") return "meeting";
  if (normalizedType === "TASK") return "task";
  if (normalizedType === "REMINDER") return "reminder";
  if (normalizedType === "OUT_OF_OFFICE") {
    return normalizedCategory === "holiday" ? "holiday" : "personal";
  }
  if (normalizedCategory === "holiday") return "holiday";
  if (normalizedCategory === "personal" || normalizedCategory === "travel") return "personal";
  return "event";
};

// ============================================
// HELPERS
// ============================================

const categoryOf = (id: string): EventCategory => eventCategories.find((c) => c.id === id) || eventCategories[0];
const isMeeting = (e: CalendarEvent) => e.type === "meeting" || e.category === "meeting";
const minutesOfDate = (d: Date) => d.getHours() * 60 + d.getMinutes();
/** Minutes after the start day's midnight; an event running past midnight ends at 24:00. */
const endMinutes = (e: CalendarEvent) => (sameDay(e.start, e.end) ? minutesOfDate(e.end) : 24 * 60);
/** Every day (yyyy-mm-dd) an event covers; an end at exactly midnight does not count the next day. */
const eventDays = (e: CalendarEvent): string[] => {
  const first = startOfDay(e.start);
  let last = startOfDay(e.end);
  if (last > first && e.end.getTime() === last.getTime() && !e.allDay) last = addDays(last, -1);
  const days: string[] = [];
  for (let d = first; d <= last && days.length < 366; d = addDays(d, 1)) days.push(isoDay(d));
  return days.length ? days : [isoDay(e.start)];
};
/**
 * A meeting link as an absolute URL. "meet.google.com/x" gets https:// so it does not open as a
 * page inside the CRM. Returns null for something that is not a web address.
 */
const normalizeMeetingLink = (raw: string | undefined | null): string | null => {
  const value = String(raw ?? "").trim();
  if (!value) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname.includes(".") && url.hostname !== "localhost") return null;
    return url.toString();
  } catch {
    return null;
  }
};
const lenH = (e: CalendarEvent) => (e.allDay ? 0 : Math.max(0, e.end.getTime() - e.start.getTime()) / 3600000);
const byStart = (a: CalendarEvent, b: CalendarEvent) => a.start.getTime() - b.start.getTime();
const timeRange = (e: CalendarEvent) => (e.allDay ? "All day" : `${ampm(hhmm(e.start))} – ${ampm(hhmm(e.end))}`);
const people = (list?: Attendee[]) => (list ?? []).map((a) => ({ id: a.id, name: a.name, hue: hueFrom(a.name) }));
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const formatDuration = (start: Date, end: Date): string => {
  const diffMins = Math.round((end.getTime() - start.getTime()) / 60000);
  if (diffMins < 60) return `${diffMins}m`;
  const hours = Math.floor(diffMins / 60);
  const mins = diffMins % 60;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
};

/** Side-by-side lanes for events that overlap in the week view. */
function layout(list: CalendarEvent[]) {
  const lanes: number[] = [];
  const placed = list.map((e) => {
    const s = minutesOfDate(e.start);
    let lane = lanes.findIndex((end) => end <= s);
    if (lane === -1) lane = lanes.length;
    lanes[lane] = endMinutes(e);
    return { e, lane };
  });
  return placed.map((p) => ({ ...p, lanes: Math.max(1, lanes.length) }));
}

/** Keeps a template Modal/Drawer mounted long enough to play its exit animation. */
function useMounted(open: boolean, ms = 320) {
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      return undefined;
    }
    const t = window.setTimeout(() => setMounted(false), ms);
    return () => window.clearTimeout(t);
  }, [open, ms]);
  return mounted || open;
}

// ============================================
// ONE EVENT ROW (side panel + agenda)
// ============================================

/** Stands in for a numbers card when events did not load, so nothing reads as a free, healthy schedule. */
function LoadFailed({ label }: { label: string }) {
  return (
    <div role="status" className="cl-free">
      <span>
        <Icon name="info" size={18} />
      </span>
      <p>
        <strong>—</strong>
        Couldn't load {label.toLowerCase()}s, so these numbers are unknown.
      </p>
    </div>
  );
}

type RowActions = {
  open: (e: CalendarEvent) => void;
  edit?: (e: CalendarEvent) => void;
  reschedule?: (e: CalendarEvent) => void;
  duplicate?: (e: CalendarEvent) => void;
  remove?: (e: CalendarEvent) => void;
};

function EventRow({ e, i = 0, actions }: { e: CalendarEvent; i?: number; actions: RowActions }) {
  const cat = categoryOf(e.category);
  const items: any[] = [];
  if (e.meetingLink) items.push({ label: "Join call", icon: "video", run: () => window.open(normalizeMeetingLink(e.meetingLink) || e.meetingLink, "_blank", "noopener,noreferrer") });
  items.push({ label: "View details", icon: "eye", run: () => actions.open(e) });
  if (actions.edit) items.push({ label: "Edit", icon: "edit", run: () => actions.edit(e) });
  if (actions.reschedule) items.push({ label: "Reschedule", icon: "clock", run: () => actions.reschedule(e) });
  if (actions.duplicate) items.push({ label: "Duplicate", icon: "copy", run: () => actions.duplicate(e) });
  if (actions.remove) items.push("divider", { label: "Delete", icon: "trash", tone: "danger", run: () => actions.remove(e) });
  return (
    <div
      className="cl-ev"
      style={{ "--tc": cat.tone, "--i": i }}
      role="button"
      tabIndex={0}
      onClick={() => actions.open(e)}
      onKeyDown={(ev) => {
        if (ev.target === ev.currentTarget && (ev.key === "Enter" || ev.key === " ")) {
          ev.preventDefault();
          actions.open(e);
        }
      }}
      aria-label={`${e.title}, ${timeRange(e)}`}
    >
      <span className="cl-ev-ic">
        <Icon name={cat.icon} size={18} />
      </span>
      <div className="cl-ev-main">
        <strong>{e.title}</strong>
        <small>
          {timeRange(e)}
          {e.location ? ` · ${e.location}` : ""}
        </small>
        <div className="cl-ev-foot">
          <AvatarStack people={people(e.attendees)} size={24} max={4} />
          <span className="cl-ev-tag">
            <i /> {cat.name}
            {e.priority === "high" ? " · High priority" : ""}
          </span>
        </div>
      </div>
      <Menu icon="dotsV" items={items} />
    </div>
  );
}

// ============================================
// EVENT FORM (create + edit)
// ============================================

type FormState = {
  title: string;
  description: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  allDay: boolean;
  category: string;
  color: string;
  location: string;
  meetingLink: string;
  attending: CalendarEvent["attending"];
  referenceDoctype: CalendarEvent["referenceDoctype"];
  referenceDocname: string;
  priority: CalendarEvent["priority"];
  isPrivate: boolean;
  notes: string;
  leadId: string;
  clientId: string;
};

const blankForm = (date: Date, meetingOnly: boolean): FormState => ({
  title: "",
  description: "",
  startDate: isoDay(date),
  startTime: "09:00",
  endDate: isoDay(date),
  endTime: "10:00",
  allDay: false,
  category: meetingOnly ? "meeting" : "work",
  color: meetingOnly ? "hsl(var(--primary))" : "hsl(var(--info))",
  location: "",
  meetingLink: "",
  attending: "Yes",
  referenceDoctype: "",
  referenceDocname: "",
  priority: "medium",
  isPrivate: false,
  notes: "",
  leadId: "",
  clientId: "",
});

const formFromEvent = (event: CalendarEvent): FormState => ({
  title: event.title,
  description: event.description || "",
  startDate: isoDay(event.start),
  startTime: hhmm(event.start),
  endDate: isoDay(event.end),
  endTime: hhmm(event.end),
  allDay: event.allDay,
  category: event.category,
  color: event.color,
  location: event.location || "",
  meetingLink: event.meetingLink || "",
  attending: event.attending || "Yes",
  referenceDoctype: event.referenceDoctype || "",
  referenceDocname: event.referenceDocname || "",
  priority: event.priority,
  isPrivate: event.isPrivate,
  notes: event.notes || "",
  leadId: event.leadId || "",
  clientId: event.clientId || "",
});

type LinkedRecord = { id: string; name: string; email: string };
const PICKER_LIMIT = 50;

/**
 * Linked lead / customer picker. Loads every record (not just the first page), keeps records
 * without an email (they just get no invitation), and has a search box so long lists stay usable.
 * A linked record that is not in the list still shows, so editing never looks unlinked.
 */
function RecordPicker({
  label,
  noun,
  records,
  loading,
  value,
  onChange,
}: {
  label: string;
  noun: string;
  records: LinkedRecord[];
  loading: boolean;
  value: string;
  onChange: (value: string) => void;
}) {
  const [search, setSearch] = useState("");
  const q = search.trim().toLowerCase();
  const matches = records.filter((r) => !q || r.name.toLowerCase().includes(q) || r.email.toLowerCase().includes(q));
  const shown = matches.slice(0, PICKER_LIMIT);
  const current = value ? records.find((r) => r.id === value) : undefined;
  const optionLabel = (r: LinkedRecord) => (r.email ? `${r.name} · ${r.email}` : `${r.name} · no email`);
  const options = [
    { value: "none", label: `No ${noun}` },
    ...(value && !shown.some((r) => r.id === value) ? [{ value, label: current ? optionLabel(current) : loading ? "Loading…" : `Linked ${noun} (${value})` }] : []),
    ...shown.map((r) => ({ value: r.id, label: optionLabel(r) })),
  ];
  const hint = loading
    ? `Loading ${noun}s…`
    : matches.length > shown.length
      ? `Showing ${shown.length} of ${matches.length}. Search to find others.`
      : q && !matches.length
        ? `No ${noun}s match.`
        : current && !current.email
          ? `This ${noun} has no email, so no invitation is sent to them.`
          : null;
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <SearchInput className="cl-people-search" value={search} onChange={setSearch} placeholder={`Search ${noun}s…`} label={`Search ${noun}s`} />
      <Select block label={label} value={value || "none"} options={options} onChange={(v: string) => onChange(v === "none" ? "" : v)} />
      {hint ? <small className="field-hint">{hint}</small> : null}
    </div>
  );
}

/** Display name for a contact record, or "" when it has none. */
function contactDisplayName(contact: Record<string, unknown> | null | undefined): string {
  if (!contact) return "";
  const text = (key: string) => (typeof contact[key] === "string" ? (contact[key] as string).trim() : "");
  return text("contactName") || [text("firstName"), text("lastName")].filter(Boolean).join(" ") || text("name") || text("email");
}

/**
 * Calendar links store a contact by ID (like deals do), but people should see the name.
 * Looks the contact up once; returns "" while loading, when not found, or for other types.
 */
function useReferenceContactName(doctype: string, docname: string): string {
  const [names, setNames] = useState<Record<string, string>>({});
  const id = doctype === "Contact" ? docname.trim() : "";
  useEffect(() => {
    if (!id || id in names) return undefined;
    let cancelled = false;
    api
      .get(`/contacts/${encodeURIComponent(id)}`)
      .then((response) => {
        const record = (response.data?.data || response.data) as Record<string, unknown>;
        if (!cancelled) setNames((current) => ({ ...current, [id]: contactDisplayName(record) }));
      })
      .catch(() => {
        // Not an ID (a typed name) or no access: keep showing what was entered.
        if (!cancelled) setNames((current) => ({ ...current, [id]: "" }));
      });
    return () => {
      cancelled = true;
    };
  }, [id, names]);
  return id ? names[id] || "" : "";
}

function EventFormModal({
  open,
  onClose,
  event,
  date,
  defaultCategory,
  onSubmit,
  meetingOnly = false,
  copyOf = null,
  prefill = null,
}: {
  open: boolean;
  /** Fields to fill in on a new event, e.g. from a "Schedule meeting" link on a contact. */
  prefill?: Partial<FormState> | null;
  onClose: () => void;
  event: CalendarEvent | null;
  /** Prefill a new event from this one (Duplicate). Nothing is saved until the user submits. */
  copyOf?: CalendarEvent | null;
  date: Date;
  defaultCategory: string;
  onSubmit: (data: Partial<CalendarEvent>) => Promise<boolean>;
  meetingOnly?: boolean;
}) {
  const noun = meetingOnly ? "Meeting" : "Event";
  const [initialForm] = useState<FormState>(() => {
    if (event) return formFromEvent(event);
    if (copyOf) return { ...formFromEvent(copyOf), title: `${copyOf.title} (copy)` };
    const blank = { ...blankForm(date, meetingOnly), ...(prefill || {}) };
    if (meetingOnly || defaultCategory === "work") return blank;
    return { ...blank, category: defaultCategory, color: categoryOf(defaultCategory).color };
  });
  const [form, setForm] = useState<FormState>(initialForm);
  const referenceContactName = useReferenceContactName(form.referenceDoctype || "", form.referenceDocname);
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [initialAttendees] = useState<Attendee[]>(() => (event ?? copyOf)?.attendees ?? []);
  const [selectedAttendees, setSelectedAttendees] = useState<Attendee[]>(initialAttendees);
  const [teamMembers, setTeamMembers] = useState<Attendee[]>([]);
  const [linkedLeads, setLinkedLeads] = useState<LinkedRecord[]>([]);
  const [linkedClients, setLinkedClients] = useState<LinkedRecord[]>([]);
  const [leadsLoading, setLeadsLoading] = useState(true);
  const [clientsLoading, setClientsLoading] = useState(true);
  const [searchAttendee, setSearchAttendee] = useState("");
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  useEffect(() => {
    getEmployees({ limit: 200 })
      .then((employees: any[]) => {
        setTeamMembers(
          employees.map((emp: any) => ({
            id: emp.id,
            name: `${emp.user?.firstName || ""} ${emp.user?.lastName || ""}`.trim() || emp.email || "Employee",
            email: emp.user?.email || emp.email || "",
            avatar: emp.user?.profileImage || undefined,
            status: "pending" as const,
          })),
        );
      })
      .catch(() => setTeamMembers([]));
    loadAllPages<Record<string, unknown>>("/leads")
      .then(({ items: leads }) =>
        setLinkedLeads(
          leads.map((lead) => ({
            id: String(lead.id),
            name: `${String(lead.firstName || "")} ${String(lead.lastName || "")}`.trim() || String(lead.email || "Lead"),
            email: String(lead.email || ""),
          })),
        ),
      )
      .catch(() => setLinkedLeads([]))
      .finally(() => setLeadsLoading(false));
    getAllClients()
      .then((clients) =>
        setLinkedClients(
          clients
            .filter((client) => client.id || client.Id)
            .map((client) => ({
              id: String(client.id || client.Id),
              name: String(client.clientName || client.name || "Client"),
              email: String(client.primaryEmail || ""),
            })),
        ),
      )
      .catch(() => setLinkedClients([]))
      .finally(() => setClientsLoading(false));
  }, []);

  const start = new Date(`${form.startDate}T${form.allDay ? "00:00" : form.startTime}`);
  const end = new Date(`${form.endDate}T${form.allDay ? "23:59" : form.endTime}`);
  const badStart = !form.startDate || Number.isNaN(start.getTime());
  const badRange = !badStart && !(end.getTime() > start.getTime());
  const meetingLink = normalizeMeetingLink(form.meetingLink);
  const badLink = Boolean(form.meetingLink.trim()) && !meetingLink;
  const dirty =
    JSON.stringify(form) !== JSON.stringify(initialForm) ||
    selectedAttendees.map((a) => a.id).join() !== initialAttendees.map((a) => a.id).join();

  const shake = (el: Element | null) =>
    el?.closest(".modal")?.animate(
      [{ transform: "translateX(0)" }, { transform: "translateX(-8px)" }, { transform: "translateX(7px)" }, { transform: "translateX(-4px)" }, { transform: "translateX(0)" }],
      { duration: 360, easing: "ease-out" },
    );

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (saving) return;
    if (!form.title.trim() || badStart || badRange || badLink) {
      setTried(true);
      shake(e.currentTarget);
      return;
    }
    setSaving(true);
    setSaveError(null);
    let ok = false;
    try {
      ok = await onSubmit({
      title: form.title.trim(),
      description: form.description,
      start,
      end,
      allDay: form.allDay,
      category: form.category,
      color: form.color,
      location: form.location,
      meetingLink: meetingLink ?? "",
      attending: form.attending,
      referenceDoctype: form.referenceDoctype,
      referenceDocname: form.referenceDocname.trim(),
      priority: form.priority,
      isPrivate: form.isPrivate,
      notes: form.notes,
      attendees: selectedAttendees,
      leadId: form.leadId,
      clientId: form.clientId,
      type: meetingOnly || form.category === "meeting" ? "meeting" : "event",
      status: "scheduled",
      });
    } catch {
      ok = false;
    } finally {
      setSaving(false);
    }
    // Close only after the save succeeds; on failure keep the form (and the user's input) open.
    if (ok) onClose();
    else setSaveError(`The ${noun.toLowerCase()} could not be saved. Your changes are still here — try again.`);
  };

  const toggleAttendee = (attendee: Attendee) =>
    setSelectedAttendees((prev) => (prev.find((a) => a.id === attendee.id) ? prev.filter((a) => a.id !== attendee.id) : [...prev, { ...attendee, status: "pending" }]));

  const query = searchAttendee.trim().toLowerCase();
  const available = teamMembers.filter((m) => !query || m.name.toLowerCase().includes(query) || m.email.toLowerCase().includes(query));

  return (
    <Modal
      open={open}
      onClose={onClose}
      dirty={dirty && !saving}
      title={event ? `Edit ${noun.toLowerCase()}` : `New ${noun.toLowerCase()}`}
      sub={event ? `Update ${noun.toLowerCase()} details` : `Add a new ${noun.toLowerCase()} to your schedule`}
      icon="calendar"
      width={600}
    >
      <form className="form" onSubmit={submit} id="cl-event-form" noValidate>
        <Field
          label={
            <>
              {noun} title <span aria-hidden="true">*</span>
            </>
          }
          hint={tried && !form.title.trim() ? "Add a title" : null}
        >
          <input
            className={cx("input", tried && !form.title.trim() && "invalid")}
            value={form.title}
            onChange={(e) => set("title", e.target.value)}
            placeholder={`e.g. ${meetingOnly ? "Discovery call with a new lead" : "Quarterly pipeline review"}`}
            autoFocus
            required
            aria-required="true"
          />
        </Field>
        <Field label="Description">
          <textarea className="input" rows={2} value={form.description} onChange={(e) => set("description", e.target.value)} placeholder="Add a description…" />
        </Field>
        <div className="cl-switch">
          <span>
            <strong>All-day {noun.toLowerCase()}</strong>
            <small>No start or end time</small>
          </span>
          <Toggle on={form.allDay} onChange={(v: boolean) => set("allDay", v)} label="All-day" />
        </div>
        <div className="field-row">
          <Field label="Start date" hint={tried && badStart ? "Pick a start date" : null}>
            <input className={cx("input", tried && badStart && "invalid")} type="date" value={form.startDate} onChange={(e) => set("startDate", e.target.value)} />
          </Field>
          {!form.allDay ? (
            <Field label="Starts">
              <input className="input" type="time" value={form.startTime} onChange={(e) => set("startTime", e.target.value)} />
            </Field>
          ) : null}
        </div>
        <div className="field-row">
          <Field label="End date" hint={tried && badRange && form.allDay ? "Must be on or after the start" : null}>
            <input className={cx("input", tried && badRange && form.allDay && "invalid")} type="date" value={form.endDate} onChange={(e) => set("endDate", e.target.value)} />
          </Field>
          {!form.allDay ? (
            <Field label="Ends" hint={tried && badRange ? "Must be after the start" : null}>
              <input className={cx("input", tried && badRange && "invalid")} type="time" value={form.endTime} onChange={(e) => set("endTime", e.target.value)} />
            </Field>
          ) : null}
        </div>
        <div className="field-row">
          <div className="field">
            <span className="field-label">Category</span>
            <Select
              block
              label="Category"
              value={form.category}
              options={eventCategories.map((c) => ({ value: c.id, label: c.name, icon: c.icon }))}
              onChange={(v: string) => setForm((f) => ({ ...f, category: v, color: categoryOf(v).color || f.color }))}
            />
          </div>
          <div className="field">
            <span className="field-label">Colour</span>
            <div className="cl-swatches">
              {eventColors.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={cx("cl-swatch", form.color === c.color && "on")}
                  style={{ background: c.color }}
                  onClick={() => set("color", c.color)}
                  aria-label={c.name}
                  aria-pressed={form.color === c.color}
                />
              ))}
            </div>
          </div>
        </div>
        <div className="field">
          <span className="field-label">Location</span>
          <AddressAutocompleteInput
            value={form.location}
            onValueChange={(value) => set("location", value)}
            onSelectAddress={(details) => setForm((prev) => ({ ...prev, location: details.formattedAddress || details.addressLine1 || prev.location }))}
            placeholder="Office, address or phone…"
            className="input cl-addr"
          />
        </div>
        <Field label="Meeting link" hint={tried && badLink ? "Enter a web address, e.g. https://meet.google.com/abc-defg-hij" : null}>
          <input
            className={cx("input", tried && badLink && "invalid")}
            type="url"
            inputMode="url"
            value={form.meetingLink}
            onChange={(e) => set("meetingLink", e.target.value)}
            onBlur={() => {
              const fixed = normalizeMeetingLink(form.meetingLink);
              if (fixed && fixed !== form.meetingLink.trim()) set("meetingLink", fixed);
            }}
            placeholder="https://meet.google.com/…"
          />
        </Field>
        <div className="field-row">
          <div className="field">
            <span className="field-label">Attending</span>
            <Segmented items={["Yes", "Maybe", "No"]} value={form.attending || "Yes"} onChange={(v: CalendarEvent["attending"]) => set("attending", v)} label="Attending" />
          </div>
          <div className="field">
            <span className="field-label">Priority</span>
            <Segmented
              items={[
                { value: "low", label: "Low" },
                { value: "medium", label: "Medium" },
                { value: "high", label: "High" },
              ]}
              value={form.priority}
              onChange={(v: CalendarEvent["priority"]) => set("priority", v)}
              label="Priority"
            />
          </div>
        </div>
        <div className="field-row">
          <div className="field">
            <span className="field-label">Reference type</span>
            <Select
              block
              label="Reference type"
              value={form.referenceDoctype || "none"}
              options={[
                { value: "none", label: "No reference" },
                { value: "CRM Lead", label: "Lead" },
                { value: "CRM Deal", label: "Deal" },
                { value: "CRM Organization", label: "Organization" },
                { value: "Contact", label: "Contact" },
              ]}
              onChange={(v: string) => set("referenceDoctype", (v === "none" ? "" : v) as CalendarEvent["referenceDoctype"])}
            />
          </div>
          <Field
            label="Reference record"
            hint={form.referenceDoctype ? "The record's ID (from its page address) or its name. To link a lead or customer, use the pickers below." : "Choose a reference type first."}
          >
            <input
              className="input"
              value={referenceContactName || form.referenceDocname}
              title={referenceContactName ? `Contact ID ${form.referenceDocname}` : undefined}
              onChange={(e) => set("referenceDocname", e.target.value)}
              placeholder={form.referenceDoctype ? `${form.referenceDoctype.replace(/^CRM /, "")} ID or name` : "No reference"}
              disabled={!form.referenceDoctype && !form.referenceDocname}
            />
          </Field>
        </div>
        <div className="field-row">
          <RecordPicker label="Linked lead" noun="lead" records={linkedLeads} loading={leadsLoading} value={form.leadId} onChange={(v) => set("leadId", v)} />
          <RecordPicker label="Linked customer" noun="customer" records={linkedClients} loading={clientsLoading} value={form.clientId} onChange={(v) => set("clientId", v)} />
        </div>
        <div className="field">
          <span className="field-label">Team attendees</span>
          <small className="field-hint">Confirmation emails go to you, selected teammates, and linked leads or customers.</small>
          <SearchInput className="cl-people-search" value={searchAttendee} onChange={setSearchAttendee} placeholder="Search team members…" />
          <div className="pick-people">
            {available.map((m) => {
              const on = selectedAttendees.some((a) => a.id === m.id);
              return (
                <button key={m.id} type="button" className={cx("pick-person", on && "on")} onClick={() => toggleAttendee(m)} aria-pressed={on} title={m.email}>
                  <Avatar name={m.name} hue={hueFrom(m.name)} size={28} />
                  <span>{m.name}</span>
                </button>
              );
            })}
            {selectedAttendees
              .filter((a) => !teamMembers.some((m) => m.id === a.id))
              .map((a) => (
                <button key={a.id} type="button" className="pick-person on" onClick={() => toggleAttendee(a)} aria-pressed title={a.email}>
                  <Avatar name={a.name} hue={hueFrom(a.name)} size={28} />
                  <span>{a.name}</span>
                </button>
              ))}
            {!available.length ? <p className="cl-people-empty">{teamMembers.length ? "No team members match." : "No team members to add."}</p> : null}
          </div>
        </div>
        <div className="cl-switch">
          <span>
            <strong>Private {noun.toLowerCase()}</strong>
            <small>Only you can see this {noun.toLowerCase()}</small>
          </span>
          <Toggle on={form.isPrivate} onChange={(v: boolean) => set("isPrivate", v)} label="Private" />
        </div>
        <Field label="Notes">
          <textarea className="input" rows={2} value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Add any additional notes…" />
        </Field>
      </form>
      {saveError ? (
        <p role="alert" style={{ color: "var(--red, #dc2626)", fontSize: 13, margin: "8px 0 0" }}>
          {saveError}
        </p>
      ) : null}
      <footer className="modal-foot flush">
        <button type="button" className="btn ghost" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" form="cl-event-form" className="btn accent" disabled={saving} aria-busy={saving}>
          <Icon name={event ? "check" : "calendar"} size={17} stroke={event ? 2.4 : 1.8} /> {saving ? "Saving…" : event ? `Update ${noun.toLowerCase()}` : `Create ${noun.toLowerCase()}`}
        </button>
      </footer>
    </Modal>
  );
}

// ============================================
// RESCHEDULE (template RescheduleModal)
// ============================================

const SLOTS = ["09:00", "10:30", "13:00", "14:30", "16:00", "17:30"];

function RescheduleModal({ open, onClose, event, onSave }: { open: boolean; onClose: () => void; event: CalendarEvent; onSave: (start: Date, end: Date) => Promise<boolean> }) {
  const [date, setDate] = useState(isoDay(event.start));
  const [start, setStart] = useState(hhmm(event.start));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const len = event.end.getTime() - event.start.getTime();
  const candidate = new Date(`${date}T${event.allDay ? "00:00" : start || "invalid"}`);
  const invalid = !date || (!event.allDay && !start) || Number.isNaN(candidate.getTime());
  const save = async () => {
    if (saving) return;
    if (invalid) {
      setError(event.allDay ? "Pick a valid date." : "Pick a valid date and time.");
      return;
    }
    setSaving(true);
    setError(null);
    let ok = false;
    try {
      ok = await onSave(candidate, new Date(candidate.getTime() + len));
    } catch {
      ok = false;
    } finally {
      setSaving(false);
    }
    if (ok) onClose();
    else setError("The new time could not be saved. Try again.");
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      dirty={!saving && (date !== isoDay(event.start) || start !== hhmm(event.start))}
      title="Reschedule"
      sub={`${event.title}${event.location ? ` · ${event.location}` : ""}`}
      icon="clock"
      width={480}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn accent" onClick={save} disabled={saving || invalid} aria-busy={saving}>
            <Icon name="check" size={17} stroke={2.4} /> {saving ? "Saving…" : "Save new time"}
          </button>
        </>
      }
    >
      <div className="form">
        <Field label="Date">
          <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        {!event.allDay ? (
          <>
            <Field label="Suggested times">
              <div className="slots">
                {SLOTS.map((s, i) => (
                  <button key={s} type="button" className={cx("slot", start === s && "on")} onClick={() => setStart(s)} style={{ "--i": i }}>
                    {ampm(s)}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Or pick a time">
              <input className="input" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
            </Field>
          </>
        ) : null}
        {error || invalid ? (
          <p role="alert" style={{ color: "var(--red, #dc2626)", fontSize: 13, margin: 0 }}>
            {invalid ? (event.allDay ? "Pick a valid date." : "Pick a valid date and time.") : error}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}

// ============================================
// EVENT DRAWER (details)
// ============================================

function EventDrawer({
  open,
  onClose,
  event,
  onEdit,
  onReschedule,
  onDelete,
  canEdit,
  canDelete,
  entityLabel,
}: {
  open: boolean;
  onClose: () => void;
  event: CalendarEvent;
  onEdit: () => void;
  onReschedule: () => void;
  onDelete: () => void;
  canEdit: boolean;
  canDelete: boolean;
  entityLabel: "Event" | "Meeting";
}) {
  const cat = categoryOf(event.category);
  const RSVP_TONE = { accepted: "green", pending: "amber", declined: "red", tentative: "blue" } as const;
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={event.title}
      width={480}
      head={
        <div className="dr-head">
          <span className="cl-drawer-ic" style={{ "--tc": cat.tone }}>
            <Icon name={cat.icon} size={22} />
          </span>
          <div>
            <small>
              {cat.name} · {entityLabel}
            </small>
            <h3>{event.title}</h3>
          </div>
        </div>
      }
      footer={
        canEdit || canDelete ? (
          <>
            {canDelete ? (
              <button type="button" className="btn soft" onClick={onDelete}>
                <Icon name="trash" size={17} /> Delete
              </button>
            ) : null}
            {canEdit ? (
              <button type="button" className="btn accent" onClick={onEdit}>
                <Icon name="edit" size={17} /> Edit {entityLabel.toLowerCase()}
              </button>
            ) : null}
          </>
        ) : null
      }
    >
      <div className="dr-tags">
        {event.priority === "high" ? (
          <Chip tone="red" dot>
            High priority
          </Chip>
        ) : (
          <Chip tone={event.priority === "low" ? "green" : "amber"} dot>
            {event.priority === "low" ? "Low" : "Medium"} priority
          </Chip>
        )}
        {event.isPrivate ? (
          <Chip tone="muted" dot>
            Private
          </Chip>
        ) : null}
        {event.recurrence ? (
          <Chip tone="accent" dot>
            Repeats {event.recurrence.frequency}
          </Chip>
        ) : null}
      </div>

      <dl className="dr-grid">
        <div>
          <dt>Date</dt>
          <dd>{`${DAYS_LONG[event.start.getDay()]}, ${event.start.getDate()} ${MONTHS_LONG[event.start.getMonth()]} ${event.start.getFullYear()}`}</dd>
        </div>
        <div>
          <dt>Time</dt>
          <dd>{event.allDay ? "All day" : `${timeRange(event)} (${formatDuration(event.start, event.end)})`}</dd>
        </div>
        <div>
          <dt>Location</dt>
          <dd>{event.location || "—"}</dd>
        </div>
        <div>
          <dt>Attending</dt>
          <dd>{event.attending || "Yes"}</dd>
        </div>
        <div>
          <dt>Reference</dt>
          <dd>{event.referenceDoctype ? `${event.referenceDoctype.replace(/^CRM /, "")} · ${event.referenceDocname || "—"}` : "—"}</dd>
        </div>
        <div>
          <dt>Colour</dt>
          <dd>
            <i className="cl-color" style={{ background: event.color }} />
            {cat.name}
          </dd>
        </div>
      </dl>

      <div className="dr-actions">
        {event.meetingLink ? (
          <a className="btn accent sm" href={normalizeMeetingLink(event.meetingLink) || event.meetingLink} target="_blank" rel="noopener noreferrer">
            <Icon name="video" size={16} /> Join meeting
          </a>
        ) : null}
        {canEdit ? (
          <button type="button" className="btn outline sm" onClick={onReschedule}>
            <Icon name="clock" size={16} /> Reschedule
          </button>
        ) : null}
      </div>

      {event.description ? (
        <>
          <h4 className="dr-title">Description</h4>
          <p className="cl-desc">{event.description}</p>
        </>
      ) : null}

      <h4 className="dr-title">Attendees ({event.attendees?.length ?? 0})</h4>
      {event.attendees?.length ? (
        <ul className="mini-feed">
          {event.attendees.map((a) => (
            <li key={a.id}>
              <Avatar name={a.name} hue={hueFrom(a.name)} size={30} />
              <div>
                {a.name}
                <small>{a.email}</small>
              </div>
              <Chip tone={RSVP_TONE[a.status] ?? "muted"} className="cl-rsvp">
                {a.status}
              </Chip>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="notes">
          <li className="notes-empty">No attendees on this {entityLabel.toLowerCase()}.</li>
        </ul>
      )}

      {event.notes ? (
        <>
          <h4 className="dr-title">Notes</h4>
          <ul className="notes">
            <li>{event.notes}</li>
          </ul>
        </>
      ) : null}

      <h4 className="dr-title">Created by</h4>
      <p className="cl-desc">{event.createdBy}</p>
    </Drawer>
  );
}

// ============================================
// PAGE
// ============================================

const CalendarPage = () => {
  const { toast } = useToast();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const isMeetingsPage = location.pathname === "/meetings";
  const apiSurface: CalendarApiSurface = isMeetingsPage ? "meetings" : "calendar";
  const permissionModule = isMeetingsPage ? "meetings" : "calendar";
  const entityLabel: "Meeting" | "Event" = isMeetingsPage ? "Meeting" : "Event";
  const canCreate = useCanPerformAction(permissionModule, "create");
  const canUpdate = useCanPerformAction(permissionModule, "update");
  const canDelete = useCanPerformAction(permissionModule, "delete");

  const now = useNow(60000);
  const today = new Date(now);
  const todayIso = isoDay(today);

  // "?date=2026-11-12" opens that month with the day selected (the template's #/calendar/<day>)
  const dateParam = searchParams.get("date");
  const initial = ISO_RE.test(dateParam ?? "") ? dateParam : null;

  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  // UX-058: why the load failed (connection vs server), shown in the alert and the toast.
  const [loadErrorText, setLoadErrorText] = useState("");
  const [loadCapped, setLoadCapped] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [sel, setSel] = useState(() => initial ?? isoDay(new Date()));
  const [anchor, setAnchor] = useState(() => {
    const d = initial ? fromIsoDay(initial) : new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [view, setView] = useState<ViewMode>("month");
  const [dir, setDir] = useState(0);
  const [hidden, setHidden] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [priorityFilter, setPriorityFilterState] = useState("all");
  /** Changes made on the page are echoed to the top bar's priority select so both show the same value. */
  const setPriorityFilter = useCallback((value: string) => {
    setPriorityFilterState(value);
    window.dispatchEvent(new CustomEvent("zodo:topbar-priority-sync", { detail: value }));
  }, []);
  const [showPast, setShowPast] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const filterAnchor = useRef<HTMLButtonElement>(null);
  const [dismissedAlerts, setDismissedAlerts] = useState<string[]>([]);
  const [dismissedSuggestions, setDismissedSuggestions] = useState<string[]>([]);
  const [typeHover, setTypeHover] = useState<number | null>(null);
  const [settled, setSettled] = useState(false);

  // Dialog state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [isDeleteAlertOpen, setIsDeleteAlertOpen] = useState(false);
  const [isRescheduleOpen, setIsRescheduleOpen] = useState(false);
  const [currentEvent, setCurrentEvent] = useState<CalendarEvent | null>(null);
  /** The event the form edits (null = a new one); kept while the form plays its exit. */
  const [formEvent, setFormEvent] = useState<CalendarEvent | null>(null);
  const [copyEvent, setCopyEvent] = useState<CalendarEvent | null>(null);
  const [formDate, setFormDate] = useState(() => new Date());
  const [newEventCategory, setNewEventCategory] = useState("work");
  const [newEventPrefill, setNewEventPrefill] = useState<Partial<FormState> | null>(null);
  const [formKey, setFormKey] = useState(0);
  const fetchRequestIdRef = useRef(0);

  const formMounted = useMounted(isFormOpen && (formEvent ? canUpdate : canCreate));
  const detailsMounted = useMounted(isDetailsOpen);
  const deleteMounted = useMounted(isDeleteAlertOpen && canDelete);
  const rescheduleMounted = useMounted(isRescheduleOpen && canUpdate);

  useEffect(() => {
    const t = window.setTimeout(() => setSettled(true), 1700);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!initial) return;
    setSel(initial);
    const d = fromIsoDay(initial);
    setAnchor(new Date(d.getFullYear(), d.getMonth(), 1));
  }, [initial]);

  const openNewEvent = useCallback(
    (category = "work", date?: Date, prefill: Partial<FormState> | null = null) => {
      if (!canCreate) return;
      setNewEventPrefill(prefill);
      setFormEvent(null);
      setCopyEvent(null);
      setNewEventCategory(category);
      setFormDate(date ?? new Date());
      setFormKey((k) => k + 1);
      setIsFormOpen(true);
    },
    [canCreate],
  );

  /* ?create=1 (e.g. "New event" on the dashboard, "Schedule meeting" on a contact) opens the create form once */
  const createRequested = searchParams.get("create") === "1";
  useEffect(() => {
    if (!createRequested) return;
    // Links such as "Schedule meeting" on a contact pass who and what the meeting is about.
    const prefill: Partial<FormState> = {};
    const title = searchParams.get("title")?.trim();
    const contactId = searchParams.get("contactId")?.trim();
    const clientId = searchParams.get("clientId")?.trim();
    const leadId = searchParams.get("leadId")?.trim();
    if (title) prefill.title = title.slice(0, 200);
    if (clientId) prefill.clientId = clientId;
    if (leadId) prefill.leadId = leadId;
    if (contactId) {
      prefill.referenceDoctype = "Contact";
      prefill.referenceDocname = contactId;
    }
    openNewEvent(isMeetingsPage ? "meeting" : "work", initial ? fromIsoDay(initial) : undefined, prefill);
    const next = new URLSearchParams(searchParams);
    ["create", "title", "contactId", "clientId", "leadId"].forEach((key) => next.delete(key));
    setSearchParams(next, { replace: true });
  }, [createRequested, initial, isMeetingsPage, openNewEvent, searchParams, setSearchParams]);

  useEffect(() => {
    const onCreate = (action: Event) => {
      if (!canCreate) {
        toast({ title: "Access denied", description: `You do not have permission to create ${entityLabel.toLowerCase()}s.`, variant: "destructive" });
        return;
      }
      openNewEvent((action as CustomEvent<string>).detail || "work");
    };
    // From the top bar itself: no echo back.
    const onPriority = (action: Event) => setPriorityFilterState((action as CustomEvent<string>).detail || "all");
    window.addEventListener("zodo:calendar-create", onCreate);
    window.addEventListener("zodo:calendar-priority", onPriority);
    return () => {
      window.removeEventListener("zodo:calendar-create", onCreate);
      window.removeEventListener("zodo:calendar-priority", onPriority);
    };
  }, [canCreate, entityLabel, openNewEvent, toast]);

  // Map an API event onto the page's CalendarEvent
  const mapApiEvent = useCallback(
    (e: any): CalendarEvent => ({
      id: e.id,
      title: e.title,
      description: e.description || "",
      start: new Date(e.startTime),
      end: new Date(e.endTime),
      allDay: e.isAllDay || false,
      type: fromBackendEventType(e.eventType, e.category),
      category: e.category || "work",
      color: e.color || "#3B82F6",
      location: e.location || undefined,
      meetingLink: e.meetingLink || undefined,
      attending: e.attending || "Yes",
      referenceDoctype: e.referenceDoctype || "",
      referenceDocname: e.referenceDocname || "",
      attendees:
        e.attendees?.map((a: any) => ({
          id: a.employeeId || a.id,
          name: a.employee ? `${a.employee.user?.firstName || ""} ${a.employee.user?.lastName || ""}`.trim() || "Unknown" : a.name || "Unknown",
          email: a.employee?.user?.email || a.email || "",
          avatar: a.employee?.user?.avatar || a.avatar || undefined,
          status: a.status || "pending",
        })) || [],
      status: "scheduled",
      priority: (e.priority?.toLowerCase() || "medium") as CalendarEvent["priority"],
      createdBy: e.createdBy ? `${e.createdBy.firstName} ${e.createdBy.lastName}` : "System",
      isPrivate: e.isPrivate || false,
      notes: e.notes || undefined,
      leadId: e.leadId || undefined,
      clientId: e.clientId || undefined,
    }),
    [],
  );

  const fetchCalendarEvents = useCallback(async () => {
    const requestId = ++fetchRequestIdRef.current;
    try {
      setIsLoading(true);
      setLoadError(false);
      const { items, capped } = await getAllCalendarEvents({}, apiSurface);
      if (requestId !== fetchRequestIdRef.current) return;
      setEvents((items as any[]).map(mapApiEvent));
      setLoadCapped(capped);
    } catch (error) {
      if (requestId !== fetchRequestIdRef.current) return;
      console.error("Failed to fetch calendar events:", error);
      setEvents([]);
      setLoadError(true);
      const reason = loadFailureMessage(error, isMeetingsPage ? "meetings" : "events");
      setLoadErrorText(reason);
      toast({
        title: isMeetingsPage ? "Meetings unavailable" : "Calendar unavailable",
        description: reason,
        variant: "destructive",
      });
    } finally {
      if (requestId === fetchRequestIdRef.current) setIsLoading(false);
    }
  }, [apiSurface, isMeetingsPage, mapApiEvent, toast]);

  // Switching between Calendar and Meetings closes whatever was open. On the first load there is
  // nothing to close, and closing here would undo a form opened by ?create=1 in the same pass.
  const surfaceResetReadyRef = useRef(false);
  useEffect(() => {
    setEvents([]);
    if (surfaceResetReadyRef.current) {
      setCurrentEvent(null);
      setFormEvent(null);
      setIsFormOpen(false);
      setIsDetailsOpen(false);
      setIsDeleteAlertOpen(false);
      setIsRescheduleOpen(false);
    }
    surfaceResetReadyRef.current = true;
    fetchCalendarEvents();
    return () => {
      fetchRequestIdRef.current += 1;
    };
  }, [apiSurface, fetchCalendarEvents]);

  const monthOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
  const focusDay = useCallback((d: Date) => {
    setSel(isoDay(d));
    setAnchor(new Date(d.getFullYear(), d.getMonth(), 1));
  }, []);

  // ?event= / ?bookingId= deep links open the event's details
  const linkedEventId = searchParams.get("event") || searchParams.get("bookingId");
  useEffect(() => {
    if (!linkedEventId || isLoading || (isDetailsOpen && currentEvent?.id === linkedEventId)) return;

    const loadedEvent = events.find((event) => event.id === linkedEventId || event.referenceDocname === linkedEventId);
    if (loadedEvent) {
      setCurrentEvent(loadedEvent);
      focusDay(loadedEvent.start);
      setIsDetailsOpen(true);
      return;
    }

    let cancelled = false;
    // NEW-024: event ids are UUIDs; anything else is a 422 from the API, so treat it as not found up front.
    const lookup = UUID_PATTERN.test(linkedEventId)
      ? getCalendarEventById(linkedEventId, apiSurface)
      : Promise.reject(Object.assign(new Error("Calendar event not found"), { response: { status: 404 } }));
    lookup
      .then((event) => {
        if (cancelled) return;
        const mapped = mapApiEvent(event);
        setEvents((current) => [mapped, ...current.filter((item) => item.id !== mapped.id)]);
        setCurrentEvent(mapped);
        focusDay(mapped.start);
        setIsDetailsOpen(true);
      })
      .catch((error: any) => {
        if (cancelled) return;
        const status = error?.response?.status;
        const notFound = status === 400 || status === 404 || status === 422;
        toast({
          title: "Calendar event not found",
          description: (!notFound && error?.response?.data?.message) || "The linked event is unavailable or you do not have access.",
          variant: "destructive",
        });
        const next = new URLSearchParams(searchParams);
        next.delete("event");
        next.delete("bookingId");
        setSearchParams(next, { replace: true });
      });

    return () => {
      cancelled = true;
    };
  }, [apiSurface, currentEvent?.id, events, focusDay, isDetailsOpen, isLoading, linkedEventId, mapApiEvent, searchParams, setSearchParams, toast]);

  useEffect(() => {
    const formActionAllowed = formEvent ? canUpdate : canCreate;
    if (isFormOpen && !formActionAllowed) setIsFormOpen(false);
    if (isDeleteAlertOpen && !canDelete) setIsDeleteAlertOpen(false);
    if (isRescheduleOpen && !canUpdate) setIsRescheduleOpen(false);
  }, [canCreate, canDelete, canUpdate, formEvent, isDeleteAlertOpen, isFormOpen, isRescheduleOpen]);

  // ---------- create / update / delete ----------
  const handleAddEvent = async (data: Partial<CalendarEvent>): Promise<boolean> => {
    if (!canCreate) return false;
    try {
      const payload = {
        title: data.title!,
        description: data.description || null,
        startTime: data.start!.toISOString(),
        endTime: data.end!.toISOString(),
        isAllDay: data.allDay || false,
        eventType: isMeetingsPage ? "MEETING" : toBackendEventType(data),
        category: data.category || "work",
        color: data.color || "#3B82F6",
        location: data.location || null,
        meetingLink: data.meetingLink || null,
        priority: (data.priority || "medium").toUpperCase(),
        isPrivate: data.isPrivate || false,
        notes: data.notes || null,
        attending: data.attending || "Yes",
        referenceDoctype: data.referenceDoctype || null,
        referenceDocname: data.referenceDocname || null,
        attendeeIds: data.attendees?.map((a) => a.id) || [],
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        leadId: data.leadId || null,
        clientId: data.clientId || null,
      };
      const created = (await createCalendarEvent(payload, apiSurface)) as any;
      if (created) setEvents((prev) => [...prev, mapApiEvent(created)]);
      const delivery = created?.mailDelivery;
      toast({
        title: delivery?.failed ? `${entityLabel} created — email issue` : `${entityLabel} created`,
        description: delivery?.failed
          ? `${data.title} was saved, but ${delivery.failed} email${delivery.failed === 1 ? "" : "s"} could not be sent.`
          : delivery?.attempted === 0
            ? `${data.title} was saved. No email recipients were available.`
            : `${data.title} was saved and ${delivery?.sent || 0} invitation${delivery?.sent === 1 ? "" : "s"} sent.`,
        variant: delivery?.failed ? "destructive" : "default",
      });
      return true;
    } catch (error: any) {
      console.error("Failed to create event:", error);
      toast({ title: "Error", description: error?.response?.data?.message || `Failed to create ${entityLabel.toLowerCase()}.`, variant: "destructive" });
      return false;
    }
  };

  const handleEditEvent = async (data: Partial<CalendarEvent>, target: CalendarEvent | null = currentEvent): Promise<boolean> => {
    if (!target || !canUpdate) return false;
    try {
      const payload: any = {};
      if (data.title !== undefined) payload.title = data.title;
      if (data.description !== undefined) payload.description = data.description || null;
      if (data.start) payload.startTime = data.start.toISOString();
      if (data.end) payload.endTime = data.end.toISOString();
      payload.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      if (data.allDay !== undefined) payload.isAllDay = data.allDay;
      if (data.category !== undefined) payload.category = data.category;
      if (data.color !== undefined) payload.color = data.color;
      if (data.location !== undefined) payload.location = data.location || null;
      if (data.meetingLink !== undefined) payload.meetingLink = data.meetingLink || null;
      if (data.priority !== undefined) payload.priority = data.priority.toUpperCase();
      if (data.isPrivate !== undefined) payload.isPrivate = data.isPrivate;
      if (data.notes !== undefined) payload.notes = data.notes || null;
      if (data.attending !== undefined) payload.attending = data.attending || "Yes";
      if (data.referenceDoctype !== undefined) payload.referenceDoctype = data.referenceDoctype || null;
      if (data.referenceDocname !== undefined) payload.referenceDocname = data.referenceDocname || null;
      if (isMeetingsPage) payload.eventType = "MEETING";
      else if (data.type || data.category) payload.eventType = toBackendEventType({ ...target, ...data });
      if (data.attendees) payload.attendeeIds = data.attendees.map((a) => a.id);
      if (data.leadId !== undefined) payload.leadId = data.leadId || null;
      if (data.clientId !== undefined) payload.clientId = data.clientId || null;

      const updated = (await updateCalendarEvent(target.id, payload, apiSurface)) as any;
      if (updated) {
        const mapped = mapApiEvent(updated);
        setEvents((prev) => prev.map((e) => (e.id === target.id ? mapped : e)));
        setCurrentEvent((cur) => (cur?.id === target.id ? mapped : cur));
      }
      const delivery = updated?.mailDelivery;
      toast({
        title: delivery?.failed ? `${entityLabel} updated — email issue` : `${entityLabel} updated`,
        description: delivery?.failed
          ? `The ${entityLabel.toLowerCase()} was saved, but ${delivery.failed} email${delivery.failed === 1 ? "" : "s"} could not be sent.`
          : delivery?.sent
            ? `The event was saved and ${delivery.sent} update email${delivery.sent === 1 ? "" : "s"} sent.`
            : `The ${entityLabel.toLowerCase()} has been updated.`,
        variant: delivery?.failed ? "destructive" : "default",
      });
      return true;
    } catch (error: any) {
      console.error("Failed to update event:", error);
      toast({ title: "Error", description: error?.response?.data?.message || `Failed to update ${entityLabel.toLowerCase()}.`, variant: "destructive" });
      return false;
    }
  };

  const handleDeleteEvent = async () => {
    if (!currentEvent || !canDelete || deleting) return;
    setDeleting(true);
    try {
      await deleteCalendarEvent(currentEvent.id, apiSurface);
      setEvents((prev) => prev.filter((e) => e.id !== currentEvent.id));
      setIsDeleteAlertOpen(false);
      setIsDetailsOpen(false);
      setCurrentEvent(null);
      toast({ title: `${entityLabel} deleted`, description: `The ${entityLabel.toLowerCase()} has been removed from your calendar.` });
    } catch (error: any) {
      console.error("Failed to delete event:", error);
      toast({ title: "Error", description: error?.response?.data?.message || `Failed to delete ${entityLabel.toLowerCase()}.`, variant: "destructive" });
    } finally {
      setDeleting(false);
    }
  };

  const clearLinkParams = () => {
    if (searchParams.has("event") || searchParams.has("bookingId")) {
      const next = new URLSearchParams(searchParams);
      next.delete("event");
      next.delete("bookingId");
      setSearchParams(next, { replace: true });
    }
  };

  const rowActions: RowActions = {
    open: (e) => {
      setCurrentEvent(e);
      setIsDetailsOpen(true);
    },
    edit: canUpdate
      ? (e) => {
          setFormEvent(e);
          setCopyEvent(null);
          setFormKey((k) => k + 1);
          setIsFormOpen(true);
        }
      : undefined,
    reschedule: canUpdate
      ? (e) => {
          setCurrentEvent(e);
          setIsRescheduleOpen(true);
        }
      : undefined,
    // Duplicate opens a prefilled "new" form so the time can be changed before anything is saved or emailed.
    duplicate: canCreate
      ? (e) => {
          setFormEvent(null);
          setCopyEvent(e);
          setFormDate(e.start);
          setFormKey((k) => k + 1);
          setIsFormOpen(true);
        }
      : undefined,
    remove: canDelete
      ? (e) => {
          setCurrentEvent(e);
          setIsDeleteAlertOpen(true);
        }
      : undefined,
  };

  // ---------- filtering ----------
  const query = searchQuery.trim().toLowerCase();
  const visible = useMemo(
    () =>
      events
        .filter((e) => e.status !== "cancelled")
        .filter((e) => !hidden.includes(e.category))
        .filter((e) => priorityFilter === "all" || e.priority === priorityFilter)
        .filter((e) => !query || e.title.toLowerCase().includes(query) || e.description?.toLowerCase().includes(query) || e.location?.toLowerCase().includes(query))
        .sort(byStart),
    [events, hidden, priorityFilter, query],
  );
  const byDay = useMemo(() => {
    const m = new Map<string, CalendarEvent[]>();
    visible.forEach((e) => {
      eventDays(e).forEach((k) => m.set(k, [...(m.get(k) ?? []), e]));
    });
    return m;
  }, [visible]);
  const filtersOn = (query ? 1 : 0) + (priorityFilter !== "all" ? 1 : 0);

  const selDate = fromIsoDay(sel);
  const weekStart = startOfWeek(selDate);
  const weekDays: Date[] = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const gridStart = startOfWeek(anchor);
  const cells: Date[] = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const columns = view === "day" ? [selDate] : weekDays;

  // ---------- navigation ----------
  const step = (s: number) => {
    setDir(s);
    if (view === "week" || view === "day") {
      const next = addDays(selDate, s * (view === "week" ? 7 : 1));
      setSel(isoDay(next));
      setAnchor(monthOf(next));
      return;
    }
    const next = new Date(anchor.getFullYear(), anchor.getMonth() + s, 1);
    setAnchor(next);
    setSel(next.getMonth() === today.getMonth() && next.getFullYear() === today.getFullYear() ? todayIso : isoDay(next));
  };
  const goToday = () => {
    setDir(sel < todayIso ? 1 : -1);
    setSel(todayIso);
    setAnchor(monthOf(today));
  };
  const pick = (iso: string) => {
    setSel(iso);
    const d = fromIsoDay(iso);
    if (d.getMonth() !== anchor.getMonth() || d.getFullYear() !== anchor.getFullYear()) {
      setDir(iso < sel ? -1 : 1);
      setAnchor(monthOf(d));
    }
  };
  const newOn = (iso: string) => openNewEvent(isMeetingsPage ? "meeting" : "work", fromIsoDay(iso));

  // ---------- numbers ----------
  const active = events.filter((e) => e.status !== "cancelled");
  const monthCount = visible.filter((e) => e.start.getMonth() === anchor.getMonth() && e.start.getFullYear() === anchor.getFullYear()).length;
  const todayList = active.filter((e) => sameDay(e.start, today));
  const todayCount = (byDay.get(todayIso) ?? []).length;
  const weekIso = weekDays.map(isoDay);
  const weekEvents = active.filter((e) => weekIso.includes(isoDay(e.start)));
  const weekHours = weekEvents.reduce((s, e) => s + lenH(e), 0);
  const dayList = byDay.get(sel) ?? [];
  const upcomingCount = active.filter((e) => e.start.getTime() > now).length;
  const highPriorityCount = active.filter((e) => e.priority === "high" && e.start.getTime() >= now).length;

  // today: meetings and focus time (an 8h working day)
  const todayMeetings = todayList.filter(isMeeting).sort(byStart);
  const meetingCount = todayMeetings.length;
  const totalMeetingHours = todayMeetings.reduce((s, e) => s + lenH(e), 0);
  const focusHours = Math.max(0, WORKDAY_H - totalMeetingHours);
  const focusShare = focusHours / WORKDAY_H;

  // this calendar week (Mon–Sun) against the one before
  const thisWeekStart = startOfWeek(today);
  const thisWeekEnd = addDays(thisWeekStart, 7);
  const prevWeekStart = addDays(thisWeekStart, -7);
  const thisWeekEvents = active.filter((e) => e.start >= thisWeekStart && e.start < thisWeekEnd);
  const prevWeekCount = active.filter((e) => e.start >= prevWeekStart && e.start < thisWeekStart).length;
  const weeklyChange = prevWeekCount === 0 ? null : Math.round(((thisWeekEvents.length - prevWeekCount) / prevWeekCount) * 100);
  const weeklyActivity = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(thisWeekStart, i);
    return { label: DAYS[d.getDay()], v: thisWeekEvents.filter((e) => sameDay(e.start, d)).length };
  });
  const todayIndex = (today.getDay() + 6) % 7;

  // by type, over everything booked
  const eventTypes = [
    { name: "Meetings", color: "var(--accent)", v: active.filter(isMeeting).length },
    { name: "Tasks", color: "var(--amber)", v: active.filter((e) => e.type === "task" && e.category !== "meeting").length },
    { name: "Calls", color: "var(--red)", v: active.filter((e) => e.category === "call" && e.type !== "meeting").length },
  ];
  eventTypes.push({ name: "Others", color: "var(--blue)", v: Math.max(0, active.length - eventTypes.reduce((s, t) => s + t.v, 0)) });
  const typed = eventTypes.filter((t) => t.v > 0);

  // back-to-back meetings (≤ 15 min apart), pending RSVPs
  const backToBackCount = todayMeetings.reduce((count, m, i) => (i > 0 && m.start.getTime() - todayMeetings[i - 1].end.getTime() <= 15 * 60000 ? count + 1 : count), 0);
  const pendingRsvpCount = active.filter((e) => e.start.getTime() > now && e.attendees?.some((a) => a.status === "pending")).length;

  type ScheduleAlert = { id: string; tone: "amber" | "red" | "blue"; icon: string; title: string; message: string };
  const scheduleAlerts: ScheduleAlert[] = [];
  if (backToBackCount > 0) scheduleAlerts.push({ id: "b2b", tone: "amber", icon: "clock", title: "Back-to-back meetings", message: `${backToBackCount} consecutive meetings today with no break` });
  if (totalMeetingHours > 5) scheduleAlerts.push({ id: "overload", tone: "red", icon: "info", title: "Meeting overload", message: `${totalMeetingHours.toFixed(1)}h of meetings — consider declining non-essential ones` });
  if (pendingRsvpCount > 0) scheduleAlerts.push({ id: "rsvp", tone: "blue", icon: "users", title: "Pending RSVPs", message: `${plural(pendingRsvpCount, "event")} awaiting attendee responses` });
  if (highPriorityCount > 0) scheduleAlerts.push({ id: "highpri", tone: "amber", icon: "flag", title: "High priority", message: `${plural(highPriorityCount, "high-priority event")} coming up` });
  const visibleAlerts = scheduleAlerts.filter((a) => !dismissedAlerts.includes(a.id));

  // the first free hour in today's 9–5 after now
  const nextFreeSlot = (() => {
    for (let h = Math.max(today.getHours() + (today.getMinutes() ? 1 : 0), 9); h < 17; h++) {
      const s = new Date(today);
      s.setHours(h, 0, 0, 0);
      const e = new Date(today);
      e.setHours(h + 1, 0, 0, 0);
      if (!todayList.some((ev) => ev.start < e && ev.end > s)) return { label: ampmShort(`${h}:00`), when: "Today" };
    }
    return { label: "9 AM", when: "Tomorrow" };
  })();

  const suggestions: { icon: string; text: string }[] = [];
  if (focusHours < 2) suggestions.push({ icon: "target", text: "Low focus time today. Block a deep work slot." });
  if (meetingCount > 4) suggestions.push({ icon: "bolt", text: "Heavy meeting day. Schedule a break." });
  if (pendingRsvpCount > 2) suggestions.push({ icon: "users", text: `${pendingRsvpCount} events need RSVPs. Send reminders.` });
  if (thisWeekEvents.length === 0) suggestions.push({ icon: "calendar", text: "Empty week ahead. Schedule planning sessions." });
  if (suggestions.length === 0) suggestions.push({ icon: "checkCircle", text: "Schedule looks balanced. No action needed." });
  const suggestion = suggestions.find((s) => !dismissedSuggestions.includes(s.text));

  // ---------- week/day grid hours: 8 AM – 7 PM, widened to fit what's booked ----------
  /** Timed events sit in the hour grid on their first day; later days of a multi-day event show in the all-day strip. */
  const inHourGrid = (e: CalendarEvent, d: Date) => !e.allDay && sameDay(e.start, d);
  const timed = columns.flatMap((d) => (byDay.get(isoDay(d)) ?? []).filter((e) => inHourGrid(e, d)));
  const h0 = Math.min(H0, ...timed.map((e) => Math.floor(minutesOfDate(e.start) / 60)));
  const h1 = Math.max(H1, ...timed.map((e) => Math.ceil(endMinutes(e) / 60)));
  const hours = Array.from({ length: h1 - h0 + 1 }, (_, i) => h0 + i);

  const label =
    view === "week"
      ? `${weekDays[0].getDate()} ${weekDays[0].getMonth() !== weekDays[6].getMonth() ? MONTHS[weekDays[0].getMonth()] : ""} – ${weekDays[6].getDate()} ${MONTHS[weekDays[6].getMonth()]} ${weekDays[6].getFullYear()}`.replace(/\s+/g, " ")
      : view === "day"
        ? `${DAYS_LONG[selDate.getDay()]}, ${selDate.getDate()} ${MONTHS_LONG[selDate.getMonth()]}`
        : view === "agenda"
          ? showPast
            ? "All events"
            : "Upcoming"
          : `${MONTHS_LONG[anchor.getMonth()]} ${anchor.getFullYear()}`;

  // agenda: from today on (or everything, with earlier events shown)
  const fromIso = isoDay(startOfDay(new Date(now)));
  const pastCount = visible.filter((e) => isoDay(e.start) < fromIso).length;
  const agenda = useMemo(() => {
    const groups: { date: string; items: CalendarEvent[] }[] = [];
    visible
      .filter((e) => showPast || isoDay(e.start) >= fromIso)
      .forEach((e) => {
        const k = isoDay(e.start);
        const g = groups[groups.length - 1];
        if (g && g.date === k) g.items.push(e);
        else groups.push({ date: k, items: [e] });
      });
    return groups;
  }, [visible, showPast, fromIso]);

  const nowMin = today.getHours() * 60 + today.getMinutes();
  const title = isMeetingsPage ? "Meetings" : "Calendar";

  return (
    <div className="pl-tpl">
      <div className={cx("main", "quick", settled && "settled")} style={{ "--base": "0ms", "--stagger": NAV_STAGGER }}>
        <div className="cl">
          <PageHead
            title={title}
            sub={loadError ? `Couldn't load ${entityLabel.toLowerCase()}s` : isLoading ? "Loading…" : `${plural(monthCount, entityLabel.toLowerCase())} in ${MONTHS_LONG[anchor.getMonth()]} · ${todayCount ? `${todayCount} today` : "nothing booked today"}`}
          >
            <button type="button" className="btn outline" onClick={goToday}>
              <Icon name="target" size={17} /> Today
            </button>
            {canCreate ? (
              <button type="button" className="btn accent" onClick={() => newOn(sel)}>
                <Icon name="plus" size={17} stroke={2.4} /> New {entityLabel.toLowerCase()}
              </button>
            ) : null}
          </PageHead>

          <div className="cl-page">
            <Card className="cl-main" d={0}>
              <div className="cl-bar rv" style={{ "--i": 0 }}>
                <div className="cl-nav">
                  {view !== "agenda" ? (
                    <>
                      <button type="button" className="cl-arrow" onClick={() => step(-1)} aria-label={`Previous ${view}`}>
                        <Icon name="chevLeft" size={17} stroke={2.2} />
                      </button>
                      <button type="button" className="cl-arrow" onClick={() => step(1)} aria-label={`Next ${view}`}>
                        <Icon name="chevRight" size={17} stroke={2.2} />
                      </button>
                    </>
                  ) : null}
                  <h2 key={label} className="cl-label">
                    {label}
                  </h2>
                </div>
                <div className="card-actions">
                  <button
                    ref={filterAnchor}
                    type="button"
                    className={cx("icon-btn sm cl-filter-btn", filterOpen && "on")}
                    onClick={() => setFilterOpen((o) => !o)}
                    aria-label="Calendar filters"
                    aria-haspopup="dialog"
                    aria-expanded={filterOpen}
                    data-tip="Filters"
                  >
                    <Icon name="sliders" size={17} />
                    {filtersOn ? <i className="cl-filter-dot" /> : null}
                  </button>
                  <button type="button" className="icon-btn sm" onClick={fetchCalendarEvents} aria-label="Refresh calendar" data-tip="Refresh">
                    <Icon name="refresh" size={17} />
                  </button>
                  <Segmented size="sm" items={VIEWS} value={view} onChange={(v: ViewMode) => setView(v)} label="Calendar view" />
                </div>
              </div>
              <Popover open={filterOpen} onClose={() => setFilterOpen(false)} anchor={filterAnchor} align="end" width={320}>
                <div className="cl-filter">
                  <div className="field">
                    <span className="field-label">Search</span>
                    <SearchInput value={searchQuery} onChange={setSearchQuery} placeholder="Search events…" />
                  </div>
                  <div className="field">
                    <span className="field-label">Priority</span>
                    <Segmented size="sm" items={PRIORITIES} value={priorityFilter} onChange={setPriorityFilter} label="Priority" />
                  </div>
                  <Field label="Jump to date">
                    <input
                      className="input"
                      type="date"
                      value={sel}
                      onChange={(e) => {
                        if (ISO_RE.test(e.target.value)) pick(e.target.value);
                      }}
                    />
                  </Field>
                  {filtersOn ? (
                    <button
                      type="button"
                      className="btn ghost sm"
                      onClick={() => {
                        setSearchQuery("");
                        setPriorityFilter("all");
                      }}
                    >
                      <Icon name="close" size={15} /> Clear filters
                    </button>
                  ) : null}
                </div>
              </Popover>

              {!isLoading && loadError ? (
                <div role="alert" className="cl-hint" style={{ color: "var(--red, #dc2626)", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", margin: "0 0 12px" }}>
                  <Icon name="info" size={14} /> {loadErrorText || `${entityLabel}s could not be loaded.`} Until then this calendar may look emptier than it is.
                  <button type="button" className="btn outline sm" onClick={() => fetchCalendarEvents()}>
                    <Icon name="refresh" size={15} /> Try again
                  </button>
                </div>
              ) : null}
              {!isLoading && !loadError && loadCapped ? (
                <p role="status" className="cl-hint" style={{ margin: "0 0 12px" }}>
                  <Icon name="info" size={14} /> Showing the first {events.length.toLocaleString()} {entityLabel.toLowerCase()}s. Some older or later ones are not shown.
                </p>
              ) : null}

              {isLoading ? (
                <div className="cl-month rv" style={{ "--i": 1 }} aria-busy="true" aria-label="Loading calendar">
                  <span className="pl-skeleton" style={{ display: "block", height: 420, width: "100%" }} />
                </div>
              ) : null}

              {!isLoading && view === "month" ? (
                <div className="cl-month rv" style={{ "--i": 1 }}>
                  <div className="cl-mhead">
                    {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
                      <span key={d}>{d}</span>
                    ))}
                  </div>
                  <div key={isoDay(anchor)} className={cx("cl-mgrid", dir > 0 && "from-r", dir < 0 && "from-l")}>
                    {cells.map((d, i) => {
                      const iso = isoDay(d);
                      const list = byDay.get(iso) ?? [];
                      const out = d.getMonth() !== anchor.getMonth();
                      return (
                        <button
                          key={iso}
                          type="button"
                          className={cx("cl-mc", out && "out", iso === todayIso && "today", iso === sel && "on", (d.getDay() === 0 || d.getDay() === 6) && "wkend")}
                          onClick={() => pick(iso)}
                          onDoubleClick={() => newOn(iso)}
                          style={{ "--j": i }}
                          aria-label={`${DAYS_LONG[d.getDay()]} ${d.getDate()} ${MONTHS_LONG[d.getMonth()]}, ${plural(list.length, "event")}`}
                          aria-pressed={iso === sel}
                        >
                          <span className="cl-num">{d.getDate()}</span>
                          <span className="cl-chips">
                            {list.slice(0, 2).map((e) => (
                              <span key={e.id} className="cl-chip" style={{ "--tc": categoryOf(e.category).tone }}>
                                <i />
                                <span>
                                  {e.allDay ? "" : `${ampmShort(hhmm(e.start)).replace(" ", "").toLowerCase()} `}
                                  {e.title}
                                </span>
                              </span>
                            ))}
                            {list.length > 2 ? <em className="cl-more">+{list.length - 2} more</em> : null}
                          </span>
                          {list.length ? (
                            <span className="cl-dots" aria-hidden="true">
                              {list.slice(0, 3).map((e) => (
                                <i key={e.id} style={{ background: categoryOf(e.category).tone }} />
                              ))}
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                  <p className="cl-hint">
                    <Icon name="info" size={14} /> {canCreate ? `Double-click a day to book ${entityLabel === "Meeting" ? "a meeting" : "an event"} there.` : "Pick a day to see what's booked."}
                  </p>
                </div>
              ) : null}

              {!isLoading && (view === "week" || view === "day") ? (
                <div className="cl-week-wrap rv" style={{ "--i": 1 }}>
                  <div key={`${view}-${isoDay(columns[0])}`} className={cx("cl-week", view === "day" && "is-day", dir > 0 && "from-r", dir < 0 && "from-l")}>
                    <div className="cl-whead">
                      <span />
                      {columns.map((d) => {
                        const iso = isoDay(d);
                        const allDay = (byDay.get(iso) ?? []).filter((e) => !inHourGrid(e, d));
                        return (
                          <div key={iso} className="cl-allday-col">
                            <button type="button" className={cx("cl-wd", iso === sel && "on", iso === todayIso && "today")} onClick={() => setSel(iso)} aria-pressed={iso === sel}>
                              <small>{DAYS[d.getDay()]}</small>
                              <strong>{d.getDate()}</strong>
                            </button>
                            {allDay.length ? (
                              <span className="cl-allday">
                                {allDay.map((e) => (
                                  <button key={e.id} type="button" className="cl-chip" style={{ "--tc": categoryOf(e.category).tone }} onClick={() => rowActions.open(e)} title={`${e.title} · ${e.allDay ? "All day" : timeRange(e)}`}>
                                    <i />
                                    <span>{e.title}</span>
                                  </button>
                                ))}
                              </span>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                    <div className="cl-wbody" style={{ "--rows": h1 - h0, "--row": `${ROW}px` }}>
                      <div className="cl-gutter" aria-hidden="true">
                        {hours.map((h) => (
                          <span key={h} style={{ top: (h - h0) * ROW }}>
                            {ampmShort(`${h % 24}:00`)}
                          </span>
                        ))}
                      </div>
                      {columns.map((d) => {
                        const iso = isoDay(d);
                        const list = layout((byDay.get(iso) ?? []).filter((e) => inHourGrid(e, d)));
                        return (
                          <div
                            key={iso}
                            className={cx("cl-wcol", iso === todayIso && "today", iso === sel && "on")}
                            onDoubleClick={(ev) => ev.target === ev.currentTarget && newOn(iso)}
                          >
                            {list.map(({ e, lane, lanes }, k) => {
                              const s = Math.max(minutesOfDate(e.start), h0 * 60);
                              const en = Math.min(endMinutes(e), h1 * 60);
                              return (
                                <button
                                  key={e.id}
                                  type="button"
                                  className={cx("cl-wev", en - s <= 35 && "short")}
                                  style={{
                                    top: ((s - h0 * 60) / 60) * ROW,
                                    height: Math.max(22, ((en - s) / 60) * ROW - 4),
                                    left: `calc(${(lane / lanes) * 100}% + 3px)`,
                                    width: `calc(${100 / lanes}% - 6px)`,
                                    "--tc": categoryOf(e.category).tone,
                                    "--k": k,
                                  }}
                                  onClick={() => {
                                    setSel(iso);
                                    rowActions.open(e);
                                  }}
                                  title={`${e.title} · ${timeRange(e)}`}
                                >
                                  <strong>{e.title}</strong>
                                  <small>
                                    {hhmm(e.start)} – {sameDay(e.start, e.end) ? hhmm(e.end) : "24:00"}
                                  </small>
                                </button>
                              );
                            })}
                            {iso === todayIso && nowMin > h0 * 60 && nowMin < h1 * 60 ? <i className="cl-now" style={{ top: ((nowMin - h0 * 60) / 60) * ROW }} data-time={hhmm(today)} /> : null}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : null}

              {!isLoading && view === "agenda" ? (
                <div className="cl-agenda rv" style={{ "--i": 1 }}>
                  {agenda.length ? (
                    agenda.map((g, gi) => {
                      const d = fromIsoDay(g.date);
                      const rel = g.date === todayIso ? "Today" : sameDay(d, addDays(today, 1)) ? "Tomorrow" : DAYS_LONG[d.getDay()];
                      return (
                        <section key={g.date} className={cx("cl-agroup", g.date === todayIso && "today")} style={{ "--i": gi }}>
                          <button type="button" className="cl-adate" onClick={() => pick(g.date)}>
                            <strong>{d.getDate()}</strong>
                            <small>
                              {MONTHS[d.getMonth()]}
                              {d.getFullYear() !== today.getFullYear() ? ` ${d.getFullYear()}` : ""} · {rel}
                            </small>
                          </button>
                          <div className="cl-alist">
                            {g.items.map((e, i) => (
                              <EventRow key={e.id} e={e} i={i} actions={rowActions} />
                            ))}
                          </div>
                        </section>
                      );
                    })
                  ) : (
                    <Empty
                      icon="calendar"
                      title={query || priorityFilter !== "all" ? "Nothing matches these filters" : "Nothing coming up"}
                      body={query || priorityFilter !== "all" ? "Try another search or priority." : `Book ${entityLabel === "Meeting" ? "a meeting" : "an event"} and it will show up here.`}
                      action={
                        canCreate ? (
                          <button type="button" className="btn sm accent" onClick={() => newOn(todayIso)}>
                            New {entityLabel.toLowerCase()}
                          </button>
                        ) : null
                      }
                    />
                  )}
                  {pastCount ? (
                    <button type="button" className="link-btn cl-agenda-more" onClick={() => setShowPast((v) => !v)}>
                      <Icon name={showPast ? "chevUp" : "chevDown"} size={14} /> {showPast ? "Hide earlier events" : `Show ${plural(pastCount, "earlier event")}`}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </Card>

            <aside className="cl-side">
              <Card className="cl-day" d={80}>
                <CardHead
                  title={`${DAYS_LONG[selDate.getDay()]}, ${selDate.getDate()} ${MONTHS_LONG[selDate.getMonth()]}`}
                  sub={loadError ? (sel === todayIso ? "Today · —" : "—") : sel === todayIso ? `Today · ${plural(dayList.length, entityLabel.toLowerCase())}` : plural(dayList.length, entityLabel.toLowerCase())}
                >
                  {canCreate ? (
                    <button type="button" className="icon-btn sm on" onClick={() => newOn(sel)} aria-label={`Add ${entityLabel.toLowerCase()} on this day`} data-tip={`Add ${entityLabel.toLowerCase()}`}>
                      <Icon name="plus" size={17} stroke={2.4} />
                    </button>
                  ) : null}
                </CardHead>
                <div key={sel} className="cl-daylist">
                  {dayList.length ? (
                    dayList.map((e, i) => <EventRow key={e.id} e={e} i={i} actions={rowActions} />)
                  ) : loadError ? (
                    <div className="cl-free">
                      <span>
                        <Icon name="info" size={18} />
                      </span>
                      <p>
                        <strong>Couldn't load this day</strong>
                        {entityLabel}s did not load. Use Try again above.
                      </p>
                    </div>
                  ) : isLoading ? null : (
                    <div className="cl-free">
                      <span>
                        <Icon name="sparkle" size={18} />
                      </span>
                      <p>
                        <strong>A free day</strong>
                        No {entityLabel.toLowerCase()}s booked — perfect for deep work.
                      </p>
                    </div>
                  )}
                </div>
              </Card>

              <Card className="cl-stats" d={160}>
                <CardHead title="This week" sub={`${weekDays[0].getDate()} ${MONTHS[weekDays[0].getMonth()]} – ${weekDays[6].getDate()} ${MONTHS[weekDays[6].getMonth()]}`} />
                {loadError ? (
                  <LoadFailed label={entityLabel} />
                ) : (
                  <>
                <div className="cl-stats-body rv" style={{ "--i": 1 }}>
                  <Ring value={weekHours / WEEK_TARGET_H} size={104} stroke={10}>
                    <span className="cl-ring-txt">
                      <strong>
                        <CountUp value={weekHours} format={(n: number) => `${n.toFixed(1)}h`} duration={900} />
                      </strong>
                      <small>booked</small>
                    </span>
                  </Ring>
                  <ul>
                    <li>
                      <small>{entityLabel}s</small>
                      <strong>
                        <CountUp value={weekEvents.length} duration={800} />
                      </strong>
                    </li>
                    <li>
                      <small>Free focus</small>
                      <strong>{Math.max(0, WEEK_TARGET_H - weekHours).toFixed(1)}h</strong>
                    </li>
                  </ul>
                </div>
                <div className="cl-split rv" style={{ "--i": 2 }}>
                  {eventCategories.map((t) => {
                    const n = weekEvents.filter((e) => e.category === t.id).length;
                    return n ? <i key={t.id} style={{ flex: n, background: t.tone }} data-tip={`${t.name} · ${n}`} /> : null;
                  })}
                  {!weekEvents.length ? <i style={{ flex: 1, background: "var(--soft-2)" }} /> : null}
                </div>
                  </>
                )}
              </Card>

              <Card className="cl-stats" d={200}>
                <CardHead title="Today" sub={loadError ? "—" : `${plural(todayList.length, entityLabel.toLowerCase())} · ${plural(meetingCount, "meeting")}`} />
                {loadError ? (
                  <LoadFailed label={entityLabel} />
                ) : (
                  <>
                <div className="cl-stats-body rv" style={{ "--i": 1 }}>
                  <Ring value={focusShare} size={104} stroke={10} color="var(--green)">
                    <span className="cl-ring-txt">
                      <strong>{Math.round(focusShare * 100)}%</strong>
                      <small>{focusShare >= 0.7 ? "balanced" : "busy"}</small>
                    </span>
                  </Ring>
                  <ul>
                    <li>
                      <small>Focus time</small>
                      <strong>
                        {focusHours.toFixed(1)}h / {WORKDAY_H}h
                      </strong>
                    </li>
                    <li>
                      <small>Next free slot</small>
                      <strong>
                        {nextFreeSlot.label} · {nextFreeSlot.when}
                      </strong>
                    </li>
                  </ul>
                </div>
                <div className="cl-split rv" style={{ "--i": 2 }}>
                  {focusHours > 0 ? <i style={{ flex: focusHours, background: "var(--green)" }} data-tip={`Focus · ${focusHours.toFixed(1)}h`} /> : null}
                  {totalMeetingHours > 0 ? <i style={{ flex: totalMeetingHours, background: "var(--accent)" }} data-tip={`Meetings · ${totalMeetingHours.toFixed(1)}h`} /> : null}
                </div>
                  </>
                )}
              </Card>

              <Card className="cl-types" d={240}>
                <CardHead title="Calendars" sub="Show or hide categories" />
                <ul>
                  {eventCategories.map((t, i) => {
                    const on = !hidden.includes(t.id);
                    return (
                      <li key={t.id} className={cx("rv", !on && "off")} style={{ "--i": i + 1, "--tc": t.tone }}>
                        <span className="cl-type-ic">
                          <Icon name={t.icon} size={16} />
                        </span>
                        <span className="cl-type-txt">
                          <strong>{t.name}</strong>
                          <small>{loadError ? "—" : plural(active.filter((e) => e.category === t.id).length, entityLabel.toLowerCase())}</small>
                        </span>
                        <Toggle size="sm" on={on} onChange={(v: boolean) => setHidden((h) => (v ? h.filter((x) => x !== t.id) : [...h, t.id]))} label={`Show ${t.name} events`} />
                      </li>
                    );
                  })}
                </ul>
              </Card>

              <Card className="cl-insights" d={300}>
                <CardHead title="Schedule insights" sub={loadError ? "—" : `${upcomingCount} upcoming · ${highPriorityCount} high priority`} />
                {visibleAlerts.length && !loadError ? (
                  <ul className="mini-feed">
                    {visibleAlerts.map((a, i) => (
                      <li key={a.id} className="rv" style={{ "--i": i + 1 }}>
                        <span className={cx("mf-ic", a.tone)}>
                          <Icon name={a.icon} size={16} />
                        </span>
                        <div>
                          {a.title}
                          <small>{a.message}</small>
                        </div>
                        <button type="button" className="icon-btn sm" onClick={() => setDismissedAlerts((p) => [...p, a.id])} aria-label={`Dismiss ${a.title}`}>
                          <Icon name="close" size={15} />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : loadError ? (
                  <ul className="mini-feed">
                    <li className="rv" style={{ "--i": 1 }}>
                      <span className="mf-ic red">
                        <Icon name="info" size={16} />
                      </span>
                      <div>
                        Insights unavailable
                        <small>{entityLabel}s could not be loaded.</small>
                      </div>
                    </li>
                  </ul>
                ) : (
                  <ul className="mini-feed">
                    <li className="rv" style={{ "--i": 1 }}>
                      <span className="mf-ic green">
                        <Icon name="checkCircle" size={16} />
                      </span>
                      <div>
                        Your schedule looks balanced
                        <small>No clashes or pending responses today.</small>
                      </div>
                    </li>
                  </ul>
                )}
                {suggestion && !loadError ? (
                  <div className="cl-suggest rv" style={{ "--i": visibleAlerts.length + 2 }}>
                    <span>
                      <Icon name={suggestion.icon} size={15} /> {suggestion.text}
                    </span>
                    <div className="cl-suggest-actions">
                      {canCreate ? (
                        <button type="button" className="btn accent sm" onClick={() => newOn(sel)}>
                          <Icon name="plus" size={15} stroke={2.4} /> Add {entityLabel.toLowerCase()}
                        </button>
                      ) : null}
                      <button type="button" className="btn outline sm" onClick={() => setView("agenda")}>
                        View agenda
                      </button>
                      <button type="button" className="btn ghost sm" onClick={() => setDismissedSuggestions((c) => [...c, suggestion.text])}>
                        Dismiss
                      </button>
                    </div>
                  </div>
                ) : null}
              </Card>
            </aside>
          </div>

          <div className="an-row r2">
            <Card className="cl-activity" d={340}>
              <CardHead title="Weekly activity" sub={loadError ? "—" : `${plural(thisWeekEvents.length, entityLabel.toLowerCase())} this week`}>
                {weeklyChange !== null && !loadError ? <Delta value={weeklyChange} /> : null}
              </CardHead>
              <div className="rv" style={{ "--i": 1 }}>
                {loadError ? (
                  <LoadFailed label={entityLabel} />
                ) : thisWeekEvents.length ? (
                  <Bars data={weeklyActivity} height={200} highlight={todayIndex} format={(v: number) => plural(v, entityLabel.toLowerCase())} />
                ) : (
                  <Empty icon="chart" title="A quiet week" body={`No ${entityLabel.toLowerCase()}s booked this week yet.`} />
                )}
              </div>
            </Card>
            <Card className="cl-bytype" d={400}>
              <CardHead title={`${entityLabel}s by type`} sub="Everything on this calendar" />
              {loadError ? (
                <LoadFailed label={entityLabel} />
              ) : typed.length ? (
                <div className="ind-body">
                  <Donut data={typed} colors={typed.map((t) => t.color)} size={186} stroke={24} active={typeHover} onActive={setTypeHover}>
                    <span key={typeHover ?? "all"} className="ind-center">
                      <small>{typeHover != null ? typed[typeHover].name : "Total"}</small>
                      <strong>{typeHover != null ? typed[typeHover].v : active.length}</strong>
                      <em>{typeHover != null ? `${Math.round((typed[typeHover].v / active.length) * 100)}% of all` : plural(typed.length, "type")}</em>
                    </span>
                  </Donut>
                  <ul className="ind-legend">
                    {typed.map((t, i) => (
                      <li
                        key={t.name}
                        className={cx(typeHover === i && "on", typeHover != null && typeHover !== i && "dim")}
                        onMouseEnter={() => setTypeHover(i)}
                        onMouseLeave={() => setTypeHover(null)}
                        style={{ "--i": i }}
                      >
                        <i className="sw" style={{ background: t.color }} />
                        <span>{t.name}</span>
                        <b>
                          {t.v} ({Math.round((t.v / active.length) * 100)}%)
                        </b>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <Empty icon="pie" title="No events yet" body="Types show up here once something is booked." />
              )}
            </Card>
          </div>
        </div>
      </div>

      {formMounted ? (
        <EventFormModal
          key={formKey}
          open={isFormOpen && (formEvent ? canUpdate : canCreate)}
          onClose={() => setIsFormOpen(false)}
          event={formEvent}
          copyOf={formEvent ? null : copyEvent}
          prefill={formEvent ? null : newEventPrefill}
          date={formDate}
          defaultCategory={newEventCategory}
          onSubmit={(data) => (formEvent ? handleEditEvent(data, formEvent) : handleAddEvent(data))}
          meetingOnly={isMeetingsPage}
        />
      ) : null}

      {detailsMounted && currentEvent ? (
        <EventDrawer
          open={isDetailsOpen}
          onClose={() => {
            setIsDetailsOpen(false);
            clearLinkParams();
          }}
          event={currentEvent}
          onEdit={() => {
            if (!canUpdate) return;
            setIsDetailsOpen(false);
            setFormEvent(currentEvent);
            setCopyEvent(null);
            setFormKey((k) => k + 1);
            setIsFormOpen(true);
          }}
          onReschedule={() => canUpdate && setIsRescheduleOpen(true)}
          onDelete={() => canDelete && setIsDeleteAlertOpen(true)}
          canEdit={canUpdate}
          canDelete={canDelete}
          entityLabel={entityLabel}
        />
      ) : null}

      {rescheduleMounted && currentEvent ? (
        <RescheduleModal
          key={currentEvent.id}
          open={isRescheduleOpen && canUpdate}
          onClose={() => setIsRescheduleOpen(false)}
          event={currentEvent}
          onSave={(start, end) => handleEditEvent({ start, end }, currentEvent)}
        />
      ) : null}

      {deleteMounted ? (
        <Modal
          open={isDeleteAlertOpen && canDelete}
          onClose={() => setIsDeleteAlertOpen(false)}
          title={`Delete ${entityLabel.toLowerCase()}?`}
          sub={`“${currentEvent?.title ?? ""}” will be removed. This action cannot be undone.`}
          icon="trash"
          width={420}
          footer={
            <>
              <button type="button" className="btn ghost" onClick={() => setIsDeleteAlertOpen(false)}>
                Cancel
              </button>
              <button type="button" className="btn danger" onClick={handleDeleteEvent} disabled={deleting} aria-busy={deleting}>
                <Icon name="trash" size={17} /> {deleting ? "Deleting…" : "Delete"}
              </button>
            </>
          }
        />
      ) : null}
    </div>
  );
};

export default CalendarPage;
