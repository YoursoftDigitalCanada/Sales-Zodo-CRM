// Ported from the Planora template (pages/contacts/Companies.jsx). Company cards filled with
// CRM accounts; clicking one shows its people in the People tab.
import { useEffect, useMemo, useState } from "react";
import Icon from "@/components/planora/tpl/Icon";
import { Avatar, Card, CountUp, Empty, Logo, Ring, SearchInput, Select } from "@/components/planora/tpl/ui";
import { compact, cx, hueOf, sum } from "@/components/planora/tpl/format";
import { type CompanyLite, type Contact, type DealLite, logoOf } from "./constants";

const CO_SORTS = [
  { value: "people", label: "Most contacts" },
  { value: "pipeline", label: "Open pipeline" },
  { value: "revenue", label: "Annual revenue" },
  { value: "name", label: "Name A–Z" },
];

/** Lifecycle stage → tag colour (template health tag). */
const stageColor = (stage: string) => {
  const s = stage.toLowerCase();
  if (/customer|client|active|won/.test(s)) return "var(--green)";
  if (/lost|churn|inactive/.test(s)) return "var(--red)";
  return "var(--amber)";
};

export default function Companies({
  companies,
  contacts,
  deals,
  highlight,
  onPick,
}: {
  companies: CompanyLite[];
  contacts: Contact[];
  deals: DealLite[];
  highlight?: string;
  onPick: (id: string) => void;
}) {
  const [q, setQ] = useState("");
  const [industry, setIndustry] = useState("all");
  const [sort, setSort] = useState("people");

  const stats = useMemo(
    () =>
      Object.fromEntries(
        companies.map((co) => {
          const open = deals.filter((d) => d.clientId === co.id && d.open);
          return [co.id, { people: contacts.filter((c) => c.clientId === co.id).length, open: open.length, pipeline: sum(open.map((d) => d.value)) }];
        }),
      ) as Record<string, { people: number; open: number; pipeline: number }>,
    [companies, contacts, deals],
  );
  const maxPeople = Math.max(1, ...Object.values(stats).map((s) => s.people));

  const industries = useMemo(() => [...new Set(companies.map((c) => c.industry).filter(Boolean))].sort(), [companies]);
  const term = q.trim().toLowerCase();
  const list = companies
    .filter((co) => industry === "all" || co.industry === industry)
    .filter((co) => !term || [co.clientName, co.industry, co.city].some((s) => s.toLowerCase().includes(term)))
    .sort((a, b) =>
      sort === "revenue"
        ? b.revenue - a.revenue
        : sort === "pipeline"
          ? stats[b.id].pipeline - stats[a.id].pipeline
          : sort === "name"
            ? a.clientName.localeCompare(b.clientName)
            : stats[b.id].people - stats[a.id].people,
    );

  const totalPeople = sum(list.map((c) => stats[c.id].people));
  const totalPipeline = sum(list.map((c) => stats[c.id].pipeline));

  /* bring a linked company into view */
  useEffect(() => {
    if (!highlight) return undefined;
    const t = window.setTimeout(() => document.querySelector(`[data-co="${highlight}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 650);
    return () => window.clearTimeout(t);
  }, [highlight]);

  return (
    <div className="co-wrap">
      <Card className="co-bar" d={160}>
        <div className="toolbar rv" style={{ "--i": 0 }}>
          <SearchInput value={q} onChange={setQ} placeholder="Search companies, industries, cities…" />
          <Select
            value={industry}
            onChange={setIndustry}
            icon="building"
            label="Industry"
            options={[{ value: "all", label: "All industries" }, ...industries.map((x) => ({ value: x, label: x }))]}
          />
          <Select value={sort} onChange={setSort} icon="sort" label="Sort companies" options={CO_SORTS} />
          <span className="grow" />
          <div className="co-sum">
            <span>
              <b>
                <CountUp value={list.length} duration={700} />
              </b>
              companies
            </span>
            <span>
              <b>
                <CountUp value={totalPipeline} format={(n) => compact(n)} duration={900} />
              </b>
              open pipeline
            </span>
            <span>
              <b>
                <CountUp value={totalPeople} duration={800} />
              </b>
              contacts
            </span>
          </div>
        </div>
      </Card>

      {list.length ? (
        <div className="co-grid" key={`${industry}-${sort}-${term}`}>
          {list.map((co, i) => {
            const s = stats[co.id];
            const logo = logoOf(co.clientName);
            const tone = stageColor(co.stage);
            return (
              <Card
                key={co.id}
                as="button"
                type="button"
                data-co={co.id}
                className={cx("co-card", highlight === co.id && "hl")}
                d={240 + i * 60}
                style={{ "--i": i, "--lc": logo.color }}
                onClick={() => onPick(co.id)}
                aria-label={`${co.clientName}: show people`}
              >
                <span className="co-band" aria-hidden="true" />
                <div className="co-top rv" style={{ "--i": 0 }}>
                  <Logo item={logo} size={50} />
                  <div className="co-name">
                    <h4>{co.clientName || "Unnamed account"}</h4>
                    <small>{[co.industry, co.city].filter(Boolean).join(" · ") || "No industry set"}</small>
                  </div>
                  <span data-tip="Share of contacts, against your largest account">
                    <Ring className="" value={s.people / maxPeople} size={54} stroke={5} color={logo.color} delay={i * 50}>
                      <b className="co-health">{s.people}</b>
                    </Ring>
                  </span>
                </div>
                {co.stage ? (
                  <span className="co-tag rv" style={{ "--i": 1, "--hc": tone }}>
                    <i /> {co.stage}
                  </span>
                ) : null}
                <dl className="co-stats rv" style={{ "--i": 2 }}>
                  <div>
                    <dt>Employees</dt>
                    <dd>{co.employees || "—"}</dd>
                  </div>
                  <div>
                    <dt>Revenue</dt>
                    <dd>{co.revenue ? compact(co.revenue) : "—"}</dd>
                  </div>
                  <div>
                    <dt>Contacts</dt>
                    <dd>{s.people}</dd>
                  </div>
                  <div>
                    <dt>Open deals</dt>
                    <dd>
                      {s.open}
                      {s.pipeline ? <em> · {compact(s.pipeline)}</em> : null}
                    </dd>
                  </div>
                </dl>
                <div className="co-foot rv" style={{ "--i": 3 }}>
                  <span className="co-owner">
                    {co.ownerName ? <Avatar name={co.ownerName} hue={hueOf(co.ownerName)} size={26} /> : null}
                    {co.ownerName || "No owner"}
                  </span>
                  <span className="co-go">
                    View people <Icon name="arrowRight" size={14} stroke={2.2} />
                  </span>
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card d={240}>
          <Empty
            icon="building"
            title={companies.length ? "No companies match" : "No companies yet"}
            body={companies.length ? "Try a different search or industry." : "Accounts you add in Organizations show up here with their people."}
          />
        </Card>
      )}
    </div>
  );
}
