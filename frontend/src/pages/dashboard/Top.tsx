// Ported from the Planora template (pages/dashboard/Top.jsx). Same markup and
// classes; the template store is replaced by CRM data passed in as props.
import { useCallback, useRef, useState } from "react";
import Icon from "@/components/planora/tpl/Icon";
import Illustration from "@/components/planora/tpl/Illustrations";
import { Card, CountUp, Delta, MenuItem, Popover, Ring } from "@/components/planora/tpl/ui";
import { MiniBars, Sparkline } from "@/components/planora/tpl/Charts";
import { DAYS_LONG, MONTHS_LONG, cx } from "@/components/planora/tpl/format";

/* ---------------- Hero greeting ---------------- */
export function Hero({ firstName, companyName, teamCount, live, syncLabel }: any) {
  const now = new Date();
  const lines = [[`Hi, ${firstName}!`], ["What", "are", "your"], ["plans", "for", "today?"]];
  let w = 0;
  return (
    <section className="hero">
      <span className="hero-date rv" style={{ "--i": 0 }}>
        {DAYS_LONG[now.getDay()]}, {now.getDate()} {MONTHS_LONG[now.getMonth()]}
      </span>
      <h1 className="hero-title" aria-label={`Hi, ${firstName}! What are your plans for today?`}>
        {lines.map((line, li) => (
          <span key={li} className="hero-line" aria-hidden="true">
            {line.map((word) => {
              const i = w++;
              return (
                <span key={word} className="word" style={{ "--i": i }}>
                  {word}
                </span>
              );
            })}
            {li === 0 ? (
              <span className="hero-bubbles">
                {teamCount != null ? (
                  <span className="hero-bubble" data-tip={`${teamCount} teammate${teamCount === 1 ? "" : "s"} in ${companyName}`}>
                    <Icon name="users" size={17} stroke={2} />
                  </span>
                ) : null}
                <span className="hero-bubble orbit" data-tip={syncLabel || "Sync status unknown"}>
                  <i />
                </span>
              </span>
            ) : null}
          </span>
        ))}
      </h1>
      <p className="hero-sub rv" style={{ "--i": 6 }}>
        Here’s what’s happening with {companyName} today: your pipeline, contacts and follow-ups in one calm place.
      </p>
      {live ? (
        <div className="hero-live rv" style={{ "--i": 7 }}>
          <span className="live-dot" />
          <span>
            {live.count == null ? "—" : <CountUp value={live.count} duration={600} />} {live.label}
          </span>
          <span className="hero-trail">
            <Sparkline values={live.trail} height={26} width={90} fill={false} />
          </span>
        </div>
      ) : null}
    </section>
  );
}

/* ---------------- Board cards strip ---------------- */
export function Boards({ boards, createItems, onGo }: any) {
  const strip = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLElement | null>(null);
  const [menu, setMenu] = useState(false);
  const close = useCallback(() => setMenu(false), []);
  const nudge = (dir: number) => strip.current?.scrollBy({ left: dir * 260, behavior: "smooth" });
  return (
    <section className="boards-wrap">
      <div className="boards" ref={strip}>
        {createItems.length ? (
          <Card
            as="button"
            type="button"
            className="board add"
            d={60}
            onClick={(e: any) => {
              addRef.current = e.currentTarget;
              setMenu((open) => !open);
            }}
            aria-label="Create new record"
            aria-haspopup="menu"
            aria-expanded={menu}
            data-shortcut-ignore=""
          >
            <span className="board-plus">
              <Icon name="plus" size={20} stroke={2.6} />
            </span>
            <span className="board-add-txt">Create new</span>
          </Card>
        ) : null}
        {boards.map((b: any, i: number) => (
          <Card
            key={b.id}
            as="article"
            className="board"
            d={140 + i * 90}
            role="button"
            tabIndex={0}
            onClick={() => onGo(b.to)}
            onKeyDown={(e: any) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onGo(b.to))}
          >
            <div className="board-art rv" style={{ "--i": 0 }}>
              <Illustration name={b.art} />
            </div>
            <h4 className="rv" style={{ "--i": 1 }}>
              {b.title}
            </h4>
            <p className="rv" style={{ "--i": 2 }}>
              {b.sub}
            </p>
            <span className="board-go" aria-hidden="true">
              <Icon name="arrowUpRight" size={16} stroke={2.2} />
            </span>
          </Card>
        ))}
      </div>
      <div className="boards-nav">
        <button type="button" className="icon-btn sm" onClick={() => nudge(-1)} aria-label="Scroll boards left">
          <Icon name="chevLeft" size={18} />
        </button>
        <button type="button" className="icon-btn sm" onClick={() => nudge(1)} aria-label="Scroll boards right">
          <Icon name="chevRight" size={18} />
        </button>
      </div>
      <Popover open={menu} onClose={close} anchor={addRef} align="start">
        {createItems.map((it: any) => (
          <MenuItem
            key={it.label}
            icon={it.icon}
            onClick={() => {
              close();
              it.run();
            }}
          >
            {it.label}
          </MenuItem>
        ))}
      </Popover>
    </section>
  );
}

/** MiniBars divides by the largest value, so an all-zero series is drawn as empty bars here. */
export function SafeMiniBars({ values, color, height }: any) {
  if (Math.max(...values) > 0) return <MiniBars values={values} color={color} height={height} />;
  return (
    <span className="minibars" style={{ height }} aria-hidden="true">
      {values.map((_: number, i: number) => (
        <i key={i} style={{ height: "0%", "--i": i }} />
      ))}
    </span>
  );
}

/* ---------------- KPI tiles ---------------- */
export function KpiRow({ tiles, onGo, className }: any) {
  return (
    <section className={cx("kpis", className)} aria-label="Key metrics">
      {tiles.map((k: any, i: number) => (
        <Card key={k.id} as="button" type="button" className={cx("kpi", `kpi-${k.id}`)} d={260 + i * 70} onClick={() => onGo(k.to)} style={{ "--kc": k.color }}>
          <div className="kpi-main">
            <span className="kpi-label rv" style={{ "--i": 0 }}>
              <span className="kpi-ic">
                <Icon name={k.icon} size={17} stroke={2} />
              </span>
              {k.label}
            </span>
            <strong className="kpi-val rv" style={{ "--i": 1 }}>
              {k.value == null ? k.empty : <CountUp value={k.value} format={k.fmt} delay={i * 90} duration={1600} />}
            </strong>
            <span className="kpi-foot rv" style={{ "--i": 2 }}>
              {k.delta != null ? <Delta value={k.delta} /> : null}
              <small>{k.note}</small>
            </span>
          </div>
          <div className="kpi-graph">
            {k.graph === "spark" ? <Sparkline values={k.spark} color={k.color} height={58} /> : null}
            {k.graph === "bars" ? <SafeMiniBars values={k.spark} color={k.color} height={52} /> : null}
            {k.graph === "ring" ? (
              <Ring value={(k.value ?? 0) / 100} size={66} stroke={8} color={k.color}>
                <Icon name="target" size={20} style={{ color: k.color }} />
              </Ring>
            ) : null}
          </div>
        </Card>
      ))}
    </section>
  );
}
