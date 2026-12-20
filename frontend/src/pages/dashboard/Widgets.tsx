// Ported from the Planora template (pages/dashboard/Widgets.jsx). Same markup and
// classes; the template store is replaced by CRM records and callbacks.
import { useEffect, useRef, useState } from "react";
import Icon from "@/components/planora/tpl/Icon";
import Illustration from "@/components/planora/tpl/Illustrations";
import { Avatar, AvatarStack, Card, CardHead, Chip, CountUp, Empty, Menu, Priority, Progress, Ring, Segmented } from "@/components/planora/tpl/ui";
import {
  DAYS,
  MONTHS,
  MONTHS_LONG,
  addDays,
  ago,
  ampm,
  ampmShort,
  cx,
  dayTime,
  duration,
  fromIsoDay,
  hhmm,
  isoDay,
  sameDay,
  startOfWeek,
  until,
  weekdayDate,
} from "@/components/planora/tpl/format";
import { uiZoom, useNow } from "@/components/planora/tpl/hooks";
import { copyText } from "@/components/planora/tpl/files";
import { EVENT_KIND, type DashEvent, type DashNote, type DashTask, type Person } from "./model";

/* ============================================================
   Notifications — swipe (or tap ⋯) to reveal actions
   ============================================================ */
function NoteItem({ n, open, onOpen, i, onRemove, onOpenTarget, onRead }: any) {
  const drag = useRef<any>(null);
  const card = useRef<HTMLDivElement>(null);
  // Delete is permanent, so the tray asks for a second click before removing.
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    if (!confirming) return undefined;
    const t = window.setTimeout(() => setConfirming(false), 4000);
    return () => window.clearTimeout(t);
  }, [confirming]);
  useEffect(() => {
    if (!open) setConfirming(false);
  }, [open]);
  const askDelete = () => {
    onOpen(n.id);
    setConfirming(true);
  };

  /* pointer swipe: drag left to reveal the action tray */
  const down = (e: any) => {
    if (e.target.closest("button, input, a")) return;
    drag.current = { x: e.clientX, base: open ? -64 : 0, moved: false, z: uiZoom() };
    card.current!.style.transition = "none";
    card.current!.setPointerCapture?.(e.pointerId);
  };
  const move = (e: any) => {
    if (!drag.current) return;
    const dx = Math.min(0, Math.max(-90, drag.current.base + (e.clientX - drag.current.x) / drag.current.z));
    if (Math.abs(e.clientX - drag.current.x) > 4) drag.current.moved = true;
    card.current!.style.transform = `translateX(${dx}px)`;
  };
  const up = (e: any) => {
    if (!drag.current) return;
    const dx = drag.current.base + (e.clientX - drag.current.x) / drag.current.z;
    const moved = drag.current.moved;
    drag.current = null;
    card.current!.style.transition = "";
    card.current!.style.transform = "";
    if (moved) onOpen(dx < -32 ? n.id : null);
  };

  return (
    <li className={cx("nt", open && "open")} style={{ "--i": i }}>
      <div className="nt-tray" aria-hidden={!open}>
        <button
          type="button"
          className={cx(confirming && "nt-confirm")}
          onClick={() => (confirming ? onRemove(n) : setConfirming(true))}
          aria-label={confirming ? "Confirm delete notification" : "Delete notification"}
          title={confirming ? "Click again to delete" : "Delete"}
          tabIndex={open ? 0 : -1}
        >
          <Icon name={confirming ? "check" : "trash"} size={17} />
        </button>
        <button type="button" onClick={() => onOpenTarget(n)} aria-label="Open" title="Open" tabIndex={open ? 0 : -1}>
          <Icon name="external" size={16} />
        </button>
      </div>
      <div className="nt-card" ref={card} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <div className="nt-top">
          <strong>
            {n.title}
            {n.unread ? <i className="nt-dot" /> : null}
          </strong>
          <Menu
            items={[
              { label: open ? "Hide actions" : "Show actions", icon: "sliders", run: () => onOpen(open ? null : n.id) },
              { label: "Open", icon: "external", run: () => onOpenTarget(n) },
              ...(n.unread ? [{ label: "Mark as read", icon: "check", run: () => onRead(n) }] : []),
              "divider",
              { label: "Delete…", icon: "trash", tone: "danger", run: askDelete },
            ]}
          />
        </div>
        {n.message ? <p className="nt-sub">{n.message}</p> : null}
        <div className="nt-meta">
          <span>
            <Icon name="clock" size={14} /> {ago(n.time)}
          </span>
        </div>
      </div>
    </li>
  );
}

