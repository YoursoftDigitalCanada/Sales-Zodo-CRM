import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Briefcase, Download, Heart, Mail, MoreHorizontal, Phone, Plus, Target, Trophy, UserPlus, Users } from "lucide-react";
import { CrmPageHeader } from "@/components/crm/CrmPageHeader";
import {
  ActivityFeed,
  Avatar,
  Board,
  BoardCard,
  BoardCardFoot,
  BoardCardMid,
  BoardCardTop,
  BoardLane,
  BulkBar,
  ChartLegend,
  ChartTooltip,
  Count,
  DetailGrid,
  DrawerActions,
  DrawerSection,
  DrawerValue,
  DueChip,
  EmptyState,
  EntityDrawer,
  EntityLogo,
  FilterChip,
  KpiGrid,
  KpiTile,
  Pager,
  PersonCell,
  PL_CHART_COLORS,
  plAxisProps,
  plGridProps,
  Ring,
  SearchField,
  TableCard,
  Toolbar,
  ToolbarSpacer,
} from "@/components/planora";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

/*
 * Development-only reference for the Planora page kit (route /design/planora).
 * Shows every building block with sample data so modules can be migrated
 * against one source of truth. Not linked from the app and not built for production.
 */

type Status = "lead" | "prospect" | "customer" | "churned";
const STATUS: Record<Status, { label: string; variant: "brand" | "warning" | "success" | "muted" }> = {
  lead: { label: "Lead", variant: "brand" },
  prospect: { label: "Prospect", variant: "warning" },
  customer: { label: "Customer", variant: "success" },
  churned: { label: "Churned", variant: "muted" },
};

const PEOPLE = [
  { id: "1", name: "Eva Martinez", email: "eva@globalcorp.com", company: "Global Corp", role: "Director of IT", status: "customer" as Status, score: 82, value: 200000 },
  { id: "2", name: "David Brown", email: "david@smallbiz.com", company: "Small Biz LLC", role: "Owner", status: "prospect" as Status, score: 54, value: 10000 },
  { id: "3", name: "Carol Williams", email: "carol@enterprise.io", company: "Enterprise Solutions", role: "VP Sales", status: "lead" as Status, score: 37, value: 85000 },
  { id: "4", name: "Ahmed Khan", email: "ahmed@northwind.co", company: "Northwind", role: "Procurement", status: "churned" as Status, score: 12, value: 0 },
];

const STAGES = [
  { id: "new", label: "New", color: "var(--pl-blue)" },
  { id: "proposal", label: "Proposal", color: "var(--pl-accent)" },
  { id: "won", label: "Won", color: "var(--pl-green)" },
];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"].map((month, i) => ({ month, won: 12 + i * 4, lost: 4 + (i % 3) * 2 }));

const usd = (v: number) => (v ? `$${v.toLocaleString("en-US")}` : "—");
const dayFromNow = (n: number) => new Date(Date.now() + n * 86_400_000);

