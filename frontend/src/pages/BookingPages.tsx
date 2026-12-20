// Meeting booking: your booking link and hours, and every meeting booked by the AI Sales Rep, by a lead's own link, or by you.
import { useSearchParams } from "react-router-dom";
import { Segmented } from "@/components/planora/tpl/ui";
import { TplAlert, TplHead, TplKpis, TplPage } from "@/pages/workspace-tpl/parts";
import { usePermissionSnapshot } from "@/hooks/usePermissionAccess";
import { AvailabilityForm } from "@/features/ai-rep/booking/AvailabilityForm";
import { MeetingsPanel } from "@/features/ai-rep/booking/MeetingsPanel";
import { bookedByAi, isUpcoming } from "@/features/ai-rep/booking/booking-format";
import { useAvailability, useMeetings } from "@/features/ai-rep/booking/useBooking";
import "@/features/ai-rep/ai-rep.css";

type Tab = "upcoming" | "past" | "availability";
const TABS: Tab[] = ["upcoming", "past", "availability"];

export default function BookingPagesPage() {
  const [params, setParams] = useSearchParams();
  const requested = params.get("tab") as Tab | null;
  const tab: Tab = requested && TABS.includes(requested) ? requested : "upcoming";
  const setTab = (next: Tab) => setParams(next === "upcoming" ? {} : { tab: next }, { replace: true });
  const { isOwnerOrAdmin } = usePermissionSnapshot();

  const availability = useAvailability();
  const upcoming = useMeetings("upcoming");
  // Only meetings that are booked and still to come: the server already filters, and a cancelled one is never counted here either.
  const list = (upcoming.data ?? []).filter((m) => isUpcoming(m));
  const weekEnd = Date.now() + 7 * 86_400_000;
  const link = availability.data?.availability;

  const tiles = [
    { id: "upcoming", label: "Upcoming meetings", value: upcoming.isLoading ? "…" : list.length, icon: "calendar", tone: "accent", onClick: () => setTab("upcoming") },
    { id: "week", label: "In the next 7 days", value: upcoming.isLoading ? "…" : list.filter((m) => new Date(m.startsAt).getTime() <= weekEnd).length, icon: "clock", tone: "green" },
    { id: "ai", label: "Booked by the AI", value: upcoming.isLoading ? "…" : list.filter(bookedByAi).length, icon: "sparkle", tone: "accent" },
    { id: "link", label: "Booking link", value: availability.isLoading ? "…" : link?.enabled ? "On" : "Off", icon: "send", tone: link?.enabled ? "green" : "amber", onClick: () => setTab("availability") },
  ];

  return (
    <TplPage rootClass="ms-page wtp-booking" testId="booking-page">
      <TplHead page="/booking-pages" />
      <div className="ai-rep-tabs">
        <Segmented
          items={[
            { value: "upcoming", label: "Upcoming", icon: "calendar" },
            { value: "past", label: "Past", icon: "clock" },
            { value: "availability", label: "Hours and link", icon: "gear" },
          ]}
          value={tab}
          onChange={setTab}
          label="Meeting booking sections"
        />
      </div>
      {availability.isError ? (
        <TplAlert action={<button type="button" className="btn soft sm" onClick={() => void availability.refetch()}>Try again</button>}>
          Could not load your booking settings.
        </TplAlert>
      ) : null}
      {tab !== "availability" ? <TplKpis tiles={tiles} cols={4} /> : null}
      {tab !== "availability" && availability.data && !availability.data.bookingEnabled ? (
        <TplAlert tone="accent">The AI Sales Rep does not book meetings yet. {isOwnerOrAdmin ? "Turn it on in AI Sales Rep, Settings." : "Ask an owner or admin to turn it on."}</TplAlert>
      ) : null}
      {tab === "upcoming" ? (
        <MeetingsPanel scope="upcoming" title="Upcoming meetings" sub="Booked and still to come" emptyTitle="No meetings booked" emptyBody="Share your booking link, or let the AI Sales Rep offer times to interested leads. Meetings show here and in your calendar." d={200} />
      ) : null}
      {tab === "past" ? (
        <MeetingsPanel scope="past" title="Past meetings" sub="Newest first" canEdit={false} emptyTitle="No past meetings" emptyBody="Meetings that already happened, or were cancelled, show here." d={200} />
      ) : null}
      {/* Kept mounted (just hidden) on the other tabs so unsaved hours are not thrown away when switching tabs. */}
      <div hidden={tab !== "availability"}>
        <AvailabilityForm d={200} />
      </div>
    </TplPage>
  );
}