export function NotificationsCard({ d, notes, onClear, onRemove, onOpenTarget, onRead, onMore }: any) {
  const [open, setOpen] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const list = notes.slice(0, 3);

  // The action tray opens only when the user swipes or picks "Show actions";
  // it no longer slides open on its own after load.
  const clear = () => {
    const shown = list;
    setClearing(true);
    window.setTimeout(() => {
      setClearing(false);
      onClear(shown);
    }, 380);
  };

  return (
    <Card className="notes-card" d={d}>
      <CardHead title="Notifications">
        <button type="button" className="link-btn" onClick={clear} disabled={!notes.length} title="Mark the notifications shown here as read">
          <Icon name="check" size={15} /> Clear
        </button>
      </CardHead>
      {list.length ? (
        <ul className={cx("nt-list", clearing && "clearing")}>
          {list.map((n: DashNote, i: number) => (
            <NoteItem key={n.id} n={n} i={i} open={open === n.id} onOpen={setOpen} onRemove={onRemove} onOpenTarget={onOpenTarget} onRead={onRead} />
          ))}
        </ul>
      ) : (
        <Empty icon="checkCircle" title="You’re all caught up" body="New mentions, messages and reminders will show up here." />
      )}
      {notes.length > 3 ? (
        <p className="nt-more rv">
          {onMore ? (
            <button type="button" className="link-btn" onClick={onMore}>
              +{notes.length - 3} more in Notifications
            </button>
          ) : (
            <>+{notes.length - 3} more in Notifications</>
          )}
        </p>
      ) : null}
    </Card>
  );
}

/* ============================================================
   Assignments — a stacked deck you can flip through
   ============================================================ */
const dueChip = (t: DashTask, nowMs: number) => {
  const now = new Date(nowMs);
  if (t.status === "done") return { label: "Done", tone: "green" };
  if (!t.due) return { label: "No due date", tone: "muted" };
  const label = until(t.due.getTime(), now.getTime());
  if (t.due < now && !sameDay(t.due, now)) return { label, tone: "red" };
  return { label: sameDay(t.due, now) ? "Due today" : `Due ${label}`, tone: sameDay(t.due, now) ? "amber" : "blue" };
};