export default function PlanoraReference() {
  const [q, setQ] = useState("");
  const [tab, setTab] = useState("all");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(0);
  const [drawer, setDrawer] = useState<(typeof PEOPLE)[number] | null>(null);
  const [deals, setDeals] = useState([
    { id: "d1", name: "Website revamp", company: "Global Corp", value: 24000, stage: "new", due: dayFromNow(12) },
    { id: "d2", name: "CRM rollout", company: "Northwind", value: 58000, stage: "proposal", due: dayFromNow(3) },
    { id: "d3", name: "Support plan", company: "Small Biz LLC", value: 6400, stage: "proposal", due: dayFromNow(-2) },
    { id: "d4", name: "Annual licence", company: "Enterprise Solutions", value: 91000, stage: "won", due: dayFromNow(-20) },
  ]);

  const rows = useMemo(
    () => PEOPLE.filter((p) => (tab === "all" || p.status === tab) && (!q || `${p.name} ${p.email} ${p.company}`.toLowerCase().includes(q.toLowerCase()))),
    [q, tab],
  );
  const toggle = (id: string, on: boolean) => setSel((s) => { const next = new Set(s); if (on) next.add(id); else next.delete(id); return next; });

  return (
    <div className="pl-page">
      <CrmPageHeader
        title="Planora Reference"
        description="Every page building block in one place. Build modules from these so each screen looks and behaves the same."
        actions={
          <>
            <Button variant="outline"><Download /> Export CSV</Button>
            <Button><UserPlus /> Add contact</Button>
          </>
        }
      />

      <KpiGrid>
        <KpiTile index={0} label="Total contacts" value="1,284" icon={Users} note="across 312 companies" delta={8.2} />
        <KpiTile index={1} label="Customers" value="436" icon={Heart} tone="green" note="34% of all contacts" />
        <KpiTile index={2} label="New this quarter" value="96" icon={Target} tone="amber" delta={-3.1} note="vs last quarter" />
        <KpiTile
          index={3}
          label="Avg lead score"
          value="61"
          icon={Trophy}
          tone="blue"
          note="scored above 70: 212"
          graph={<Ring value={0.61} size={62} stroke={7} color="var(--pl-blue)"><b className="text-[length:var(--pl-fs-sm)] font-extrabold">61</b></Ring>}
        />
      </KpiGrid>

      <Tabs value={tab} onValueChange={(v) => { setTab(v); setPage(0); }}>
        <TabsList>
          <TabsTrigger value="all">All <Count>{PEOPLE.length}</Count></TabsTrigger>
          {(Object.keys(STATUS) as Status[]).map((s) => (
            <TabsTrigger key={s} value={s}>{STATUS[s].label} <Count>{PEOPLE.filter((p) => p.status === s).length}</Count></TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <TableCard
        header={
          sel.size ? (
            <BulkBar count={sel.size} onClear={() => setSel(new Set())}>
              <Button size="sm" variant="outline"><Download /> Export</Button>
              <Button size="sm" variant="destructive">Delete</Button>
            </BulkBar>
          ) : (
            <Toolbar>
              <SearchField value={q} onChange={setQ} placeholder="Search name, email, company…" />
              {tab !== "all" ? <FilterChip onRemove={() => setTab("all")}>{STATUS[tab as Status].label}</FilterChip> : null}
              <ToolbarSpacer />
              <Select defaultValue="all">
                <SelectTrigger className="w-[170px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All owners</SelectItem>
                  <SelectItem value="me">You</SelectItem>
                </SelectContent>
              </Select>
            </Toolbar>
          )
        }
        footer={<Pager page={page} pageCount={12} onPage={setPage} total={rows.length ? 287 : 0} pageSize={25} />}
      >
        {rows.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10" />
                <TableHead>Name</TableHead>
                <TableHead>Company</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Lead score</TableHead>
                <TableHead className="pl-num">Deal value</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((p) => (
                <TableRow key={p.id} data-state={sel.has(p.id) ? "selected" : undefined} data-click="" onClick={() => setDrawer(p)}>
                  <TableCell onClick={(e) => e.stopPropagation()}>
                    <Checkbox checked={sel.has(p.id)} onCheckedChange={(on) => toggle(p.id, on === true)} aria-label={`Select ${p.name}`} />
                  </TableCell>
                  <TableCell><PersonCell name={p.name} sub={p.email} /></TableCell>
                  <TableCell><PersonCell name={p.company} sub={p.role} media={<EntityLogo name={p.company} size={30} />} /></TableCell>
                  <TableCell><Badge variant={STATUS[p.status].variant} dot>{STATUS[p.status].label}</Badge></TableCell>
                  <TableCell>
                    <span className="flex items-center gap-2.5">
                      <Progress value={p.score} className="w-20" />
                      <b className="text-[length:var(--pl-fs-sm)]">{p.score}</b>
                    </span>
                  </TableCell>
                  <TableCell className="pl-num font-semibold">{usd(p.value)}</TableCell>
                  <TableCell><Button size="icon" variant="ghost" aria-label="More"><MoreHorizontal /></Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <EmptyState
            icon={Users}
            title="No contacts match"
            body="Try another search, or clear the filters to see everyone."
            action={<Button size="sm" variant="secondary" onClick={() => { setQ(""); setTab("all"); }}>Clear filters</Button>}
          />
        )}
      </TableCard>

      <Board>
        {STAGES.map((stage, li) => {
          const items = deals.filter((d) => d.stage === stage.id);
          return (
            <BoardLane
              key={stage.id}
              id={stage.id}
              index={li}
              title={stage.label}
              color={stage.color}
              count={items.length}
              total={usd(items.reduce((s, d) => s + d.value, 0))}
              onDropItem={(id) => setDeals((list) => list.map((d) => (d.id === id ? { ...d, stage: stage.id } : d)))}
              onAdd={stage.id !== "won" ? () => undefined : undefined}
              addLabel="Add deal"
              emptyLabel="No deals yet"
            >
              {items.map((d, i) => (
                <BoardCard key={d.id} id={d.id} index={i} draggable onOpen={() => undefined} label={d.name}>
                  <BoardCardTop media={<EntityLogo name={d.company} size={36} />} title={d.name} sub={d.company} />
                  <BoardCardMid value={usd(d.value)} meta={stage.id === "won" ? "100%" : "40%"} />
                  <Progress value={stage.id === "won" ? 100 : 40} />
                  <BoardCardFoot>
                    <DueChip date={d.due} done={stage.id === "won"} />
                    <Avatar name="John Owner" size={26} />
                  </BoardCardFoot>
                </BoardCard>
              ))}
            </BoardLane>
          );
        })}
      </Board>

      <div className="grid gap-[calc(22px*var(--pl-z))] lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Deals won vs lost</CardTitle>
            <CardDescription>Last six months</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={MONTHS} barGap={6}>
                  <CartesianGrid {...plGridProps} />
                  <XAxis dataKey="month" {...plAxisProps} />
                  <YAxis {...plAxisProps} width={32} />
                  <Tooltip content={<ChartTooltip />} cursor={{ radius: 10 }} />
                  <Bar dataKey="won" name="Won" fill={PL_CHART_COLORS[0]} radius={[8, 8, 8, 8]} barSize={14} />
                  <Bar dataKey="lost" name="Lost" fill={PL_CHART_COLORS[5]} radius={[8, 8, 8, 8]} barSize={14} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <ChartLegend items={[{ label: "Won" }, { label: "Lost", color: PL_CHART_COLORS[5] }]} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Empty state</CardTitle>
            <CardDescription>Use inside any card or table with nothing to show</CardDescription>
          </CardHeader>
          <CardContent>
            <EmptyState icon={Briefcase} title="No deals yet" body="Create your first deal to start tracking your pipeline." action={<Button size="sm"><Plus /> New deal</Button>} />
          </CardContent>
        </Card>
      </div>

      <EntityDrawer
        open={Boolean(drawer)}
        onOpenChange={(open) => !open && setDrawer(null)}
        title={drawer?.name ?? "Contact"}
        kicker={drawer ? `${drawer.role} · ${drawer.company}` : undefined}
        media={drawer ? <Avatar name={drawer.name} size={52} /> : undefined}
        footer={<><Button variant="outline" onClick={() => setDrawer(null)}>Close</Button><Button>Edit contact</Button></>}
      >
        {drawer ? (
          <>
            <DrawerValue value={usd(drawer.value)} aside={<Badge variant={STATUS[drawer.status].variant} dot>{STATUS[drawer.status].label}</Badge>} />
            <DrawerActions>
              <Button variant="outline" size="sm"><Mail /> Email</Button>
              <Button variant="outline" size="sm"><Phone /> Call</Button>
              <Button variant="outline" size="sm"><Briefcase /> Deal</Button>
            </DrawerActions>
            <DetailGrid
              items={[
                { label: "Email", value: drawer.email, wide: true },
                { label: "Company", value: drawer.company },
                { label: "Job title", value: drawer.role },
                { label: "Lead score", value: drawer.score, note: drawer.score > 70 ? "Hot lead" : "Warming up" },
                { label: "Owner", value: <span className="inline-flex items-center gap-2"><Avatar name="John Owner" size={22} /> John Owner</span> },
              ]}
            />
            <DrawerSection title="Recent activity">
              <ActivityFeed
                items={[
                  { id: 1, icon: Mail, title: "Sent proposal email", meta: "2 hours ago" },
                  { id: 2, icon: Phone, tone: "green", title: "Discovery call, 24 min", meta: "Yesterday" },
                  { id: 3, icon: Target, tone: "amber", title: "Lead score went up to 82", meta: "3 days ago" },
                ]}
              />
            </DrawerSection>
          </>
        ) : null}
      </EntityDrawer>
    </div>
  );
}
