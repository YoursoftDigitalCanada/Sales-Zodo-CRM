import { useState, useEffect } from "react";
import { Card } from "@/components/ui/card";
import { motion, AnimatePresence } from "framer-motion";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, Legend, Area, AreaChart, BarChart, Bar
} from "recharts";
import {
  TrendingUp, TrendingDown, BarChart3, LineChartIcon,
  AreaChartIcon, MoreHorizontal, Download, RefreshCw,
  ArrowUpRight, ArrowDownRight, Calendar, Filter
} from "lucide-react";
import { cn } from "@/lib/utils";
import api from "@/lib/axios";
import { extractApiArray } from "@/types/api";

// ── Types ──────────────────────────────────────────────────
interface ProjectApiItem {
  id: string;
  status: string;
  createdAt: string;
}

interface MonthData {
  month: string;
  projects: number;
  completed: number;
  pending: number;
}

// ── Helpers ────────────────────────────────────────────────
const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function buildMonthlyData(projects: ProjectApiItem[]): MonthData[] {
  const now = new Date();
  const year = now.getFullYear();

  // Initialise every month with 0
  const buckets: MonthData[] = MONTH_LABELS.map((m) => ({
    month: m,
    projects: 0,
    completed: 0,
    pending: 0,
  }));

  for (const p of projects) {
    const d = new Date(p.createdAt);
    if (d.getFullYear() !== year) continue;
    const idx = d.getMonth();
    buckets[idx].projects += 1;
    if (p.status === "COMPLETED") buckets[idx].completed += 1;
    else buckets[idx].pending += 1;
  }
  return buckets;
}

const chartTypes = [
  { id: 'area', icon: AreaChartIcon, label: 'Area' },
  { id: 'line', icon: LineChartIcon, label: 'Line' },
  { id: 'bar', icon: BarChart3, label: 'Bar' },
];

const periods = [
  { id: 'monthly', label: 'Monthly' },
  { id: 'yearly', label: 'Yearly' },
];

// Custom Tooltip Component
const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-foreground border border-border rounded-md p-4 shadow-card"
      >
        <p className="text-primary font-semibold mb-3 text-sm">{label} {new Date().getFullYear()}</p>
        <div className="space-y-2">
          {payload.map((entry: any, index: number) => (
            <div key={index} className="flex items-center justify-between gap-6">
              <div className="flex items-center gap-2">
                <div
                  className="w-3 h-3 rounded-full"
                  style={{ backgroundColor: entry.color }}
                />
                <span className="text-muted-foreground text-xs">{entry.name}</span>
              </div>
              <span className="text-foreground font-semibold text-sm">
                {entry.value}
              </span>
            </div>
          ))}
        </div>
      </motion.div>
    );
  }
  return null;
};

// Custom Legend Component
const CustomLegend = ({ payload, activeLines, toggleLine }: any) => {
  return (
    <div className="flex flex-wrap items-center justify-center gap-4 mt-4">
      {payload?.map((entry: any, index: number) => {
        const isActive = activeLines.includes(entry.dataKey);
        return (
          <motion.button
            key={index}
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={() => toggleLine(entry.dataKey)}
            className={cn(
              "flex items-center gap-2 px-3 py-1.5 rounded-md transition-all",
              isActive
                ? "bg-subtle"
                : "bg-subtle opacity-50"
            )}
          >
            <div
              className="w-3 h-3 rounded-full transition-all"
              style={{
                backgroundColor: isActive ? entry.color : 'hsl(var(--border))',
              }}
            />
            <span className={cn(
              "text-xs font-medium transition-colors",
              isActive ? "text-foreground" : "text-muted-foreground"
            )}>
              {entry.value}
            </span>
          </motion.button>
        );
      })}
    </div>
  );
};