export function AssignmentsCard({ d, tasks, onToggle, onOpen, onAdd }: any) {
  const now = useNow(60000);
  const [idx, setIdx] = useState(0);
  const [editing, setEditing] = useState(false);
  const [dir, setDir] = useState(1);
  const n = tasks.length;
  const cur = n ? ((idx % n) + n) % n : 0;
  const flip = (step: number) => {
    setDir(step);
    setIdx((x) => x + step);
  };
  const a: DashTask | undefined = tasks[cur];
  const done = tasks.filter((x: DashTask) => x.status === "done").length;
  const people: Person[] = [...new Map<string, Person>(tasks.filter((x: DashTask) => x.assignee).map((x: DashTask) => [x.assignee!.id, x.assignee!] as [string, Person])).values()];

  return (
    <Card className="assign-card" d={d}>
      <CardHead title="Assignments">
        <button type="button" className={cx("link-btn", editing && "on")} onClick={() => setEditing((e) => !e)} aria-pressed={editing}>
          <Icon name={editing ? "check" : "pencil"} size={15} /> {editing ? "Done" : "Edit"}
        </button>
      </CardHead>
      {a ? (
        <div className="deck rv" style={{ "--i": 1 }}>
          {n > 2 ? <i className="deck-shadow two" /> : null}
          {n > 1 ? <i className="deck-shadow one" /> : null}
          <article key={`${a.id}-${idx}`} className={cx("as", a.status === "done" && "done", dir > 0 ? "in-r" : "in-l")}>
            <div className="as-top">
              <span className="as-tags">
                {a.tags.map((t, i) => (
                  <span key={t} className={i === 0 ? "hl" : ""}>
                    {t}
                  </span>
                ))}
              </span>
              <Menu
                items={[
                  { label: a.status === "done" ? "Mark as open" : "Mark as done", icon: "check", run: () => onToggle(a) },
                  { label: "Open task", icon: "external", run: () => onOpen(a) },
                ]}
              />
            </div>
            <div className="as-mid">
              <h4>{a.title}</h4>
              <Priority value={a.priority} />
            </div>
            <div className="as-foot">
              <Chip tone={dueChip(a, now).tone} className="fill">
                {dueChip(a, now).label}
              </Chip>
              {a.assignee ? (
                <span className="as-who">
                  {a.assignee.name}
                  <Avatar name={a.assignee.name} hue={a.assignee.hue} size={26} />
                </span>
              ) : null}
            </div>
            {editing ? (
              <div className="as-edit">
                <button type="button" className="btn sm soft" onClick={() => onOpen(a)}>
                  <Icon name="pencil" size={14} /> Edit
                </button>
                <button type="button" className="btn sm soft" onClick={() => onToggle(a)}>
                  <Icon name="check" size={14} /> {a.status === "done" ? "Reopen" : "Done"}
                </button>
              </div>
            ) : null}
          </article>
        </div>
      ) : (
        <Empty icon="edit" title="Nothing assigned" body="Hand off a piece of work to a teammate." />
      )}
      {n > 1 ? (
        <div className="deck-nav rv" style={{ "--i": 2 }}>
          <button type="button" className="icon-btn sm" onClick={() => flip(-1)} aria-label="Previous assignment">
            <Icon name="chevLeft" size={17} />
          </button>
          <span className="deck-dots">
            {tasks.map((x: DashTask, i: number) => (
              <i key={x.id} className={i === cur ? "on" : ""} />
            ))}
          </span>
          <button type="button" className="icon-btn sm" onClick={() => flip(1)} aria-label="Next assignment">
            <Icon name="chevRight" size={17} />
          </button>
        </div>
      ) : null}
      {n ? (
        <div className="as-sum rv" style={{ "--i": 3 }}>
          <div className="as-sum-top">
            <span>Team progress</span>
            <span>
              <b>{done}</b> of {n} done
            </span>
          </div>
          <Progress value={(done / n) * 100} />
          {people.length ? <AvatarStack people={people} size={26} max={5} /> : null}
        </div>
      ) : null}
      {onAdd ? (
        <button type="button" className="dashed-add rv" style={{ "--i": 4 }} onClick={onAdd}>
          <span>
            <Icon name="plus" size={16} stroke={2.6} />
          </span>
          Add new assignment
        </button>
      ) : null}
    </Card>
  );
}

/* ============================================================
   Calendar — week strip + the day's agenda
   ============================================================ */
const timeRange = (e: DashEvent) => {
  const start = hhmm(e.start);
  if (!e.end || e.end <= e.start) return { short: ampm(start), long: ampm(start) };
  const end = hhmm(e.end);
  return { short: `${ampm(start).replace(/ (AM|PM)$/, "")}-${ampm(end)}`, long: `${start} - ${end}` };
};

