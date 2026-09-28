import { getCalendarEvents, type CalendarEventEntity } from "@/features/calendar/services/calendar-service";

export async function getDealMeetings(dealId: string): Promise<CalendarEventEntity[]> {
  const [linked, automated] = await Promise.all([
    getCalendarEvents({ referenceDoctype: "CRM Deal", referenceDocname: dealId }, "meetings"),
    getCalendarEvents({ referenceDoctype: "DealAutomation", referenceDocname: `${dealId}:demo` }, "meetings"),
  ]);

  const unique = new Map<string, CalendarEventEntity>();
  for (const meeting of [...linked, ...automated]) unique.set(String(meeting.id), meeting);
  return [...unique.values()].sort((left, right) =>
    String(left.startTime || "").localeCompare(String(right.startTime || "")),
  );
}
