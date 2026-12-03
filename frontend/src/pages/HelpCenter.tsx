// src/pages/HelpCenter.tsx

import { useState, useMemo, useRef, type RefObject } from "react";
import { useNavigate } from "react-router-dom";
import { cn } from "@/lib/utils";
import "./help-center-reference.css";
import { useToast } from "@/hooks/use-toast";
import { createTicket } from "@/services/supportTicketsService";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import {
    Search,
    X,
    FileText,
    HelpCircle,
    BookOpen,
    ChevronRight,
    ChevronDown,
    MessageSquare,
    Mail,
    Phone,
    Keyboard,
    ThumbsUp,
    ThumbsDown,
    Send,
    CheckCircle2,
    Zap,
    Target,
    Sparkles,
    Plug,
    CreditCard,
    Shield,
    Frown,
    type LucideIcon,
} from "lucide-react";

// ============================================
// TYPES
// ============================================

interface BrowseCategory {
    id: string;
    title: string;
    description: string;
    category: typeof kbCategories[number];
    icon: LucideIcon;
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
    { id: "faq3", question: "How do I import leads?", answer: "Open Leads and select Import. Upload a CSV, JSON, XLSX, or PDF file, review the suggested field mapping and each lead, correct any errors, then confirm. Scanned PDFs are supported through AI extraction." },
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

const browseCategories: BrowseCategory[] = [
    { id: "getting-started", title: "Getting Started", description: "Workspace, team, and data setup", category: "General", icon: Zap },
    { id: "crm-basics", title: "CRM Basics", description: "Leads, contacts, organizations, and deals", category: "CRM", icon: Target },
    { id: "ai-features", title: "AI Features", description: "Sales Assistant, drafting, scoring, and insights", category: "AI", icon: Sparkles },
    { id: "integrations", title: "Integrations", description: "Connected services and email configuration", category: "Integrations", icon: Plug },
    { id: "billing", title: "Billing & Finance", description: "Invoices, payments, and bookkeeping", category: "Invoicing", icon: CreditCard },
    { id: "security", title: "Access & Privacy", description: "Roles, permissions, and account security", category: "Security", icon: Shield },
];

// ============================================
// ARTWORK (portable inline SVG — reference design)
// ============================================

function HelpHeroArt() {
    return (
        <svg viewBox="0 0 420 240" fill="none" role="img" aria-label="ZODO help and support illustration">
            <g fill="#ffffff" opacity="0.75"><ellipse cx="70" cy="36" rx="40" ry="12" /><ellipse cx="100" cy="27" rx="22" ry="8" /><ellipse cx="360" cy="50" rx="34" ry="10" /><ellipse cx="386" cy="42" rx="16" ry="6" /></g>
            <path d="M28 96 l4 11 l11 4 l-11 4 l-4 11 l-4 -11 l-11 -4 l11 -4 Z" fill="#f5c542" />
            <circle cx="398" cy="120" r="4" fill="#c3b4f9" /><circle cx="20" cy="170" r="3" fill="#c3b4f9" />
            <g><circle cx="368" cy="86" r="24" fill="#7c5cf0" /><path d="M358 106 l-4 14 l14 -8 Z" fill="#7c5cf0" /><text x="368" y="95" textAnchor="middle" fontSize="26" fontWeight="800" fill="#ffffff" fontFamily="Inter, sans-serif">?</text></g>
            <g>
                <rect x="150" y="34" width="170" height="118" rx="10" fill="#4a3f8f" />
                <rect x="158" y="42" width="154" height="102" rx="6" fill="#ffffff" />
                <rect x="158" y="42" width="154" height="16" rx="6" fill="#8a6cf6" />
                <circle cx="168" cy="50" r="2.5" fill="#ffffff" /><circle cx="177" cy="50" r="2.5" fill="#e4def9" /><circle cx="186" cy="50" r="2.5" fill="#e4def9" />
                <rect x="212" y="72" width="46" height="46" rx="10" fill="#efeaff" />
                <text x="235" y="104" textAnchor="middle" fontSize="26" fontWeight="800" fill="#6c5ce7" fontFamily="Inter, sans-serif">Z</text>
                <g fill="#d9d2f6"><rect x="176" y="126" width="118" height="5" rx="2.5" /><rect x="196" y="135" width="78" height="5" rx="2.5" /></g>
                <path d="M132 152 h206 l14 18 q 3 6 -6 6 h-222 q -9 0 -6 -6 Z" fill="#d9d2f6" />
                <rect x="216" y="156" width="38" height="7" rx="3.5" fill="#b3a0fc" />
            </g>
            <g>
                <path d="M282 96 q 0 -52 52 -52 q 52 0 52 52" stroke="#6c5ce7" strokeWidth="10" fill="none" strokeLinecap="round" />
                <rect x="272" y="92" width="20" height="42" rx="10" fill="#7c5cf0" />
                <rect x="376" y="92" width="20" height="42" rx="10" fill="#7c5cf0" />
            </g>
            <g>
                <path d="M112 148 q -4 -34 14 -52 q 6 30 -14 52 Z" fill="#4ecb8d" />
                <path d="M118 148 q 12 -26 30 -28 q -4 26 -30 28 Z" fill="#2eb877" />
                <path d="M104 148 h30 l-5 26 h-20 Z" fill="#8a6cf6" />
            </g>
            <g><rect x="352" y="168" width="30" height="26" rx="6" fill="#b3a0fc" /><path d="M382 174 q 12 2 10 11 q -2 8 -12 7" stroke="#b3a0fc" strokeWidth="5" fill="none" /><path d="M360 160 q 3 -6 0 -10 M370 160 q 3 -6 0 -10" stroke="#d9d2f6" strokeWidth="3" strokeLinecap="round" /></g>
            <g fill="#efeaff"><ellipse cx="90" cy="212" rx="60" ry="12" /><ellipse cx="330" cy="216" rx="70" ry="12" /></g>
        </svg>
    );
}

const catIllustration = (
    <svg viewBox="0 0 160 90" fill="none">
        <g><rect x="18" y="14" width="34" height="22" rx="11" fill="#7c5cf0" /><g fill="#fff"><circle cx="28" cy="25" r="2.5" /><circle cx="35" cy="25" r="2.5" /><circle cx="42" cy="25" r="2.5" /></g><path d="M30 36 l-4 8 l10 -4 Z" fill="#7c5cf0" /></g>
        <g><rect x="44" y="4" width="26" height="17" rx="8.5" fill="#b3a0fc" /><g fill="#fff"><circle cx="52" cy="12.5" r="2" /><circle cx="57" cy="12.5" r="2" /><circle cx="62" cy="12.5" r="2" /></g></g>
        <circle cx="104" cy="26" r="10" fill="#f7c9a3" /><path d="M94 24 q 2 -12 10 -12 q 10 0 10 12 q -5 -5 -10 -5 q -5 0 -10 5 Z" fill="#3b2f66" />
        <path d="M90 62 q 2 -22 14 -22 q 12 0 14 22 Z" fill="#6c5ce7" />
        <rect x="76" y="52" width="30" height="18" rx="3" fill="#4a3f8f" /><rect x="79" y="55" width="24" height="12" rx="2" fill="#b3a0fc" />
        <rect x="72" y="70" width="40" height="4" rx="2" fill="#3b2f66" />
        <g fill="#efeaff"><ellipse cx="80" cy="84" rx="66" ry="6" /></g>
    </svg>
);

const mailIllustration = (
    <svg viewBox="0 0 160 90" fill="none">
        <g><rect x="22" y="10" width="52" height="34" rx="6" fill="#4ecb8d" /><path d="M22 16 l26 16 l26 -16" stroke="#ffffff" strokeWidth="3" fill="none" /><rect x="34" y="2" width="28" height="18" rx="3" fill="#ffffff" transform="rotate(-8 48 11)" /><g fill="#b9f3d2"><rect x="38" y="6" width="20" height="3" rx="1.5" transform="rotate(-8 48 11)" /><rect x="38" y="11" width="14" height="3" rx="1.5" transform="rotate(-8 48 11)" /></g></g>
        <circle cx="106" cy="26" r="10" fill="#f7c9a3" /><path d="M96 26 q 0 -14 10 -14 q 12 0 10 16 q -2 -4 -4 -4 q 0 -6 -6 -6 q -8 0 -10 8 Z" fill="#3b2f66" />
        <path d="M92 62 q 2 -22 14 -22 q 12 0 14 22 Z" fill="#8a6cf6" />
        <rect x="78" y="52" width="30" height="18" rx="3" fill="#4a3f8f" /><rect x="81" y="55" width="24" height="12" rx="2" fill="#b3a0fc" />
        <rect x="74" y="70" width="40" height="4" rx="2" fill="#3b2f66" />
        <g fill="#efeaff"><ellipse cx="80" cy="84" rx="66" ry="6" /></g>
    </svg>
);

const phoneIllustration = (
    <svg viewBox="0 0 160 90" fill="none">
        <g><path d="M28 12 q -8 20 8 34 q 14 12 30 8" stroke="#7c5cf0" strokeWidth="6" fill="none" strokeLinecap="round" /><path d="M34 20 q -4 12 6 22" stroke="#b3a0fc" strokeWidth="5" fill="none" strokeLinecap="round" /><rect x="20" y="6" width="14" height="14" rx="4" fill="#6c5ce7" transform="rotate(-20 27 13)" /></g>
        <circle cx="104" cy="24" r="10" fill="#f7c9a3" /><path d="M94 22 q 2 -12 10 -12 q 10 0 10 12 q -5 -5 -10 -5 q -5 0 -10 5 Z" fill="#3b2f66" />
        <path d="M90 62 q 2 -22 14 -22 q 12 0 14 22 Z" fill="#6c5ce7" />
        <rect x="96" y="34" width="8" height="14" rx="3" fill="#3b2f66" />
        <rect x="76" y="70" width="44" height="4" rx="2" fill="#3b2f66" />
        <g fill="#efeaff"><ellipse cx="80" cy="84" rx="66" ry="6" /></g>
    </svg>
);

const feedbackIllustration = (
    <svg viewBox="0 0 180 130" fill="none">
        <g fill="#ffffff" opacity="0.7"><ellipse cx="30" cy="24" rx="24" ry="8" /><ellipse cx="150" cy="20" rx="20" ry="7" /></g>
        <path d="M20 66 q 20 10 34 -2" stroke="#b3a0fc" strokeWidth="2" strokeDasharray="4 6" fill="none" />
        <path d="M44 60 l16 -7 l-9 11 l-3 -3 Z" fill="#8a6cf6" />
        <g><rect x="66" y="18" width="52" height="76" rx="8" fill="#ffffff" stroke="#d9d2f6" strokeWidth="2" /><rect x="80" y="10" width="24" height="14" rx="5" fill="#8a6cf6" /><circle cx="92" cy="46" r="14" fill="#efeaff" /><path d="M86 46 q 3 4 6 4 q 3 0 6 -4" stroke="#6c5ce7" strokeWidth="2.5" fill="none" strokeLinecap="round" /><circle cx="87" cy="42" r="1.8" fill="#6c5ce7" /><circle cx="97" cy="42" r="1.8" fill="#6c5ce7" /><g fill="#d9d2f6"><rect x="76" y="68" width="32" height="4" rx="2" /><rect x="76" y="77" width="32" height="4" rx="2" /><rect x="76" y="86" width="20" height="4" rx="2" /></g></g>
        <g transform="rotate(35 130 60)"><rect x="124" y="30" width="10" height="52" rx="4" fill="#f5a623" /><path d="M124 82 l5 10 l5 -10 Z" fill="#f7c9a3" /><rect x="124" y="30" width="10" height="8" rx="3" fill="#6c5ce7" /></g>
        <g><path d="M158 108 q -2 -16 9 -22 q 4 14 -9 22 Z" fill="#4ecb8d" /><path d="M153 108 h16 l-3 14 h-10 Z" fill="#8a6cf6" /></g>
    </svg>
);

// ============================================
// MAIN COMPONENT
// ============================================

export default function HelpCenterPage() {
    const navigate = useNavigate();
    const { toast } = useToast();
    const canCreateSupportTickets = useCanPerformAction("support", "create");

    const [searchQuery, setSearchQuery] = useState("");
    const [activeKBCategory, setActiveKBCategory] = useState<typeof kbCategories[number]>("General");
    const [expandedFAQ, setExpandedFAQ] = useState<string | null>(null);
    const [expandedKB, setExpandedKB] = useState<string | null>(null);
    const [feedbackRating, setFeedbackRating] = useState<"up" | "down" | null>(null);
    const [feedbackText, setFeedbackText] = useState("");
    const [feedbackSubmitted, setFeedbackSubmitted] = useState(false);
    const [feedbackSubmitting, setFeedbackSubmitting] = useState(false);

    // Refs for scrolling
    const kbRef = useRef<HTMLDivElement>(null);
    const faqRef = useRef<HTMLDivElement>(null);
    const contactRef = useRef<HTMLDivElement>(null);
    const shortcutsRef = useRef<HTMLDivElement>(null);
    const searchResultsRef = useRef<HTMLDivElement>(null);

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
        ref: RefObject<HTMLDivElement | null>,
        kbCategory?: typeof kbCategories[number]
    ) => {
        if (kbCategory) {
            setActiveKBCategory(kbCategory);
            setExpandedKB(null);
        }
        ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    };

