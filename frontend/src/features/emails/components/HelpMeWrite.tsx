import { useEffect, useRef, useState } from "react";
import Icon from "@/components/planora/tpl/Icon";
import { writeEmail, type WriteEmailPayload, type WriteEmailRefine, type WrittenEmail } from "@/features/sales-ai";
import { editorHtmlToText } from "../utils/editor-text";
import "./help-me-write.css";

type Snapshot = { subject: string; html: string };

const OUTREACH = [
  { label: "Intro email", text: "Write a first outreach email introducing our company and the services that fit them, and ask for a short 15-minute call." },
  { label: "Follow up", text: "Follow up politely on my last email. Keep it short, don't repeat the whole pitch, and offer a quick 10–15 minute call." },
  { label: "Thank you", text: "Thank them for their time on our call and confirm the next steps we discussed." },
  { label: "Book a call", text: "Ask for a short call this week to understand their goals, and suggest two time slots." },
];
const REPLY = [
  { label: "Reply helpfully", text: "Reply to their message: answer what they asked clearly and suggest the next step." },
  { label: "Accept meeting", text: "Reply that I'm happy to meet and ask which time works best for them." },
  { label: "Polite decline", text: "Reply politely that we can't help with this right now, and leave the door open." },
];
const REFINES: Array<{ id: WriteEmailRefine; label: string }> = [
  { id: "shorter", label: "Shorter" },
  { id: "longer", label: "Longer" },
  { id: "formal", label: "More formal" },
  { id: "friendly", label: "Friendlier" },
  { id: "polish", label: "Polish" },
];

export function HelpMeWriteTrigger({ onClick, active }: { onClick: () => void; active?: boolean }) {
  return (
    <button type="button" className={`hmw-trigger${active ? " on" : ""}`} onClick={onClick} aria-expanded={active}>
      <Icon name="sparkle" size={15} /> Help me write
    </button>
  );
}

/**
 * Gemini-style "Help me write" for a compose window. It reads and writes the
 * draft through the callbacks, so any editor can use it.
 */