export function CalendarCard({ d, events, onGo, onAdd }: any) {
  const today = new Date();
  const [week, setWeek] = useState(0);
  const [dir, setDir] = useState(0);
  const [sel, setSel] = useState(() => isoDay(today));
  const start = addDays(startOfWeek(today), week * 7);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const busy = new Set(events.map((e: DashEvent) => isoDay(e.start)));
  const dayEvents = events.filter((e: DashEvent) => isoDay(e.start) === sel).sort((a: DashEvent, b: DashEvent) => +a.start - +b.start);
  const shown = dayEvents.slice(0, 3);
  const mid = days[3];

  const step = (s: number) => {
    setDir(s);
    setWeek((w) => w + s);
    setSel(isoDay(addDays(fromIsoDay(sel), s * 7)));
  };

  return (
    <Card className="cal-card" d={d}>
      <CardHead title={`${MONTHS_LONG[mid.getMonth()]} ${mid.getFullYear()}`}>
        {week !== 0 ? (
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              setDir(-Math.sign(week));
              setWeek(0);
              setSel(isoDay(today));
            }}
          >
            Today
          </button>
        ) : null}
        <button type="button" className="cal-arrow" onClick={() => step(-1)} aria-label="Previous week">
          <Icon name="chevLeft" size={15} stroke={2.2} />
        </button>
        <button type="button" className="cal-arrow" onClick={() => step(1)} aria-label="Next week">
          <Icon name="chevRight" size={15} stroke={2.2} />
        </button>
      </CardHead>

      <div key={week} className={cx("week rv", dir > 0 && "from-r", dir < 0 && "from-l")} style={{ "--i": 1 }}>
        {days.map((day, i) => {
          const iso = isoDay(day);
          return (
            <button key={iso} type="button" className={cx("wd", sel === iso && "on", sameDay(day, today) && "today")} onClick={() => setSel(iso)} style={{ "--j": i }} aria-pressed={sel === iso}>
              <small>{DAYS[day.getDay()]}</small>
              <strong>{day.getDate()}</strong>
              {busy.has(iso) ? <i /> : null}
            </button>
          );
        })}
      </div>

      <div key={sel} className="agenda">
        {shown.length ? (
          shown.map((e: DashEvent, i: number) => {
            const t = EVENT_KIND[e.kind];
            const range = timeRange(e);
            return (
              <div key={e.id} className="ag" style={{ "--i": i }}>
                <div className="ag-time">
                  <span>{range.short}</span>
                  <i />
                </div>
                <div className="ag-row">
                  <span className="ag-ic" style={{ "--tc": t.color }}>
                    <Icon name={t.icon} size={18} />
                  </span>
                  <span className="ag-txt">
                    <strong>{e.title}</strong>
                    <small>
                      {range.long} <i style={{ background: t.color }} /> {e.location || t.label}
                    </small>
                  </span>
                  <Menu
                    icon="dotsV"
                    items={[
                      ...(e.link ? [{ label: "Join call", icon: "video", run: () => window.open(e.link, "_blank", "noopener,noreferrer") }] : []),
                      { label: "Open in calendar", icon: "calendar", run: () => onGo(e.path) },
                    ]}
                  />
                </div>
              </div>
            );
          })
        ) : (
          <div className="ag-empty">
            <span>
              <Icon name="sparkle" size={18} />
            </span>
            <p>
              <strong>No meetings</strong>
              Enjoy the focus time.
            </p>
            {onAdd ? (
              <button type="button" className="btn sm soft" onClick={onAdd}>
                <Icon name="plus" size={14} stroke={2.4} /> Add
              </button>
            ) : null}
          </div>
        )}
        {dayEvents.length > 3 ? (
          <button type="button" className="ag-more" onClick={() => onGo("/calendar")}>
            +{dayEvents.length - 3} more on {weekdayDate(fromIsoDay(sel))} <Icon name="arrowRight" size={14} />
          </button>
        ) : null}
      </div>
    </Card>
  );
}

/* ============================================================
   Today tasks
   ============================================================ */
const VIEWS = [
  { value: "list", label: "List", icon: "rows" },
  { value: "grid", label: "Cards", icon: "grid" },
  { value: "board", label: "Board", icon: "board" },
];

function TaskMeta({ t }: { t: DashTask }) {
  return (
    <span className="tk-meta">
      <span>
        <Icon name="paperclip" size={13} /> {t.attachments}
      </span>
      <i />
      {t.comments ? (
        <span>
          <Icon name="comment" size={13} /> {t.comments}
        </span>
      ) : t.due ? (
        <span>
          <Icon name="calendar" size={13} /> {t.due.getDate()} {MONTHS_LONG[t.due.getMonth()]}
        </span>
      ) : null}
    </span>
  );
}

