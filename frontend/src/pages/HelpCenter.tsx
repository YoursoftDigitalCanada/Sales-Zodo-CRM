// src/pages/HelpCenter.tsx

import { useEffect, useState, useMemo, useRef, type RefObject } from "react";
import { useNavigate } from "react-router-dom";
import { cn } from "@/lib/utils";
import { formatShortcut, isMacPlatform } from "@/lib/shortcuts";
import { Card, CardHead, Chip, Segmented } from "@/components/planora/tpl/ui";
import { Icon, TplHead, TplPage } from "@/pages/workspace-tpl/parts";
import { useToast } from "@/hooks/use-toast";
import { createTicket } from "@/services/supportTicketsService";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import {
    Zap,
    Target,
    Sparkles,
    Plug,
    CreditCard,
    Shield,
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
    // "Toggle sidebar" (⌘B) is not listed: the app has no handler for it yet.
    { keys: ["⌘", "/"], action: "Open help" },
    { keys: ["⌘", "⇧", "A"], action: "Open AI assistant" },
    { keys: ["Esc"], action: "Close modal / cancel" },
    { keys: ["⌘", "S"], action: "Save current form" },
    { keys: ["⌘", "⇧", "E"], action: "Export data" },
    { keys: ["⌘", "⇧", "I"], action: "Import data" },
];

/* Shortcuts are written the Mac way; on Windows and Linux show the keys users press (Ctrl+Shift+E). */
const shortcutKeys = (keys: string[]): string[] => (isMacPlatform() ? keys : formatShortcut(keys.join("")).split("+"));

