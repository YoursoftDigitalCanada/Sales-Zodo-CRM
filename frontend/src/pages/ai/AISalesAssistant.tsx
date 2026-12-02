import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Bot, ExternalLink, Send } from "lucide-react";
import { CrmPageHeaderMeta } from "@/components/crm/CrmPageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { askCopilot, type CopilotResponse } from "@/features/copilot";
import { getProjects } from "@/features/projects/services/projects-service";

const PROMPTS = [
  "Show hot leads",
  "Which deals are closing this week?",
  "Which reps have overdue tasks?",
  "Show high-value deals without next task",
  "Which subscriptions renew this month?",
];

interface AssistantRequest {
  message: string;
  deal?: { id: string; label: string } | null;
}

export default function AISalesAssistantPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [input, setInput] = useState("");
  const [contextDeal, setContextDeal] = useState<{ id: string; label: string } | null>(null);
  const [contextError, setContextError] = useState("");
  const handledContextRef = useRef("");
  const targetType = String(searchParams.get("targetType") || "").trim().toLowerCase();
  const requestedDealId = searchParams.get("dealId")?.trim()
    || (["deal", "project", "opportunity"].includes(targetType) ? searchParams.get("targetId")?.trim() || "" : "");
  const dealsQuery = useQuery({
    queryKey: ["ai-sales-assistant", "deal-context"],
    queryFn: () => getProjects({ limit: 200, sortBy: "updatedAt", sortOrder: "desc" }),
    enabled: Boolean(requestedDealId),
  });
  const dealOptions = useMemo(() => (dealsQuery.data || []).map((deal: any) => ({
    id: String(deal.id),
    label: deal.name || deal.organization || deal.dealName || "Deal",
  })), [dealsQuery.data]);
  const [messages, setMessages] = useState<Array<{ role: "user" | "assistant"; text: string; records?: any[]; aiAvailable?: boolean; discoveryResults?: CopilotResponse["discoveryResults"] }>>([
    { role: "assistant", text: "Ask me about leads, accounts, contacts, deals, proposals, invoices, payments, subscriptions, sales reps, or lead sources." },
  ]);
  const askMutation = useMutation({
    mutationFn: ({ message, deal }: AssistantRequest) => askCopilot(message, { module: deal ? "projects" : "general", entityId: deal?.id, page: "/ai/sales-assistant" }),
    onSuccess: (data) => {
      setMessages((items) => [...items, { role: "assistant", text: data.answer, discoveryResults: data.discoveryResults }]);
      setInput("");
    },
  });
  const send = (message = input, includeDealContext = true) => {
    if (!message.trim()) return;
    setMessages((items) => [...items, { role: "user", text: message }]);
    askMutation.mutate({ message, deal: includeDealContext ? contextDeal : null });
  };

  useEffect(() => {
    if (!requestedDealId || handledContextRef.current === requestedDealId || dealsQuery.isLoading) return;
    handledContextRef.current = requestedDealId;
    const deal = dealOptions.find((option) => option.id === requestedDealId);
    if (deal) {
      setContextDeal(deal);
      setContextError("");
      setInput((current) => current || `Review ${deal.label} and recommend the next best sales action.`);
      return;
    }

    setContextDeal(null);
    setContextError("The linked deal was not found or is not available to your account.");
    const next = new URLSearchParams(searchParams);
    ["dealId", "targetType", "targetId"].forEach((key) => next.delete(key));
    setSearchParams(next, { replace: true });
  }, [dealOptions, dealsQuery.isLoading, requestedDealId, searchParams, setSearchParams]);

  return (
    <div className="min-h-full">
      <header className="crm-page-header sticky top-0 z-30 mx-4 mt-4 md:mx-5">
        <div className="mx-auto max-w-5xl">
          <CrmPageHeaderMeta page="/ai/sales-assistant" />
        </div>
      </header>
      <main className="page-shell max-w-[1100px]">
        <div className="flex flex-wrap items-center gap-2">{contextDeal ? <Badge variant="outline">Deal: {contextDeal.label}</Badge> : null}{PROMPTS.map((prompt) => <Button key={prompt} variant="outline" size="sm" onClick={() => send(prompt, false)}>{prompt}</Button>)}</div>
        {contextError ? <p role="alert" className="text-sm text-destructive">{contextError}</p> : null}
        <section className="min-h-[520px] rounded-card border border-border bg-card p-4">
          <div className="space-y-4">
            {messages.map((message, index) => (
              <div key={index} className={message.role === "user" ? "ml-auto max-w-2xl rounded-lg bg-primary px-4 py-3 text-primary-foreground" : "w-full rounded-lg border border-border bg-background px-4 py-3 text-muted-foreground"}>
                <div className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase opacity-80">{message.role === "assistant" ? <Bot size={14} /> : null}{message.role === "assistant" ? "Sales AI" : "You"}{message.aiAvailable === false ? <Badge variant="outline">Deterministic mode</Badge> : null}</div>
                {message.discoveryResults?.length ? <>
                  <p className="mb-3 text-sm">Found {message.discoveryResults.length} businesses. Select results by typing <strong>select 1,2</strong>. Website status is Unknown when the source has not verified it.</p>
                  <div className="overflow-x-auto rounded-md border border-border">
                    <table className="w-full min-w-[650px] text-left text-sm">
                      <thead className="bg-muted text-foreground"><tr><th className="px-3 py-2">#</th><th className="px-3 py-2">Business</th><th className="px-3 py-2">City</th><th className="px-3 py-2">Phone</th><th className="px-3 py-2">Website</th><th className="px-3 py-2">Source</th></tr></thead>
                      <tbody>{message.discoveryResults.map((result) => <tr key={`${result.number}-${result.sourceUrl}`} className="border-t border-border text-foreground"><td className="px-3 py-2">{result.number}</td><td className="px-3 py-2 font-medium">{result.name}{result.duplicate ? <Badge variant="outline" className="ml-2">Possible duplicate</Badge> : null}</td><td className="px-3 py-2">{result.city || "—"}</td><td className="px-3 py-2">{result.phone || "—"}</td><td className="px-3 py-2">{result.websiteStatus === "listed" ? "Listed" : result.websiteStatus === "not_listed" ? "Not listed" : "Unknown"}</td><td className="px-3 py-2"><a href={result.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary underline">{result.source.toUpperCase()} <ExternalLink size={13} /></a></td></tr>)}</tbody>
                    </table>
                  </div>
                </> : <p className="whitespace-pre-wrap text-sm">{message.text}</p>}
                {message.records?.length ? <div className="mt-3 grid gap-2">{message.records.map((record) => <a key={`${record.type}-${record.id}`} href={record.href} className="flex items-center justify-between rounded-md bg-card px-3 py-2 text-sm text-foreground hover:bg-brand-hover"><span><strong>{record.type}</strong> · {record.label}<span className="ml-2 text-muted-foreground">{record.meta}</span></span><ExternalLink size={14} /></a>)}</div> : null}
              </div>
            ))}
            {askMutation.isPending ? <div className="max-w-xl rounded-lg border border-border bg-background px-4 py-3 text-sm text-muted-foreground">Thinking through your sales data...</div> : null}
          </div>
        </section>
        <form onSubmit={(e) => { e.preventDefault(); send(); }} className="flex gap-2">
          <Input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask: Why is this deal stuck?" />
          <Button type="submit" className="gap-2 bg-primary hover:bg-brand-active"><Send size={16} />Ask AI</Button>
        </form>
      </main>
    </div>
  );
}
