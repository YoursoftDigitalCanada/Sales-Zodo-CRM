import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Bot, ExternalLink, Send } from "lucide-react";
import ReactMarkdown from "react-markdown";
import { CrmPageHeaderMeta } from "@/components/crm/CrmPageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { askSalesAI } from "@/features/sales-ai";
import { askCopilot, getCopilotState, type CopilotWorkflow } from "@/features/copilot/services/copilot-service";
import { getProjects } from "@/features/projects/services/projects-service";

const LEAD_CREATE_INTENT = /\b(?:create|add|new)\s+(?:a\s+|new\s+)?lead\b(?!\s+source)/i;
const PROSPECT_INTENT = /\b(?:create|start|set up|plan)\b.*\b(?:prospect(?:ing)?|outreach)\s+campaign\b/i;
const IMPORT_PROSPECT_INTENT = /\b(?:import|upload)\b.*\b(?:prospects?|csv)\b/i;
const DISCOVER_PROSPECT_INTENT = /\b(?:find|discover|search)\b.*\b(?:prospects?|leads?|people)\b/i;
const LEAD_QUESTIONS: Record<"fullName" | "email" | "phone" | "companyName" | "confirm", string> = {
  fullName: "What is the lead's full name?",
  email: "What is their work email?",
  phone: "What is their phone number?",
  companyName: "What is the company name?",
  confirm: "Review the draft and reply yes to create it, or cancel.",
};
const PROSPECT_QUESTIONS: Record<"name" | "region" | "count" | "credits" | "confirm", string> = {
  name: "What should this prospecting campaign be called?", region: "Which region should we target?",
  count: "What is the maximum number of candidates?", credits: "What is the maximum provider credit budget?",
  confirm: "Review the draft and reply yes to save it, or cancel.",
};

const PROMPTS = [
  "Show hot leads",
  "Which deals are closing this week?",
  "Which reps have overdue tasks?",
  "Show high-value deals without next task",
  "Which subscriptions renew this month?",
  "Create prospecting campaign",
  "Import prospects from CSV",
  "Find prospects for my campaign",
];

interface AssistantRequest {
  message: string;
  deal?: { id: string; label: string } | null;
  actionWorkflow: boolean;
}

export default function AISalesAssistantPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [input, setInput] = useState("");
  const [contextDeal, setContextDeal] = useState<{ id: string; label: string } | null>(null);
  const [contextError, setContextError] = useState("");
  const [leadWorkflowActive, setLeadWorkflowActive] = useState(false);
  const [prospectWorkflowActive, setProspectWorkflowActive] = useState(false);
  const workflowQuery = useQuery({ queryKey: ["ai-sales-assistant", "workflow"], queryFn: getCopilotState, retry: false });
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
  const [messages, setMessages] = useState<Array<{ role: "user" | "assistant"; text: string; records?: any[]; aiAvailable?: boolean }>>([
    { role: "assistant", text: "Ask me about leads, accounts, contacts, deals, proposals, invoices, payments, subscriptions, sales reps, or lead sources." },
  ]);
  useEffect(() => {
    if (!workflowQuery.data?.workflow || workflowQuery.data.workflow.status !== "pending") return;
    setLeadWorkflowActive(workflowQuery.data.workflow.kind === "lead_create");
    setProspectWorkflowActive(workflowQuery.data.workflow.kind === "prospecting_draft");
    const next = workflowQuery.data.workflow.nextField;
    const question = workflowQuery.data.workflow.kind === "lead_create"
      ? next && LEAD_QUESTIONS[next as keyof typeof LEAD_QUESTIONS]
      : next && PROSPECT_QUESTIONS[next as keyof typeof PROSPECT_QUESTIONS];
    setMessages((items) => [...items, {
      role: "assistant",
      text: question ? "Your draft is still open. " + question : "Your draft is still open. Continue or say cancel.",
    }]);
  }, [workflowQuery.data]);

  const askMutation = useMutation({
    mutationFn: ({ message, deal, actionWorkflow }: AssistantRequest) =>
      actionWorkflow
        ? askCopilot(message, { module: "general", page: "/ai/sales-assistant" })
        : askSalesAI(message, deal ? { dealId: deal.id } : undefined),
    onSuccess: (data) => {
      if ("workflow" in data && data.workflow?.kind === "lead_create") {
        setLeadWorkflowActive(data.workflow.status === "pending");
      }
      if ("workflow" in data && data.workflow?.kind === "prospecting_draft") {
        setProspectWorkflowActive(data.workflow.status === "pending");
      }
      setMessages((items) => [...items, { role: "assistant", text: data.answer, records: "records" in data ? data.records || [] : [], aiAvailable: "aiAvailable" in data ? data.aiAvailable : undefined }]);
      setInput("");
    },
    onError: () => {
      setMessages((items) => [...items, { role: "assistant", text: "I couldn't complete that request. Please try again." }]);
    },
  });
  const send = (message = input, includeDealContext = true) => {
    if (!message.trim()) return;
    setMessages((items) => [...items, { role: "user", text: message }]);
    askMutation.mutate({ message, deal: includeDealContext ? contextDeal : null, actionWorkflow: leadWorkflowActive || prospectWorkflowActive || LEAD_CREATE_INTENT.test(message) || PROSPECT_INTENT.test(message) || IMPORT_PROSPECT_INTENT.test(message) || DISCOVER_PROSPECT_INTENT.test(message) });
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
              <div key={index} className={message.role === "user" ? "ml-auto max-w-2xl rounded-lg bg-primary px-4 py-3 text-primary-foreground" : "max-w-3xl rounded-lg border border-border bg-background px-4 py-3 text-muted-foreground"}>
                <div className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase opacity-80">{message.role === "assistant" ? <Bot size={14} /> : null}{message.role === "assistant" ? "Zodo AI Agent" : "You"}{message.aiAvailable === false ? <Badge variant="outline">Deterministic mode</Badge> : null}</div>
                <div className="prose prose-sm max-w-none whitespace-pre-wrap text-inherit"><ReactMarkdown>{message.text}</ReactMarkdown></div>
                {message.records?.length ? <div className="mt-3 grid gap-2">{message.records.map((record) => <a key={`${record.type}-${record.id}`} href={record.href} className="flex items-center justify-between rounded-md bg-card px-3 py-2 text-sm text-foreground hover:bg-brand-hover"><span><strong>{record.type}</strong> · {record.label}<span className="ml-2 text-muted-foreground">{record.meta}</span></span><ExternalLink size={14} /></a>)}</div> : null}
              </div>
            ))}
            {askMutation.isPending ? <div className="max-w-xl rounded-lg border border-border bg-background px-4 py-3 text-sm text-muted-foreground">Thinking through your sales data...</div> : null}
          </div>
        </section>
        <form onSubmit={(e) => { e.preventDefault(); send(); }} className="flex gap-2">
          <Input value={input} onChange={(e) => setInput(e.target.value)} disabled={workflowQuery.isLoading || askMutation.isPending} placeholder="Ask: Why is this deal stuck?" />
          <Button type="submit" disabled={workflowQuery.isLoading || askMutation.isPending} className="gap-2 bg-primary hover:bg-brand-active"><Send size={16} />Ask AI</Button>
        </form>
      </main>
    </div>
  );
}