export function ProjectsChart() {
  const [chartType, setChartType] = useState('area');
  const [selectedPeriod, setSelectedPeriod] = useState('monthly');
  const [activeLines, setActiveLines] = useState(['projects', 'completed', 'pending']);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [data, setData] = useState<MonthData[]>(MONTH_LABELS.map(m => ({ month: m, projects: 0, completed: 0, pending: 0 })));
  const [isLoading, setIsLoading] = useState(true);

  // ── Fetch real project data ───────────────────────────────
  const loadData = async () => {
    setIsLoading(true);
    try {
      const res = await api.get("/projects", { params: { limit: 100 } });
      const projects = extractApiArray<ProjectApiItem>(res.data);
      setData(buildMonthlyData(projects));
    } catch (err) {
      console.error("Failed to load projects for chart:", err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => { loadData(); }, []);

  const toggleLine = (dataKey: string) => {
    setActiveLines(prev =>
      prev.includes(dataKey)
        ? prev.filter(key => key !== dataKey)
        : [...prev, dataKey]
    );
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await loadData();
    setIsRefreshing(false);
  };

  // ── Summary stats from real data ──────────────────────────
  const totalProjects = data.reduce((sum, item) => sum + item.projects, 0);
  const totalCompleted = data.reduce((sum, item) => sum + item.completed, 0);
  const completionRate = totalProjects > 0 ? Math.round((totalCompleted / totalProjects) * 100) : 0;
  const filledMonths = data.filter(d => d.projects > 0).length;
  const avgMonthly = filledMonths > 0 ? Math.round(totalProjects / filledMonths) : 0;

  const summaryStats = [
    { label: 'Total Deals', value: totalProjects.toLocaleString(), trend: 0, color: 'teal' },
    { label: 'Completion Rate', value: `${completionRate}%`, trend: 0, color: 'gold' },
    { label: 'Monthly Avg', value: avgMonthly.toLocaleString(), trend: 0, color: 'navy' },
  ];

  const chartColors = {
    projects: 'hsl(var(--primary))',
    completed: 'hsl(var(--success))',
    pending: 'hsl(var(--accent))',
  };

  const renderChart = () => {
    const commonProps = {
      data,
      margin: { top: 10, right: 10, left: -10, bottom: 0 }
    };

    switch (chartType) {
      case 'bar':
        return (
          <BarChart {...commonProps}>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
            <XAxis dataKey="month" stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
            <YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
            <Tooltip content={<CustomTooltip />} />
            <Legend content={(props) => <CustomLegend {...props} activeLines={activeLines} toggleLine={toggleLine} />} />
            {activeLines.includes('projects') && <Bar dataKey="projects" fill={chartColors.projects} radius={[4, 4, 0, 0]} name="Deals" />}
            {activeLines.includes('completed') && <Bar dataKey="completed" fill={chartColors.completed} radius={[4, 4, 0, 0]} name="Completed" />}
            {activeLines.includes('pending') && <Bar dataKey="pending" fill={chartColors.pending} radius={[4, 4, 0, 0]} name="Pending" />}
          </BarChart>
        );

      case 'line':
        return (
          <LineChart {...commonProps}>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
            <XAxis dataKey="month" stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
            <YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
            <Tooltip content={<CustomTooltip />} />
            <Legend content={(props) => <CustomLegend {...props} activeLines={activeLines} toggleLine={toggleLine} />} />
            {activeLines.includes('projects') && <Line type="monotone" dataKey="projects" stroke={chartColors.projects} strokeWidth={3} dot={{ fill: chartColors.projects, strokeWidth: 2, r: 4 }} activeDot={{ r: 6, fill: chartColors.projects }} name="Deals" />}
            {activeLines.includes('completed') && <Line type="monotone" dataKey="completed" stroke={chartColors.completed} strokeWidth={3} dot={{ fill: chartColors.completed, strokeWidth: 2, r: 4 }} activeDot={{ r: 6, fill: chartColors.completed }} name="Completed" />}
            {activeLines.includes('pending') && <Line type="monotone" dataKey="pending" stroke={chartColors.pending} strokeWidth={3} dot={{ fill: chartColors.pending, strokeWidth: 2, r: 4 }} activeDot={{ r: 6, fill: chartColors.pending }} name="Pending" />}
          </LineChart>
        );

      default: // area
        return (
          <AreaChart {...commonProps}>
            <defs>
              <linearGradient id="colorProjects" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={chartColors.projects} stopOpacity={0.3} />
                <stop offset="95%" stopColor={chartColors.projects} stopOpacity={0} />
              </linearGradient>
              <linearGradient id="colorCompleted" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={chartColors.completed} stopOpacity={0.3} />
                <stop offset="95%" stopColor={chartColors.completed} stopOpacity={0} />
              </linearGradient>
              <linearGradient id="colorPending" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={chartColors.pending} stopOpacity={0.3} />
                <stop offset="95%" stopColor={chartColors.pending} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
            <XAxis dataKey="month" stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
            <YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
            <Tooltip content={<CustomTooltip />} />
            <Legend content={(props) => <CustomLegend {...props} activeLines={activeLines} toggleLine={toggleLine} />} />
            {activeLines.includes('projects') && <Area type="monotone" dataKey="projects" stroke={chartColors.projects} strokeWidth={3} fill="url(#colorProjects)" name="Deals" />}
            {activeLines.includes('completed') && <Area type="monotone" dataKey="completed" stroke={chartColors.completed} strokeWidth={3} fill="url(#colorCompleted)" name="Completed" />}
            {activeLines.includes('pending') && <Area type="monotone" dataKey="pending" stroke={chartColors.pending} strokeWidth={3} fill="url(#colorPending)" name="Pending" />}
          </AreaChart>
        );
    }
  };

  const now = new Date();
  const lastUpdated = `Today at ${now.getHours()}:${String(now.getMinutes()).padStart(2, '0')} ${now.getHours() >= 12 ? 'PM' : 'AM'}`;

  return (
    <Card className="overflow-hidden border-none shadow-card bg-subtle">
      {/* Header */}
      <div className="p-6 border-b border-border">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-center gap-4">
            <motion.div whileHover={{ rotate: 10 }} className="h-12 w-12 rounded-md bg-subtle/70 flex items-center justify-center">
              <BarChart3 size={22} className="text-foreground" />
            </motion.div>
            <div>
              <h3 className="text-xl font-bold text-foreground">Deals Overview</h3>
              <p className="text-sm text-muted-foreground">Track pipeline performance</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center bg-subtle rounded-md p-1">
              {chartTypes.map((type) => (
                <motion.button key={type.id} whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }} onClick={() => setChartType(type.id)} className={cn("flex items-center gap-2 px-3 py-2 rounded-md text-xs font-medium transition-all", chartType === type.id ? "bg-subtle text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                  <type.icon size={14} />
                  <span className="hidden sm:inline">{type.label}</span>
                </motion.button>
              ))}
            </div>

            <div className="relative">
              <select value={selectedPeriod} onChange={(e) => setSelectedPeriod(e.target.value)} className="appearance-none bg-subtle border-none rounded-lg px-4 py-2.5 pr-8 text-xs font-medium text-foreground cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/20">
                {periods.map((period) => (<option key={period.id} value={period.id}>{period.label}</option>))}
              </select>
              <Calendar size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            </div>

            <div className="flex items-center gap-2">
              <motion.button whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }} onClick={handleRefresh} className="p-2.5 rounded-md bg-subtle text-muted-foreground hover:text-primary hover:bg-primary/10 transition-all">
                <RefreshCw size={16} className={cn(isRefreshing && "animate-spin")} />
              </motion.button>
              <motion.button whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }} className="p-2.5 rounded-md bg-subtle text-muted-foreground hover:text-primary hover:bg-primary/10 transition-all">
                <Download size={16} />
              </motion.button>
              <motion.button whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }} className="p-2.5 rounded-md bg-subtle text-muted-foreground hover:text-primary hover:bg-primary/10 transition-all">
                <MoreHorizontal size={16} />
              </motion.button>
            </div>
          </div>
        </div>

        {/* Summary Stats */}
        <div className="grid grid-cols-3 gap-4 mt-6">
          {summaryStats.map((stat, index) => (
            <motion.div key={index} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.1 }} className={cn("p-4 rounded-lg border transition-all hover:shadow-md", stat.color === 'teal' && "bg-primary/5 border-primary/20", stat.color === 'gold' && "bg-warning/5 border-warning/20", stat.color === 'navy' && "bg-accent/5 border-accent/20")}>
              <p className="text-xs text-muted-foreground mb-1">{stat.label}</p>
              <div className="flex items-center justify-between">
                <span className={cn("text-xl font-bold", stat.color === 'teal' && "text-primary", stat.color === 'gold' && "text-warning", stat.color === 'navy' && "text-accent")}>{stat.value}</span>
              </div>
            </motion.div>
          ))}
        </div>
      </div>

      {/* Chart */}
      <div className="p-6">
        {isLoading ? (
          <div className="h-[320px] w-full flex items-center justify-center">
            <RefreshCw size={24} className="animate-spin text-muted-foreground" />
          </div>
        ) : (
          <AnimatePresence mode="wait">
            <motion.div key={chartType} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }} transition={{ duration: 0.3 }} className="h-[320px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                {renderChart()}
              </ResponsiveContainer>
            </motion.div>
          </AnimatePresence>
        )}
      </div>

      {/* Footer */}
      <div className="px-6 py-4 bg-subtle/50 border-t border-border">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
          <p className="text-xs text-muted-foreground">
            Last updated: <span className="text-muted-foreground font-medium">{lastUpdated}</span>
          </p>
          <div className="flex items-center gap-4">
            <button className="text-xs text-primary font-medium hover:underline flex items-center gap-1">
              View Detailed Report
              <ArrowUpRight size={12} />
            </button>
          </div>
        </div>
      </div>
    </Card>
  );
}
