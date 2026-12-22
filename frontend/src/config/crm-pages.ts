import type { LucideIcon } from "lucide-react";
import {
  Bot,
  LayoutDashboard,
  Calendar,
  CheckSquare,
  Target,
  Megaphone,
  FileText,
  Building2,
  Contact,
  Briefcase,
  StickyNote,
  FolderKanban,
  CalendarCheck,
  Phone,
  ClipboardCheck,
  Timer,
  GitBranch,
  Mail,
  FileSignature,
  Receipt,
  Wallet,
  Landmark,
  Wrench,
  CreditCard,
  BadgeDollarSign,
  MessageSquare,
  Bell,
  FileStack,
  Sparkles,
  Zap,
  Award,
  PieChart,
  Users,
  Shield,
  UserCog,
  BarChart3,
  TrendingUp,
  Globe,
  Settings,
  Plug,
  Import,
  HelpCircle,
} from "lucide-react";

export type CrmPageMeta = {
  /** Route path this entry describes. Sub-routes resolve by longest prefix. */
  path: string;
  /** Section shown in the breadcrumb (CRM, Sales, Finance, ...). */
  section: string;
  /** Full page title, e.g. "Task Pipeline". First word renders in ink, the rest in brand blue. */
  title: string;
  /** Optional explicit accent override (defaults to everything after the first word). */
  accent?: string;
  /** Short, page-specific description shown under the title. */
  description: string;
  icon: LucideIcon;
};

