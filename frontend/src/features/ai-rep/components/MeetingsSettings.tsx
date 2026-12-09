import { Link } from "react-router-dom";
import { Card, CardHead, Toggle } from "@/components/planora/tpl/ui";
import { useAvailability } from "../booking/useBooking";
import { aiRepApi } from "../services/ai-rep-service";
import type { AiRepSettings } from "../types";
import { useAiRepAction } from "./useAiRep";

/** The switch that lets the AI Sales Rep offer and book meeting times. Off until the owner turns it on, and it cannot be turned on before booking hours are on. */
export function MeetingsSettings({ settings, readOnly }: { settings: AiRepSettings; readOnly: boolean }) {
  const save = useAiRepAction((bookingEnabled: boolean) => aiRepApi.updateSettings({ bookingEnabled }), "Settings saved");
  const hours = useAvailability();
  const on = settings.bookingEnabled === true;
  const hoursOn = hours.data?.availability.enabled === true || hours.data?.workspaceHoursOn === true;
  // Turning it OFF is always allowed; turning it ON needs booking hours that are on.
  const blocked = !on && !hoursOn;
  return (
    <Card d={380}>
      <CardHead title="Meetings" sub="Let the AI Sales Rep book a time with interested leads" />
      <div className="wtp-pad ai-rep-form">
        <div className="ai-rep-switch">
          <div>
            <strong>Book meetings automatically</strong>
            <small>
              {on
                ? hours.isSuccess && !hoursOn
                  ? "On, but your booking hours are off, so the AI cannot offer times. Turn on your booking hours."
                  : "When a lead wants to talk, the AI offers three free times on the channel they wrote on and books the one they pick."
                : blocked
                  ? hours.isLoading
                    ? "Checking your booking hours…"
                    : "Off. Turn on your booking hours first, then you can switch this on."
                  : "Off. Interested leads are handed to you, as before."}
            </small>
          </div>
          <Toggle on={on} onChange={(next: boolean) => !readOnly && !(next && blocked) && save.mutate(next)} disabled={readOnly || save.isPending || blocked} label="Book meetings automatically" />
        </div>
        <div className="wtp-row">
          <Link className="btn outline sm" to="/booking-pages?tab=availability">Set your booking hours and link</Link>
          <Link className="btn outline sm" to="/booking-pages">See booked meetings</Link>
        </div>
      </div>
    </Card>
  );
}
