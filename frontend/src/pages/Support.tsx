// src/pages/Support.tsx
import { useState, useMemo, useEffect, useCallback } from "react";
import { useLocation } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
// import { Sidebar } from "@/components/Sidebar"; // Removed: global sidebar in App.tsx
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/components/ui/use-toast";
import { cn } from "@/lib/utils";
import useIsMobile from "@/hooks/useIsMobile";
import {
  Headphones, Search, Plus, X, Eye, Pencil, Trash2, MoreVertical, RefreshCw,
  Sparkles, CheckCircle2, Clock, AlertTriangle, XCircle, MessageSquare,
  User, Users, Calendar, Mail, Send, ChevronRight, ChevronDown,
  BookOpen, HelpCircle, FileText, FolderOpen, Star, Zap,
  TrendingUp, ArrowUp, ArrowDown, Filter, Tag,
  ThumbsUp, ThumbsDown, ExternalLink, Copy, Lightbulb,
  Paperclip, Image, FileText as FileIcon, Film,
  type LucideIcon,
} from "lucide-react";

// ============================================
// TYPES
// ============================================
interface Ticket {
  id: string; ticketNumber: string; subject: string; description: string;
  status: "open" | "in-progress" | "waiting" | "resolved" | "closed";
  priority: "low" | "medium" | "high" | "urgent";
  category: string; requester: string; requesterEmail: string; assignee?: string;
  messagesCount: number; internalNotesCount: number;
  createdAt: string; updatedAt: string; resolvedAt?: string;
  messages: { id: string; sender: string; message: string; timestamp: string; isStaff: boolean }[];
  attachments: { name: string; url: string; storedName?: string; type?: string; size?: string }[];
  activity: { id: string; type: "created" | "reply" | "internal_note"; actor: string; content: string; createdAt: string }[];
  tags: string[];
}

interface KBArticle {
  id: string; title: string; content: string; category: string;
  views: number; helpful: number; notHelpful: number;
  status: "published" | "draft"; createdAt: string; updatedAt: string; author: string;
  tags: string[];
}

interface FAQ {
  id: string; question: string; answer: string; category: string;
  order: number; views: number; helpful: number;
}

// ============================================
// MOCK DATA
// ============================================
const now = new Date();
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3600000).toISOString();
const daysAgo = (d: number) => new Date(now.getTime() - d * 86400000).toISOString();

import {
  getTickets as apiGetTickets,
  getTicketById as apiGetTicketById,
  createTicket as apiCreateTicket,
  createTicketWithAttachments as apiCreateTicketWithAttachments,
  updateTicketStatus as apiUpdateStatus,
  addTicketMessage as apiAddMessage,
  deleteTicket as apiDeleteTicket,
  openTicketAttachment as apiOpenTicketAttachment,
  type SupportTicket as ApiTicket,
  type SupportTicketPriority,
} from "@/services/supportTicketsService";
import { createSupportTicketsRealtimeStream } from "@/services/supportTicketsRealtime";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";

const apiPriority: Record<Ticket["priority"], SupportTicketPriority> = {
  low: "LOW",
  medium: "MEDIUM",
  high: "HIGH",
  urgent: "URGENT",
};

// Map API ticket to frontend format
const mapTicket = (t: ApiTicket): Ticket => ({
  id: t.id,
  ticketNumber: t.ticketNumber,
  subject: t.subject,
  description: t.description,
  status: t.status.toLowerCase().replace('_', '-') as Ticket["status"],
  priority: t.priority.toLowerCase() as Ticket["priority"],
  category: t.category,
  requester: t.requesterName,
  requesterEmail: t.requesterEmail,
  assignee: t.assignedToName || t.assignedTo || undefined,
  messagesCount: t.messagesCount,
  internalNotesCount: t.internalNotesCount,
  createdAt: t.createdAt,
  updatedAt: t.updatedAt,
  resolvedAt: t.resolvedAt || undefined,
  messages: (t.messages || []).map(m => ({
    id: m.id,
    sender: m.sender,
    message: m.message,
    timestamp: m.createdAt,
    isStaff: m.isStaff,
  })),
  attachments: (t.attachments || []).map((attachment) => ({
    name: attachment.name,
    url: attachment.url,
    storedName: attachment.storedName,
    type: attachment.type,
    size: attachment.size,
  })),
  activity: (t.activity || []).map((activity) => ({
    id: activity.id,
    type: activity.type,
    actor: activity.actor,
    content: activity.content,
    createdAt: activity.createdAt,
  })),
  tags: t.tags || [],
});

const upsertTicket = (items: Ticket[], nextTicket: Ticket): Ticket[] => {
  const nextItems = [...items];
  const existingIndex = nextItems.findIndex(ticket => ticket.id === nextTicket.id);

  if (existingIndex === -1) {
    nextItems.unshift(nextTicket);
  } else {
    nextItems[existingIndex] = nextTicket;
  }

  return nextItems.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
};

const getCurrentRequester = () => {
  try {
    const raw = JSON.parse(localStorage.getItem("user") || "{}");
    const name = [raw.firstName, raw.lastName].filter(Boolean).join(" ").trim() || raw.name || "Workspace User";
    const email = typeof raw.email === "string" ? raw.email : "";
    return { name, email };
  } catch {
    return { name: "Workspace User", email: "" };
  }
};

const getApiErrorMessage = (error: unknown, fallback: string) => {
  const payload = (error as {
    response?: {
      data?: {
        message?: string;
        details?: {
          errors?: Record<string, string[]>;
        };
      };
    };
  })?.response?.data;

  const fieldErrors = payload?.details?.errors
    ? Object.values(payload.details.errors).flat().filter(Boolean)
    : [];

  if (fieldErrors.length > 0) {
    return fieldErrors[0];
  }

  return payload?.message || fallback;
};

// Map frontend status to API status
const toApiStatus = (s: string) => s.toUpperCase().replace('-', '_') as ApiTicket["status"];