export function HelpMeWrite({
  open,
  onClose,
  context,
  subject,
  setSubject,
  getBodyHtml,
  setBodyHtml,
  keepSubject = false,
  replaceableSubject = "",
  quotedHtml = "",
}: {
  open: boolean;
  onClose: () => void;
  /** Who it is to and what it answers; the server finds the CRM record. */
  context: Pick<WriteEmailPayload, "to" | "leadId" | "clientId" | "contactId" | "replyTo">;
  subject: string;
  setSubject: (value: string) => void;
  getBodyHtml: () => string;
  setBodyHtml: (html: string) => void;
  /** Replies keep their "Re:" subject. */
  keepSubject?: boolean;
  /** An automatic subject the AI may replace, e.g. "Regarding Sam Lee". */
  replaceableSubject?: string;
  /** Forwarded text that stays under the AI draft. */
  quotedHtml?: string;
}) {
  const [prompt, setPrompt] = useState("");
  const [stage, setStage] = useState<"ask" | "done">("ask");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState<WrittenEmail | null>(null);
  const [suggestedSubject, setSuggestedSubject] = useState("");
  const undoRef = useRef<Snapshot[]>([]);
  const aiSubjectRef = useRef("");
  const lastRef = useRef<Partial<WriteEmailPayload>>({});
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (open && stage === "ask") requestAnimationFrame(() => inputRef.current?.focus());
  }, [open, stage]);

  if (!open) return null;

  const replying = Boolean(context.replyTo?.text);
  const ideas = replying ? REPLY : OUTREACH;

  const currentText = (html = getBodyHtml()) => {
    let text = editorHtmlToText(html);
    if (quotedHtml) {
      const quoted = editorHtmlToText(quotedHtml).slice(0, 40);
      const at = quoted ? text.indexOf(quoted) : -1;
      if (at >= 0) text = text.slice(0, at);
      text = text.replace(/-{5,}\s*Forwarded message[\s\S]*$/i, "");
    }
    return text.trim();
  };

  /** `base` re-runs from an earlier state (Recreate) instead of the editor's. */
  const run = async (label: string, payload: Partial<WriteEmailPayload>, base?: Snapshot) => {
    setBusy(label);
    setError("");
    const before = base || { subject, html: getBodyHtml() };
    try {
      const written = await writeEmail({ ...context, ...payload, current: { subject: before.subject, body: currentText(before.html) } });
      lastRef.current = payload;
      if (!base) undoRef.current.push(before);
      setBodyHtml(quotedHtml ? `${written.bodyHtml}<br>${quotedHtml}` : written.bodyHtml);
      const canReplace = !keepSubject && (!subject.trim() || subject === aiSubjectRef.current || (Boolean(replaceableSubject) && subject === replaceableSubject));
      if (canReplace && written.subject) {
        setSubject(written.subject);
        aiSubjectRef.current = written.subject;
        setSuggestedSubject("");
      } else {
        setSuggestedSubject(!keepSubject && written.subject !== subject ? written.subject : "");
      }
      setResult(written);
      setStage("done");
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || "The AI could not write that. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  const create = () => {
    const instruction = prompt.trim();
    if (!instruction || busy) return;
    void run("create", { instruction });
  };

  const undo = () => {
    const last = undoRef.current.pop();
    if (!last) return;
    setBodyHtml(last.html);
    if (!keepSubject) setSubject(last.subject);
    if (!undoRef.current.length) {
      setStage("ask");
      setResult(null);
    }
  };

  const who = result?.recipient
    ? `${result.recipient.name} (${result.recipient.type === "client" ? "client" : result.recipient.type})`
    : context.to?.trim()
      ? context.to.trim()
      : "";

  return (
    <section className="hmw" aria-label="Help me write" onKeyDown={(event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    }}>
      <header className="hmw-head">
        <span className="hmw-mark"><Icon name="sparkle" size={15} /></span>
        <strong>Help me write</strong>
        <span className="hmw-sub">
          {stage === "done"
            ? who ? `Draft written for ${who}` : "Draft written"
            : "Knows your company, services, this contact's CRM record and your past emails with them"}
        </span>
        <button type="button" className="hmw-x" onClick={onClose} aria-label="Close Help me write">
          <Icon name="close" size={15} />
        </button>
      </header>

      {stage === "ask" ? (
        <>
          <div className={`hmw-box${busy ? " busy" : ""}`}>
            <textarea
              ref={inputRef}
              className="pl-bare hmw-input"
              rows={2}
              value={prompt}
              disabled={Boolean(busy)}
              placeholder={replying ? "How should I reply? e.g. thank them and propose Thursday at 2 pm" : "What should this email say? e.g. intro email for a website redesign, ask for a 15-min call"}
              onChange={(event) => setPrompt(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  create();
                }
              }}
              aria-label="What should the email say"
            />
            <button type="button" className="hmw-go" onClick={create} disabled={!prompt.trim() || Boolean(busy)}>
              {busy ? <Icon name="refresh" size={15} className="spin" /> : <Icon name="sparkle" size={15} />}
              {busy ? "Writing…" : "Create"}
            </button>
          </div>
          <div className="hmw-chips" role="group" aria-label="Ideas">
            {ideas.map((idea) => (
              <button key={idea.label} type="button" className="hmw-chip" disabled={Boolean(busy)} onClick={() => {
                setPrompt(idea.text);
                inputRef.current?.focus();
              }}>
                {idea.label}
              </button>
            ))}
            {currentText() && !busy ? (
              <button type="button" className="hmw-chip" onClick={() => void run("polish", { refine: "polish", instruction: prompt.trim() || undefined })}>
                Polish my draft
              </button>
            ) : null}
          </div>
        </>
      ) : (
        <>
          <div className="hmw-chips" role="group" aria-label="Refine the draft">
            {REFINES.map((option) => (
              <button key={option.id} type="button" className="hmw-chip" disabled={Boolean(busy)} onClick={() => void run(option.id, { refine: option.id })}>
                {busy === option.id ? <Icon name="refresh" size={13} className="spin" /> : null}
                {option.label}
              </button>
            ))}
            <span className="hmw-grow" />
            <button type="button" className="hmw-chip ghost" disabled={Boolean(busy)} onClick={() => {
              const base = undoRef.current[undoRef.current.length - 1];
              if (base) void run("again", lastRef.current, base);
            }}>
              <Icon name="refresh" size={13} className={busy === "again" ? "spin" : ""} /> Recreate
            </button>
            <button type="button" className="hmw-chip ghost" disabled={Boolean(busy)} onClick={undo}>
              <Icon name="replay" size={13} /> Undo
            </button>
            <button type="button" className="hmw-chip ghost" disabled={Boolean(busy)} onClick={() => setStage("ask")}>
              <Icon name="edit" size={13} /> New prompt
            </button>
          </div>
          {suggestedSubject ? (
            <p className="hmw-note">
              Suggested subject: <em>{suggestedSubject}</em>
              <button type="button" className="hmw-link" onClick={() => {
                setSubject(suggestedSubject);
                aiSubjectRef.current = suggestedSubject;
                setSuggestedSubject("");
              }}>Use it</button>
            </p>
          ) : null}
          <p className="hmw-note muted">Check names, dates and details before sending. Your mailbox signature is added when it sends.</p>
        </>
      )}
      {error ? <p className="hmw-error" role="alert">{error}</p> : null}
    </section>
  );
}
