import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Card, CardHead, Chip } from "@/components/planora/tpl/ui";
import { cx } from "@/components/planora/tpl/format";
import { Icon, TplAlert, TplHead, TplPage } from "@/pages/workspace-tpl/parts";
import { askCopilot, type CopilotResponse } from "@/features/copilot";
import { getProjects } from "@/features/projects/services/projects-service";
import { useToast } from "@/components/ui/use-toast";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";

const PROMPTS = [
  "Show hot leads",
  "Which deals are closing this week?",
  "Which reps have overdue tasks?",
  "Show high-value deals without next task",
  "Which subscriptions renew this month?",
];

const WELCOME = "Ask me about leads, accounts, contacts, deals, proposals, invoices, payments, subscriptions, sales reps, or lead sources.";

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
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const { toast } = useToast();
  const canUseAssistant = useCanPerformAction("sales_assistant", "view");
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
    { role: "assistant", text: WELCOME },
  ]);
  const askMutation = useMutation({
    mutationFn: ({ message, deal }: AssistantRequest) => askCopilot(message, { module: deal ? "projects" : "general", entityId: deal?.id, page: "/ai/sales-assistant" }),
    onSuccess: (data) => {
      setMessages((items) => [...items, { role: "assistant", text: data.answer, discoveryResults: data.discoveryResults }]);
      setInput("");
    },
    onError: (error: any) => {
      const reason = error?.response?.data?.message || error?.message;
      setMessages((items) => [...items, { role: "assistant", text: `Sorry, I could not answer that right now${reason ? ` (${reason})` : ""}. Please try again.` }]);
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

  /* The top bar's "New Conversation" action: clear the thread and put the cursor in the composer. */
  useEffect(() => {
    const onNew = () => {
      if (!canUseAssistant) {
        toast({ title: "Access denied", description: "You do not have permission to use the AI sales assistant.", variant: "destructive" });
        return;
      }
      if (askMutation.isPending) {
        toast({ title: "Still answering", description: "Wait for the current answer to finish, then start a new conversation." });
        return;
      }
      askMutation.reset();
      setMessages([{ role: "assistant", text: WELCOME }]);
      setInput("");
      composerRef.current?.focus();
    };
    window.addEventListener("zodo:sales-assistant-new", onNew);
    return () => window.removeEventListener("zodo:sales-assistant-new", onNew);
  }, [askMutation, canUseAssistant, toast]);

  const bodyRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, askMutation.isPending]);

  return (
    <TplPage rootClass="ms-page wtp-ai-chat">
      <TplHead page="/ai/sales-assistant" />
      {contextError ? <TplAlert>{contextError}</TplAlert> : null}
      <div className="ms">
        <Card className="ms-list wtp-ai-prompts" d={0}>
          <CardHead title="Ask about your pipeline" sub="Answers come from your live CRM records." />
          {contextDeal ? (
            <div className="wtp-row" style={{ marginBottom: 12 }}>
              <Chip tone="accent" dot>Deal: {contextDeal.label}</Chip>
            </div>
          ) : null}
          <ul className="wtp-list">
            {PROMPTS.map((prompt, i) => (
              <li key={prompt} className="rv" style={{ "--i": i + 1 }}>
                <button type="button" className="ms-pick" onClick={() => send(prompt, false)} disabled={askMutation.isPending}>
                  <span className="ct-kpi-ic wtp-ai-ic" style={{ "--kc": "var(--accent)" }}>
                    <Icon name="sparkle" size={16} stroke={2} />
                  </span>
                  <span>
                    <strong>{prompt}</strong>
                  </span>
                  <Icon name="arrowRight" size={15} />
                </button>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="ms-chat" d={80}>
          <header className="ms-head">
            <span className="ct-kpi-ic" style={{ "--kc": "var(--accent)", width: 44, height: 44 }}>
              <Icon name="sparkle" size={20} stroke={2} />
            </span>
            <div className="ms-head-txt">
              <strong>Sales AI</strong>
              <small className={cx(askMutation.isPending && "typing", "on")}>{askMutation.isPending ? "thinking…" : "Leads, deals, invoices, reps and more"}</small>
            </div>
          </header>

          <div className="ms-body" ref={bodyRef}>
            {messages.map((message, index) => (
              <div key={index} className={cx("ms-group", message.role === "user" && "mine")} style={{ "--i": Math.min(index, 8) }}>
                {message.role === "user" ? null : (
                  <span className="ct-kpi-ic wtp-ai-ic" style={{ "--kc": "var(--accent)" }}>
                    <Icon name="sparkle" size={15} stroke={2} />
                  </span>
                )}
                <div className="ms-bubbles">
                  <div className="ms-bwrap">
                    <div className={cx("ms-b", message.discoveryResults?.length && "wtp-ai-wide")}>
                      {message.aiAvailable === false ? <Chip tone="amber" className="wtp-ai-chip">Deterministic mode</Chip> : null}
                      {message.discoveryResults?.length ? (
                        <>
                          <p className="wtp-ai-p">
                            Found {message.discoveryResults.length} businesses. Select results by typing <strong>select 1,2</strong>. Website status is Unknown when the source has not verified it.
                          </p>
                          <div className="table-wrap">
                            <table className="table wtp-ai-table">
                              <thead>
                                <tr><th>#</th><th>Business</th><th>City</th><th>Phone</th><th>Website</th></tr>
                              </thead>
                              <tbody>
                                {message.discoveryResults.map((result) => (
                                  <tr key={`${result.number}-${result.sourceUrl}`}>
                                    <td>{result.number}</td>
                                    <td>
                                      <strong>{result.name}</strong>
                                      {result.duplicate ? <Chip tone="amber" className="wtp-ai-chip">Possible duplicate</Chip> : null}
                                    </td>
                                    <td>{result.city || "—"}</td>
                                    <td>{result.phone || "—"}</td>
                                    <td>{result.websiteStatus === "listed" ? "Listed" : result.websiteStatus === "not_listed" ? "Not listed" : "Unknown"}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </>
                      ) : (
                        <span className="wtp-prose wtp-ai-text">{message.text}</span>
                      )}
                      {message.records?.length ? (
                        <div className="wtp-list wtp-ai-records">
                          {message.records.map((record) => (
                            <a key={`${record.type}-${record.id}`} href={record.href} className="wtp-item">
                              <div>
                                <strong>{record.type} · {record.label}</strong>
                                <small>{record.meta}</small>
                              </div>
                              <Icon name="external" size={14} />
                            </a>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </div>
                  <time>{message.role === "assistant" ? "Sales AI" : "You"}</time>
                </div>
              </div>
            ))}
            {askMutation.isPending ? (
              <div className="ms-group typing">
                <span className="ct-kpi-ic wtp-ai-ic" style={{ "--kc": "var(--accent)" }}>
                  <Icon name="sparkle" size={15} stroke={2} />
                </span>
                <div className="ms-b ms-dots" aria-label="Thinking through your sales data...">
                  <i />
                  <i />
                  <i />
                </div>
              </div>
            ) : null}
          </div>

          <form
            className="ms-composer"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <textarea
              ref={composerRef}
              rows={Math.min(4, Math.max(1, input.split("\n").length))}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              placeholder="Ask: Why is this deal stuck?"
              aria-label="Ask the sales assistant"
            />
            <button type="submit" className="ms-send" disabled={!input.trim() || askMutation.isPending} aria-label="Ask AI">
              <Icon name="send" size={18} />
            </button>
          </form>
        </Card>
      </div>
    </TplPage>
  );
}
