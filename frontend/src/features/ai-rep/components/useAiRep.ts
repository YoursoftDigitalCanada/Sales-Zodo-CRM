import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/ui/use-toast";
import { aiRepApi } from "../services/ai-rep-service";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import { errorText } from "../ai-rep-format";

export const aiRepKeys = {
  all: ["ai-rep"] as const,
  settings: ["ai-rep", "settings"] as const,
  overview: ["ai-rep", "overview"] as const,
};

export function useAiRepSettings() {
  return useQuery({ queryKey: aiRepKeys.settings, queryFn: () => aiRepApi.getSettings(), staleTime: 15_000 });
}

/** Runs a mutation, refreshes every AI Sales Rep query, and shows a toast. */
export function useAiRepAction<V>(fn: (vars: V) => Promise<unknown>, success: string) {
  const client = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      toast({ title: success });
      void client.invalidateQueries({ queryKey: aiRepKeys.all });
    },
    onError: (error) => toast({ title: "Could not do that", description: errorText(error), variant: "destructive" }),
  });
}

/** True when the person may see the AI Sales Rep and the tenant has switched it on. Nothing is requested otherwise. */
export function useAiRepEnabled(): boolean {
  const canView = useCanPerformAction("sales_assistant", "view");
  const settings = useQuery({
    queryKey: aiRepKeys.settings,
    queryFn: () => aiRepApi.getSettings(),
    staleTime: 60_000,
    enabled: canView,
    retry: false,
  });
  return canView && settings.data?.settings.enabled === true;
}

/** Enrollment status by lead id for the leads shown on a page. Empty while the feature is off. */
export function useAiRepStatuses(leadIds: string[]): Map<string, string> {
  const enabled = useAiRepEnabled();
  const ids = Array.from(new Set(leadIds)).slice(0, 100).sort();
  const list = useQuery({
    queryKey: ["ai-rep", "enrollments", "by-leads", ids.join(",")],
    queryFn: () => aiRepApi.list({ leadIds: ids, limit: 100 }),
    enabled: enabled && ids.length > 0,
    retry: false,
    staleTime: 30_000,
  });
  return new Map((list.data?.items ?? []).map((row) => [row.leadId, row.status]));
}
