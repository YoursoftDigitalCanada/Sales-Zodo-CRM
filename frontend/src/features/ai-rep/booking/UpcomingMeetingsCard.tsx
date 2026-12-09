import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Card, CardHead } from "@/components/planora/tpl/ui";
import { Icon } from "@/pages/workspace-tpl/parts";
import { bookingApi, type Meeting } from "./booking-service";
import { bookedByAi, browserZone, dateTimeLabel, isUpcoming, validZone } from "./booking-format";

/**
 * Dashboard card: the next booked meetings. Shows nothing until there is one (no empty card on every dashboard).
 * It does not use the query cache, so it works anywhere the dashboard is mounted.
 */
export function UpcomingMeetingsCard({ d = 0, allowed }: { d?: number; allowed: boolean }) {
  const [meetings, setMeetings] = useState<Meeting[] | null>(null);
  const [zone, setZone] = useState(browserZone());
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    let live = true;
    setFailed(false);
    Promise.all([bookingApi.meetings({ scope: "upcoming", limit: 5 }), bookingApi.availability().catch(() => null)])
      .then(([rows, a]) => {
        if (!live) return;
        setMeetings(rows.filter((m) => isUpcoming(m)));
        const tz = validZone(a?.availability.timezone);
        if (tz) setZone(tz);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => (allowed ? load() : undefined), [allowed, load]);

  if (!allowed) return null;
  if (failed) {
    return (
      <Card d={d}>
        <CardHead title="Booked meetings" sub="Could not load them" />
        <div className="wtp-pad"><button type="button" className="btn soft sm" onClick={() => void load()}>Try again</button></div>
      </Card>
    );
  }
  if (!meetings || meetings.length === 0) return null;
  return (
    <Card d={d} data-testid="upcoming-meetings-card">
      <CardHead title="Booked meetings" sub={`${meetings.length} coming up`}>
        <Link to="/booking-pages" className="btn sm ghost">View all</Link>
      </CardHead>
      <ul className="wtp-list wtp-pad">
        {meetings.map((m) => (
          <li key={m.id} className="wtp-item">
            <div>
              <strong>{m.guestName}</strong>
              <small>{dateTimeLabel(m.startsAt, zone)}{bookedByAi(m) ? " · AI booked" : ""}</small>
            </div>
            {m.leadId ? <Link to={`/leads/${encodeURIComponent(m.leadId)}`} className="btn outline sm" aria-label={`Open ${m.leadName || "the lead"}`}><Icon name="arrowUpRight" size={14} /> Lead</Link> : null}
          </li>
        ))}
      </ul>
    </Card>
  );
}
