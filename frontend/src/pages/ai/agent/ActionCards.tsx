import { useState } from "react";
import { Chip } from "@/components/planora/tpl/ui";
import { cx } from "@/components/planora/tpl/format";
import Icon from "@/components/planora/tpl/Icon";
import type { AgentAction } from "@/features/ai-agent";

/** Preview cards for changes and emails the agent wants to make. Nothing runs until the user approves. */
export function ActionCards({ actions, busy, decided, closed = false, onDecide }: {
  actions: AgentAction[];
  busy: boolean;
  decided?: Record<string, boolean>;
  /** No longer waiting (for example the chat moved on); undecided cards show as not done. */
  closed?: boolean;
  onDecide: (decisions: Array<{ id: string; approve: boolean }>) => void;
}) {
  const [picked, setPicked] = useState<Record<string, boolean>>(() => Object.fromEntries(actions.map((a) => [a.id, true])));
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const done = Boolean(decided) || closed;
  const count = Object.values(picked).filter(Boolean).length;

  return (
    <div className="agx-actions">
      {actions.map((action) => {
        const state = decided?.[action.id];
        const long = (action.preview.body || "").length > 360;
        return (
          <div key={action.id} className={cx("agx-card", action.kind === "send" && "send", done && (state ? "ok" : "no"))}>
            <div className="agx-card-head">
              {!done ? (
                <label className="agx-check">
                  <input type="checkbox" aria-label={`Include: ${action.preview.title}`} checked={Boolean(picked[action.id])} onChange={(e) => setPicked((p) => ({ ...p, [action.id]: e.target.checked }))} disabled={busy} />
                </label>
              ) : null}
              <Icon name={action.kind === "send" ? "mail" : action.tool === "create_task" ? "check" : "edit"} size={15} stroke={2} />
              <strong title={action.preview.title}>{action.preview.title}</strong>
              {action.kind === "send" ? <Chip tone="amber" className="agx-chip">Sends email</Chip> : null}
              {done ? <Chip tone={state ? "green" : "muted"} className="agx-chip">{state ? "Approved" : state === false ? "Declined" : "Not done"}</Chip> : null}
            </div>
            <dl className="agx-fields">
              {action.preview.fields.map((f, i) => (
                <div key={i}><dt>{f.label}</dt><dd>{f.value}</dd></div>
              ))}
            </dl>
            {action.preview.body ? (
              <pre className={cx("agx-body", long && !open[action.id] && "clamp")}>{action.preview.body}</pre>
            ) : null}
            {long ? (
              <button type="button" className="agx-link" onClick={() => setOpen((o) => ({ ...o, [action.id]: !o[action.id] }))}>
                {open[action.id] ? "Show less" : "Show full text"}
              </button>
            ) : null}
            {action.preview.warning ? <p className="agx-warn"><Icon name="info" size={13} /> {action.preview.warning}</p> : null}
          </div>
        );
      })}
      {!done ? (
        <div className="agx-decide">
          <button type="button" className="btn accent sm" disabled={busy || count === 0}
            onClick={() => onDecide(actions.map((a) => ({ id: a.id, approve: Boolean(picked[a.id]) })))}>
            <Icon name="check" size={14} /> {actions.length === 1 ? "Approve" : `Approve ${count} of ${actions.length}`}
          </button>
          <button type="button" className="btn outline sm" disabled={busy}
            onClick={() => onDecide(actions.map((a) => ({ id: a.id, approve: false })))}>
            Decline{actions.length > 1 ? " all" : ""}
          </button>
        </div>
      ) : null}
    </div>
  );
}
