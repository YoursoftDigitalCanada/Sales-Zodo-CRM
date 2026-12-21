import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/ui/use-toast";
import { errorText } from "../ai-rep-format";
import { bookingApi, type MeetingScope } from "./booking-service";
import { browserZone, validZone } from "./booking-format";

export const bookingKeys = {
  all: ["ai-rep", "booking"] as const,
  availability: ["ai-rep", "booking", "availability"] as const,
  meetings: (scope: string, leadId?: string) => ["ai-rep", "booking", "meetings", scope, leadId ?? ""] as const,
};

export function useAvailability() {
  return useQuery({ queryKey: bookingKeys.availability, queryFn: () => bookingApi.availability(), staleTime: 15_000 });
}

export function useMeetings(scope: MeetingScope, opts: { leadId?: string; enabled?: boolean; limit?: number } = {}) {
  return useQuery({
    queryKey: bookingKeys.meetings(scope, opts.leadId),
    queryFn: () => bookingApi.meetings({ scope, leadId: opts.leadId, limit: opts.limit }),
    enabled: opts.enabled ?? true,
    retry: false,
    refetchInterval: 60_000,
  });
}

/** A booking change: runs it, shows a toast, refreshes everything about meetings and the AI rep's own lists. */
export function useBookingAction<V>(fn: (vars: V) => Promise<unknown>, success: string, opts: { errorToast?: boolean } = {}) {
  const errorToast = opts.errorToast ?? true;
  const client = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      toast({ title: success });
      void client.invalidateQueries({ queryKey: ["ai-rep"] });
    },
    // A caller that shows the error inline turns the toast off so it is not reported twice.
    onError: (error) => {
      if (errorToast) toast({ title: "Could not do that", description: errorText(error), variant: "destructive" });
    },
  });
}

/** The time zone meetings are shown in: the owner's booking zone, else the browser's. */
export function useDisplayZone(): string {
  const availability = useAvailability();
  return validZone(availability.data?.availability.timezone) ?? browserZone();
}