    const handleSearchSubmit = () => {
        if (!searchQuery.trim()) {
            document.getElementById("hc-search-input")?.focus();
            return;
        }
        searchResultsRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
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

    // Filtered KB articles
    const filteredKBArticles = kbArticles.filter((a) => a.category === activeKBCategory);

    return (
        <div className="help-reference-page flex min-h-full flex-col bg-background">
            {/* Header */}
            <header className="crm-module-header flex-shrink-0 border-b border-border bg-card px-6 py-4">
                <div className="crm-toolbar-row">
                    <div className="hc-head">
                        <h1 className="hc-page-title">Help Center</h1>
                        <p className="hc-page-sub">Everything you need to master ZODO CRM</p>
                    </div>
                    <div className="crm-toolbar-actions md:hidden">
                        <button
                            type="button"
                            onClick={() => scrollToSection(contactRef)}
                            className="crm-toolbar-button crm-toolbar-button-primary"
                        >
                            <MessageSquare size={16} /> Contact Support
                        </button>
                    </div>
                </div>
            </header>

            {/* Main Content */}
            <main className="hc-page flex-1">
                {/* Hero */}
                <div className="hc-hero">
                    <div className="hc-hero-body">
                        <h2 className="hc-hero-title">How can we <span>help you?</span></h2>
                        <p className="hc-hero-sub">Search our knowledge base and frequently asked questions</p>
                        <div className="hc-search-big">
                            <Search size={15} aria-hidden="true" />
                            <input
                                id="hc-search-input"
                                type="search"
                                placeholder="Search for articles and FAQs..."
                                aria-label="Search the help center"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                onKeyDown={(e) => { if (e.key === "Enter") handleSearchSubmit(); }}
                            />
                            <button type="button" className="hc-search-btn" onClick={handleSearchSubmit}>
                                <Search size={14} /> Search
                            </button>
                        </div>
                        <div className="hc-popular">
                            <span className="hc-popular-label">Popular Searches:</span>
                            {["Getting Started", "Pipeline", "AI Assistant", "Invoicing", "Team Management"].map((tag) => (
                                <button key={tag} type="button" className="hc-pill" onClick={() => setSearchQuery(tag)}>
                                    {tag}
                                </button>
                            ))}
                        </div>
                    </div>
                    <div className="hc-hero-art" aria-hidden="true"><HelpHeroArt /></div>
                </div>

                {/* Live search results */}
                {searchResults && searchResults.total === 0 && (
                    <div className="hc-no-results"><Frown size={14} /> No results found. Try a different keyword.</div>
                )}

                {searchResults && searchResults.total > 0 && (
                    <div className="hc-search-results" ref={searchResultsRef}>
                        <div className="hc-search-results-head">
                            <span>{searchResults.total} result{searchResults.total === 1 ? "" : "s"} found</span>
                            <button type="button" className="hc-mini-link" onClick={() => setSearchQuery("")}>Clear <X size={12} /></button>
                        </div>

                        {searchResults.kb.length > 0 && (
                            <>
                                <span className="hc-search-group">Knowledge Base</span>
                                {searchResults.kb.map((article) => (
                                    <button
                                        key={article.id}
                                        type="button"
                                        className="hc-search-item"
                                        onClick={() => {
                                            setSearchQuery("");
                                            setActiveKBCategory(article.category as typeof kbCategories[number]);
                                            setExpandedKB(article.id);
                                            scrollToSection(kbRef);
                                        }}
                                    >
                                        <FileText size={13} />
                                        <span>
                                            <strong>{article.title}</strong>
                                            <small>{article.content}</small>
                                        </span>
                                    </button>
                                ))}
                            </>
                        )}

                        {searchResults.faq.length > 0 && (
                            <>
                                <span className="hc-search-group">FAQ</span>
                                {searchResults.faq.map((faq) => (
                                    <button
                                        key={faq.id}
                                        type="button"
                                        className="hc-search-item"
                                        onClick={() => {
                                            setSearchQuery("");
                                            setExpandedFAQ(faq.id);
                                            scrollToSection(faqRef);
                                        }}
                                    >
                                        <HelpCircle size={13} />
                                        <span><strong>{faq.question}</strong><small>{faq.answer}</small></span>
                                    </button>
                                ))}
                            </>
                        )}
                    </div>
                )}

                {/* Browse by Category */}
                <h3 className="hc-sec-title">Browse by Category</h3>
                <div className="hc-cats">
                    {browseCategories.map((card) => {
                        const Icon = card.icon;
                        return (
                            <button key={card.id} type="button" className="hc-cat" onClick={() => scrollToSection(kbRef, card.category)}>
                                <span className="hc-cat-ico"><Icon size={18} /></span>
                                <span className="hc-cat-txt">
                                    <strong>{card.title}</strong>
                                    <small>{card.description}</small>
                                    <b>{kbArticles.filter((article) => article.category === card.category).length} articles</b>
                                </span>
                            </button>
                        );
                    })}
                </div>

                {/* Knowledge Base / FAQ / Shortcuts */}
                <div className="hc-main3">
                    {/* Knowledge Base */}
                    <div className="hc-card hc-kb-card" ref={kbRef}>
                        <div className="hc-card-head">
                            <span className="hc-card-ico"><BookOpen size={16} /></span>
                            <h3>Knowledge Base</h3>
                        </div>
                        <div className="hc-kb-tabs" role="tablist" aria-label="Knowledge base categories">
                            {kbCategories.map((cat) => (
                                <button
                                    key={cat}
                                    type="button"
                                    role="tab"
                                    aria-selected={activeKBCategory === cat}
                                    className={cn("hc-kb-tab", activeKBCategory === cat && "active")}
                                    onClick={() => { setActiveKBCategory(cat); setExpandedKB(null); }}
                                >
                                    {cat}
                                </button>
                            ))}
                        </div>
                        <div className="hc-kb-list">
                            {filteredKBArticles.map((article) => {
                                const open = expandedKB === article.id;
                                return (
                                    <div key={article.id}>
                                        <button
                                            type="button"
                                            className="hc-kb-item"
                                            aria-expanded={open}
                                            onClick={() => setExpandedKB(open ? null : article.id)}
                                        >
                                            <FileText size={14} />
                                            <span>{article.title}</span>
                                            {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                                        </button>
                                        {open && <p className="hc-kb-answer">{article.content}</p>}
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* FAQ */}
                    <div className="hc-card hc-faq-card" ref={faqRef}>
                        <div className="hc-card-head">
                            <span className="hc-card-ico"><HelpCircle size={16} /></span>
                            <h3>Frequently Asked Questions</h3>
                        </div>
                        <div className="hc-faq-list">
                            {faqItems.map((faq) => {
                                const open = expandedFAQ === faq.id;
                                return (
                                    <div key={faq.id} className={cn("hc-faq-item", open && "open")}>
                                        <button
                                            type="button"
                                            className="hc-faq-q"
                                            aria-expanded={open}
                                            onClick={() => setExpandedFAQ(open ? null : faq.id)}
                                        >
                                            <HelpCircle size={14} />
                                            <span>{faq.question}</span>
                                            <ChevronRight size={12} className="hc-faq-chev" />
                                        </button>
                                        <div className="hc-faq-a"><p>{faq.answer}</p></div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* Keyboard Shortcuts */}
                    <div className="hc-card hc-keys-card" ref={shortcutsRef}>
                        <div className="hc-card-head">
                            <span className="hc-card-ico"><Keyboard size={16} /></span>
                            <h3>Keyboard Shortcuts</h3>
                        </div>
                        <div className="hc-keys-list">
                            {keyboardShortcuts.map((shortcut, index) => (
                                <div key={index} className="hc-key-row">
                                    <span>{shortcut.action}</span>
                                    <span className="hc-keys">
                                        {shortcut.keys.map((key, ki) => <kbd key={ki}>{key}</kbd>)}
                                    </span>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>

                {/* Contact Support */}
                <h3 className="hc-sec-title">Contact Support</h3>
                <div ref={contactRef}>
                    <div className="hc-contact">
                        <div className="hc-contact-card">
                            <div className="hc-contact-art" aria-hidden="true">{catIllustration}</div>
                            <h4>Live Chat</h4>
                            <p>Open your CRM conversations</p>
                            <button type="button" className="hc-btn purple" onClick={() => handleContactAction("chat")}>Start Chat</button>
                            <div className="hc-contact-status blue"><MessageSquare size={12} /> Reply in your inbox</div>
                        </div>
                        <div className="hc-contact-card">
                            <div className="hc-contact-art" aria-hidden="true">{mailIllustration}</div>
                            <h4>Support Request</h4>
                            <p>Create a request with the details your team needs</p>
                            <button type="button" className="hc-btn green" onClick={() => handleContactAction("email")}>Create Request</button>
                            <div className="hc-contact-status green"><Mail size={12} /> We will follow up</div>
                        </div>
                        <div className="hc-contact-card">
                            <div className="hc-contact-art" aria-hidden="true">{phoneIllustration}</div>
                            <h4>Phone Support</h4>
                            <p>Include your number and a suitable time</p>
                            <button type="button" className="hc-btn blue" onClick={() => handleContactAction("phone")}>Request a Callback</button>
                            <div className="hc-contact-status blue"><Phone size={12} /> We will call you back</div>
                        </div>
                    </div>
                </div>

                {/* Feedback banner */}
                <div className="hc-feedback">
                    {feedbackSubmitted ? (
                        <div className="hc-fb-left">
                            <h3>Thank you for your feedback!</h3>
                            <p>Your input helps us improve ZODO CRM for everyone.</p>
                            <div className="hc-fb-btns">
                                <span className="hc-fb-btn selected"><CheckCircle2 size={14} /> Submitted as a support ticket</span>
                            </div>
                        </div>
                    ) : (
                        <>
                            <div className="hc-fb-left">
                                <h3>Was this helpful? <span className="hc-wave">👋</span></h3>
                                <p>Your feedback helps us improve the Help Center</p>
                                <div className="hc-fb-btns">
                                    <button
                                        type="button"
                                        className={cn("hc-fb-btn", feedbackRating === "up" && "selected")}
                                        onClick={() => setFeedbackRating("up")}
                                    >
                                        Yes, helpful <ThumbsUp size={14} />
                                    </button>
                                    <button
                                        type="button"
                                        className={cn("hc-fb-btn", feedbackRating === "down" && "selected")}
                                        onClick={() => setFeedbackRating("down")}
                                    >
                                        Not really <ThumbsDown size={14} />
                                    </button>
                                </div>
                                {feedbackRating && (
                                    <textarea
                                        value={feedbackText}
                                        onChange={(e) => setFeedbackText(e.target.value)}
                                        placeholder="Tell us how we can improve (optional)..."
                                        rows={2}
                                        className="hc-fb-text"
                                    />
                                )}
                            </div>
                            <div className="hc-fb-art" aria-hidden="true">{feedbackIllustration}</div>
                            <div className="hc-fb-right">
                                <button type="button" className="hc-btn purple" onClick={handleFeedbackSubmit} disabled={feedbackSubmitting}>
                                    <Send size={14} /> {feedbackSubmitting ? "Submitting..." : "Submit Feedback"}
                                </button>
                                <small>Help us improve the Help Center</small>
                            </div>
                        </>
                    )}
                </div>
            </main>
        </div>
    );
}
