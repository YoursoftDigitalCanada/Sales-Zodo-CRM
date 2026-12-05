// CRM dashboard sections the template has no card for (pipeline, recent deals,
// collections, sales highlights). Built only from template parts and classes:
// deal lanes from the template's Deals page, agenda rows and summary panels
// from its dashboard.
import Icon from "@/components/planora/tpl/Icon";
import { Card, CardHead, Logo, Progress } from "@/components/planora/tpl/ui";
import { usd } from "@/components/planora/tpl/format";

/* ---------------- Sales pipeline (template deal lanes) ---------------- */
export function PipelineSection({ d, stages, summary, health, onGo, onAdd }: any) {
  return (
    <section className="dash-pipe" aria-labelledby="dash-pipe-title">
      <header className="card-head rv" style={{ "--i": 0 }}>
        <div>
          <h3 id="dash-pipe-title">Sales pipeline</h3>
          <p>{summary}</p>
        </div>
        <div className="card-actions">
          <span className="chip green" data-tip="Deals won out of every deal in these stages">
            <Icon name="trend" size={14} /> {health}
          </span>
          <button type="button" className="link-btn" onClick={() => onGo(null)}>
            <Icon name="board" size={15} /> Open pipeline
          </button>
        </div>
      </header>
      <div className="lanes">
        {stages.map((s: any, li: number) => (
          <Card key={s.id} className="lane" d={d + li * 70} style={{ "--sc": s.color }}>
            <header className="lane-head rv" style={{ "--i": 0 }}>
              <span className="lane-name">
                <i />
                {s.title}
                <em>{s.count}</em>
              </span>
              <b>{usd(s.value)}</b>
            </header>
            <div className="lane-body">
              {s.cards.map((deal: any, i: number) => (
                <button key={deal.id} type="button" className="dcard" style={{ "--i": i }} onClick={() => onGo(deal.path)} aria-label={`${deal.name}, ${usd(deal.value)}, ${s.title}`}>
                  <div className="dcard-top">
                    <Logo item={{ name: deal.company || deal.name }} size={36} />
                    <span className="dcard-title">
                      <strong>{deal.name}</strong>
                      <small>{deal.company}</small>
                    </span>
                  </div>
                  <div className="dcard-mid">
                    <b>{usd(deal.value)}</b>
                  </div>
                </button>
              ))}
              {!s.cards.length ? (
                <div className="lane-empty">
                  <Icon name={s.id === "won" ? "trophy" : "board"} size={18} />
                  No deals yet
                </div>
              ) : null}
            </div>
            {s.count > s.cards.length ? (
              <button type="button" className="lane-add" onClick={() => onGo(null)}>
                <Icon name="arrowRight" size={15} stroke={2.4} /> {s.count - s.cards.length} more
              </button>
            ) : null}
            {onAdd && s.id !== "won" ? (
              <button type="button" className="lane-add" onClick={onAdd}>
                <Icon name="plus" size={15} stroke={2.4} /> Add deal
              </button>
            ) : null}
          </Card>
        ))}
      </div>
    </section>
  );
}

/* ---------------- Recent deals ---------------- */
export function RecentDealsCard({ d, deals, onGo }: any) {
  return (
    <Card className="dash-list-card" d={d}>
      <CardHead title="Recent deals" sub="Latest opportunities">
        <button type="button" className="link-btn" onClick={() => onGo("/deals")}>
          View all <Icon name="arrowRight" size={14} />
        </button>
      </CardHead>
      {deals.length ? (
        <div className="agenda">
          {deals.map((deal: any, i: number) => (
            <div key={deal.id} className="ag" style={{ "--i": i }}>
              <button type="button" className="ag-row" onClick={() => onGo(deal.path)}>
                <Logo item={{ name: deal.title }} size={40} />
                <span className="ag-txt">
                  <strong>{deal.title}</strong>
                  <small>{deal.meta}</small>
                </span>
                <b className="dash-amount">{deal.value}</b>
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="empty">
          <span className="empty-ic">
            <Icon name="briefcase" size={22} />
          </span>
          <strong>No deals yet</strong>
          <p>New opportunities will show up here.</p>
        </div>
      )}
    </Card>
  );
}

/* ---------------- Net collections ---------------- */
export function CollectionsCard({ d, available, previous, current }: any) {
  const max = Math.max(Math.abs(previous), Math.abs(current), 1);
  return (
    <Card className="dash-list-card" d={d}>
      <CardHead title="Net collections" sub="Last 14 days" />
      {available ? (
        [
          { label: "Prior 7 days", amount: previous },
          { label: "Last 7 days", amount: current },
        ].map(({ label, amount }, i) => (
          <div key={label} className="as-sum rv" style={{ "--i": i + 1 }}>
            <div className="as-sum-top">
              <span>{label}</span>
              <span>
                <b>{usd(amount)}</b>
              </span>
            </div>
            <Progress value={(Math.abs(amount) / max) * 100} color={amount < 0 ? "var(--red)" : undefined} />
          </div>
        ))
      ) : (
        <div className="empty">
          <span className="empty-ic">
            <Icon name="receipt" size={22} />
          </span>
          <strong>Collection data is unavailable</strong>
        </div>
      )}
    </Card>
  );
}

/* ---------------- Sales highlights (AI) ---------------- */
export function HighlightsCard({ d, items, onAsk }: any) {
  return (
    <Card className="dash-list-card" d={d}>
      <CardHead title="Sales highlights" sub="What needs attention today">
        <button type="button" className="link-btn" onClick={onAsk}>
          <Icon name="sparkle" size={15} /> Ask AI
        </button>
      </CardHead>
      <div className="agenda">
        {items.map((it: any, i: number) => (
          <div key={it.label} className="ag" style={{ "--i": i }}>
            <button type="button" className="ag-row" onClick={onAsk}>
              <span className="ag-ic" style={{ "--tc": it.color }}>
                <Icon name={it.icon} size={18} />
              </span>
              <span className="ag-txt">
                <strong>{it.label}</strong>
                <small>{it.sub}</small>
              </span>
            </button>
          </div>
        ))}
      </div>
    </Card>
  );
}