export const CRM_PAGE_META: CrmPageMeta[] = [
  { path: "/dashboard", section: "Overview", title: "Sales Dashboard", description: "Live pipeline, revenue, activity, and team performance across your workspace.", icon: LayoutDashboard },
  { path: "/calendar", section: "Workspace", title: "Sales Calendar", description: "Schedule meetings, calls, and follow-ups across your team in one calendar.", icon: Calendar },
  { path: "/tasks", section: "Workspace", title: "Sales Tasks", description: "Manage and track every task, owner, and due date in your sales workflow.", icon: CheckSquare },

  { path: "/leads", section: "CRM", title: "Sales Leads", accent: "Leads", description: "Capture, qualify, and convert inbound and outbound leads into pipeline.", icon: Target },
  { path: "/leads/sources", section: "CRM", title: "Lead Sources", description: "Connect and manage your lead channels and measure performance by source.", icon: Megaphone },
  { path: "/leads/sources/forms", section: "CRM", title: "Lead Forms", description: "Build hosted and embedded lead capture forms without writing code.", icon: FileText },
  { path: "/leads/", section: "CRM", title: "Lead Detail", description: "Full lead profile with activity, deals, notes, and conversion history.", icon: Target },
  { path: "/organizations", section: "CRM", title: "Sales Organizations", accent: "Organizations", description: "Company accounts connected to contacts, deals, documents, invoices, and lifecycle.", icon: Building2 },
  { path: "/contacts", section: "CRM", title: "Client Contacts", description: "Every buyer, influencer, and stakeholder linked to your accounts and deals.", icon: Contact },
  { path: "/deals", section: "Sales", title: "Deals Pipeline", accent: "Pipeline", description: "Manage opportunities from qualification to revenue with linked proposals and billing.", icon: Briefcase },
  { path: "/notes", section: "CRM", title: "Sales Notes", accent: "Notes", description: "Shared notes and context attached to accounts, contacts, and deals.", icon: StickyNote },

  { path: "/pipeline", section: "Sales", title: "Task Pipeline", description: "Organize follow-ups and team work by status across every stage.", icon: FolderKanban },
  { path: "/meetings", section: "Sales", title: "Sales Meetings", accent: "Meetings", description: "Plan, run, and review customer meetings with full activity context.", icon: CalendarCheck },
  { path: "/calls", section: "Sales", title: "Sales Calls", accent: "Calls", description: "Log calls, review recordings, and keep every conversation tied to a deal.", icon: Phone },
  { path: "/inspections", section: "Sales", title: "Sales Inspections", accent: "Inspections", description: "Schedule site inspections, capture findings, and turn them into proposals.", icon: ClipboardCheck },
  { path: "/time-tracking", section: "Sales", title: "Time Tracking", description: "Record billable and internal work against live CRM deals and projects.", icon: Timer },
  { path: "/sequences", section: "Sales", title: "Sales Sequences", accent: "Sequences", description: "Automate multi-step outreach and keep every prospect moving forward.", icon: GitBranch },
  { path: "/email-templates", section: "Sales", title: "Email Templates", description: "Reusable, on-brand email templates for outreach and follow-up.", icon: Mail },

  { path: "/proposals", section: "Finance", title: "Sales Proposals", accent: "Proposals", description: "Create, send, and track proposals with pricing, terms, and e-signature.", icon: FileText },
  { path: "/contracts", section: "Finance", title: "Sales Contracts", accent: "Contracts", description: "Manage agreements, signatures, and contract lifecycle in one place.", icon: FileSignature },
  { path: "/invoice", section: "Finance", title: "Finance Invoices", accent: "Invoices", description: "Manage billing, payment status, and collection across every account.", icon: Receipt },
  { path: "/payments", section: "Finance", title: "Finance Payments", accent: "Payments", description: "Track received payments, methods, and reconciliation in real time.", icon: Wallet },
  { path: "/bookkeeping", section: "Finance", title: "Finance Bookkeeping", accent: "Bookkeeping", description: "Tenant-safe ledger, accounts, reports, reconciliation, and finance sync.", icon: Landmark },
  { path: "/services", section: "Finance", title: "Finance Services", accent: "Services", description: "Manage software, consulting, implementation, and support offerings.", icon: Wrench },
  { path: "/subscriptions", section: "Finance", title: "Finance Subscriptions", accent: "Subscriptions", description: "Track recurring revenue, renewals, billing status, invoices, and payments.", icon: CreditCard },
  { path: "/pricing-plans", section: "Finance", title: "Pricing Plans", description: "Manage subscription packages, pricing tiers, and setup fees.", icon: BadgeDollarSign },

  { path: "/mail", section: "Communication", title: "Zodo Mail", description: "Unified inbox for customer email, threads, and shared conversations.", icon: Mail },
  { path: "/chats", section: "Communication", title: "Team Chats", accent: "Chats", description: "Internal and customer conversations in one secure workspace.", icon: MessageSquare },
  { path: "/notifications", section: "Communication", title: "Sales Notifications", accent: "Notifications", description: "Every mention, assignment, and alert that needs your attention.", icon: Bell },
  { path: "/documents", section: "Communication", title: "CRM Documents", accent: "Documents", description: "Business document center powered by Files and Folders.", icon: FileStack },

  { path: "/ai/sales-assistant", section: "AI", title: "AI Sales Assistant", description: "Ask questions, draft outreach, and get deal guidance from your CRM data.", icon: Sparkles },
  { path: "/ai/sales-rep", section: "AI", title: "AI Sales Rep", description: "Let AI follow up your leads by email, read replies and hand the interested ones to you.", icon: Bot },
  { path: "/booking-pages", section: "AI", title: "Meeting Booking", description: "Your booking link, your hours, and every meeting booked by the AI or by your leads.", icon: CalendarCheck },
  { path: "/ai/email-generator", section: "AI", title: "AI Email Generator", description: "Generate tailored, on-brand sales emails in seconds.", icon: Zap },
  { path: "/ai/lead-scoring", section: "AI", title: "Lead Scoring", description: "Rank leads with a points score for fit and activity so reps focus on the best opportunities.", icon: Award },
  { path: "/ai/deal-insights", section: "AI", title: "Deal Insights", description: "Risk signals and suggested next steps for each deal, worked out from its stage, value and activity.", icon: PieChart },

  { path: "/users", section: "Team", title: "User Management", description: "Invite teammates, assign roles, and control workspace access.", icon: Users },
  { path: "/roles", section: "Team", title: "Team Roles", accent: "Roles", description: "Define permissions and access levels for every team function.", icon: Shield },
  { path: "/employees", section: "Team", title: "Team Employees", accent: "Employees", description: "Manage team members, departments, attendance, and leave requests.", icon: UserCog },

  { path: "/reports", section: "Analytics", title: "Analytics Reports", accent: "Reports", description: "Sales performance, revenue, and custom reports for your whole team.", icon: BarChart3 },
  { path: "/forecast", section: "Analytics", title: "Sales Forecast", accent: "Forecast", description: "Weighted pipeline, expected revenue, and deals approaching close date.", icon: TrendingUp },
  { path: "/website-analytics", section: "Analytics", title: "Website Analytics", description: "Traffic, behavior, and tracking health for your websites.", icon: Globe },

  { path: "/settings", section: "Settings", title: "Workspace Settings", accent: "Settings", description: "Manage workspace preferences, billing, email, security, and team operations.", icon: Settings },
  { path: "/integrations", section: "Settings", title: "Workspace Integrations", accent: "Integrations", description: "Connect email, calendar, telephony, payments, and other tools.", icon: Plug },
  { path: "/automation", section: "Settings", title: "Sales Automation", accent: "Automation", description: "Tenant-safe rules, reminder schedules, and automation run logs.", icon: Zap },
  { path: "/data-import", section: "Settings", title: "Data Import", description: "Bring leads, contacts, and accounts into ZODO from CSV, Excel (XLSX), JSON, or PDF files.", icon: Import },
  { path: "/help", section: "Support", title: "Help Center", description: "Guides, answers, and support resources to master ZODO CRM.", icon: HelpCircle },
];

/** Longest-prefix match so detail and child routes inherit their module header. */
export function resolveCrmPage(pathname: string): CrmPageMeta | undefined {
  let match: CrmPageMeta | undefined;
  for (const meta of CRM_PAGE_META) {
    const exact = pathname === meta.path;
    const child = pathname.startsWith(`${meta.path}/`);
    if (!exact && !child) continue;
    if (!match || meta.path.length > match.path.length) match = meta;
  }
  return match;
}
