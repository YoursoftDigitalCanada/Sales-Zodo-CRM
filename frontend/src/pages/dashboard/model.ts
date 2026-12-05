// Dashboard view-models: CRM records shaped the way the template's
// dashboard cards read them. Every value comes from a CRM record; nothing
// here invents numbers.
import { DAY, MONTHS, addDays, hueOf, isoDay, startOfDay } from "@/components/planora/tpl/format";

export interface Person {
  id: string;
  name: string;
  hue: number;
}

export type TaskStatus = "todo" | "progress" | "review" | "done" | "cancelled";

export interface DashTask {
  id: string;
  title: string;
  status: TaskStatus;
  priority: "high" | "medium" | "low";
  due: Date | null;
  created: Date | null;
  assignee: Person | null;
  tags: string[];
  attachments: number;
  comments: number;
  estimate: number | null;
  progress: number;
}

export type EventKind = "meeting" | "call" | "task" | "reminder" | "event" | "visit";

export interface DashEvent {
  id: string;
  title: string;
  start: Date;
  end: Date | null;
  kind: EventKind;
  location: string;
  link: string;
  attendees: string[];
  /** Where "Open" goes. */
  path: string;
}

export interface DashNote {
  id: string;
  title: string;
  message: string;
  type: string;
  unread: boolean;
  time: number;
  link: string;
}

/** Template event-type styling, keyed by CRM event kind. */
export const EVENT_KIND: Record<EventKind, { label: string; color: string; icon: string }> = {
  meeting: { label: "Meeting", color: "var(--accent)", icon: "users" },
  call: { label: "Call", color: "var(--amber)", icon: "phone" },
  task: { label: "Task", color: "var(--green)", icon: "checkCircle" },
  reminder: { label: "Reminder", color: "var(--pink)", icon: "bell" },
  event: { label: "Event", color: "var(--blue)", icon: "calendar" },
  visit: { label: "Site visit", color: "var(--red)", icon: "pin" },
};

const text = (value: unknown) => (typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "");

const toDate = (value: unknown): Date | null => {
  if (!value) return null;
  const date = new Date(value as string);
  return Number.isNaN(date.getTime()) ? null : date;
};

export function personName(record: any): string {
  const first = text(record?.user?.firstName) || text(record?.firstName);
  const last = text(record?.user?.lastName) || text(record?.lastName);
  return `${first} ${last}`.trim() || text(record?.user?.email) || text(record?.email);
}

export function mapPerson(record: any): Person | null {
  if (!record) return null;
  const name = personName(record);
  if (!name) return null;
  return { id: String(record.id ?? name), name, hue: hueOf(name) };
}

function taskStatus(value: unknown): TaskStatus {
  switch (text(value).toUpperCase()) {
    case "IN_PROGRESS":
      return "progress";
    case "IN_REVIEW":
    case "REVIEW":
      return "review";
    case "DONE":
    case "COMPLETED":
      return "done";
    case "CANCELLED":
      return "cancelled";
    default:
      return "todo";
  }
}

export function mapTask(task: any): DashTask {
  const status = taskStatus(task.status);
  const subtasks = Array.isArray(task.subtasks) ? task.subtasks : [];
  const subtasksDone = subtasks.filter((s: any) => s?.completed).length;
  const priority = text(task.priority).toLowerCase();
  const tags = [
    text(task.project?.name),
    ...(Array.isArray(task.tags) ? task.tags.map(text) : []),
    text(task.category),
  ].filter(Boolean);
  return {
    id: String(task.id),
    title: text(task.title) || "Untitled task",
    status,
    priority: priority === "high" || priority === "low" ? priority : "medium",
    due: toDate(task.dueDate),
    created: toDate(task.createdAt),
    assignee: mapPerson(task.assignedTo),
    tags: [...new Set(tags)].slice(0, 2),
    attachments: Number(task.attachmentCount || 0),
    comments: Number(task.commentCount || 0),
    estimate: typeof task.estimatedTime === "number" ? task.estimatedTime : null,
    progress: status === "done" ? 100 : subtasks.length ? Math.round((subtasksDone / subtasks.length) * 100) : 0,
  };
}