const mockArticles: KBArticle[] = [
  { id: "a1", title: "Getting Started with ZODO CRM", content: "Welcome to ZODO CRM! This guide covers the basics of setting up your account, adding contacts, managing leads, and navigating the dashboard.", category: "Getting Started", views: 1245, helpful: 89, notHelpful: 3, status: "published", createdAt: daysAgo(30), updatedAt: daysAgo(5), author: "Admin", tags: ["setup", "basics"] },
  { id: "a2", title: "Managing Invoices & Quotes", content: "Learn how to create, send, and track invoices and quotes. Includes templates, recurring invoices, and payment tracking features.", category: "Finance", views: 856, helpful: 67, notHelpful: 2, status: "published", createdAt: daysAgo(25), updatedAt: daysAgo(10), author: "Admin", tags: ["invoices", "quotes", "billing"] },
  { id: "a3", title: "Calendar & Scheduling Guide", content: "Master the calendar module: create events, set reminders, manage attendees, and use AI scheduling suggestions.", category: "Productivity", views: 634, helpful: 45, notHelpful: 1, status: "published", createdAt: daysAgo(20), updatedAt: daysAgo(8), author: "Sarah Chen", tags: ["calendar", "scheduling"] },
  { id: "a4", title: "API Integration Guide", content: "Connect ZODO CRM with your existing tools using our REST API. Includes authentication, endpoints, and code examples.", category: "Developer", views: 423, helpful: 38, notHelpful: 5, status: "published", createdAt: daysAgo(15), updatedAt: daysAgo(3), author: "Admin", tags: ["api", "integration", "developer"] },
  { id: "a5", title: "AI Features Overview", content: "Explore ZODO's AI-powered features: smart scheduling, lead scoring, deal predictions, and automated insights.", category: "AI & Automation", views: 987, helpful: 72, notHelpful: 4, status: "published", createdAt: daysAgo(10), updatedAt: daysAgo(2), author: "Admin", tags: ["ai", "automation", "intelligence"] },
  { id: "a6", title: "User Roles & Permissions", content: "Configure team roles, set granular permissions, and manage access control for your CRM workspace.", category: "Admin", views: 312, helpful: 28, notHelpful: 1, status: "draft", createdAt: daysAgo(5), updatedAt: daysAgo(1), author: "Admin", tags: ["roles", "permissions", "security"] },
];

const mockFAQs: FAQ[] = [
  { id: "f1", question: "How do I reset my password?", answer: "Go to Settings > Security > Change Password. Enter your current password and then your new password. If you've forgotten your password, use the 'Forgot Password' link on the login page.", category: "Account", order: 1, views: 2340, helpful: 156 },
  { id: "f2", question: "Can I import contacts from a CSV file?", answer: "Yes! Navigate to Contacts > Import > Upload CSV. Map your CSV columns to CRM fields and click Import. Supported formats: CSV, XLSX. Maximum 10,000 records per import.", category: "Data", order: 2, views: 1876, helpful: 134 },
  { id: "f3", question: "How do I create a recurring invoice?", answer: "Open any invoice and click 'Make Recurring'. Set the frequency (weekly, monthly, quarterly, yearly), start date, and optional end date. The system will automatically generate and optionally send invoices on schedule.", category: "Billing", order: 3, views: 1234, helpful: 98 },
  { id: "f4", question: "What integrations are available?", answer: "ZODO CRM integrates with: Google Workspace, Slack, QuickBooks, Stripe, Mailchimp, Zapier, and more. Visit Integrations page to connect your tools.", category: "Integrations", order: 4, views: 987, helpful: 76 },
  { id: "f5", question: "How does AI lead scoring work?", answer: "Our AI analyzes engagement patterns, demographics, and historical data to score leads 1-100. High scores indicate leads more likely to convert. Scores update in real-time as new interactions are recorded.", category: "AI Features", order: 5, views: 876, helpful: 65 },
  { id: "f6", question: "Can I customize the dashboard?", answer: "Yes! Click 'Customize' on the dashboard to add, remove, or rearrange widgets. You can choose from 20+ widget types including charts, KPIs, task lists, and AI insights.", category: "Customization", order: 6, views: 654, helpful: 54 },
  { id: "f7", question: "How do I set up email templates?", answer: "Go to Settings > Email > Templates. Create templates with dynamic variables like {name}, {company}, {deal_value}. Templates can be used in sequences, campaigns, and manual emails.", category: "Email", order: 7, views: 543, helpful: 43 },
  { id: "f8", question: "Is there a mobile app?", answer: "Yes! ZODO CRM is available on iOS and Android. Download from App Store or Google Play. The mobile app supports all core features including contacts, deals, tasks, and notifications.", category: "General", order: 8, views: 432, helpful: 32 },
];

const statusConfig: Record<string, { icon: LucideIcon; color: string; bg: string; label: string }> = {
  open: { icon: AlertTriangle, color: "text-warning", bg: "bg-warning", label: "Open" },
  "in-progress": { icon: Clock, color: "text-info", bg: "bg-info", label: "In Progress" },
  waiting: { icon: Clock, color: "text-primary", bg: "bg-primary", label: "Waiting" },
  resolved: { icon: CheckCircle2, color: "text-success", bg: "bg-success", label: "Resolved" },
  closed: { icon: XCircle, color: "text-muted-foreground", bg: "bg-subtle", label: "Closed" },
};

const priorityConfig: Record<string, { color: string; bg: string }> = {
  low: { color: "text-muted-foreground", bg: "bg-subtle" },
  medium: { color: "text-info", bg: "bg-info" },
  high: { color: "text-warning", bg: "bg-warning" },
  urgent: { color: "text-destructive", bg: "bg-destructive" },
};

const getInitials = (name: string) => name.split(" ").map(n => n[0]).join("").toUpperCase().slice(0, 2);
const formatDate = (d: string) => new Date(d).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" });
const timeAgo = (d: string) => {
  const diff = (Date.now() - new Date(d).getTime()) / 1000;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
};