export function TodayTasks({ d, tasks, team, openCount, onToggle, onOpen, onGo, onInvite, onAdd, toast }: any) {
  const [view, setView] = useState("list");
  const [editing, setEditing] = useState(false);
  const list: DashTask[] = tasks.slice(0, 4);

  const share = async () => {
    const ok = await copyText(`${window.location.origin}/tasks`);
    toast({ title: ok ? "Link copied" : "Sharing is blocked here", description: ok ? "Anyone on your team can open today’s tasks." : "Copy the address bar instead." });
  };

  return (
    <Card className="tasks-card" d={d}>
      <header className="card-head rv tk-head">
        <div className="tk-title">
          <h3>Today tasks</h3>
          {team.length || onInvite ? <AvatarStack people={team.slice(0, 4)} size={30} onAdd={onInvite} addLabel="Invite teammate" /> : null}
        </div>
        <div className="card-actions">
          <Segmented className="round" size="sm" iconOnly items={VIEWS} value={view} onChange={setView} label="Task view" />
          <button type="button" className={cx("link-btn", editing && "on")} onClick={() => setEditing((e) => !e)} aria-pressed={editing}>
            <Icon name={editing ? "check" : "pencil"} size={15} /> {editing ? "Done" : "Edit"}
          </button>
          <button type="button" className="link-btn" onClick={share}>
            <Icon name="share" size={15} /> Share
          </button>
          <button type="button" className="link-btn" onClick={() => onGo("/tasks")}>
            <Icon name="list" size={15} /> {openCount} open
          </button>
        </div>
      </header>

      {!list.length ? (
        <Empty
          icon="checkCircle"
          title="Nothing due today"
          body="Plan tomorrow or take a well-earned break."
          action={
            onAdd ? (
              <button type="button" className="btn sm accent" onClick={onAdd}>
                Add a task
              </button>
            ) : null
          }
        />
      ) : view === "board" ? (
        <div key="board" className="tk-board">
          {[
            ["todo", "To do"],
            ["progress", "In progress"],
            ["done", "Done"],
          ].map(([s, label], ci) => {
            const col = list.filter((t) => (s === "progress" ? t.status === "progress" || t.status === "review" : t.status === s));
            return (
              <div key={s} className="tk-col" style={{ "--i": ci }}>
                <h5>
                  {label} <em>{col.length}</em>
                </h5>
                {col.map((t) => (
                  <button key={t.id} type="button" className="tk-mini" onClick={() => onOpen(t)} aria-label={`Open ${t.title}`}>
                    <strong>{t.title}</strong>
                    <Progress value={t.progress} thin />
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      ) : (
        <ul key={view} className={cx("tk-list", view === "grid" && "grid", editing && "editing")}>
          {list.map((t, i) => (
            <li
              key={t.id}
              className={cx("tk", t.status === "done" && "done")}
              style={{ "--i": i }}
              onClick={() => (editing ? onToggle(t) : onOpen(t))}
              {...(editing
                ? {}
                : {
                    role: "button",
                    tabIndex: 0,
                    "aria-label": `Open ${t.title}`,
                    onKeyDown: (e: any) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onOpen(t);
                      }
                    },
                  })}
            >
              {editing ? (
                <button
                  type="button"
                  className={cx("check", t.status === "done" && "on")}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggle(t);
                  }}
                  aria-label={`Complete ${t.title}`}
                >
                  <svg viewBox="0 0 16 16" aria-hidden="true">
                    <path d="m3.6 8.3 2.8 2.8 6-6.2" />
                  </svg>
                </button>
              ) : null}
              <div className="tk-name">
                <strong>{t.title}</strong>
                <small>{t.created ? dayTime(t.created) : t.priority}</small>
              </div>
              <div className="tk-dur">
                <small>{t.estimate != null ? "Estimate" : "Due"}</small>
                <strong>{t.estimate != null ? duration(t.estimate) : t.due ? ampm(hhmm(t.due)) : "Today"}</strong>
              </div>
              <div className="tk-prog">
                <span>{t.progress}%</span>
                <Progress value={t.progress} color={t.progress >= 90 ? "var(--accent)" : t.progress >= 40 ? "var(--accent-2)" : "var(--faint)"} thin />
              </div>
              <TaskMeta t={t} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/* ============================================================
   Plans & billing (the template's "Go premium" card)
   ============================================================ */
export function PremiumCard({ d, onOpen }: any) {
  return (
    <Card className="premium" d={d}>
      <span className="pm-glow" aria-hidden="true" />
      <div className="pm-art rv" style={{ "--i": 0 }}>
        <Illustration name="gift" />
      </div>
      <h3 className="rv" style={{ "--i": 1 }}>
        Upgrade your plan
      </h3>
      <p className="rv" style={{ "--i": 2 }}>
        Compare plans and unlock more seats, automation and AI for your sales team.
      </p>
      <button type="button" className="btn solid rv" style={{ "--i": 3 }} onClick={onOpen}>
        Plans &amp; billing
      </button>
    </Card>
  );
}

/** The same card shape, for the AI Sales Assistant. */
export function AssistantCard({ d, onOpen }: any) {
  return (
    <Card className="premium" d={d}>
      <span className="pm-glow" aria-hidden="true" />
      <div className="pm-art rv" style={{ "--i": 0 }}>
        <Illustration name="rocket" />
      </div>
      <h3 className="rv" style={{ "--i": 1 }}>
        Let AI work for you
      </h3>
      <p className="rv" style={{ "--i": 2 }}>
        Your AI Sales Assistant is ready to help close more deals.
      </p>
      <button type="button" className="btn solid rv" style={{ "--i": 3 }} onClick={onOpen}>
        Open AI Assistant
      </button>
    </Card>
  );
}

/* ============================================================
   Goal rings (the two small cards)
   ============================================================ */
export function GoalCards({ d, goals, onGo }: any) {
  return (
    <div className="goals">
      {goals.map((g: any, i: number) => (
        <Card key={g.id} className={cx("goal", g.tone)} d={d + i * 70}>
          <div className="goal-top rv" style={{ "--i": 0 }}>
            <Ring value={g.pct / 100} size={60} stroke={5} color={`var(--${g.tone})`} track="var(--soft-2)" delay={i * 120}>
              <strong>
                <CountUp value={g.pct} format={(v: number) => `${Math.round(v)}%`} delay={300 + i * 120} />
              </strong>
            </Ring>
            <div>
              <span className="eyebrow">{g.eyebrow}</span>
              <h4>{g.title}</h4>
            </div>
          </div>
          <div className="goal-foot rv" style={{ "--i": 1 }}>
            <p>
              {g.line1}
              <br />
              {g.line2}
            </p>
            {g.action ? (
              <button type="button" className="btn accent sm" onClick={() => onGo(g.to)}>
                {g.action}
              </button>
            ) : null}
          </div>
        </Card>
      ))}
    </div>
  );
}

/* ============================================================
   Next meeting (the template's board meeting invite)
   ============================================================ */
export function MeetingCard({ d, event, onGo }: any) {
  const now = useNow(60000);
  if (!event) {
    return (
      <Card className="meeting" d={d}>
        <Empty icon="calendar" title="No upcoming meetings" />
      </Card>
    );
  }
  const ev: DashEvent = event;
  const when = ev.start;
  const who = ev.attendees.length ? ev.attendees.slice(0, 2).join(", ") + (ev.attendees.length > 2 ? ` +${ev.attendees.length - 2}` : "") : null;
  return (
    <Card className="meeting" d={d}>
      <CardHead title={ev.title}>
        <button type="button" className="link-btn" onClick={() => onGo(ev.path)}>
          <Icon name="pencil" size={15} /> Edit
        </button>
      </CardHead>
      <p className="mt-when rv" style={{ "--i": 1 }}>
        <i /> {MONTHS[when.getMonth()]} {when.getDate()} at {ampmShort(hhmm(when))} <em>· {until(when.getTime(), now)}</em>
      </p>
      <div className="mt-foot rv" style={{ "--i": 2 }}>
        <p>
          {who ? `Meeting with ${who}` : EVENT_KIND[ev.kind].label}
          {ev.location ? (
            <>
              ,
              <br />
              {ev.location}
            </>
          ) : null}
        </p>
        <div className="mt-btns">
          <button type="button" className="btn soft sm" onClick={() => onGo(ev.path)}>
            Reschedule
          </button>
          {ev.link ? (
            <button type="button" className="btn sm accent" onClick={() => window.open(ev.link, "_blank", "noopener,noreferrer")}>
              Join meeting
            </button>
          ) : (
            <button type="button" className="btn sm accent" onClick={() => onGo(ev.path)}>
              Open event
            </button>
          )}
        </div>
      </div>
    </Card>
  );
}
