// src/pages/HelpCenter.tsx

import { useState, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
// import { Sidebar } from "@/components/Sidebar"; // Removed: global sidebar in App.tsx
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import {
    Search,
    BookOpen,
    Sparkles,
    Plug,
    CreditCard,
    Shield,
    ChevronDown,
    MessageSquare,
    Mail,
    CheckCircle2,
    Keyboard,
    ThumbsUp,
    ThumbsDown,
    Send,
    HelpCircle,
    Zap,
    FileText,
    Target,
    ArrowUpRight,
    X,
    Star,
    type LucideIcon,
} from "lucide-react";
import { createTicket } from "@/services/supportTicketsService";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";

// ============================================
// TYPES
// ============================================

interface QuickStartCard {
    id: string;
    title: string;
    description: string;
    icon: LucideIcon;
    color: string;
    bgColor: string;
}

interface KBArticle {
    id: string;
    title: string;
    content: string;
    category: string;
}

interface FAQItem {
    id: string;
    question: string;
    answer: string;
}

interface ShortcutItem {
    keys: string[];
    action: string;
}

// ============================================
// DATA
// ============================================

const quickStartCards: QuickStartCard[] = [
    { id: "getting-started", title: "Getting Started", description: "Workspace, team, and data setup", icon: Zap, color: "text-[#0891B2]", bgColor: "bg-[#0891B2]/8" },
    { id: "crm-basics", title: "CRM Basics", description: "Leads, contacts, organizations, and deals", icon: Target, color: "text-[#16A34A]", bgColor: "bg-[#16A34A]/8" },
    { id: "ai-features", title: "AI Features", description: "Sales Assistant, drafting, scoring, and insights", icon: Sparkles, color: "text-[#7C3AED]", bgColor: "bg-[#7C3AED]/8" },
    { id: "integrations", title: "Integrations", description: "Connected services and email configuration", icon: Plug, color: "text-[#EA580C]", bgColor: "bg-[#EA580C]/8" },
    { id: "billing", title: "Billing & Finance", description: "Invoices, payments, and bookkeeping", icon: CreditCard, color: "text-[#D97706]", bgColor: "bg-[#D97706]/8" },
    { id: "security", title: "Access & Privacy", description: "Roles, permissions, and account security", icon: Shield, color: "text-[#DC2626]", bgColor: "bg-[#DC2626]/8" },
];

const kbCategories = ["General", "CRM", "AI", "Invoicing", "Integrations", "Security"] as const;

const kbArticles: KBArticle[] = [
    // General
    { id: "kb1", title: "How to set up your workspace", content: "Navigate to Settings → General to configure your organization name, timezone, default currency, and branding. Upload your company logo and set your preferred date format. All users in your tenant will inherit these defaults.", category: "General" },
    { id: "kb2", title: "Managing user roles and permissions", content: "Go to Settings → Roles & Permissions to create custom roles. Assign granular permissions for each module (Leads, Contacts, Invoices, etc.). Use the RBAC matrix to control view, create, edit, and delete access levels per role.", category: "General" },
    { id: "kb3", title: "Using the dashboard", content: "Use the dashboard to review current sales activity, tasks, pipeline value, and finance summaries available to your role. Open the related module when you need record-level detail.", category: "General" },
    { id: "kb4", title: "Importing and exporting data", content: "Open Data Import for guided imports, or use the Import and Export actions shown in supported modules. Review the field mapping and validation results before confirming an import.", category: "General" },
    // CRM
    { id: "kb5", title: "Creating and managing leads", content: "Add leads manually, through published forms, or with supported imports. Track source, ownership, status, priority, notes, and follow-up work from the lead record.", category: "CRM" },
    { id: "kb6", title: "Managing the deal pipeline", content: "Use Deals for opportunity records and Task Pipeline for workflow tasks. Move records through the stages available to your tenant and review generated follow-up tasks before completing them.", category: "CRM" },
    { id: "kb7", title: "Following the customer history", content: "Open an organization, contact, or deal to review the related records and actions available there. Use Notes, Tasks, Documents, Proposals, Contracts, and Invoices for the corresponding customer work.", category: "CRM" },
    { id: "kb8", title: "Managing contacts and companies", content: "Contacts are individuals; Companies are organizations. Link contacts to companies, track interaction history, and set up contact groups for segmented communication campaigns.", category: "CRM" },
    // AI
    { id: "kb9", title: "Using the Sales Assistant", content: "Open Sales Assistant from the AI section to ask questions using the CRM context available to your account. Review source records before acting on generated suggestions.", category: "AI" },
    { id: "kb10", title: "Using lead scoring", content: "Open Lead Scoring, choose a lead from the selector, and request a score when the feature is enabled for your tenant. Treat generated output as guidance and verify it against the lead record.", category: "AI" },
    { id: "kb11", title: "Generating emails and deal insights", content: "Email Generator can draft messages from a selected CRM record, while Deal Insights summarizes a selected deal. Review and edit generated content before sending or updating records.", category: "AI" },
    // Invoicing
    { id: "kb12", title: "Creating professional invoices", content: "Navigate to Finance → Invoices → Create Invoice. Fill in client details, add line items with quantities and rates, apply taxes and discounts, then send directly via email or download as PDF.", category: "Invoicing" },
    { id: "kb13", title: "Managing recurring finance activity", content: "Use Subscriptions for supported recurring billing workflows and Bookkeeping → Recurring for recurring ledger rules. Review generated records and their next run dates regularly.", category: "Invoicing" },
    { id: "kb14", title: "Tracking spending and payments", content: "Use Finance → Bookkeeping to record spending, attach receipts, reconcile accounts, and keep income, refunds, and payments synced from invoices.", category: "Invoicing" },
    // Integrations
    { id: "kb15", title: "Connecting a mailbox", content: "Configure the SMTP and IMAP values supplied by your mail provider in your mailbox settings. Test the connection before using Zodo Mail or sending customer documents.", category: "Integrations" },
    { id: "kb16", title: "Reviewing available integrations", content: "Open Integrations to see which connected services are available for your tenant. Only configure a provider when you have valid credentials and the integration is marked as available.", category: "Integrations" },
    { id: "kb17", title: "Using calendar and meetings", content: "Use Calendar and Meetings to schedule CRM activity. Availability of external calendar synchronization depends on the integrations enabled for your tenant.", category: "Integrations" },
    // Security
    { id: "kb18", title: "Managing account security", content: "Use the security controls available in Settings to manage your password and account protection. Ask an administrator if a required control is unavailable for your role or plan.", category: "Security" },
    { id: "kb19", title: "Controlling access with roles", content: "Owners and authorized administrators can grant module and action permissions from Roles. Give each user only the access needed for their work and review assignments when responsibilities change.", category: "Security" },
    { id: "kb20", title: "Reviewing audit activity", content: "Authorized users can open the Audit Log to review recorded activity. The details available depend on the event and the permissions assigned to the current user.", category: "Security" },
];

const faqItems: FAQItem[] = [
    { id: "faq1", question: "How do I reset my password?", answer: "Click 'Forgot Password' on the login page and enter your registered email. Use the reset link in the email before it expires. If the link is no longer valid, request a new one from the login page." },
    { id: "faq2", question: "What does the dashboard show?", answer: "The dashboard summarizes the live CRM data available to your role. Open the source module for record-level detail or use its filters when you need a narrower date range." },
    { id: "faq3", question: "How do I import leads from a CSV file?", answer: "Navigate to Leads → All Leads, click the 'Import' button in the header. Upload your CSV file, map columns to CRM fields (name, email, phone, source, etc.), preview the data, and confirm the import." },
    { id: "faq4", question: "Which AI features can I use?", answer: "Open the AI section to see the tools enabled for your tenant and role. Available features can vary by plan, configuration, and permission assignment." },
    { id: "faq5", question: "How does sales automation work?", answer: "Authorized users can review rules, reminders, and run history under Automation. Rules react to supported CRM events and may create tasks, reminders, notifications, documents, or finance sync actions." },
    { id: "faq6", question: "Can I use my existing email provider?", answer: "You can configure a mailbox using the SMTP and IMAP settings supported by your provider. Use the connection tests in mailbox settings before sending customer email." },
    { id: "faq7", question: "How do I review reports?", answer: "Navigate to Analytics → Reports and select the available report and date filters. Use an export action only when it is shown for that report and your role permits it." },
    { id: "faq8", question: "How can I keep a copy of my CRM data?", answer: "Use the export actions available in supported modules. For retention, recovery, or account-level data requests, create a support ticket so the team can confirm the options for your deployment." },
    { id: "faq9", question: "How do I add team members?", answer: "Go to Team → Users and choose the add or invite action. Enter the user's details and assign an appropriate role. The user can then use the invitation email to finish account setup." },
    { id: "faq10", question: "How do I record customer payments?", answer: "Open Payments to create and manage payment records, or record a payment from the related invoice when that action is available. Bookkeeping sync uses the saved payment status and amount." },
    { id: "faq11", question: "How do I track time on sales work?", answer: "Open Time Tracking to start a timer or add a manual entry. Link the entry to the available deal or task when applicable, and review billable status before using the time in finance workflows." },
    { id: "faq12", question: "How do I update company branding?", answer: "Open Settings → Company and upload the company assets supported by your workspace. Branding availability can vary by screen and document type." },
];

const keyboardShortcuts: ShortcutItem[] = [
    { keys: ["⌘", "K"], action: "Global search" },
    { keys: ["⌘", "N"], action: "Create new item" },
    { keys: ["⌘", "⇧", "P"], action: "Open command palette" },
    { keys: ["⌘", "B"], action: "Toggle sidebar" },
    { keys: ["⌘", "/"], action: "Open help" },
    { keys: ["⌘", "⇧", "A"], action: "Open AI assistant" },
    { keys: ["Esc"], action: "Close modal / cancel" },
    { keys: ["⌘", "S"], action: "Save current form" },
    { keys: ["⌘", "⇧", "E"], action: "Export data" },
    { keys: ["⌘", "⇧", "I"], action: "Import data" },
];

// ============================================
// MAIN COMPONENT
// ============================================

export default function HelpCenterPage() {
    const navigate = useNavigate();
    const [searchQuery, setSearchQuery] = useState("");
    const [activeKBCategory, setActiveKBCategory] = useState<typeof kbCategories[number]>("General");
    const [expandedFAQ, setExpandedFAQ] = useState<string | null>(null);
    const [expandedKB, setExpandedKB] = useState<string | null>(null);
    const [feedbackRating, setFeedbackRating] = useState<"up" | "down" | null>(null);
    const [feedbackText, setFeedbackText] = useState("");
    const [feedbackSubmitted, setFeedbackSubmitted] = useState(false);
    const [feedbackSubmitting, setFeedbackSubmitting] = useState(false);
    const { toast } = useToast();
    const canCreateSupportTickets = useCanPerformAction("support", "create");

    // Refs for scrolling
    const kbRef = useRef<HTMLDivElement>(null);
    const faqRef = useRef<HTMLDivElement>(null);
    const contactRef = useRef<HTMLDivElement>(null);
    const shortcutsRef = useRef<HTMLDivElement>(null);

    // ============================================
    // SEARCH FILTERING
    // ============================================

    const searchResults = useMemo(() => {
        if (!searchQuery.trim()) return null;
        const q = searchQuery.toLowerCase();

        const matchedKB = kbArticles.filter(
            (a) => a.title.toLowerCase().includes(q) || a.content.toLowerCase().includes(q) || a.category.toLowerCase().includes(q)
        );
        const matchedFAQ = faqItems.filter(
            (f) => f.question.toLowerCase().includes(q) || f.answer.toLowerCase().includes(q)
        );
        return { kb: matchedKB, faq: matchedFAQ, total: matchedKB.length + matchedFAQ.length };
    }, [searchQuery]);

    // ============================================
    // HANDLERS
    // ============================================

    const scrollToSection = (
        ref: React.RefObject<HTMLDivElement | null>,
        kbCategory?: typeof kbCategories[number]
    ) => {
        if (kbCategory) setActiveKBCategory(kbCategory);
        ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    };

    const handleContactAction = (method: string) => {
        if (method === "chat") {
            navigate("/chats");
        } else {
            navigate("/support/tickets");
        }
    };

    const handleFeedbackSubmit = async () => {
        if (!canCreateSupportTickets) {
            toast({ title: "Permission required", description: "You cannot create support tickets.", variant: "destructive" });
            return;
        }
        if (!feedbackRating) {
            toast({ title: "Please rate first", description: "Click thumbs up or thumbs down before submitting." });
            return;
        }
        setFeedbackSubmitting(true);
        try {
            await createTicket({
                subject: `Help Center feedback: ${feedbackRating === "up" ? "Helpful" : "Needs improvement"}`,
                description: feedbackText.trim() || (feedbackRating === "up" ? "The Help Center was helpful." : "The Help Center needs improvement."),
                priority: "LOW",
                category: "FEEDBACK",
            });
            setFeedbackSubmitted(true);
            toast({ title: "Thank you!", description: "Your feedback was saved as a support ticket." });
        } catch (error) {
            console.error("Failed to submit Help Center feedback:", error);
            toast({ title: "Feedback not sent", description: "Please try again or open a support ticket.", variant: "destructive" });
        } finally {
            setFeedbackSubmitting(false);
        }
    };

    const quickStartSectionMap: Record<string, { ref: React.RefObject<HTMLDivElement | null>; category?: typeof kbCategories[number] }> = {
        "getting-started": { ref: kbRef, category: "General" },
        "crm-basics": { ref: kbRef, category: "CRM" },
        "ai-features": { ref: kbRef, category: "AI" },
        "integrations": { ref: kbRef, category: "Integrations" },
        "billing": { ref: kbRef, category: "Invoicing" },
        "security": { ref: kbRef, category: "Security" },
    };

    // Filtered KB articles
    const filteredKBArticles = kbArticles.filter((a) => a.category === activeKBCategory);

    return (
        <div className="flex h-screen bg-[#F8FAFC]">

            <div className="flex-1 flex flex-col min-h-screen overflow-hidden">
                {/* Header */}
                <header className="crm-module-header bg-white border-b border-[rgba(15,23,42,0.06)] px-6 py-4 flex-shrink-0">
                    <div className="crm-toolbar-row">
                        <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-lg bg-[#0891B2]/10 flex items-center justify-center">
                                <HelpCircle size={20} className="text-[#0891B2]" />
                            </div>
                            <div className="crm-toolbar-meta">
                                <h1 className="crm-toolbar-title">Help Center</h1>
                                <p className="crm-toolbar-copy">Everything you need to master ZODO CRM</p>
                            </div>
                        </div>
                        <div className="crm-toolbar-actions">
                            <button
                                onClick={() => scrollToSection(contactRef)}
                                className="crm-toolbar-button crm-toolbar-button-primary"
                            >
                                <MessageSquare size={16} />
                                Contact Support
                            </button>
                        </div>
                    </div>
                </header>

                {/* Main Content */}
                <main className="flex-1 p-6 overflow-auto">
                    <div className="max-w-6xl mx-auto space-y-8 page-enter">
                        {/* ============================================ */}
                        {/* HERO SEARCH */}
                        {/* ============================================ */}
                        {canCreateSupportTickets && <motion.div
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            className="relative bg-gradient-to-br from-[#0891B2] via-[#0891B2] to-[#0E7490] rounded-xl p-8 overflow-hidden"
                        >
                            {/* Background decoration */}
                            <div className="absolute inset-0 opacity-10">
                                <div className="absolute top-0 right-0 w-64 h-64 rounded-full bg-white/20 -translate-y-1/2 translate-x-1/2" />
                                <div className="absolute bottom-0 left-0 w-48 h-48 rounded-full bg-white/10 translate-y-1/2 -translate-x-1/2" />
                            </div>

                            <div className="relative">
                                <h2 className="text-xl sm:text-2xl font-bold text-white mb-2">How can we help you?</h2>
                                <p className="text-white/70 text-sm mb-6">Search the knowledge base and frequently asked questions</p>

                                <div className="relative max-w-2xl">
                                    <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-[#475569]" />
                                    <input
                                        type="text"
                                        placeholder="Search articles and FAQs..."
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        className="w-full h-12 pl-12 pr-4 rounded-lg bg-white text-[#0F172A] text-sm placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-white/30 shadow-lg"
                                    />
                                    {searchQuery && (
                                        <button
                                            onClick={() => setSearchQuery("")}
                                            className="absolute right-4 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-[#475569]"
                                        >
                                            <X size={16} />
                                        </button>
                                    )}
                                </div>

                                {/* Live Search Results */}
                                <AnimatePresence>
                                    {searchResults && (
                                        <motion.div
                                            initial={{ opacity: 0, y: -10 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            exit={{ opacity: 0, y: -10 }}
                                            className="absolute left-0 right-0 mt-2 max-w-2xl bg-white rounded-lg shadow-xl border border-[rgba(15,23,42,0.06)] max-h-80 overflow-auto z-20"
                                        >
                                            {searchResults.total === 0 ? (
                                                <div className="p-6 text-center">
                                                    <HelpCircle size={32} className="text-[#94A3B8] mx-auto mb-2" />
                                                    <p className="text-sm text-[#475569]">No results found for "{searchQuery}"</p>
                                                    <p className="text-xs text-[#94A3B8] mt-1">Try different keywords or browse categories below</p>
                                                </div>
                                            ) : (
                                                <div className="p-2">
                                                    <p className="px-3 py-2 text-[10px] font-semibold text-[#94A3B8] uppercase tracking-wider">
                                                        {searchResults.total} result{searchResults.total !== 1 ? "s" : ""} found
                                                    </p>

                                                    {searchResults.kb.length > 0 && (
                                                        <>
                                                            <p className="px-3 py-1.5 text-[10px] font-semibold text-[#0891B2] uppercase tracking-wider">Knowledge Base</p>
                                                            {searchResults.kb.slice(0, 3).map((article) => (
                                                                <button
                                                                    key={article.id}
                                                                    onClick={() => {
                                                                        setSearchQuery("");
                                                                        setActiveKBCategory(article.category as typeof kbCategories[number]);
                                                                        setExpandedKB(article.id);
                                                                        scrollToSection(kbRef);
                                                                    }}
                                                                    className="w-full px-3 py-2.5 text-left hover:bg-[#F8FAFC] rounded-md transition-colors"
                                                                >
                                                                    <p className="text-sm font-medium text-[#0F172A]">{article.title}</p>
                                                                    <p className="text-xs text-[#94A3B8] truncate">{article.content.slice(0, 80)}...</p>
                                                                </button>
                                                            ))}
                                                        </>
                                                    )}

                                                    {searchResults.faq.length > 0 && (
                                                        <>
                                                            <p className="px-3 py-1.5 text-[10px] font-semibold text-[#0891B2] uppercase tracking-wider mt-1">FAQ</p>
                                                            {searchResults.faq.slice(0, 3).map((faq) => (
                                                                <button
                                                                    key={faq.id}
                                                                    onClick={() => {
                                                                        setSearchQuery("");
                                                                        setExpandedFAQ(faq.id);
                                                                        scrollToSection(faqRef);
                                                                    }}
                                                                    className="w-full px-3 py-2.5 text-left hover:bg-[#F8FAFC] rounded-md transition-colors"
                                                                >
                                                                    <p className="text-sm font-medium text-[#0F172A]">{faq.question}</p>
                                                                </button>
                                                            ))}
                                                        </>
                                                    )}

                                                </div>
                                            )}
                                        </motion.div>
                                    )}
                                </AnimatePresence>
                            </div>

                            {/* Quick links */}
                            <div className="relative flex flex-wrap gap-2 mt-5">
                                {["Getting Started", "Pipeline", "AI Assistant", "Invoicing", "Team Management"].map((tag) => (
                                    <button
                                        key={tag}
                                        onClick={() => setSearchQuery(tag)}
                                        className="px-3 py-1.5 rounded-full bg-white/15 text-white/90 text-xs font-medium hover:bg-white/25 transition-colors"
                                    >
                                        {tag}
                                    </button>
                                ))}
                            </div>
                        </motion.div>}

                        {/* ============================================ */}
                        {/* QUICK START CARDS */}
                        {/* ============================================ */}
                        <div>
                            <div className="flex items-center gap-2 mb-4">
                                <BookOpen size={18} className="text-[#0891B2]" />
                                <h3 className="text-lg font-semibold text-[#0F172A]">Browse by Category</h3>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                                {quickStartCards.map((card, index) => (
                                    <motion.button
                                        key={card.id}
                                        initial={{ opacity: 0, y: 20 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        transition={{ delay: 0.05 * index }}
                                        whileHover={{ scale: 1.01, y: -2 }}
                                        whileTap={{ scale: 0.99 }}
                                        onClick={() => {
                                            const mapping = quickStartSectionMap[card.id];
                                            if (mapping) scrollToSection(mapping.ref, mapping.category);
                                        }}
                                        className="flex items-start gap-4 p-5 bg-white rounded-lg card-shadow hover:shadow-md transition-all text-left group"
                                    >
                                        <div className={cn("w-11 h-11 rounded-lg flex items-center justify-center flex-shrink-0", card.bgColor)}>
                                            <card.icon size={20} className={card.color} />
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center gap-2">
                                                <h4 className="font-semibold text-[#0F172A] group-hover:text-[#0891B2] transition-colors">{card.title}</h4>
                                                <ArrowUpRight size={14} className="text-[#94A3B8] group-hover:text-[#0891B2] transition-colors" />
                                            </div>
                                            <p className="text-xs text-[#475569] mt-1">{card.description}</p>
                                        </div>
                                    </motion.button>
                                ))}
                            </div>
                        </div>

                        {/* ============================================ */}
                        {/* KNOWLEDGE BASE */}
                        {/* ============================================ */}
                        <div ref={kbRef} className="scroll-mt-6">
                            <div className="flex items-center gap-2 mb-4">
                                <FileText size={18} className="text-[#0891B2]" />
                                <h3 className="text-lg font-semibold text-[#0F172A]">Knowledge Base</h3>
                            </div>

                            <div className="bg-white rounded-lg card-shadow overflow-hidden">
                                {/* Category Tabs */}
                                <div className="flex items-center gap-1 px-4 pt-4 pb-0 overflow-x-auto scrollbar-thin">
                                    {kbCategories.map((cat) => (
                                        <button
                                            key={cat}
                                            onClick={() => { setActiveKBCategory(cat); setExpandedKB(null); }}
                                            className={cn(
                                                "px-4 py-2 text-sm font-medium rounded-t-lg transition-all whitespace-nowrap",
                                                activeKBCategory === cat
                                                    ? "bg-[#0891B2]/10 text-[#0891B2] border-b-2 border-[#0891B2]"
                                                    : "text-[#475569] hover:text-[#0F172A] hover:bg-[#F8FAFC]"
                                            )}
                                        >
                                            {cat}
                                        </button>
                                    ))}
                                </div>

                                {/* Articles */}
                                <div className="p-4 divide-y divide-[rgba(15,23,42,0.06)]">
                                    {filteredKBArticles.map((article) => (
                                        <div key={article.id} className="py-1">
                                            <button
                                                onClick={() => setExpandedKB(expandedKB === article.id ? null : article.id)}
                                                className="flex items-center justify-between w-full py-3 text-left group"
                                            >
                                                <div className="flex items-center gap-3">
                                                    <FileText size={16} className="text-[#94A3B8] group-hover:text-[#0891B2] transition-colors flex-shrink-0" />
                                                    <span className="font-medium text-sm text-[#0F172A] group-hover:text-[#0891B2] transition-colors">{article.title}</span>
                                                </div>
                                                <motion.div
                                                    animate={{ rotate: expandedKB === article.id ? 180 : 0 }}
                                                    transition={{ duration: 0.2 }}
                                                >
                                                    <ChevronDown size={16} className="text-[#94A3B8]" />
                                                </motion.div>
                                            </button>

                                            <AnimatePresence>
                                                {expandedKB === article.id && (
                                                    <motion.div
                                                        initial={{ opacity: 0, height: 0 }}
                                                        animate={{ opacity: 1, height: "auto" }}
                                                        exit={{ opacity: 0, height: 0 }}
                                                        transition={{ duration: 0.2 }}
                                                        className="overflow-hidden"
                                                    >
                                                        <div className="pl-9 pb-4 pr-4">
                                                            <p className="text-sm text-[#475569] leading-relaxed">{article.content}</p>
                                                        </div>
                                                    </motion.div>
                                                )}
                                            </AnimatePresence>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>

                        {/* ============================================ */}
                        {/* FAQ */}
                        {/* ============================================ */}
                        <div ref={faqRef} className="scroll-mt-6">
                            <div className="flex items-center gap-2 mb-4">
                                <HelpCircle size={18} className="text-[#0891B2]" />
                                <h3 className="text-lg font-semibold text-[#0F172A]">Frequently Asked Questions</h3>
                            </div>

                            <div className="bg-white rounded-lg card-shadow divide-y divide-[rgba(15,23,42,0.06)] overflow-hidden">
                                {faqItems.map((faq) => (
                                    <div key={faq.id}>
                                        <button
                                            onClick={() => setExpandedFAQ(expandedFAQ === faq.id ? null : faq.id)}
                                            className="flex items-center justify-between w-full px-5 py-4 text-left group"
                                        >
                                            <span className="font-medium text-sm text-[#0F172A] group-hover:text-[#0891B2] transition-colors pr-4">
                                                {faq.question}
                                            </span>
                                            <motion.div
                                                animate={{ rotate: expandedFAQ === faq.id ? 180 : 0 }}
                                                transition={{ duration: 0.2 }}
                                                className="flex-shrink-0"
                                            >
                                                <ChevronDown size={16} className="text-[#94A3B8]" />
                                            </motion.div>
                                        </button>

                                        <AnimatePresence>
                                            {expandedFAQ === faq.id && (
                                                <motion.div
                                                    initial={{ opacity: 0, height: 0 }}
                                                    animate={{ opacity: 1, height: "auto" }}
                                                    exit={{ opacity: 0, height: 0 }}
                                                    transition={{ duration: 0.2 }}
                                                    className="overflow-hidden"
                                                >
                                                    <div className="px-5 pb-4">
                                                        <p className="text-sm text-[#475569] leading-relaxed">{faq.answer}</p>
                                                    </div>
                                                </motion.div>
                                            )}
                                        </AnimatePresence>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* ============================================ */}
                        {/* CONTACT SUPPORT */}
                        {/* ============================================ */}
                        <div ref={contactRef} className="scroll-mt-6">
                            <div className="flex items-center gap-2 mb-4">
                                <MessageSquare size={18} className="text-[#0891B2]" />
                                <h3 className="text-lg font-semibold text-[#0F172A]">Contact Support</h3>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                {/* CRM Chat */}
                                <motion.div
                                    whileHover={{ y: -2 }}
                                    className="bg-white rounded-lg card-shadow p-6 text-center"
                                >
                                    <div className="w-14 h-14 rounded-xl bg-[#0891B2]/10 flex items-center justify-center mx-auto mb-4">
                                        <MessageSquare size={24} className="text-[#0891B2]" />
                                    </div>
                                    <h4 className="font-semibold text-[#0F172A] mb-1">Chat</h4>
                                    <p className="text-xs text-[#475569] mb-4">Open your CRM conversations</p>
                                    <button
                                        onClick={() => handleContactAction("chat")}
                                        className="w-full px-4 py-2.5 bg-[#0891B2] text-white rounded-lg text-sm font-medium hover:bg-[#0891B2]/90 transition-colors"
                                    >
                                        Open Chat
                                    </button>
                                </motion.div>

                                {/* Support Requests */}
                                <motion.div
                                    whileHover={{ y: -2 }}
                                    className="bg-white rounded-lg card-shadow p-6 text-center"
                                >
                                    <div className="w-14 h-14 rounded-xl bg-[#16A34A]/10 flex items-center justify-center mx-auto mb-4">
                                        <Mail size={24} className="text-[#16A34A]" />
                                    </div>
                                    <h4 className="font-semibold text-[#0F172A] mb-1">Support Request</h4>
                                    <p className="text-xs text-[#475569] mb-4">Create a request with the details your team needs</p>
                                    <button
                                        onClick={() => handleContactAction("email")}
                                        className="w-full px-4 py-2.5 bg-white border border-[rgba(15,23,42,0.12)] text-[#0F172A] rounded-lg text-sm font-medium hover:bg-[#F8FAFC] transition-colors"
                                    >
                                        Create Request
                                    </button>
                                </motion.div>

                                {/* Knowledge Base */}
                                <motion.div
                                    whileHover={{ y: -2 }}
                                    className="bg-white rounded-lg card-shadow p-6 text-center"
                                >
                                    <div className="w-14 h-14 rounded-xl bg-[#7C3AED]/10 flex items-center justify-center mx-auto mb-4">
                                        <FileText size={24} className="text-[#7C3AED]" />
                                    </div>
                                    <h4 className="font-semibold text-[#0F172A] mb-1">Knowledge Base</h4>
                                    <p className="text-xs text-[#475569] mb-4">Browse product workflows and common answers</p>
                                    <button
                                        onClick={() => scrollToSection(kbRef)}
                                        className="w-full px-4 py-2.5 bg-white border border-[rgba(15,23,42,0.12)] text-[#0F172A] rounded-lg text-sm font-medium hover:bg-[#F8FAFC] transition-colors"
                                    >
                                        Browse Articles
                                    </button>
                                </motion.div>
                            </div>
                        </div>

                        {/* Keyboard Shortcuts */}
                        <div ref={shortcutsRef} className="scroll-mt-6">
                            <div className="flex items-center gap-2 mb-4">
                                <Keyboard size={18} className="text-[#0891B2]" />
                                <h3 className="text-lg font-semibold text-[#0F172A]">Keyboard Shortcuts</h3>
                            </div>

                            <div className="bg-white rounded-lg card-shadow divide-y divide-[rgba(15,23,42,0.06)]">
                                {keyboardShortcuts.map((shortcut, index) => (
                                    <div key={index} className="flex items-center justify-between px-5 py-3">
                                        <span className="text-sm text-[#475569]">{shortcut.action}</span>
                                        <div className="flex items-center gap-1">
                                            {shortcut.keys.map((key, ki) => (
                                                <kbd
                                                    key={ki}
                                                    className="px-2 py-1 rounded-md bg-[#F1F5F9] text-[11px] text-[#0F172A] border border-[rgba(15,23,42,0.08)] font-mono min-w-[28px] text-center shadow-sm"
                                                >
                                                    {key}
                                                </kbd>
                                            ))}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* ============================================ */}
                        {/* FEEDBACK WIDGET */}
                        {/* ============================================ */}
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={{ delay: 0.3 }}
                            className="bg-white rounded-lg card-shadow p-6"
                        >
                            {feedbackSubmitted ? (
                                <div className="text-center py-4">
                                    <div className="w-14 h-14 rounded-full bg-[#16A34A]/10 flex items-center justify-center mx-auto mb-3">
                                        <CheckCircle2 size={28} className="text-[#16A34A]" />
                                    </div>
                                    <h4 className="font-semibold text-[#0F172A] mb-1">Thank you for your feedback!</h4>
                                    <p className="text-sm text-[#475569]">Your input helps us improve ZODO CRM for everyone.</p>
                                </div>
                            ) : (
                                <>
                                    <div className="flex items-center gap-2 mb-4">
                                        <Star size={18} className="text-[#D97706]" />
                                        <h3 className="text-lg font-semibold text-[#0F172A]">Was this helpful?</h3>
                                    </div>

                                    <div className="flex items-center gap-3 mb-4">
                                        <button
                                            onClick={() => setFeedbackRating("up")}
                                            className={cn(
                                                "flex items-center gap-2 px-4 py-2.5 rounded-lg border text-sm font-medium transition-all",
                                                feedbackRating === "up"
                                                    ? "border-[#16A34A] bg-[#16A34A]/10 text-[#16A34A]"
                                                    : "border-[rgba(15,23,42,0.12)] text-[#475569] hover:bg-[#F8FAFC]"
                                            )}
                                        >
                                            <ThumbsUp size={16} />
                                            Yes, helpful
                                        </button>
                                        <button
                                            onClick={() => setFeedbackRating("down")}
                                            className={cn(
                                                "flex items-center gap-2 px-4 py-2.5 rounded-lg border text-sm font-medium transition-all",
                                                feedbackRating === "down"
                                                    ? "border-[#EA580C] bg-[#EA580C]/10 text-[#EA580C]"
                                                    : "border-[rgba(15,23,42,0.12)] text-[#475569] hover:bg-[#F8FAFC]"
                                            )}
                                        >
                                            <ThumbsDown size={16} />
                                            Not really
                                        </button>
                                    </div>

                                    <textarea
                                        value={feedbackText}
                                        onChange={(e) => setFeedbackText(e.target.value)}
                                        placeholder="Tell us how we can improve (optional)..."
                                        rows={3}
                                        className="w-full px-4 py-3 rounded-lg border border-[rgba(15,23,42,0.12)] bg-[#F8FAFC] text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#0891B2]/20 focus:border-[#0891B2]/30 resize-none transition-all"
                                    />

                                    <div className="flex justify-end mt-3">
                                        <button
                                            onClick={handleFeedbackSubmit}
                                            disabled={feedbackSubmitting}
                                            className="flex items-center gap-2 px-5 py-2.5 bg-[#0891B2] text-white rounded-lg text-sm font-medium hover:bg-[#0891B2]/90 transition-colors"
                                        >
                                            <Send size={14} />
                                            {feedbackSubmitting ? "Submitting..." : "Submit Feedback"}
                                        </button>
                                    </div>
                                </>
                            )}
                        </motion.div>

                        {/* Bottom spacer */}
                        <div className="h-4" />
                    </div>
                </main>
            </div>

        </div>
    );
}
