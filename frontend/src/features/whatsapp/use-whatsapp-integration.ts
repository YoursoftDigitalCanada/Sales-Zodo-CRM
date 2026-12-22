import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import { aiRepApi } from "@/features/ai-rep/services/ai-rep-service";
import { useAiRepAvailable } from "@/features/ai-rep/components/useAiRep";
import {
  connectionsFromSummary,
  getCurrentTenantPlan,
  getWhatsAppPlanAccess,
} from "./whatsapp-store";

export const whatsappKeys = { summary: ["ai-rep", "messaging-summary"] as const };

/** The workspace's WhatsApp sender, read from the server. Nothing is kept in the browser. */
export function useWhatsAppIntegration() {
  // The summary lives under /ai-rep, which answers 403 when the workspace has no AI module (NEW-048).
  const available = useAiRepAvailable();
  const summary = useQuery({
    queryKey: whatsappKeys.summary,
    queryFn: () => aiRepApi.messagingSummary(),
    enabled: available,
    staleTime: 30_000,
    retry: false,
  });

  return useMemo(() => {
    const plan = getCurrentTenantPlan();
    const access = getWhatsAppPlanAccess(plan);
    const connections = connectionsFromSummary(summary.data);

    return {
      plan,
      access,
      connections,
      primaryConnection: connections[0] ?? null,
      isConnected: connections.length > 0,
      hasCapacity: connections.length < access.maxNumbers,
      isLoading: summary.isLoading,
      isError: summary.isError,
      error: summary.error,
      refetch: summary.refetch,
    };
  }, [summary.data, summary.isLoading, summary.isError, summary.error, summary.refetch]);
}