// ============================================
// MAIN COMPONENT
// ============================================
const SupportPage = () => {
  const { isMobile } = useIsMobile();
  const location = useLocation();
  const { toast } = useToast();
  const initialTab = location.pathname.includes("knowledge-base") ? "kb" : location.pathname.includes("faq") ? "faq" : "tickets";
  const [activeTab, setActiveTab] = useState<"tickets" | "kb" | "faq">(initialTab);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [articles] = useState(mockArticles);
  const [faqs] = useState(mockFAQs);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [currentTicket, setCurrentTicket] = useState<Ticket | null>(null);
  const [isDetailLoading, setIsDetailLoading] = useState(false);
  const currentTicketId = currentTicket?.id ?? null;
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [expandedFaq, setExpandedFaq] = useState<string | null>(null);
  const [streamState, setStreamState] = useState<"connecting" | "live" | "reconnecting">("connecting");
  // Form state
  const currentRequester = useMemo(() => getCurrentRequester(), []);
  const canCreateTickets = useCanPerformAction("support", "create");
  const canUpdateTickets = useCanPerformAction("support", "update");
  const canDeleteTickets = useCanPerformAction("support", "delete");
  const [formData, setFormData] = useState({ subject: "", description: "", priority: "medium" as Ticket["priority"], category: "Technical" });
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const trimmedSubject = formData.subject.trim();
  const trimmedDescription = formData.description.trim();
  const canSubmitTicket = trimmedSubject.length >= 3 && trimmedDescription.length >= 10;

  const showPermissionDenied = useCallback((description: string) => {
    toast({
      title: "Permission denied",
      description,
      variant: "destructive",
    });
  }, [toast]);

  // Load tickets from API
  const loadTickets = useCallback(async () => {
    try {
      setIsLoading(true);
      const result = await apiGetTickets();
      setTickets(result.data.map(mapTicket));
    } catch (err) {
      console.error('Failed to load tickets:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const openTicketDetail = useCallback(async (ticket: Ticket) => {
    setCurrentTicket(ticket);
    setReplyText("");
    setIsDetailOpen(true);
    setIsDetailLoading(true);

    try {
      const fullTicket = await apiGetTicketById(ticket.id);
      setCurrentTicket(mapTicket(fullTicket));
    } catch (error) {
      toast({
        title: "Could not load full ticket",
        description: getApiErrorMessage(error, "Showing the latest ticket data we already had."),
        variant: "destructive",
      });
    } finally {
      setIsDetailLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  useEffect(() => {
    const stopRealtime = createSupportTicketsRealtimeStream({
      onConnected: () => setStreamState("live"),
      onDisconnected: () => setStreamState("reconnecting"),
      onEvent: (event, payload) => {
        const data = payload as { ticket?: ApiTicket; id?: string };

        if ((event === "ticket_created" || event === "ticket_updated") && data.ticket) {
          const nextTicket = mapTicket(data.ticket);
          setTickets(prev => upsertTicket(prev, nextTicket));
          setCurrentTicket(prev => (prev?.id === nextTicket.id ? nextTicket : prev));
        }

        if (event === "ticket_deleted" && data.id) {
          setTickets(prev => prev.filter(ticket => ticket.id !== data.id));
          setCurrentTicket(prev => (prev?.id === data.id ? null : prev));
          if (currentTicketId === data.id) {
            setIsDetailOpen(false);
          }
        }
      },
    });

    const pollInterval = window.setInterval(() => {
      loadTickets();
    }, 30000);

    return () => {
      stopRealtime();
      window.clearInterval(pollInterval);
    };
  }, [currentTicketId, loadTickets]);

  // Stats
  const stats = useMemo(() => ({
    open: tickets.filter(t => t.status === "open").length,
    inProgress: tickets.filter(t => t.status === "in-progress").length,
    resolved: tickets.filter(t => t.status === "resolved" || t.status === "closed").length,
    avgResponseTime: "2.4h",
    totalArticles: articles.filter(a => a.status === "published").length,
    totalFaqs: faqs.length,
  }), [tickets, articles, faqs]);

  // AI insights
  const aiInsights = useMemo(() => {
    const insights: { icon: LucideIcon; text: string; type: string }[] = [];
    const urgentOpen = tickets.filter(t => t.status === "open" && (t.priority === "urgent" || t.priority === "high")).length;
    if (urgentOpen > 0) insights.push({ icon: AlertTriangle, text: `${urgentOpen} high/urgent ticket${urgentOpen > 1 ? "s" : ""} need immediate attention.`, type: "danger" });
    const waitingLong = tickets.filter(t => t.status === "waiting" && (Date.now() - new Date(t.updatedAt).getTime()) > 86400000).length;
    if (waitingLong > 0) insights.push({ icon: Clock, text: `${waitingLong} ticket${waitingLong > 1 ? "s" : ""} waiting for response > 24h.`, type: "warning" });
    if (stats.resolved > stats.open) insights.push({ icon: TrendingUp, text: "Resolution rate is above target — great work!", type: "success" });
    return insights;
  }, [tickets, stats]);

  // Filtered tickets
  const filteredTickets = useMemo(() => {
    let result = [...tickets];
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      result = result.filter(t => t.subject.toLowerCase().includes(q) || t.requester.toLowerCase().includes(q) || t.ticketNumber.toLowerCase().includes(q));
    }
    if (statusFilter !== "all") result = result.filter(t => t.status === statusFilter);
    return result;
  }, [tickets, searchQuery, statusFilter]);

  const filteredArticles = useMemo(() => {
    if (!searchQuery) return articles.filter(a => a.status === "published");
    const q = searchQuery.toLowerCase();
    return articles.filter(a => a.status === "published" && (a.title.toLowerCase().includes(q) || a.content.toLowerCase().includes(q)));
  }, [articles, searchQuery]);

  const filteredFaqs = useMemo(() => {
    if (!searchQuery) return faqs;
    const q = searchQuery.toLowerCase();
    return faqs.filter(f => f.question.toLowerCase().includes(q) || f.answer.toLowerCase().includes(q));
  }, [faqs, searchQuery]);

  const canReopenTicket = useCallback((ticket: Ticket | null) => {
    return Boolean(ticket && canUpdateTickets && ticket.status === "closed");
  }, [canUpdateTickets]);

  // Handlers
  const handleCreateTicket = async () => {
    if (!canCreateTickets) {
      showPermissionDenied("You no longer have permission to create support tickets.");
      return;
    }

    if (!canSubmitTicket) {
      toast({
        title: "Validation Error",
        description: trimmedSubject.length < 3 ? "Subject must be at least 3 characters." : "Description must be at least 10 characters.",
        variant: "destructive",
      });
      return;
    }

    try {
      setIsSubmitting(true);
      const payload = {
        subject: trimmedSubject,
        description: trimmedDescription,
        priority: apiPriority[formData.priority],
        category: formData.category,
      };

      let result;
      if (selectedFiles.length > 0) {
        result = await apiCreateTicketWithAttachments(payload, selectedFiles);
      } else {
        result = await apiCreateTicket(payload);
      }
      setTickets(prev => upsertTicket(prev, mapTicket(result)));
      setIsFormOpen(false);
      setFormData({ subject: "", description: "", priority: "medium", category: "Technical" });
      setSelectedFiles([]);
      toast({ title: "Ticket Created", description: `${result.ticketNumber} has been created. A notification email has been sent.` });
    } catch (err) {
      toast({
        title: "Error",
        description: getApiErrorMessage(err, "Failed to create ticket."),
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReply = async () => {
    if (!canUpdateTickets) {
      showPermissionDenied("You no longer have permission to reply to support tickets.");
      return;
    }

    if (!currentTicket || !replyText.trim()) return;
    try {
      const updated = await apiAddMessage(currentTicket.id, { message: replyText });
      const nextTicket = mapTicket(updated);
      setTickets(prev => upsertTicket(prev, nextTicket));
      setCurrentTicket(nextTicket);
      setReplyText("");
      toast({ title: "Reply Sent" });
    } catch (err) {
      toast({ title: "Error", description: "Failed to send reply.", variant: "destructive" });
    }
  };

  const updateTicketStatus = async (id: string, status: Ticket["status"]) => {
    if (!canUpdateTickets) {
      showPermissionDenied("You no longer have permission to update support tickets.");
      return;
    }

    try {
      const updated = await apiUpdateStatus(id, toApiStatus(status));
      const nextTicket = mapTicket(updated);
      setTickets(prev => upsertTicket(prev, nextTicket));
      setCurrentTicket(prev => (prev?.id === id ? nextTicket : prev));
      toast({ title: "Status Updated", description: `Ticket status changed to ${status}.` });
    } catch (err) {
      toast({ title: "Error", description: getApiErrorMessage(err, "Failed to update status."), variant: "destructive" });
    }
  };

  const handleDelete = async () => {
    if (!canDeleteTickets) {
      showPermissionDenied("You no longer have permission to delete support tickets.");
      return;
    }

    if (!deleteId) return;
    try {
      await apiDeleteTicket(deleteId);
      setTickets(prev => prev.filter(t => t.id !== deleteId));
      setDeleteId(null);
      setIsDetailOpen(false);
      toast({ title: "Ticket Deleted" });
    } catch (err) {
      toast({ title: "Error", description: "Failed to delete ticket.", variant: "destructive" });
    }
  };

  const tabs = [
    { id: "tickets" as const, label: "Tickets", icon: Headphones, count: tickets.filter(t => t.status === "open" || t.status === "in-progress").length },
    { id: "kb" as const, label: "Knowledge Base", icon: BookOpen, count: stats.totalArticles },
    { id: "faq" as const, label: "FAQ", icon: HelpCircle, count: stats.totalFaqs },
  ];

  return (
    <div className="flex min-h-full">
      <div className="flex-1 overflow-auto">
        <div className={cn("max-w-[1400px] mx-auto", isMobile ? "p-3" : "p-6")}>
          {/* Header */}
          <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} className={cn("crm-module-header sticky top-0 z-20 mb-6 rounded-xl px-4 py-4", isMobile ? "space-y-4" : "")}>
            <div className={cn("crm-toolbar-row", isMobile && "items-start")}>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-md bg-primary/10 flex items-center justify-center"><Headphones size={20} className="text-primary" /></div>
              <div className="crm-toolbar-meta">
                <h1 className="crm-toolbar-title">Support Center</h1>
                <p className="crm-toolbar-copy">{stats.open} open tickets · {stats.totalArticles} articles · {stats.totalFaqs} FAQs</p>
              </div>
            </div>
            <div className={cn("crm-toolbar-actions", isMobile && "flex-wrap")}>
              <Button variant="outline" size="sm" className="crm-toolbar-button crm-toolbar-button-secondary" onClick={() => { loadTickets(); toast({ title: "Refreshed" }); }}>
                <RefreshCw size={16} className={cn("mr-2", isLoading && "animate-spin")} />Refresh
              </Button>
              {activeTab === "tickets" && (
                <div className={cn(
                  "px-2.5 py-1 rounded-full text-xs font-semibold border",
                  streamState === "live"
                    ? "bg-success text-success border-success"
                    : "bg-warning text-warning border-warning"
                )}>
                  {streamState === "live" ? "Live Sync" : "Reconnecting..."}
                </div>
              )}
              {activeTab === "tickets" && canCreateTickets && (
                <Button size="sm" className={cn("crm-toolbar-button crm-toolbar-button-primary", isMobile && "flex-1")} onClick={() => setIsFormOpen(true)}>
                  <Plus size={16} className="mr-2" />New Ticket
                </Button>
              )}
            </div>
            </div>
          </motion.div>

          {/* AI Insights */}
          {aiInsights.length > 0 && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mb-6">
              <div className="flex items-center gap-2 mb-2">
                <div className="flex items-center gap-1.5 px-2 py-1 bg-gradient-to-r from-primary/10 to-primary/10 rounded-full">
                  <Sparkles size={12} className="text-primary" /><span className="text-xs font-semibold text-primary">AI Insights</span>
                </div>
              </div>
              <div className={cn(isMobile ? "-mx-1 overflow-x-auto pb-1" : "")}>
                <div className={cn("grid gap-3", isMobile ? "grid-flow-col auto-cols-[280px] px-1" : "grid-cols-1 md:grid-cols-3")}>
                {aiInsights.map((ins, i) => {
                  const InsIcon = ins.icon;
                  return (
                    <div key={i} className={cn("p-3 rounded-md border flex items-center gap-3",
                      ins.type === "danger" && "bg-destructive border-destructive",
                      ins.type === "warning" && "bg-warning border-warning",
                      ins.type === "success" && "bg-success border-success")}>
                      <InsIcon size={16} className={cn(ins.type === "danger" && "text-destructive", ins.type === "warning" && "text-warning", ins.type === "success" && "text-success")} />
                      <p className="text-xs text-muted-foreground">{ins.text}</p>
                    </div>
                  );
                })}
                </div>
              </div>
            </motion.div>
          )}

          {/* Stats */}
          <div className={cn("mb-6", isMobile ? "-mx-1 overflow-x-auto pb-1" : "")}>
            <div className={cn("grid gap-4", isMobile ? "grid-flow-col auto-cols-[180px] px-1" : "grid-cols-2 md:grid-cols-4")}>
            {[
              { label: "Open Tickets", value: stats.open, icon: AlertTriangle, color: "text-warning", bg: "bg-warning" },
              { label: "In Progress", value: stats.inProgress, icon: Clock, color: "text-info", bg: "bg-info" },
              { label: "Resolved", value: stats.resolved, icon: CheckCircle2, color: "text-success", bg: "bg-success" },
              { label: "Avg Response", value: stats.avgResponseTime, icon: Zap, color: "text-primary", bg: "bg-primary/10" },
            ].map((s, i) => (
              <motion.div key={i} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}
                whileHover={{ y: -4 }}
                className="bg-card rounded-card p-4 border border-border hover:border-primary/30 hover:shadow-lg transition-all">
                <div className="flex items-center justify-between">
                  <div><p className="text-xs text-muted-foreground">{s.label}</p><p className="text-xl sm:text-2xl font-bold text-foreground">{s.value}</p></div>
                  <div className={cn("w-10 h-10 rounded-md flex items-center justify-center", s.bg)}><s.icon size={18} className={s.color} /></div>
                </div>
              </motion.div>
            ))}
            </div>
          </div>

          {/* Tabs */}
          <div className={cn("mb-6 bg-card rounded-card border border-border p-1", isMobile ? "overflow-x-auto" : "flex items-center gap-1")}>
            <div className={cn("flex items-center gap-1", isMobile && "min-w-max")}>
            {tabs.map(tab => (
              <button key={tab.id} onClick={() => { setActiveTab(tab.id); setSearchQuery(""); setStatusFilter("all"); }}
                className={cn("flex items-center gap-2 px-4 py-2.5 rounded-md text-sm font-medium transition-all flex-1 justify-center",
                  activeTab === tab.id ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-background")}>
                <tab.icon size={16} />{tab.label}
                <span className={cn("px-1.5 py-0.5 rounded-full text-[10px] font-bold",
                  activeTab === tab.id ? "bg-white/20 text-white" : "bg-subtle text-muted-foreground")}>{tab.count}</span>
              </button>
            ))}
            </div>
          </div>

          {/* Search */}
          <div className="mb-6">
            <div className="relative">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
                placeholder={activeTab === "tickets" ? "Search tickets..." : activeTab === "kb" ? "Search articles..." : "Search FAQs..."}
                className="pl-10 rounded-md border-border h-11 bg-card" />
              {searchQuery && <button onClick={() => setSearchQuery("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"><X size={14} /></button>}
            </div>
          </div>

          {/* TICKETS TAB */}
          {activeTab === "tickets" && (
            <div className="space-y-3">
              {/* Toolbar: Status filter pills */}
              <div className={cn("mb-4", isMobile ? "space-y-3" : "flex items-center justify-between")}>
                <div className={cn("flex items-center gap-2", isMobile && "overflow-x-auto pb-1")}>
                  {["all", "open", "in-progress", "waiting", "resolved", "closed"].map(s => (
                    <button key={s} onClick={() => setStatusFilter(s)}
                      className={cn("px-3 py-1.5 rounded-full text-xs font-medium transition-colors capitalize",
                        statusFilter === s ? "bg-primary text-primary-foreground" : "bg-card border border-border text-muted-foreground hover:bg-background")}>
                      {s === "all" ? "All" : s.replace("-", " ")}
                    </button>
                  ))}
                </div>
                <span className="text-sm text-muted-foreground">List view</span>
              </div>

              {/* LIST VIEW */}
              <>
              {filteredTickets.length === 0 ? (
                <div className="bg-card rounded-card border border-border p-16 text-center">
                  <Headphones size={48} className="text-muted-foreground mx-auto mb-4" />
                  <h3 className="text-lg font-semibold text-foreground mb-2">No tickets found</h3>
                  <p className="text-muted-foreground mb-4">All clear or adjust your filters</p>
                  {canCreateTickets ? (
                    <Button className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md" onClick={() => setIsFormOpen(true)}><Plus size={16} className="mr-2" />New Ticket</Button>
                  ) : null}
                </div>
              ) : (
                <AnimatePresence>
                  {filteredTickets.map(ticket => {
                    const sc = statusConfig[ticket.status];
                    const StatusIcon = sc.icon;
                    const pc = priorityConfig[ticket.priority];
                    return (
                      <motion.div key={ticket.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                        whileHover={{ y: -2 }}
                        className="bg-card rounded-card border border-border p-4 hover:border-primary/30 hover:shadow-lg transition-all cursor-pointer group"
                        onClick={() => { void openTicketDetail(ticket); }}>
                        <div className={cn("flex items-start gap-4", isMobile && "flex-col gap-3")}>
                          <div className={cn("w-10 h-10 rounded-md flex items-center justify-center shrink-0", sc.bg)}>
                            <StatusIcon size={18} className={sc.color} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-1">
                              <span className="text-xs font-mono text-muted-foreground">{ticket.ticketNumber}</span>
                              <span className={cn("px-2 py-0.5 rounded-full text-[10px] font-semibold", sc.bg, sc.color)}>{sc.label}</span>
                              <span className={cn("px-2 py-0.5 rounded-full text-[10px] font-semibold capitalize", pc.bg, pc.color)}>{ticket.priority}</span>
                            </div>
                            <h3 className="font-semibold text-foreground group-hover:text-primary transition-colors">{ticket.subject}</h3>
                            <p className="text-xs text-muted-foreground mt-1 line-clamp-1">{ticket.description}</p>
                            <div className="flex items-center gap-4 mt-2">
                              <span className="text-xs text-muted-foreground flex items-center gap-1"><User size={12} />{ticket.requester}</span>
                              <span className="text-xs text-muted-foreground flex items-center gap-1"><Clock size={12} />{timeAgo(ticket.updatedAt)}</span>
                              {ticket.messagesCount > 0 && <span className="text-xs text-muted-foreground flex items-center gap-1"><MessageSquare size={12} />{ticket.messagesCount}</span>}
                              {ticket.assignee && <span className="text-xs text-primary flex items-center gap-1"><Users size={12} />{ticket.assignee}</span>}
                            </div>
                          </div>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild onClick={e => e.stopPropagation()}>
                              <button className={cn("p-2 rounded-md hover:bg-brand-hover text-muted-foreground transition-all", isMobile ? "self-end opacity-100" : "opacity-0 group-hover:opacity-100")}><MoreVertical size={16} /></button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-48 rounded-md">
                              <DropdownMenuItem onClick={() => { void openTicketDetail(ticket); }} className="rounded-md"><Eye size={14} className="mr-2" />View</DropdownMenuItem>
                              {canReopenTicket(ticket) && (
                                <>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem onClick={() => updateTicketStatus(ticket.id, "open")} className="rounded-md">
                                    <RefreshCw size={14} className="mr-2" />
                                    Reopen Ticket
                                  </DropdownMenuItem>
                                </>
                              )}
                              {canDeleteTickets ? (
                                <>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem onClick={() => setDeleteId(ticket.id)} className="rounded-md text-destructive"><Trash2 size={14} className="mr-2" />Delete</DropdownMenuItem>
                                </>
                              ) : null}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </motion.div>
                    );
                  })}
                </AnimatePresence>
              )}
              </>
            </div>
          )}

          {/* KNOWLEDGE BASE TAB */}
          {activeTab === "kb" && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredArticles.map(article => (
                <motion.div key={article.id} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
                  whileHover={{ y: -4 }}
                  className="bg-card rounded-card border border-border p-5 hover:border-primary/30 hover:shadow-lg transition-all cursor-pointer group">
                  <div className="flex items-start justify-between mb-3">
                    <div className="w-10 h-10 rounded-md bg-primary/10 flex items-center justify-center"><BookOpen size={18} className="text-primary" /></div>
                    <Badge variant="secondary" className="text-[10px] rounded-md">{article.category}</Badge>
                  </div>
                  <h3 className="font-semibold text-foreground mb-2 group-hover:text-primary transition-colors">{article.title}</h3>
                  <p className="text-xs text-muted-foreground line-clamp-2 mb-3">{article.content}</p>
                  <div className="flex items-center gap-3 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1"><Eye size={12} />{article.views}</span>
                    <span className="flex items-center gap-1"><ThumbsUp size={12} />{article.helpful}</span>
                    <span className="flex items-center gap-1"><User size={12} />{article.author}</span>
                  </div>
                  {article.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-3">
                      {article.tags.map(tag => <span key={tag} className="px-2 py-0.5 bg-subtle text-muted-foreground rounded-full text-[10px]">#{tag}</span>)}
                    </div>
                  )}
                </motion.div>
              ))}
            </div>
          )}

          {/* FAQ TAB */}
          {activeTab === "faq" && (
            <div className="space-y-3">
              {filteredFaqs.map(faq => (
                <motion.div key={faq.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
                  className="bg-card rounded-card border border-border overflow-hidden hover:border-primary/30 transition-all">
                  <button onClick={() => setExpandedFaq(expandedFaq === faq.id ? null : faq.id)}
                    className="w-full flex items-center gap-3 p-4 text-left">
                    <div className="w-8 h-8 rounded-md bg-primary/10 flex items-center justify-center shrink-0">
                      <HelpCircle size={16} className="text-primary" />
                    </div>
                    <div className="flex-1">
                      <p className="font-medium text-foreground">{faq.question}</p>
                      <div className="flex items-center gap-3 mt-1">
                        <span className="text-[10px] px-2 py-0.5 bg-subtle rounded-full text-muted-foreground">{faq.category}</span>
                        <span className="text-xs text-muted-foreground flex items-center gap-1"><Eye size={10} />{faq.views} views</span>
                      </div>
                    </div>
                    <ChevronDown size={16} className={cn("text-muted-foreground transition-transform", expandedFaq === faq.id && "rotate-180")} />
                  </button>
                  <AnimatePresence>
                    {expandedFaq === faq.id && (
                      <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                        className="overflow-hidden">
                        <div className="px-4 pb-4 pl-[60px]">
                          <p className="text-sm text-muted-foreground leading-relaxed">{faq.answer}</p>
                          <div className="flex items-center gap-3 mt-3">
                            <span className="text-xs text-muted-foreground">Was this helpful?</span>
                            <Button size="sm" variant="outline" className="h-7 text-xs rounded-md" onClick={() => toast({ title: "Thanks for the feedback!" })}>
                              <ThumbsUp size={12} className="mr-1" />Yes ({faq.helpful})
                            </Button>
                            <Button size="sm" variant="outline" className="h-7 text-xs rounded-md" onClick={() => toast({ title: "Thanks, we'll improve this!" })}>
                              <ThumbsDown size={12} className="mr-1" />No
                            </Button>
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Create Ticket Dialog */}
      <Dialog open={isFormOpen} onOpenChange={setIsFormOpen}>
        <DialogContent className={cn(
          "p-0 overflow-hidden",
          isMobile ? "h-[100dvh] w-screen max-w-none rounded-none border-0" : "sm:max-w-[500px] rounded-md",
        )}>
          <div className="p-6 border-b border-border">
            <DialogHeader><DialogTitle className="text-xl font-bold text-foreground">Create Support Ticket</DialogTitle>
              <DialogDescription className="text-muted-foreground">Describe your issue and we'll get back to you.</DialogDescription></DialogHeader>
          </div>
          <div className="p-6 space-y-4">
            <div><Label className="text-xs text-muted-foreground">Subject *</Label>
              <Input value={formData.subject} onChange={e => setFormData(p => ({ ...p, subject: e.target.value }))} placeholder="Brief description of the issue" className="mt-1 rounded-md" required /></div>
            {formData.subject.length > 0 && trimmedSubject.length < 3 && (
              <p className="text-xs text-destructive">Subject must be at least 3 characters.</p>
            )}
            <div><Label className="text-xs text-muted-foreground">Description *</Label>
              <Textarea value={formData.description} onChange={e => setFormData(p => ({ ...p, description: e.target.value }))} placeholder="Provide details about the issue..." className="mt-1 rounded-md h-24" required /></div>
            {formData.description.length > 0 && trimmedDescription.length < 10 && (
              <p className="text-xs text-destructive">Description must be at least 10 characters.</p>
            )}
            <div className="grid grid-cols-2 gap-4">
              <div><Label className="text-xs text-muted-foreground">Priority</Label>
                <Select value={formData.priority} onValueChange={v => setFormData(p => ({ ...p, priority: v as Ticket["priority"] }))}>
                  <SelectTrigger className="mt-1 rounded-md"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="low">Low</SelectItem><SelectItem value="medium">Medium</SelectItem><SelectItem value="high">High</SelectItem><SelectItem value="urgent">Urgent</SelectItem></SelectContent>
                </Select></div>
              <div><Label className="text-xs text-muted-foreground">Category</Label>
                <Select value={formData.category} onValueChange={v => setFormData(p => ({ ...p, category: v }))}>
                  <SelectTrigger className="mt-1 rounded-md"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="Technical">Technical</SelectItem><SelectItem value="Billing">Billing</SelectItem><SelectItem value="Feature Request">Feature Request</SelectItem><SelectItem value="Integration">Integration</SelectItem><SelectItem value="Other">Other</SelectItem></SelectContent>
                </Select></div>
            </div>
            <div className="rounded-md border border-border bg-background p-3">
              <p className="text-xs font-medium text-muted-foreground">Submitting as</p>
              <p className="text-sm font-semibold text-foreground mt-1">{currentRequester.name}</p>
              <p className="text-xs text-muted-foreground">{currentRequester.email || "Authenticated workspace user"}</p>
            </div>
            {/* Attachments Section */}
            <div>
              <Label className="text-xs text-muted-foreground">Attachments</Label>
              <div
                className="mt-1 border-2 border-dashed border-border rounded-md p-4 text-center cursor-pointer hover:border-primary/40 hover:bg-primary/5 transition-all"
                onClick={() => document.getElementById('ticket-file-input')?.click()}
                onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add('border-primary', 'bg-primary/5'); }}
                onDragLeave={(e) => { e.preventDefault(); e.currentTarget.classList.remove('border-primary', 'bg-primary/5'); }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.currentTarget.classList.remove('border-primary', 'bg-primary/5');
                  const files = Array.from(e.dataTransfer.files);
                  setSelectedFiles(prev => [...prev, ...files]);
                }}
              >
                <Paperclip size={20} className="text-muted-foreground mx-auto mb-2" />
                <p className="text-xs text-muted-foreground">Drag & drop files here or <span className="text-primary font-medium">click to browse</span></p>
                <p className="text-[10px] text-muted-foreground mt-1">Screenshots, videos, PDFs — up to 50MB each, max 10 files</p>
              </div>
              <input
                id="ticket-file-input"
                type="file"
                multiple
                accept="image/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.txt,.csv,.zip"
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.target.files || []);
                  setSelectedFiles(prev => [...prev, ...files]);
                  e.target.value = '';
                }}
              />
              {selectedFiles.length > 0 && (
                <div className="mt-2 space-y-1.5">
                  {selectedFiles.map((file, idx) => {
                    const isImage = file.type.startsWith('image/');
                    const isVideo = file.type.startsWith('video/');
                    const FileTypeIcon = isImage ? Image : isVideo ? Film : FileIcon;
                    const sizeStr = file.size < 1024 * 1024 ? `${(file.size / 1024).toFixed(0)} KB` : `${(file.size / (1024 * 1024)).toFixed(1)} MB`;
                    return (
                      <div key={`${file.name}-${idx}`} className="flex items-center gap-2 p-2 bg-background rounded-md border border-border">
                        <div className="w-7 h-7 rounded bg-primary/10 flex items-center justify-center shrink-0"><FileTypeIcon size={14} className="text-primary" /></div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-medium text-foreground truncate">{file.name}</p>
                          <p className="text-[10px] text-muted-foreground">{sizeStr}</p>
                        </div>
                        <button onClick={() => setSelectedFiles(prev => prev.filter((_, i) => i !== idx))} className="p-1 rounded hover:bg-destructive text-muted-foreground hover:text-destructive transition-colors"><X size={14} /></button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
          <DialogFooter className="p-6 pt-0 gap-3">
            <Button variant="outline" onClick={() => { setIsFormOpen(false); setSelectedFiles([]); }} className="rounded-md">Cancel</Button>
            <Button onClick={handleCreateTicket} disabled={!canSubmitTicket || isSubmitting} className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md">
              {isSubmitting ? <><RefreshCw size={16} className="mr-2 animate-spin" />Creating...</> : <><Plus size={16} className="mr-2" />Create Ticket</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Ticket Detail Dialog */}
      <Dialog open={isDetailOpen} onOpenChange={(open) => {
        setIsDetailOpen(open);
        if (!open) {
          setReplyText("");
          setIsDetailLoading(false);
        }
      }}>
        <DialogContent className={cn(
          "p-0 overflow-hidden overflow-y-auto",
          isMobile ? "h-[100dvh] w-screen max-w-none rounded-none border-0" : "sm:max-w-[600px] rounded-md max-h-[90vh]",
        )}>
          {currentTicket ? (() => {
            const sc = statusConfig[currentTicket.status];
            const StatusIcon = sc.icon;

            return (
              <>
                <div className="p-6 border-b border-border bg-gradient-to-r from-primary/5 to-transparent">
                  <div className="flex flex-wrap items-center gap-2 mb-2">
                    <span className="text-xs font-mono text-muted-foreground">{currentTicket.ticketNumber}</span>
                    <span className={cn("px-2 py-0.5 rounded-full text-xs font-semibold", sc.bg, sc.color)}>
                      <StatusIcon size={12} className="inline mr-1" />
                      {sc.label}
                    </span>
                    <span className={cn("px-2 py-0.5 rounded-full text-xs font-semibold capitalize", priorityConfig[currentTicket.priority].bg, priorityConfig[currentTicket.priority].color)}>
                      {currentTicket.priority}
                    </span>
                    {isDetailLoading ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-card px-2 py-0.5 text-[11px] font-medium text-primary border border-primary/10">
                        <RefreshCw size={11} className="animate-spin" />
                        Refreshing
                      </span>
                    ) : null}
                  </div>
                  <h2 className="text-xl font-bold text-foreground">{currentTicket.subject}</h2>
                  <p className="text-sm text-muted-foreground mt-1">{currentTicket.description}</p>
                  <div className="flex flex-wrap items-center gap-4 mt-3">
                    <span className="text-xs text-muted-foreground flex items-center gap-1"><User size={12} />{currentTicket.requester}</span>
                    <span className="text-xs text-muted-foreground flex items-center gap-1"><Mail size={12} />{currentTicket.requesterEmail}</span>
                    <span className="text-xs text-muted-foreground flex items-center gap-1"><Calendar size={12} />{formatDate(currentTicket.createdAt)}</span>
                    {currentTicket.assignee ? <span className="text-xs text-primary flex items-center gap-1"><Users size={12} />{currentTicket.assignee}</span> : null}
                  </div>
                </div>
                <div className="p-6 space-y-5">
                  <div className="space-y-2">
                    <p className="text-sm font-semibold text-foreground">Status</p>
                    {canReopenTicket(currentTicket) ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs text-muted-foreground">This ticket is closed. You can reopen it if you still need help.</span>
                        <Button
                          size="sm"
                          className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md"
                          onClick={() => { updateTicketStatus(currentTicket.id, "open"); }}
                        >
                          <RefreshCw size={14} className="mr-1" />
                          Reopen Ticket
                        </Button>
                      </div>
                    ) : (
                      <div className="rounded-md border border-border bg-background px-3 py-2 text-xs text-muted-foreground">
                        Support manages ticket progress. You can reopen the ticket after it has been closed.
                      </div>
                    )}
                  </div>

                  {currentTicket.attachments.length > 0 ? (
                    <div className="space-y-3">
                      <p className="text-sm font-semibold text-foreground">Attachments ({currentTicket.attachments.length})</p>
                      <div className="grid gap-2">
                        {currentTicket.attachments.map((attachment) => (
                          <button
                            type="button"
                            key={`${attachment.url}-${attachment.name}`}
                            onClick={async () => {
                              if (!attachment.storedName) {
                                toast({ title: "Attachment unavailable", description: "This attachment cannot be opened securely.", variant: "destructive" });
                                return;
                              }
                              try {
                                await apiOpenTicketAttachment(currentTicket.id, attachment.storedName, attachment.name);
                              } catch {
                                toast({ title: "Unable to open attachment", description: "Please try again.", variant: "destructive" });
                              }
                            }}
                            className="flex items-center gap-3 rounded-card border border-border bg-subtle p-3 hover:border-primary/30 hover:bg-card transition-colors"
                          >
                            <div className="w-9 h-9 rounded-md bg-primary/10 flex items-center justify-center shrink-0">
                              <Paperclip size={16} className="text-primary" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium text-foreground truncate">{attachment.name}</p>
                              <p className="text-xs text-muted-foreground">{attachment.size || attachment.type || "Attachment"}</p>
                            </div>
                            <ExternalLink size={14} className="text-muted-foreground" />
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  <div className="space-y-3">
                    <p className="text-sm font-semibold text-foreground">Conversation ({currentTicket.messages.length})</p>
                    {currentTicket.messages.length === 0 ? (
                      <p className="text-xs text-muted-foreground text-center py-4">No messages yet</p>
                    ) : currentTicket.messages.map(msg => (
                      <div key={msg.id} className={cn("p-3 rounded-md", msg.isStaff ? "bg-primary/5 border border-primary/10" : "bg-background")}>
                        <div className="flex items-center justify-between mb-1 gap-3">
                          <span className="text-xs font-semibold text-foreground">
                            {msg.sender}
                            {msg.isStaff && <Badge variant="secondary" className="ml-2 text-[9px]">Staff</Badge>}
                          </span>
                          <span className="text-xs text-muted-foreground whitespace-nowrap">{timeAgo(msg.timestamp)}</span>
                        </div>
                        <p className="text-sm text-muted-foreground whitespace-pre-wrap">{msg.message}</p>
                      </div>
                    ))}
                  </div>

                  {currentTicket.activity.length > 0 ? (
                    <div className="space-y-3">
                      <p className="text-sm font-semibold text-foreground">Ticket Activity</p>
                      <div className="space-y-2">
                        {currentTicket.activity.map((entry) => (
                          <div key={entry.id} className="flex items-start gap-3 rounded-card border border-border bg-card p-3">
                            <div className="mt-0.5 w-8 h-8 rounded-full bg-subtle flex items-center justify-center shrink-0">
                              {entry.type === "created" ? <Plus size={14} className="text-primary" /> : entry.type === "internal_note" ? <Lightbulb size={14} className="text-warning" /> : <MessageSquare size={14} className="text-primary" />}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="text-sm font-medium text-foreground">{entry.actor}</p>
                                <span className="text-[11px] uppercase tracking-wide text-muted-foreground">{entry.type.replace("_", " ")}</span>
                              </div>
                              <p className="text-sm text-muted-foreground mt-1 whitespace-pre-wrap">{entry.content}</p>
                              <p className="text-xs text-muted-foreground mt-1">{timeAgo(entry.createdAt)}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {(canUpdateTickets || canDeleteTickets) ? (
                    <div className="space-y-2">
                      {canUpdateTickets ? (
                        <Textarea value={replyText} onChange={e => setReplyText(e.target.value)} placeholder="Type your reply..." className="rounded-md h-20" />
                      ) : null}
                      <div className="flex justify-between gap-3">
                        {canDeleteTickets ? (
                          <Button variant="outline" onClick={() => { setDeleteId(currentTicket.id); setIsDetailOpen(false); }} className="rounded-md text-destructive border-destructive hover:bg-destructive" size="sm">
                            <Trash2 size={14} className="mr-1" />Delete
                          </Button>
                        ) : <div />}
                        {canUpdateTickets ? (
                          <Button onClick={handleReply} disabled={!replyText.trim()} className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md" size="sm">
                            <Send size={14} className="mr-1" />Send Reply
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </div>
              </>
            );
          })() : (
            <div className="flex min-h-[320px] flex-col items-center justify-center gap-3 p-8 text-center">
              <Headphones size={28} className="text-muted-foreground" />
              <p className="text-sm font-medium text-foreground">Ticket details unavailable</p>
              <p className="text-xs text-muted-foreground">Pick a ticket again to load its full conversation.</p>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Delete Dialog */}
      <AlertDialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
        <AlertDialogContent className="rounded-md">
          <AlertDialogHeader><AlertDialogTitle>Delete Ticket</AlertDialogTitle>
            <AlertDialogDescription>This action cannot be undone.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel className="rounded-md">Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive hover:bg-destructive rounded-md">Delete</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default SupportPage;
