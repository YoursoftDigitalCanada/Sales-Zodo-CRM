// A list of booked meetings with Move and Cancel, used on the Meetings page, a lead and the dashboard.
import { useState } from "react";
import { Link } from "react-router-dom";
import { Card, CardHead, Chip, Modal } from "@/components/planora/tpl/ui";
import { Icon, TplAlert, TplEmpty, TplLoading } from "@/pages/workspace-tpl/parts";
import { errorText } from "../ai-rep-format";
import { bookingApi, type Meeting, type MeetingScope, type TimeSlot } from "./booking-service";
import { bookedByAi, dateTimeLabel, dayLabel, groupByDay, isUpcoming, sourceLabel, timeLabel, zoneName } from "./booking-format";
import { useBookingAction, useDisplayZone, useMeetings } from "./useBooking";
import { useQuery } from "@tanstack/react-query";

interface Props {
  scope: MeetingScope;
  title: string;
  sub?: string;
  leadId?: string;
  /** Hide the lead column (already on the lead). */
  onLead?: boolean;
  canEdit?: boolean;
  emptyTitle: string;
  emptyBody?: string;
  limit?: number;
  d?: number;
}

export function MeetingsPanel({ scope, title, sub, leadId, onLead, canEdit = true, emptyTitle, emptyBody, limit, d = 0 }: Props) {
  const query = useMeetings(scope, { leadId, limit });
  const zone = useDisplayZone();
  const [moving, setMoving] = useState<Meeting | null>(null);
  const [cancelling, setCancelling] = useState<Meeting | null>(null);
  const cancel = useBookingAction((id: string) => bookingApi.cancel(id), "Meeting cancelled");
  const meetings = query.data ?? [];

  return (
    <Card className="wtp-table-card" d={d}>
      <CardHead title={title} sub={sub} />
      {query.isLoading ? (
        <TplLoading label="Loading meetings…" />
      ) : query.isError ? (
        <div className="wtp-pad">
          <TplAlert action={<button type="button" className="btn soft sm" onClick={() => void query.refetch()}>Try again</button>}>
            Could not load meetings. {errorText(query.error)}
          </TplAlert>
        </div>
      ) : meetings.length === 0 ? (
        <TplEmpty icon="calendar" title={emptyTitle} body={emptyBody} />
      ) : (
        <ul className="wtp-list wtp-pad">
          {meetings.map((m) => (
            <li key={m.id} className="wtp-item" data-testid="meeting-row">
              <div>
                <strong>{dateTimeLabel(m.startsAt, zone)} <small>{zoneName(m.startsAt, zone)}</small></strong>
                <small>
                  {m.guestName}
                  {!onLead && m.leadId ? <> · <Link to={`/leads/${encodeURIComponent(m.leadId)}`}>{m.leadName || "Lead"}</Link></> : null}
                  {" · "}{sourceLabel(m.source)}
                  {m.ownerName ? ` · with ${m.ownerName}` : ""}
                  {m.rescheduledCount > 0 ? ` · moved ${m.rescheduledCount}×` : ""}
                </small>
                {m.note ? <small className="ai-rep-note">“{m.note}”</small> : null}
              </div>
              <div className="wtp-row">
                {m.status === "CANCELLED" ? <Chip tone="muted">Cancelled</Chip> : bookedByAi(m) ? <Chip tone="accent">AI booked</Chip> : <Chip tone="green">Booked</Chip>}
                {canEdit && isUpcoming(m) ? (
                  <>
                    <button type="button" className="btn outline sm" onClick={() => setMoving(m)}><Icon name="clock" size={14} /> Move</button>
                    <button type="button" className="btn outline sm" onClick={() => setCancelling(m)}><Icon name="x" size={14} /> Cancel</button>
                  </>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      <Modal
        open={Boolean(cancelling)}
        onClose={() => setCancelling(null)}
        title="Cancel this meeting?"
        sub={cancelling ? `${cancelling.guestName}, ${dateTimeLabel(cancelling.startsAt, zone)}` : undefined}
        icon="x"
        footer={
          <>
            <button type="button" className="btn outline" onClick={() => setCancelling(null)}>Keep it</button>
            <button
              type="button"
              className="btn danger"
              disabled={cancel.isPending}
              onClick={() => cancelling && cancel.mutate(cancelling.id, { onSuccess: () => setCancelling(null) })}
            >
              {cancel.isPending ? "Cancelling…" : "Cancel meeting"}
            </button>
          </>
        }
      >
        <p>The time becomes free again and the guest is told by email or message.</p>
      </Modal>
      {moving ? <MoveDialog meeting={moving} zone={zone} onClose={() => setMoving(null)} /> : null}
    </Card>
  );
}

function MoveDialog({ meeting, zone, onClose }: { meeting: Meeting; zone: string; onClose: () => void }) {
  const slots = useQuery({ queryKey: ["ai-rep", "booking", "slots-for", meeting.id], queryFn: () => bookingApi.slotsFor(meeting.id), staleTime: 0 });
  const [picked, setPicked] = useState<TimeSlot | null>(null);
  const [alternatives, setAlternatives] = useState<TimeSlot[] | null>(null);
  const [error, setError] = useState("");
  // Errors show inline in this dialog (with alternatives on a clash), so no extra toast.
  const move = useBookingAction((startsAt: string) => bookingApi.reschedule(meeting.id, startsAt), "Meeting moved", { errorToast: false });
  const list: TimeSlot[] = alternatives ?? slots.data?.slots ?? [];
  const days = groupByDay(list, zone).slice(0, 10);

  const submit = () => {
    if (!picked) return;
    setError("");
    move.mutate(picked.startsAt, {
      onSuccess: onClose,
      onError: (e: any) => {
        if (e?.response?.status === 409) {
          setAlternatives(e.response.data?.alternatives ?? []);
          setPicked(null);
          setError("That time was just taken. Pick another.");
        } else setError(errorText(e));
      },
    });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Move meeting"
      sub={`${meeting.guestName}, now ${dateTimeLabel(meeting.startsAt, zone)}`}
      icon="clock"
      width={560}
      footer={
        <>
          <button type="button" className="btn outline" onClick={onClose}>Close</button>
          <button type="button" className="btn accent" disabled={!picked || move.isPending} onClick={submit}>{move.isPending ? "Moving…" : "Move meeting"}</button>
        </>
      }
    >
      {slots.isLoading ? <TplLoading label="Finding free times…" /> : null}
      {slots.isError ? <TplAlert action={<button type="button" className="btn soft sm" onClick={() => void slots.refetch()}>Try again</button>}>Could not load free times. {errorText(slots.error)}</TplAlert> : null}
      {error ? <TplAlert tone="amber">{error}</TplAlert> : null}
      {!slots.isLoading && !slots.isError && days.length === 0 ? <TplEmpty icon="calendar" title="No free times" body="Open more hours or days in your availability." /> : null}
      <div className="ai-rep-slots">
        {days.map((day) => (
          <div key={day.key} className="ai-rep-slotday">
            <strong>{dayLabel(day.iso, zone)}</strong>
            <div className="ai-rep-slotrow">
              {day.slots.map((slot) => (
                <button key={slot.startsAt} type="button" className={picked?.startsAt === slot.startsAt ? "btn accent sm" : "btn outline sm"} aria-pressed={picked?.startsAt === slot.startsAt} onClick={() => setPicked(slot)}>
                  {timeLabel(slot.startsAt, zone)}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}
