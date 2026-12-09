import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import { MeetingsPanel } from "./MeetingsPanel";

/** Meetings booked with one lead (by the AI, the lead's own link, or you). Hidden from people who cannot use the AI Sales Rep. */
export function LeadMeetingsCard({ leadId, canEdit }: { leadId: string; canEdit: boolean }) {
  const allowed = useCanPerformAction("sales_assistant", "view");
  if (!allowed) return null;
  return (
    <MeetingsPanel
      scope="all"
      leadId={leadId}
      onLead
      canEdit={canEdit}
      title="Meetings"
      sub="Booked with this lead"
      emptyTitle="No meetings yet"
      emptyBody="When this lead books a time, or the AI Sales Rep books one for them, it shows here."
      d={380}
    />
  );
}
