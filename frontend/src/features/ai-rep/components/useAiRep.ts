import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/ui/use-toast";
import { aiRepApi } from "../services/ai-rep-service";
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