function eventKind(eventType: unknown): EventKind {
  const type = text(eventType).toUpperCase();
  if (type === "MEETING") return "meeting";
  if (type === "CALL") return "call";
  if (type === "TASK") return "task";
  if (type === "REMINDER") return "reminder";
  return "event";
}

export function mapEvent(event: any): DashEvent | null {
  const start = toDate(event.startTime);
  if (!start) return null;
  return {
    id: String(event.id),
    title: text(event.title) || "Untitled event",
    start,
    end: toDate(event.endTime),
    kind: eventKind(event.eventType),
    location: text(event.location),
    link: text(event.meetingLink),
    attendees: (Array.isArray(event.attendees) ? event.attendees : [])
      .map((a: any) => (a?.employee ? personName(a.employee) : text(a?.name) || text(a?.email)))
      .filter(Boolean),
    path: `/calendar?event=${encodeURIComponent(String(event.id))}`,
  };
}

export function mapNote(note: any): DashNote {
  return {
    id: String(note.id),
    title: text(note.title) || "Notification",
    message: text(note.message),
    type: text(note.type).toLowerCase(),
    unread: note.isRead !== true,
    time: toDate(note.createdAt)?.getTime() ?? Date.now(),
    link: text(note.actionUrl) || text(note.link),
  };
}

/* ---------------- series ---------------- */

/** Counts (or sums) per day for the last `days` days, oldest first. */
export function perDay<T>(items: T[], days: number, now: Date, dateOf: (item: T) => Date | null, valueOf: (item: T) => number = () => 1) {
  const today = startOfDay(now);
  const keys = Array.from({ length: days }, (_, i) => isoDay(addDays(today, i - days + 1)));
  const totals = new Map(keys.map((k) => [k, 0]));
  items.forEach((item) => {
    const date = dateOf(item);
    if (!date) return;
    const key = isoDay(date);
    if (totals.has(key)) totals.set(key, (totals.get(key) ?? 0) + valueOf(item));
  });
  return { keys, values: keys.map((k) => totals.get(k) ?? 0) };
}

/** Counts (or sums) per 7-day week for the last `weeks` weeks, oldest first. */
export function perWeek<T>(items: T[], weeks: number, now: Date, dateOf: (item: T) => Date | null, valueOf: (item: T) => number = () => 1) {
  const end = +startOfDay(now) + DAY;
  const values = Array.from({ length: weeks }, () => 0);
  items.forEach((item) => {
    const date = dateOf(item);
    if (!date) return;
    const index = weeks - 1 - Math.floor((end - 1 - date.getTime()) / (7 * DAY));
    if (index >= 0 && index < weeks && date.getTime() < end) values[index] += valueOf(item);
  });
  return values;
}

/** Sums per calendar month for the last `months` months, oldest first. */
export function perMonth<T>(items: T[], months: number, now: Date, dateOf: (item: T) => Date | null, valueOf: (item: T) => number = () => 1) {
  const buckets = Array.from({ length: months }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - months + 1 + i, 1);
    return { y: d.getFullYear(), m: d.getMonth(), label: MONTHS[d.getMonth()] };
  });
  const values = buckets.map(() => 0);
  items.forEach((item) => {
    const date = dateOf(item);
    if (!date) return;
    const index = buckets.findIndex((b) => b.y === date.getFullYear() && b.m === date.getMonth());
    if (index >= 0) values[index] += valueOf(item);
  });
  return { labels: buckets.map((b) => b.label), values };
}

export function inMonth(date: Date | null, now: Date, offset = 0) {
  if (!date) return false;
  const ref = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  return date.getFullYear() === ref.getFullYear() && date.getMonth() === ref.getMonth();
}

/** Whole-number percent change, or null when there is no earlier value to compare with. */
export function changePct(current: number, previous: number): number | null {
  if (!previous) return null;
  const change = ((current - previous) / Math.abs(previous)) * 100;
  return Math.abs(change) >= 10 ? Math.round(change) : Number(change.toFixed(1));
}