const FEEDBACK_MAX_LENGTH = 2000;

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
            return;
        }
        if (!canCreateSupportTickets) {
            toast({ title: "Access denied", description: "You do not have permission to create support tickets.", variant: "destructive" });
            return;
        }
        // Opens the New Ticket form on the Support page (callback requests get a prefilled template).
        navigate(method === "phone" ? "/support/tickets?new=1&topic=callback" : "/support/tickets?new=1");
    };

    // Top bar "Contact Support" (shell dispatches zodo:help-contact).
    useEffect(() => {
        const onContact = () => contactRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        window.addEventListener("zodo:help-contact", onContact);
        return () => window.removeEventListener("zodo:help-contact", onContact);
    }, []);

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

    const contactCards = [
        // This opens the internal team chat (/chats), not a live support agent, so it says so.
        { id: "chat", title: "Team Chat", body: "Ask a teammate or your workspace admin in CRM conversations", cta: "Open Team Chat", status: "Replies appear in Chats", icon: "chat", tone: "var(--accent)" },
        { id: "email", title: "Support Request", body: "Create a request with the details your team needs", cta: "Create Request", status: "We will follow up", icon: "mail", tone: "var(--green)" },
        { id: "phone", title: "Phone Support", body: "Include your number and a suitable time", cta: "Request a Callback", status: "We will call you back", icon: "phone", tone: "var(--blue)" },
    ] as const;

    return (
        <TplPage rootClass="wtp-help">
            <TplHead page="/help" title="Help Center" sub="Everything you need to master ZODO CRM" eyebrow="Support">
                <button type="button" className="btn accent" onClick={() => scrollToSection(contactRef)}>
                    <Icon name="chat" size={16} /> Contact Support
                </button>
            </TplHead>

            {/* Search (template Card + SearchInput) */}
            <Card d={160} className="wtp-help-hero">
                <CardHead title="How can we help you?" sub="Search our knowledge base and frequently asked questions" />
                <div className="toolbar">
                    <label className="search-input">
                        <Icon name="search" size={17} />
                        <input
                            id="hc-search-input"
                            type="search"
                            placeholder="Search for articles and FAQs..."
                            aria-label="Search the help center"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            onKeyDown={(e) => { if (e.key === "Enter") handleSearchSubmit(); }}
                        />
                    </label>
                    <button type="button" className="btn accent" onClick={handleSearchSubmit}>
                        <Icon name="search" size={16} /> Search
                    </button>
                </div>
                <div className="wtp-row" style={{ marginTop: 14 }}>
                    <span className="wtp-muted">Popular Searches:</span>
                    {["Getting Started", "Pipeline", "AI Assistant", "Invoicing", "Team Management"].map((tag) => (
                        <button key={tag} type="button" className="filter-chip wtp-pill" onClick={() => setSearchQuery(tag)}>
                            {tag}
                        </button>
                    ))}
                </div>

                {searchResults && searchResults.total === 0 && (
                    <p className="wtp-muted" style={{ marginTop: 16 }}>No results found. Try a different keyword.</p>
                )}

                {searchResults && searchResults.total > 0 && (
                    <div ref={searchResultsRef} style={{ marginTop: 18 }}>
                        <div className="wtp-row" style={{ justifyContent: "space-between", marginBottom: 8 }}>
                            <strong className="wtp-strong">{searchResults.total} result{searchResults.total === 1 ? "" : "s"} found</strong>
                            <button type="button" className="btn ghost sm" onClick={() => setSearchQuery("")}>
                                Clear <Icon name="close" size={13} />
                            </button>
                        </div>
                        {searchResults.kb.length > 0 && (
                            <>
                                <span className="wtp-section-title">Knowledge Base</span>
                                <ul className="wtp-list">
                                    {searchResults.kb.map((article) => (
                                        <li key={article.id}>
                                            <button
                                                type="button"
                                                className="wtp-item wtp-item-btn"
                                                onClick={() => {
                                                    setSearchQuery("");
                                                    setActiveKBCategory(article.category as typeof kbCategories[number]);
                                                    setExpandedKB(article.id);
                                                    scrollToSection(kbRef);
                                                }}
                                            >
                                                <Icon name="file" size={16} />
                                                <div><strong>{article.title}</strong><small>{article.content}</small></div>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            </>
                        )}
                        {searchResults.faq.length > 0 && (
                            <>
                                <span className="wtp-section-title">FAQ</span>
                                <ul className="wtp-list">
                                    {searchResults.faq.map((faq) => (
                                        <li key={faq.id}>
                                            <button
                                                type="button"
                                                className="wtp-item wtp-item-btn"
                                                onClick={() => {
                                                    setSearchQuery("");
                                                    setExpandedFAQ(faq.id);
                                                    scrollToSection(faqRef);
                                                }}
                                            >
                                                <Icon name="info" size={16} />
                                                <div><strong>{faq.question}</strong><small>{faq.answer}</small></div>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            </>
                        )}
                    </div>
                )}
            </Card>

            {/* Browse by Category (template KPI tiles as buttons) */}
            <div className="ct-kpis wtp-kpis" style={{ "--wtp-cols": 3 }}>
                {browseCategories.map((card, index) => {
                    const CatIcon = card.icon;
                    return (
                        <button
                            key={card.id}
                            type="button"
                            className="card ct-kpi wtp-kpi-btn rv"
                            style={{ "--i": index, "--kc": "var(--accent)" }}
                            onClick={() => scrollToSection(kbRef, card.category)}
                        >
                            <span className="ct-kpi-ic"><CatIcon size={20} strokeWidth={2} /></span>
                            <div>
                                <small>{card.title}</small>
                                <strong style={{ fontSize: 15 }}>{card.description}</strong>
                                <em>{kbArticles.filter((article) => article.category === card.category).length} articles</em>
                            </div>
                        </button>
                    );
                })}
            </div>

            {/* Knowledge Base / FAQ / Shortcuts */}
            <div className="wtp-grid wtp-grid-3">
                <div ref={kbRef}>
                    <Card d={260} className="wtp-fill">
                        <CardHead title="Knowledge Base" sub={`${filteredKBArticles.length} articles in ${activeKBCategory}`} />
                        <Segmented
                            size="sm"
                            className="wtp-wrap-seg"
                            items={kbCategories.map((cat) => ({ value: cat, label: cat }))}
                            value={activeKBCategory}
                            onChange={(cat: typeof kbCategories[number]) => { setActiveKBCategory(cat); setExpandedKB(null); }}
                            label="Knowledge base categories"
                        />
                        <ul className="wtp-list" style={{ marginTop: 14 }}>
                            {filteredKBArticles.map((article) => {
                                const open = expandedKB === article.id;
                                return (
                                    <li key={article.id}>
                                        <button
                                            type="button"
                                            className="wtp-item wtp-item-btn"
                                            aria-expanded={open}
                                            onClick={() => setExpandedKB(open ? null : article.id)}
                                        >
                                            <Icon name="file" size={16} />
                                            <div><strong>{article.title}</strong>{open ? <small className="wtp-prose">{article.content}</small> : null}</div>
                                            <Icon name={open ? "chevDown" : "chevRight"} size={14} />
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    </Card>
                </div>

                <div ref={faqRef}>
                    <Card d={320} className="wtp-fill">
                        <CardHead title="Frequently Asked Questions" sub={`${faqItems.length} answers`} />
                        <ul className="wtp-list">
                            {faqItems.map((faq) => {
                                const open = expandedFAQ === faq.id;
                                return (
                                    <li key={faq.id}>
                                        <button
                                            type="button"
                                            className="wtp-item wtp-item-btn"
                                            aria-expanded={open}
                                            onClick={() => setExpandedFAQ(open ? null : faq.id)}
                                        >
                                            <Icon name="info" size={16} />
                                            <div><strong>{faq.question}</strong>{open ? <small className="wtp-prose">{faq.answer}</small> : null}</div>
                                            <Icon name={open ? "chevDown" : "chevRight"} size={14} />
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    </Card>
                </div>

                <div ref={shortcutsRef}>
                    <Card d={380} className="wtp-fill">
                        <CardHead title="Keyboard Shortcuts" sub="Move faster around the CRM" />
                        <ul className="wtp-list">
                            {/* Ctrl+Shift+I opens browser DevTools on Windows/Linux, so the app only takes ⌘⇧I on a Mac. */}
                            {keyboardShortcuts.filter((shortcut) => isMacPlatform() || shortcut.action !== "Import data").map((shortcut, index) => (
                                <li key={index} className="wtp-row" style={{ justifyContent: "space-between" }}>
                                    <span>{shortcut.action}</span>
                                    <span className="wtp-row" style={{ gap: 4 }}>
                                        {shortcutKeys(shortcut.keys).map((key, ki) => <kbd key={ki} className="kbd">{key}</kbd>)}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </Card>
                </div>
            </div>

            {/* Contact Support (template Integrations-style cards) */}
            <div ref={contactRef} className="wtp-stack">
                <span className="wtp-section-title">Contact Support</span>
                <div className="wtp-grid wtp-grid-3">
                    {contactCards.map((card, index) => (
                        <Card key={card.id} d={440 + index * 60} className="wtp-contact" style={{ "--kc": card.tone }}>
                            <span className="ct-kpi-ic"><Icon name={card.icon} size={20} stroke={2} /></span>
                            <h4>{card.title}</h4>
                            <p className="wtp-muted">{card.body}</p>
                            <button type="button" className="btn accent block" onClick={() => handleContactAction(card.id)}>{card.cta}</button>
                            <Chip tone="muted"><Icon name={card.icon} size={12} /> {card.status}</Chip>
                        </Card>
                    ))}
                </div>
            </div>

            {/* Feedback */}
            <Card d={560}>
                {feedbackSubmitted ? (
                    <>
                        <CardHead title="Thank you for your feedback!" sub="Your input helps us improve ZODO CRM for everyone." />
                        <Chip tone="green" dot>Submitted as a support ticket</Chip>
                    </>
                ) : (
                    <>
                        <CardHead title="Was this helpful?" sub="Your feedback helps us improve the Help Center" />
                        <div className="wtp-row">
                            <button
                                type="button"
                                className={cn("btn", feedbackRating === "up" ? "accent" : "outline")}
                                aria-pressed={feedbackRating === "up"}
                                onClick={() => setFeedbackRating("up")}
                            >
                                Yes, helpful <Icon name="check" size={15} />
                            </button>
                            <button
                                type="button"
                                className={cn("btn", feedbackRating === "down" ? "accent" : "outline")}
                                aria-pressed={feedbackRating === "down"}
                                onClick={() => setFeedbackRating("down")}
                            >
                                Not really <Icon name="close" size={15} />
                            </button>
                        </div>
                        {feedbackRating && (
                            <div style={{ marginTop: 14 }}>
                                <label htmlFor="hc-feedback-text" className="field-label">Your feedback (optional)</label>
                                <textarea
                                    id="hc-feedback-text"
                                    value={feedbackText}
                                    onChange={(e) => setFeedbackText(e.target.value.slice(0, FEEDBACK_MAX_LENGTH))}
                                    placeholder="Tell us how we can improve..."
                                    rows={2}
                                    maxLength={FEEDBACK_MAX_LENGTH}
                                    aria-describedby="hc-feedback-count"
                                    className="input"
                                    style={{ width: "100%" }}
                                />
                                <small id="hc-feedback-count" className="wtp-muted">{feedbackText.length}/{FEEDBACK_MAX_LENGTH} characters</small>
                            </div>
                        )}
                        <div className="wtp-row" style={{ marginTop: 14, justifyContent: "space-between" }}>
                            <small className="wtp-muted">Help us improve the Help Center</small>
                            <button type="button" className="btn accent" onClick={handleFeedbackSubmit} disabled={feedbackSubmitting}>
                                <Icon name="send" size={15} /> {feedbackSubmitting ? "Submitting..." : "Submit Feedback"}
                            </button>
                        </div>
                    </>
                )}
            </Card>
        </TplPage>
    );
}
