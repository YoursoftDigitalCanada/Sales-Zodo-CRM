// src/pages/Quotes.tsx
import { useState, useMemo, useEffect, useCallback, type CSSProperties } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
// import { Sidebar } from "@/components/Sidebar"; // Removed: global sidebar in App.tsx
import { Avatar, Card, Segmented } from "@/components/planora/tpl/ui";
import { Button, FinCard, FinChip, FinEmpty, FinHead, FinKpis, FinLoading, FinPage, FinSearch, FinToolbar, Icon, statusTone } from "./finance-tpl/kit";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/components/ui/use-toast";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import {
  PullToRefreshIndicator,
  SwipeActionCard,
  usePullToRefresh,
} from "@/features/clients/components/responsive-helpers";
import { cn } from "@/lib/utils";
import {
  Plus, Eye, Pencil, Trash2, 
  Download, 
  X, Copy, Send, Printer, CheckCircle2, 
  DollarSign, 
  FileDown, FilePlus, 
  Target, Users, ArrowRight, 
} from "lucide-react";
import {
  Quote, QuoteItem, quoteStatusOptions, dateFilterOptions,
  getInitials, formatCurrency, formatDate, getDaysUntilExpiry,
  isExpired, getStatusConfig, getAiInsights, isSignedQuote, isRejectedQuote, canSendForSignature,
  buildQuoteMutationPayload, countRejectedOperations, getQuoteTaxRate,
} from "./quotes-data";
import {
  getQuotes, createQuote, updateQuote, deleteQuote as deleteQuoteApi,
  sendQuoteEmail, downloadQuotePdf, type QuoteEntity,
} from "@/features/quotes";
import { createProjectFromQuote } from "@/features/projects";
import { getDealById, getDeals, type ProjectEntity } from "@/features/projects/services/projects-service";
import { getAllClients, type ClientEntity } from "@/features/clients/services/clients-service";
import { getLeads, type LeadEntity } from "@/features/leads/services/leads-service";

const apiErrorMessage = (err: unknown, fallback: string) => {
  const data = (err as { response?: { data?: { message?: unknown; error?: { message?: unknown } } } })?.response?.data;
  const message = data?.message ?? data?.error?.message;
  return typeof message === "string" && message.trim() ? message : fallback;
};

const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
};

const csvCell = (value: unknown) => {
  const text = String(value ?? "");
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const round2 = (value: number) => Math.round((Number(value) || 0) * 100) / 100;

/** Page numbers to show with "…" gaps, e.g. 1 … 4 5 6 … 20. */
const pagerItems = (current: number, total: number): Array<number | "gap"> => {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = new Set([1, total, current - 1, current, current + 1].filter((page) => page >= 1 && page <= total));
  const sorted = [...pages].sort((a, b) => a - b);
  const items: Array<number | "gap"> = [];
  sorted.forEach((page, index) => {
    if (index > 0 && page - sorted[index - 1] > 1) items.push("gap");
    items.push(page);
  });
  return items;
};

const quoteStatusLabel = (quote: Quote) => {
  const expiredOpen = isExpired(quote.validUntil, quote.status) && !isSignedQuote(quote.status) && !isRejectedQuote(quote.status);
  return expiredOpen ? "Expired" : quote.status.charAt(0).toUpperCase() + quote.status.slice(1);
};

type LinkedQuote = Quote & { contactId?: string; contactName?: string; contactEmail?: string };
type QuoteMutation = Partial<Quote> & { contactId?: string };

const dealContactId = (deal: ProjectEntity) => {
  const linkedContacts = Array.isArray(deal.contacts) ? deal.contacts as Array<{ contactId?: string; isPrimary?: boolean }> : [];
  return deal.contactId || linkedContacts.find((contact) => contact.isPrimary)?.contactId || linkedContacts[0]?.contactId || "";
};

const mobileQuoteTabs = [
  { value: "all", label: "All" },
  { value: "draft", label: "Draft" },
  { value: "sent", label: "Sent" },
  { value: "accepted", label: "Signed" },
  { value: "expired", label: "Expired" },
] as const;

type QuoteActionPermissions = {
  create: boolean;
  update: boolean;
  delete: boolean;
  createDeal: boolean;
  createContract: boolean;
  createInvoice: boolean;
};

// ============================================
// STAT CARD
// ============================================
// ============================================
// QUOTE ROW (Table View)
// ============================================
const QuoteRow = ({ quote, isSelected, onSelect, onView, onEdit, onDelete, onSend, onDuplicate, onConvert, onDownload, onPrint, permissions }: {
  quote: Quote; isSelected: boolean; onSelect: (c: boolean) => void;
  onView: () => void; onEdit: () => void; onDelete: () => void;
  onSend: () => void; onDuplicate: () => void; onConvert: () => void; onDownload: () => void; onPrint: () => void;
  permissions: QuoteActionPermissions;
}) => {
  const expired = isExpired(quote.validUntil, quote.status);
  const daysLeft = getDaysUntilExpiry(quote.validUntil);
  const expiredOpen = expired && !isSignedQuote(quote.status) && !isRejectedQuote(quote.status);
  const recipient = quote.leadId ? (quote.leadName || quote.clientName) : quote.clientName;

  return (
    <motion.tr initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      data-state={isSelected ? "selected" : undefined}
      className="fin-click"
      onClick={onView}>
      <td onClick={e => e.stopPropagation()}>
        {(permissions.update || permissions.delete) && (
          <Checkbox checked={isSelected} onCheckedChange={onSelect} aria-label={`Select ${quote.quoteNumber}`} />
        )}
      </td>
      <td>
        <div className="person">
          <span className="ct-kpi-ic fin-row-ic" style={{ "--kc": expired ? "var(--red)" : "var(--accent)" } as CSSProperties}>
            <Icon name="file" size={18} />
          </span>
          <div className="person-text">
            <strong>{quote.quoteNumber}</strong>
            {quote.title && quote.title !== quote.quoteNumber && <small className="fin-clip">{quote.title}</small>}
          </div>
        </div>
      </td>
      <td>
        <div className="person">
          <Avatar name={recipient || "?"} size={32} />
          <div className="person-text">
            <strong>{recipient}</strong>
            <FinChip tone={quote.leadId ? "amber" : "accent"} dot={false}>{quote.leadId ? "Lead" : "Client"}</FinChip>
          </div>
        </div>
      </td>
      <td className="nowrap">
        <div className="person-text">
          <strong className={cn(expired && "fin-text-red")}>{formatDate(quote.validUntil)}</strong>
          {daysLeft !== null && !isSignedQuote(quote.status) && !isRejectedQuote(quote.status) && (
            <small className={cn(expired && "fin-text-red")}>
              {expired ? `Expired ${Math.abs(daysLeft)} days ago` : daysLeft === 0 ? "Expires today" : `${daysLeft} days left`}
            </small>
          )}
        </div>
      </td>
      <td>
        <FinChip tone={expiredOpen ? "amber" : statusTone(quote.status)}>
          {expiredOpen ? "Expired" : quote.status.charAt(0).toUpperCase() + quote.status.slice(1)}
        </FinChip>
      </td>
      <td className="num">
        <div className="person-text">
          <strong>{formatCurrency(quote.total, quote.currency)}</strong>
          <small>{quote.items.length} items</small>
        </div>
      </td>
      <td className="td-menu" onClick={e => e.stopPropagation()}>
        <div className="fin-row-actions">
          {permissions.update && canSendForSignature(quote.status) && (
            <Button variant="ghost" size="icon" onClick={onSend} title="Send for Signature" aria-label={`Send ${quote.quoteNumber} for signature`}>
              <Icon name="send" size={16} />
            </Button>
          )}
          {permissions.createDeal && isSignedQuote(quote.status) && !quote.linkedProjectId && (
            <Button variant="ghost" size="icon" onClick={onConvert} title="Convert to Deal" aria-label={`Convert ${quote.quoteNumber} to a deal`}>
              <Icon name="arrowRight" size={16} />
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={`Actions for ${quote.quoteNumber}`}><Icon name="dotsV" size={16} /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48 rounded-md">
              <DropdownMenuItem onClick={onView} className="rounded-md"><Eye size={14} className="mr-2" />View Proposal</DropdownMenuItem>
              {permissions.update && !isSignedQuote(quote.status) && <DropdownMenuItem onClick={onEdit} className="rounded-md"><Pencil size={14} className="mr-2" />Edit Proposal</DropdownMenuItem>}
              {permissions.create && <DropdownMenuItem onClick={onDuplicate} className="rounded-md"><Copy size={14} className="mr-2" />Duplicate</DropdownMenuItem>}
              {(permissions.update || permissions.create) && <DropdownMenuSeparator />}
              {permissions.update && canSendForSignature(quote.status) && <DropdownMenuItem onClick={onSend} className="rounded-md"><Send size={14} className="mr-2" />Send for Signature</DropdownMenuItem>}
              <DropdownMenuItem onClick={onDownload} className="rounded-md"><FileDown size={14} className="mr-2" />Download PDF</DropdownMenuItem>
              <DropdownMenuItem onClick={onPrint} className="rounded-md"><Printer size={14} className="mr-2" />Print</DropdownMenuItem>
              {permissions.createDeal && isSignedQuote(quote.status) && !quote.linkedProjectId && (
                <><DropdownMenuSeparator /><DropdownMenuItem onClick={onConvert} className="rounded-md text-success"><ArrowRight size={14} className="mr-2" />Convert to Deal</DropdownMenuItem></>
              )}
              {permissions.delete && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="rounded-md text-destructive focus:text-destructive focus:bg-destructive/10" onClick={onDelete}>
                    <Trash2 size={14} className="mr-2" />Delete
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </td>
    </motion.tr>
  );
};

// ============================================
// QUOTE CARD (Grid View)
// ============================================
const QuoteCard = ({ quote, isSelected, onSelect, onView, onEdit, onDelete, onSend, onConvert, onDownload, permissions }: {
  quote: Quote; isSelected: boolean; onSelect: (c: boolean) => void;
  onView: () => void; onEdit: () => void; onDelete: () => void; onSend: () => void; onConvert: () => void; onDownload: () => void;
  permissions: QuoteActionPermissions;
}) => {
  const expired = isExpired(quote.validUntil, quote.status);
  const expiredOpen = expired && !isSignedQuote(quote.status) && !isRejectedQuote(quote.status);
  const tone = expiredOpen ? "amber" : statusTone(quote.status);
  const toneVar = tone === "neutral" ? "var(--muted)" : `var(--${tone})`;
  return (
    <Card
      as="article"
      className={cn("co-card fin-svc-card", isSelected && "hl")}
      d={240}
      style={{ "--lc": toneVar } as CSSProperties}
      role="button"
      tabIndex={0}
      aria-label={`View ${quote.quoteNumber}`}
      onClick={onView}
      onKeyDown={(event: React.KeyboardEvent) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onView();
        }
      }}
    >
      <span className="co-band" aria-hidden="true" />
      <div className="co-top rv" style={{ "--i": 0 } as CSSProperties}>
        <span className="ct-kpi-ic fin-svc-ic" style={{ "--kc": toneVar } as CSSProperties}>
          <Icon name="file" size={22} />
        </span>
        <div className="co-name">
          <h4>{quote.quoteNumber}</h4>
          <small>{quote.title && quote.title !== quote.quoteNumber ? quote.title : quote.clientName}</small>
        </div>
        <div className="fin-svc-menu" onClick={e => e.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={`Actions for ${quote.quoteNumber}`}>
                <Icon name="dotsH" size={16} />
              </Button>
            </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48 rounded-md">
                <DropdownMenuItem onClick={onView} className="rounded-md"><Eye size={14} className="mr-2" />View</DropdownMenuItem>
                {permissions.update && !isSignedQuote(quote.status) && <DropdownMenuItem onClick={onEdit} className="rounded-md"><Pencil size={14} className="mr-2" />Edit</DropdownMenuItem>}
                {permissions.update && canSendForSignature(quote.status) && <DropdownMenuItem onClick={onSend} className="rounded-md"><Send size={14} className="mr-2" />Send for Signature</DropdownMenuItem>}
                <DropdownMenuItem onClick={onDownload} className="rounded-md"><FileDown size={14} className="mr-2" />Download PDF</DropdownMenuItem>
                {permissions.createDeal && isSignedQuote(quote.status) && !quote.linkedProjectId && (
                  <DropdownMenuItem onClick={onConvert} className="rounded-md text-success"><ArrowRight size={14} className="mr-2" />Convert to Deal</DropdownMenuItem>
                )}
                {permissions.delete && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="rounded-md text-destructive" onClick={onDelete}><Trash2 size={14} className="mr-2" />Delete</DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <p className="fin-svc-price rv" style={{ "--i": 1 } as CSSProperties}>
        <strong>{formatCurrency(quote.total, quote.currency)}</strong>
      </p>
      <dl className="co-stats rv" style={{ "--i": 2 } as CSSProperties}>
        <div>
          <dt>Status</dt>
          <dd><FinChip tone={tone}>{expiredOpen ? "Expired" : quote.status.charAt(0).toUpperCase() + quote.status.slice(1)}</FinChip></dd>
        </div>
        <div>
          <dt>{quote.leadId ? "Lead" : "Client"}</dt>
          <dd className="fin-clip">{quote.leadId ? (quote.leadName || quote.clientName) : quote.clientName}</dd>
        </div>
        <div>
          <dt>Valid Until</dt>
          <dd className={cn(expired && "fin-text-red")}>{formatDate(quote.validUntil)}</dd>
        </div>
        <div>
          <dt>Items</dt>
          <dd>{quote.items.length}</dd>
        </div>
      </dl>
      <div className="co-foot fin-card-actions rv" style={{ "--i": 3 } as CSSProperties} onClick={e => e.stopPropagation()}>
        {(permissions.update || permissions.delete) && (
          <span className="co-owner">
            <Checkbox checked={isSelected} onCheckedChange={onSelect} aria-label={`Select ${quote.quoteNumber}`} />
          </span>
        )}
        {permissions.update && canSendForSignature(quote.status) ? (
          <Button size="sm" onClick={onSend}>
            <Icon name="send" size={14} />Send for Signature
          </Button>
        ) : permissions.createDeal && isSignedQuote(quote.status) && !quote.linkedProjectId ? (
          <Button size="sm" onClick={onConvert}>
            <Icon name="arrowRight" size={14} />Convert to Deal
          </Button>
        ) : (
          <Button size="sm" onClick={onView}>
            <Icon name="eye" size={14} />View
          </Button>
        )}
        {permissions.update && !isSignedQuote(quote.status) ? (
          <Button size="sm" variant="outline" onClick={onEdit}>
            <Icon name="pencil" size={14} />Edit
          </Button>
        ) : (
          <Button size="sm" variant="outline" onClick={onView}>
            <Icon name="eye" size={14} />View
          </Button>
        )}
      </div>
    </Card>
  );
};

const MobileQuoteCard = ({
  quote,
  isSelected,
  onTap,
  onQuickAction,
  permissions,
}: {
  quote: Quote;
  isSelected: boolean;
  onTap: () => void;
  onQuickAction: () => void;
  permissions: QuoteActionPermissions;
}) => {
  const expired = isExpired(quote.validUntil, quote.status);
  const quickLabel =
    permissions.update && canSendForSignature(quote.status)
      ? "Send"
      : permissions.createDeal && isSignedQuote(quote.status) && !quote.linkedProjectId
        ? "Convert"
        : "View";

  return (
    <Card
      as="article"
      role="button"
      tabIndex={0}
      className={cn("co-card fin-svc-card fin-m-card", isSelected && "hl")}
      d={120}
      onClick={onTap}
      onKeyDown={(event: React.KeyboardEvent) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onTap();
        }
      }}
    >
      <div className="co-top">
        <span className="ct-kpi-ic fin-svc-ic" style={{ "--kc": expired ? "var(--amber)" : "var(--accent)" } as CSSProperties}>
          <Icon name="file" size={20} />
        </span>
        <div className="co-name">
          <h4>{quote.quoteNumber}</h4>
          <small>{quote.leadId ? quote.leadName || quote.clientName : quote.clientName}</small>
        </div>
        <FinChip tone={isExpired(quote.validUntil, quote.status) && !isSignedQuote(quote.status) && !isRejectedQuote(quote.status) ? "amber" : statusTone(quote.status)} className="fin-svc-menu">{quoteStatusLabel(quote)}</FinChip>
      </div>
      <dl className="co-stats">
        <div>
          <dt>Amount</dt>
          <dd>{formatCurrency(quote.total, quote.currency)}</dd>
        </div>
        <div>
          <dt>Valid Until</dt>
          <dd className={cn(expired && "fin-text-amber")}>{formatDate(quote.validUntil)}</dd>
        </div>
        <div>
          <dt>Created</dt>
          <dd>{formatDate(quote.createdAt)}</dd>
        </div>
      </dl>
      <div className="co-foot">
        <span className="co-owner">{isSelected ? "Selected" : ""}</span>
        <Button
          type="button"
          size="sm"
          onClick={(event) => {
            event.stopPropagation();
            onQuickAction();
          }}
        >
          {quickLabel}
        </Button>
      </div>
    </Card>
  );
};

// ============================================
// QUOTE FORM DIALOG
// ============================================
const emptyQuoteForm = () => ({
  title: "", clientId: "", clientName: "", clientEmail: "", clientCompany: "",
  contactId: "", contactName: "", contactEmail: "",
  leadId: "", leadName: "", projectName: "", linkedProjectId: "",
  description: "", notes: "", terms: "Subscription billing starts after acceptance unless otherwise agreed. Setup fees are due on the first invoice. Proposal valid for 30 days unless otherwise noted.",
  validUntil: "", priority: "medium" as Quote["priority"], status: "draft" as Quote["status"],
  items: [{ id: "new-1", description: "", quantity: 1, rate: 0, amount: 0 }] as QuoteItem[],
  discount: 0, tax: 13, currency: "CAD",
});

const QuoteFormDialog = ({ isOpen, onClose, quote, initialDealId, onSubmit }: {
  isOpen: boolean; onClose: () => void; quote: Quote | null;
  initialDealId?: string | null;
  onSubmit: (data: QuoteMutation) => Promise<boolean>;
}) => {
  const { isMobile } = useIsMobile();
  const { toast } = useToast();
  const [formData, setFormData] = useState(emptyQuoteForm);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [recipientType, setRecipientType] = useState<"client" | "lead">("client");
  const [clients, setClients] = useState<ClientEntity[]>([]);
  const [leads, setLeads] = useState<LeadEntity[]>([]);
  const [deals, setDeals] = useState<ProjectEntity[]>([]);
  const [recipientSearch, setRecipientSearch] = useState("");
  const [lookupErrors, setLookupErrors] = useState({ clients: false, leads: false, deals: false });
  const [initialSnapshot, setInitialSnapshot] = useState("");
  const [discardOpen, setDiscardOpen] = useState(false);
  const [showErrors, setShowErrors] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setLookupErrors({ clients: false, leads: false, deals: false });
      getAllClients().then(setClients).catch(() => setLookupErrors((current) => ({ ...current, clients: true })));
      getLeads().then(setLeads).catch(() => setLookupErrors((current) => ({ ...current, leads: true })));
      getDeals({ limit: 100 }).then(setDeals).catch(() => setLookupErrors((current) => ({ ...current, deals: true })));
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    setShowErrors(false);
    setDiscardOpen(false);
    if (quote) {
      const loaded = {
        title: quote.title, clientId: quote.clientId || "", clientName: quote.clientName,
        contactId: (quote as LinkedQuote).contactId || "", contactName: (quote as LinkedQuote).contactName || "", contactEmail: (quote as LinkedQuote).contactEmail || "",
        clientEmail: quote.clientEmail || "", clientCompany: quote.clientCompany || "",
        leadId: quote.leadId || "", leadName: quote.leadName || "",
        projectName: quote.projectName || "", linkedProjectId: quote.linkedProjectId || "",
        description: quote.description || "", notes: quote.notes || "", terms: quote.terms || "",
        validUntil: quote.validUntil ? new Date(quote.validUntil).toISOString().split("T")[0] : "",
        priority: quote.priority, status: quote.status,
        items: quote.items.length > 0 ? quote.items : [{ id: "new-1", description: "", quantity: 1, rate: 0, amount: 0 }],
        discount: quote.discount, tax: getQuoteTaxRate(quote), currency: quote.currency || "CAD",
      };
      setFormData(loaded);
      setInitialSnapshot(JSON.stringify(loaded));
      setRecipientType(quote.leadId ? "lead" : "client");
    } else {
      const empty = emptyQuoteForm();
      setFormData(empty);
      setInitialSnapshot(JSON.stringify(empty));
      setRecipientType("client");
    }
    setRecipientSearch("");
  }, [isOpen, quote]);

  useEffect(() => {
    if (!isOpen || quote || !initialDealId) return;
    let active = true;
    getDealById(initialDealId).then((deal) => {
      if (!active) return;
      setDeals((current) => current.some((entry) => entry.id === deal.id) ? current : [deal, ...current]);
      setFormData((current) => {
        const next = {
        ...current,
        linkedProjectId: deal.id,
        projectName: deal.name,
        title: current.title || `${deal.name} Proposal`,
        clientId: deal.client?.id || String(deal.clientId || ""),
        clientName: deal.client?.clientName || String(deal.organizationName || ""),
        clientEmail: deal.client?.primaryEmail || deal.lead?.email || "",
        clientCompany: String(deal.organizationName || deal.client?.clientName || ""),
        leadId: deal.client?.id || deal.clientId ? "" : deal.leadId || "",
        leadName: deal.client?.id || deal.clientId ? "" : [deal.lead?.firstName, deal.lead?.lastName].filter(Boolean).join(" "),
        contactId: dealContactId(deal),
        };
        setInitialSnapshot(JSON.stringify(next));
        return next;
      });
      setRecipientType(deal.client?.id || deal.clientId ? "client" : "lead");
    }).catch(() => {
      if (!active) return;
      setFormData((current) => ({ ...current, linkedProjectId: '', projectName: '' }));
      toast({ title: 'Deal unavailable', description: 'The selected deal could not be loaded. Choose a deal before saving.', variant: 'destructive' });
    });
    return () => { active = false; };
  }, [initialDealId, isOpen, quote, toast]);

  const selectDeal = async (dealId: string) => {
    if (dealId === 'none') {
      setFormData((current) => ({ ...current, linkedProjectId: '', projectName: '' }));
      return;
    }
    try {
      const deal = await getDealById(dealId);
      setDeals((current) => current.some((entry) => entry.id === deal.id) ? current : [deal, ...current]);
      setFormData((current) => ({
        ...current,
        linkedProjectId: deal.id,
        projectName: deal.name,
        clientId: deal.client?.id || String(deal.clientId || ''),
        clientName: deal.client?.clientName || String(deal.organizationName || ''),
        clientEmail: deal.client?.primaryEmail || deal.lead?.email || '',
        leadId: deal.client?.id || deal.clientId ? '' : deal.leadId || '',
        leadName: deal.client?.id || deal.clientId ? '' : [deal.lead?.firstName, deal.lead?.lastName].filter(Boolean).join(' '),
        contactId: dealContactId(deal),
        contactName: '',
        contactEmail: '',
      }));
      if (deal.client?.id || deal.clientId) setRecipientType('client');
      else if (deal.leadId) setRecipientType('lead');
    } catch {
      toast({ title: 'Deal unavailable', description: 'The selected deal could not be loaded.', variant: 'destructive' });
    }
  };

  const updateItem = (index: number, field: keyof QuoteItem, value: string | number) => {
    setFormData(prev => {
      // Copy the edited row so cancelling the dialog never mutates the loaded proposal.
      const nextItem = { ...prev.items[index], [field]: value } as QuoteItem;
      if (field === "quantity" || field === "rate") {
        nextItem.amount = round2(Number(nextItem.quantity) * Number(nextItem.rate));
      }
      const newItems = prev.items.map((item, i) => (i === index ? nextItem : item));
      return { ...prev, items: newItems };
    });
  };

  const addItem = () => {
    setFormData(prev => ({
      ...prev,
      items: [...prev.items, { id: `new-${Date.now()}`, description: "", quantity: 1, rate: 0, amount: 0 }],
    }));
  };

  const removeItem = (index: number) => {
    if (formData.items.length <= 1) return;
    setFormData(prev => ({ ...prev, items: prev.items.filter((_, i) => i !== index) }));
  };

  const subtotal = round2(formData.items.reduce((sum, item) => sum + item.amount, 0));
  const taxAmount = round2(subtotal * (formData.tax / 100));
  const total = round2(subtotal + taxAmount - formData.discount);
  const hasRecipient = recipientType === "client" ? !!formData.clientId : !!formData.leadId;
  const recipientError = hasRecipient ? ""
    : (recipientType === "client" ? formData.clientName : formData.leadName).trim()
      ? `Choose the ${recipientType === "client" ? "account" : "lead"} from the search results so the proposal is linked to a record.`
      : `Search for and choose ${recipientType === "client" ? "an account" : "a lead"}.`;
  const itemsError = formData.items.some((item) => !String(item.description || "").trim())
    ? "Every line item needs a description. Remove empty rows."
    : formData.items.some((item) => !(Number(item.quantity) > 0) || Number(item.rate) < 0)
      ? "Line item quantities must be above 0 and rates cannot be negative."
      : subtotal <= 0 ? "Add a rate to at least one line item." : "";
  const totalsError = formData.discount < 0 ? "Discount cannot be negative."
    : total < 0 ? "Discount cannot be more than the subtotal plus tax." : "";
  const formErrors = [!formData.title.trim() ? "Enter a proposal title." : "", recipientError, itemsError, totalsError].filter(Boolean);
  const isDirty = isOpen && initialSnapshot !== "" && JSON.stringify(formData) !== initialSnapshot;
  const requestClose = () => {
    if (isSubmitting) return;
    if (isDirty) setDiscardOpen(true);
    else onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (formErrors.length > 0) {
      setShowErrors(true);
      return;
    }
    const validUntilDate = formData.validUntil || new Date(Date.now() + 30 * 86400000).toISOString();
    setIsSubmitting(true);
    try {
      const saved = await onSubmit({
        title: formData.title,
        clientId: recipientType === "client" ? (formData.clientId || undefined) : undefined,
        clientName: recipientType === "client" ? formData.clientName : (formData.leadName || ""),
        clientEmail: formData.clientEmail,
        clientCompany: formData.clientCompany,
        leadId: recipientType === "lead" ? (formData.leadId || undefined) : undefined,
        leadName: recipientType === "lead" ? formData.leadName : undefined,
        projectName: formData.projectName,
        linkedProjectId: formData.linkedProjectId || undefined,
        contactId: formData.contactId || undefined,
        description: formData.description, notes: formData.notes, terms: formData.terms,
        validUntil: validUntilDate, priority: formData.priority, status: formData.status,
        items: formData.items, subtotal, taxRate: formData.tax, tax: taxAmount, discount: round2(formData.discount), total,
        currency: formData.currency || "CAD",
      });
      if (saved) onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) requestClose(); }}>
      <DialogContent className="w-[calc(100vw-1rem)] max-w-[700px] rounded-md p-0 overflow-hidden max-h-[92dvh] overflow-y-auto sm:max-w-[700px]">
        <div className={cn("border-b border-border", isMobile ? "p-4" : "p-6")}>
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-foreground">
              {quote ? "Edit Proposal" : "Create New Proposal"}
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              {quote ? `Editing ${quote.quoteNumber}` : "Fill in the details to create a professional sales proposal"}
            </DialogDescription>
          </DialogHeader>
        </div>
        <form onSubmit={handleSubmit}>
          <div className={cn("space-y-5", isMobile ? "p-4" : "p-6")}>
            {/* Account & Deal Info */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div><Label htmlFor="quote-title" className="text-xs text-muted-foreground">Proposal Title *</Label>
                <Input id="quote-title" value={formData.title} onChange={e => setFormData(p => ({ ...p, title: e.target.value }))}
                  placeholder="e.g. Professional Services Plan" className="mt-1 rounded-md" required />
              </div>
              <div><Label htmlFor="quote-deal" className="text-xs text-muted-foreground">Deal</Label>
                <Select value={formData.linkedProjectId || 'none'} onValueChange={(value) => { void selectDeal(value); }}>
                  <SelectTrigger id="quote-deal" className="mt-1 rounded-md"><SelectValue placeholder="Select a deal" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No deal</SelectItem>
                    {deals.map((deal) => <SelectItem key={deal.id} value={deal.id}>{deal.name}</SelectItem>)}
                  </SelectContent>
                </Select>
                {lookupErrors.deals && <p role="alert" className="mt-1 text-xs text-destructive">Deals could not be loaded. Close and reopen the form to try again.</p>}
              </div>
            </div>

            {/* Recipient Type Toggle */}
            <div>
              <Label className="text-xs text-muted-foreground mb-2 block">Send To *</Label>
              <div className="mb-3 flex flex-wrap gap-2">
                <button type="button"
                  className={cn("px-4 py-1.5 rounded-full text-sm font-medium transition-all",
                    recipientType === "client"
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "bg-sunken text-muted-foreground hover:bg-border")}
                  onClick={() => { if (recipientType !== "client") { setRecipientType("client"); setRecipientSearch(""); setFormData(p => ({ ...p, clientEmail: "", clientCompany: "" })); } }}>
                  <Users className="inline w-3.5 h-3.5 mr-1.5" />Client
                </button>
                <button type="button"
                  className={cn("px-4 py-1.5 rounded-full text-sm font-medium transition-all",
                    recipientType === "lead"
                      ? "bg-warning text-warning-foreground shadow-sm"
                      : "bg-sunken text-muted-foreground hover:bg-border")}
                  onClick={() => { if (recipientType !== "lead") { setRecipientType("lead"); setRecipientSearch(""); setFormData(p => ({ ...p, clientEmail: "", clientCompany: "" })); } }}>
                  <Target className="inline w-3.5 h-3.5 mr-1.5" />Lead
                </button>
              </div>
            </div>

            {/* Account / Lead Selector */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="quote-recipient" className="text-xs text-muted-foreground">
                  {recipientType === "client" ? "Account Name *" : "Lead Name *"}
                </Label>
                <div className="relative mt-1">
                  <Input
                    id="quote-recipient"
                    aria-describedby={showErrors && recipientError ? "quote-recipient-error" : undefined}
                    value={recipientSearch || (recipientType === "client" ? formData.clientName : formData.leadName)}
                    onChange={e => {
                      setRecipientSearch(e.target.value);
                      if (recipientType === "client") {
                        setFormData(p => ({ ...p, clientName: e.target.value, clientId: "" }));
                      } else {
                        setFormData(p => ({ ...p, leadName: e.target.value, leadId: "" }));
                      }
                    }}
                    placeholder={recipientType === "client" ? "Search accounts..." : "Search leads..."}
                    className="rounded-md"
                    required
                  />
                  {recipientSearch && (
                    <div className="absolute z-50 mt-1 max-h-48 w-full overflow-y-auto rounded-card border border-border bg-card shadow-lg">
                      {recipientType === "client" ? (
                        <>
                          {clients
                            .filter(c => {
                              const name = String(c.clientName || "");
                              return name.toLowerCase().includes(recipientSearch.toLowerCase());
                            })
                            .slice(0, 10)
                            .map(c => {
                              const cId = String(c.id || "");
                              const cName = String(c.clientName || "");
                              const cEmail = String(c.primaryEmail || "");
                              const cCompany = String((c as any).companyName || "");
                              return (
                                <button key={cId} type="button"
                                  className="w-full text-left px-3 py-2 hover:bg-subtle text-sm border-b last:border-b-0"
                                  onClick={() => {
                                    setFormData(p => ({ ...p, clientId: cId, clientName: cName, clientEmail: cEmail, clientCompany: cCompany }));
                                    setRecipientSearch("");
                                  }}>
                                  <p className="font-medium text-foreground">{cName}</p>
                                  {cEmail && <p className="text-xs text-muted-foreground">{cEmail}</p>}
                                </button>
                              );
                            })}
                          {clients.filter(c => String(c.clientName || "").toLowerCase().includes(recipientSearch.toLowerCase())).length === 0 && (
                            lookupErrors.clients
                              ? <p role="alert" className="px-3 py-2 text-sm text-destructive">Accounts could not be loaded. Close and reopen the form to try again.</p>
                              : <p className="px-3 py-2 text-sm text-muted-foreground">No accounts found</p>
                          )}
                        </>
                      ) : (
                        <>
                          {leads
                            .filter(l => {
                              const name = [l.firstName, l.lastName].filter(Boolean).join(" ") || String(l.companyName || "");
                              return name.toLowerCase().includes(recipientSearch.toLowerCase());
                            })
                            .slice(0, 10)
                            .map(l => {
                              const lId = String(l.id);
                              const lName = [l.firstName, l.lastName].filter(Boolean).join(" ") || String(l.companyName || "");
                              const lEmail = String(l.email || "");
                              const lCompany = String(l.companyName || "");
                              return (
                                <button key={lId} type="button"
                                  className="w-full text-left px-3 py-2 hover:bg-subtle text-sm border-b last:border-b-0"
                                  onClick={() => {
                                    setFormData(p => ({ ...p, leadId: lId, leadName: lName, clientEmail: lEmail, clientCompany: lCompany }));
                                    setRecipientSearch("");
                                  }}>
                                  <p className="font-medium text-foreground">{lName}</p>
                                  {lEmail && <p className="text-xs text-muted-foreground">{lEmail}</p>}
                                  {lCompany && <p className="text-xs text-muted-foreground">{lCompany}</p>}
                                </button>
                              );
                            })}
                          {leads.filter(l => {
                            const name = [l.firstName, l.lastName].filter(Boolean).join(" ") || String(l.companyName || "");
                            return name.toLowerCase().includes(recipientSearch.toLowerCase());
                          }).length === 0 && (
                            lookupErrors.leads
                              ? <p role="alert" className="px-3 py-2 text-sm text-destructive">Leads could not be loaded. Close and reopen the form to try again.</p>
                              : <p className="px-3 py-2 text-sm text-muted-foreground">No leads found</p>
                            )}
                        </>
                      )}
                    </div>
                  )}
                </div>
                {(showErrors || (!hasRecipient && (recipientType === "client" ? formData.clientName : formData.leadName).trim() && !recipientSearch)) && recipientError && (
                  <p id="quote-recipient-error" className="mt-1 text-xs text-destructive">{recipientError}</p>
                )}
              </div>
              <div><Label htmlFor="quote-email" className="text-xs text-muted-foreground">Email</Label>
                <Input id="quote-email" value={formData.clientEmail} readOnly
                  placeholder="From the selected account or lead" type="email" className="mt-1 rounded-md"
                  title="The proposal is emailed to the selected account, lead, or linked contact" />
              </div>
            </div>
            {formData.contactId && (
              <p className="text-sm text-muted-foreground">Linked contact: {formData.contactName || formData.contactEmail || "Deal primary contact"}</p>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
              <div><Label htmlFor="quote-company" className="text-xs text-muted-foreground">Company</Label>
                <Input id="quote-company" value={formData.clientCompany} readOnly
                  placeholder="From the selected account or lead" className="mt-1 rounded-md" />
              </div>
              <div><Label htmlFor="quote-valid-until" className="text-xs text-muted-foreground">Valid Until</Label>
                <Input id="quote-valid-until" type="date" value={formData.validUntil} onChange={e => setFormData(p => ({ ...p, validUntil: e.target.value }))}
                  className="mt-1 rounded-md" />
              </div>
            </div>

            {/* Line Items */}
            <div>
              <div className="mb-3 flex items-center justify-between gap-3">
                <Label className="text-sm font-semibold text-foreground">Line Items</Label>
                <Button type="button" variant="outline" size="sm" onClick={addItem} className="h-8 rounded-md text-xs shrink-0">
                  <Plus size={14} className="mr-1" />Add Item
                </Button>
              </div>
              {isMobile ? (
                <div className="space-y-3">
                  {formData.items.map((item, idx) => (
                    <div key={item.id} className="rounded-md border border-border bg-subtle p-3">
                      <div className="mb-3 flex items-start justify-between gap-3">
                        <Label className="text-xs font-medium text-muted-foreground">Line Item {idx + 1}</Label>
                        {formData.items.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeItem(idx)}
                            aria-label={`Remove line item ${idx + 1}`}
                            className="rounded p-1 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                          >
                            <X size={14} />
                          </button>
                        )}
                      </div>
                      <div className="space-y-3">
                        <div>
                          <Label htmlFor={`quote-item-${idx}-description`} className="text-xs text-muted-foreground">Description</Label>
                          <Input
                            id={`quote-item-${idx}-description`}
                            value={item.description}
                            onChange={e => updateItem(idx, "description", e.target.value)}
                            placeholder="Implementation, onboarding, license, support, or professional services"
                            className="mt-1 rounded-md text-sm"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <Label htmlFor={`quote-item-${idx}-qty`} className="text-xs text-muted-foreground">Qty</Label>
                            <Input
                              id={`quote-item-${idx}-qty`}
                              type="number"
                              value={item.quantity}
                              onChange={e => updateItem(idx, "quantity", Number(e.target.value))}
                              className="mt-1 rounded-md text-center text-sm"
                              min={0.01}
                              step="any"
                            />
                          </div>
                          <div>
                            <Label htmlFor={`quote-item-${idx}-rate`} className="text-xs text-muted-foreground">Rate</Label>
                            <Input
                              id={`quote-item-${idx}-rate`}
                              type="number"
                              value={item.rate}
                              onChange={e => updateItem(idx, "rate", Number(e.target.value))}
                              className="mt-1 rounded-md text-right text-sm tabular-nums"
                              min={0}
                              step="0.01"
                            />
                          </div>
                        </div>
                        <div className="flex items-center justify-between rounded-md bg-background px-3 py-2">
                          <span className="text-xs font-medium text-muted-foreground">Amount</span>
                          <span className="whitespace-nowrap text-sm font-semibold tabular-nums text-foreground">{formatCurrency(item.amount, formData.currency)}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="border border-border rounded-md overflow-x-auto">
                  <table className="w-full min-w-[640px] text-sm">
                    <thead><tr className="bg-background text-muted-foreground">
                      <th className="text-left px-3 py-2 text-xs font-medium">Description</th>
                      <th className="text-center px-3 py-2 text-xs font-medium w-20">Qty</th>
                      <th className="text-right px-3 py-2 text-xs font-medium w-32">Rate</th>
                      <th className="text-right px-3 py-2 text-xs font-medium w-32">Amount</th>
                      <th className="w-10"></th>
                    </tr></thead>
                    <tbody>
                      {formData.items.map((item, idx) => (
                        <tr key={item.id} className="border-t border-border">
                          <td className="px-3 py-2"><Input aria-label={`Line item ${idx + 1} description`} value={item.description} onChange={e => updateItem(idx, "description", e.target.value)}
                            placeholder="Implementation, onboarding, license, support, or professional services" className="h-8 rounded-md text-sm" /></td>
                          <td className="px-3 py-2"><Input aria-label={`Line item ${idx + 1} quantity`} type="number" value={item.quantity} onChange={e => updateItem(idx, "quantity", Number(e.target.value))}
                            className="h-8 rounded-md text-sm text-center" min={0.01} step="any" /></td>
                          <td className="px-3 py-2"><Input aria-label={`Line item ${idx + 1} rate`} type="number" value={item.rate} onChange={e => updateItem(idx, "rate", Number(e.target.value))}
                            className="h-8 rounded-md text-sm text-right tabular-nums" min={0} step="0.01" /></td>
                          <td className="px-3 py-2 text-right font-medium text-foreground whitespace-nowrap tabular-nums">{formatCurrency(item.amount, formData.currency)}</td>
                          <td className="px-2 py-2">
                            {formData.items.length > 1 && (
                              <button type="button" onClick={() => removeItem(idx)} aria-label={`Remove line item ${idx + 1}`} className="p-1 rounded hover:bg-destructive/15 text-muted-foreground hover:text-destructive"><X size={14} /></button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {/* Totals */}
              <div className="mt-3 flex justify-end">
                <div className="w-full space-y-2 sm:w-64">
                  <div className="flex justify-between text-sm"><span className="text-muted-foreground">Subtotal</span><span className="font-medium">{formatCurrency(subtotal, formData.currency)}</span></div>
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <label htmlFor="quote-tax" className="text-muted-foreground">Tax (%)</label>
                    <Input id="quote-tax" type="number" value={formData.tax} onChange={e => setFormData(p => ({ ...p, tax: Number(e.target.value) }))}
                      className="w-16 h-7 text-xs text-center rounded-md" min={0} max={100} />
                    <span className="font-medium w-20 text-right">{formatCurrency(taxAmount, formData.currency)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <label htmlFor="quote-discount" className="text-muted-foreground">Discount</label>
                    <Input id="quote-discount" type="number" value={formData.discount} onChange={e => setFormData(p => ({ ...p, discount: Number(e.target.value) }))}
                      className="w-20 h-7 text-xs text-center rounded-md" min={0} max={round2(subtotal + taxAmount)} aria-invalid={Boolean(totalsError)} />
                  </div>
                  {totalsError && <p role="alert" className="text-xs text-destructive">{totalsError}</p>}
                  <div className="flex justify-between text-base font-bold pt-2 border-t border-border">
                    <span>Total</span><span className="text-primary">{formatCurrency(total, formData.currency)}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Notes & Terms */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div><Label htmlFor="quote-notes" className="text-xs text-muted-foreground">Notes</Label>
                <Textarea id="quote-notes" value={formData.notes} onChange={e => setFormData(p => ({ ...p, notes: e.target.value }))}
                  placeholder="Internal notes about stakeholders, budget, timeline, or next steps..." className="mt-1 rounded-md h-20" />
              </div>
              <div><Label htmlFor="quote-terms" className="text-xs text-muted-foreground">Terms & Conditions</Label>
                <Textarea id="quote-terms" value={formData.terms} onChange={e => setFormData(p => ({ ...p, terms: e.target.value }))}
                  placeholder="Payment schedule, approval terms, renewal conditions, and legal notes..." className="mt-1 rounded-md h-20" />
              </div>
            </div>
          </div>
          {showErrors && formErrors.length > 0 && (
            <div role="alert" className={cn("fin-alert danger", isMobile ? "mx-4 mb-4" : "mx-6 mb-4")}>
              <ul className="list-disc pl-4 text-sm">{formErrors.map((message) => <li key={message}>{message}</li>)}</ul>
            </div>
          )}
          {!showErrors && formErrors.length > 0 && (
            <p id="quote-submit-hint" className={cn("text-xs text-muted-foreground", isMobile ? "px-4 pb-2" : "px-6 pb-3 text-right")}>To save: {formErrors[0]}</p>
          )}
          <DialogFooter className={cn("gap-3 border-t border-border", isMobile ? "p-4 pt-4 flex-col" : "p-6 pt-0")}>
            <Button type="button" variant="outline" onClick={requestClose} className={cn("rounded-md", isMobile && "w-full")}>Cancel</Button>
            <Button type="submit" disabled={isSubmitting} aria-describedby={!showErrors && formErrors.length > 0 ? "quote-submit-hint" : undefined}
              className={cn("bg-primary hover:bg-brand-active text-primary-foreground rounded-md", isMobile && "w-full")}>
              {isSubmitting ? "Saving..." : quote ? <><CheckCircle2 size={16} className="mr-2" />Update Proposal</> : <><Plus size={16} className="mr-2" />Create Proposal</>}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <AlertDialog open={discardOpen} onOpenChange={setDiscardOpen}>
      <AlertDialogContent className="rounded-md">
        <AlertDialogHeader>
          <AlertDialogTitle>Discard proposal changes?</AlertDialogTitle>
          <AlertDialogDescription>Your unsaved changes to this proposal will be lost.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="rounded-md">Keep editing</AlertDialogCancel>
          <AlertDialogAction onClick={() => { setDiscardOpen(false); onClose(); }} className="bg-destructive hover:bg-destructive rounded-md">Discard changes</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  );
};

// ============================================
// QUOTE DETAIL DIALOG
// ============================================
const QuoteDetailDialog = ({
  onViewDeal,
  isOpen,
  onClose,
  quote,
  onEdit,
  onDelete,
  onSend,
  onConvert,
  onDownload,
  onCreateContract,
  onCreateInvoice,
  permissions,
  busy,
}: {
  busy?: { sending: boolean; converting: boolean };
  isOpen: boolean; onClose: () => void; quote: Quote | null;
  onEdit: () => void; onDelete: () => void; onSend: () => void; onConvert: () => void; onDownload: () => void;
  onCreateContract: () => void; onCreateInvoice: () => void; onViewDeal: (dealId: string) => void;
  permissions: QuoteActionPermissions;
}) => {
  if (!quote) return null;
  const linkedQuote = quote as LinkedQuote;
  const statusConfig = getStatusConfig(quote.status);
  const StatusIcon = statusConfig.icon;
  const expired = isExpired(quote.validUntil, quote.status);
  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[600px] p-0 rounded-md overflow-hidden max-h-[90vh] overflow-y-auto">
        <div className="p-6 border-b border-border bg-gradient-to-r from-primary/5 to-transparent">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <h2 className="text-xl font-bold text-foreground">{quote.quoteNumber}</h2>
                <span className={cn("inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold", statusConfig.bg, statusConfig.text)}>
                  <StatusIcon size={12} />{quote.status.charAt(0).toUpperCase() + quote.status.slice(1)}
                </span>
                {quote.priority === "high" && <span className="px-2 py-0.5 bg-destructive/10 text-destructive rounded-full text-xs font-semibold">High Priority</span>}
              </div>
              {quote.title && quote.title !== quote.quoteNumber && <p className="break-words text-sm text-muted-foreground">{quote.title}</p>}
            </div>
            <p className="shrink-0 whitespace-nowrap text-xl sm:text-2xl font-bold text-primary">{formatCurrency(quote.total, quote.currency)}</p>
          </div>
        </div>
        <div className="p-6 space-y-5">
          {/* Client Info */}
          <div className="flex items-start gap-4">
            <div className="w-10 h-10 rounded-md bg-subtle flex items-center justify-center text-sm font-semibold text-foreground">
              {getInitials(quote.clientName)}
            </div>
            <div><p className="font-medium text-foreground">{quote.clientName}</p>
              {quote.clientCompany && <p className="text-xs text-muted-foreground">{quote.clientCompany}</p>}
              {quote.clientEmail && <p className="text-xs text-muted-foreground">{quote.clientEmail}</p>}
            </div>
          </div>
          {linkedQuote.contactId && (
            <div className="text-sm text-muted-foreground">
              Contact: <Link className="font-medium text-primary hover:underline" to={`/contacts?contactId=${encodeURIComponent(linkedQuote.contactId)}`}>{linkedQuote.contactName || linkedQuote.contactEmail || "Open contact"}</Link>
              {linkedQuote.contactEmail && <span className="ml-2">{linkedQuote.contactEmail}</span>}
            </div>
          )}
          {/* Dates */}
          <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
            <div className="p-3 bg-background rounded-md"><p className="text-xs text-muted-foreground">Created</p><p className="text-sm font-medium text-foreground">{formatDate(quote.createdAt)}</p></div>
            <div className="p-3 bg-background rounded-md"><p className="text-xs text-muted-foreground">Valid Until</p>
              <p className={cn("text-sm font-medium", expired ? "text-warning" : "text-foreground")}>{formatDate(quote.validUntil)}</p>
            </div>
            {quote.sentAt && <div className="p-3 bg-background rounded-md"><p className="text-xs text-muted-foreground">Sent</p><p className="text-sm font-medium text-foreground">{formatDate(quote.sentAt)}</p></div>}
            {quote.viewCount !== undefined && quote.viewCount > 0 && <div className="p-3 bg-background rounded-md"><p className="text-xs text-muted-foreground">Viewed</p><p className="text-sm font-medium text-foreground">{quote.viewCount} time{quote.viewCount === 1 ? "" : "s"}</p></div>}
            {quote.lastViewedAt && <div className="p-3 bg-background rounded-md"><p className="text-xs text-muted-foreground">Last Viewed</p><p className="text-sm font-medium text-foreground">{formatDate(quote.lastViewedAt)}</p></div>}
            {quote.acceptedAt && !quote.signedAt && <div className="p-3 bg-background rounded-md"><p className="text-xs text-muted-foreground">Accepted On</p><p className="text-sm font-medium text-foreground">{formatDate(quote.acceptedAt)}</p></div>}
            {quote.signedAt && <div className="p-3 bg-background rounded-md"><p className="text-xs text-muted-foreground">Signed On</p><p className="text-sm font-medium text-foreground">{formatDate(quote.signedAt)}</p></div>}
          </div>
          {(quote.publicToken || quote.signedBy) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
          {quote.publicToken && <div className="p-3 bg-background rounded-md"><p className="text-xs text-muted-foreground">Share Link</p><p className="text-sm font-medium text-foreground break-all">{`${window.location.origin}/proposal/sign/${quote.publicToken}`}</p></div>}
              {quote.signedBy && <div className="p-3 bg-background rounded-md"><p className="text-xs text-muted-foreground">Signed By</p><p className="text-sm font-medium text-foreground">{quote.signedBy}</p></div>}
            </div>
          )}
          {/* Line Items */}
          <div>
            <p className="text-sm font-semibold text-foreground mb-2">Line Items ({quote.items.length})</p>
            <div className="border border-border rounded-md overflow-hidden">
              <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-sm">
                <thead><tr className="bg-background text-muted-foreground">
                  <th className="text-left px-3 py-2 text-xs font-medium">Description</th>
                  <th className="text-center px-3 py-2 text-xs font-medium">Qty</th>
                  <th className="text-right px-3 py-2 text-xs font-medium">Rate</th>
                  <th className="text-right px-3 py-2 text-xs font-medium">Amount</th>
                </tr></thead>
                <tbody>
                  {quote.items.map(item => (
                    <tr key={item.id} className="border-t border-border">
                      <td className="px-3 py-2 break-words text-foreground">{item.description}</td>
                      <td className="px-3 py-2 text-center text-muted-foreground">{item.quantity}</td>
                      <td className="px-3 py-2 whitespace-nowrap text-right text-muted-foreground">{formatCurrency(item.rate, quote.currency)}</td>
                      <td className="px-3 py-2 whitespace-nowrap text-right font-medium text-foreground">{formatCurrency(item.amount, quote.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
              <div className="px-3 py-2 bg-background space-y-1">
                <div className="flex justify-between text-sm"><span className="text-muted-foreground">Subtotal</span><span>{formatCurrency(quote.subtotal, quote.currency)}</span></div>
                <div className="flex justify-between text-sm"><span className="text-muted-foreground">Tax</span><span>{formatCurrency(quote.tax, quote.currency)}</span></div>
                {quote.discount > 0 && <div className="flex justify-between text-sm"><span className="text-muted-foreground">Discount</span><span className="text-success">-{formatCurrency(quote.discount, quote.currency)}</span></div>}
                <div className="flex justify-between text-base font-bold pt-1 border-t border-border"><span>Total</span><span className="text-primary">{formatCurrency(quote.total, quote.currency)}</span></div>
              </div>
            </div>
          </div>
          {/* Notes & Terms */}
          {quote.notes && <div className="p-3 bg-background rounded-md"><p className="text-xs text-muted-foreground mb-1">Notes</p><p className="text-sm text-muted-foreground">{quote.notes}</p></div>}
          {quote.terms && <div className="p-3 bg-background rounded-md"><p className="text-xs text-muted-foreground mb-1">Terms & Conditions</p><p className="text-sm text-muted-foreground">{quote.terms}</p></div>}
          {quote.tags && quote.tags.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              {quote.tags.map(tag => <Badge key={tag} variant="secondary" className="rounded-md text-xs">{tag}</Badge>)}
            </div>
          )}
        </div>
        <DialogFooter className="p-6 pt-0 gap-2 border-t border-border flex-wrap">
          {permissions.delete && (
            <Button variant="outline" onClick={onDelete} className="rounded-md text-destructive border-destructive/30 hover:bg-destructive/15">
              <Trash2 size={16} className="mr-2" />Delete
            </Button>
          )}
          <div className="flex-1" />
          {quote.linkedProjectId && <Button variant="outline" onClick={() => onViewDeal(quote.linkedProjectId!)} className="rounded-md"><Target size={16} className="mr-2" />View Deal</Button>}
          <Button variant="outline" onClick={onDownload} className="rounded-md">
            <FileDown size={16} className="mr-2" />Download PDF
          </Button>
          {isSignedQuote(quote.status) && quote.linkedProjectId && (
            <>
              {permissions.createContract && (
                <Button variant="outline" onClick={onCreateContract} className="rounded-md">
                  <FilePlus size={16} className="mr-2" />Create Contract
                </Button>
              )}
              {permissions.createInvoice && (
                <Button variant="outline" onClick={onCreateInvoice} className="rounded-md">
                  <DollarSign size={16} className="mr-2" />Create Invoice
                </Button>
              )}
            </>
          )}
          {permissions.update && canSendForSignature(quote.status) && <Button onClick={onSend} disabled={busy?.sending} className="rounded-md bg-primary hover:bg-brand-active text-primary-foreground"><Send size={16} className="mr-2" />Send for Signature</Button>}
          {permissions.createDeal && isSignedQuote(quote.status) && !quote.linkedProjectId && <Button onClick={onConvert} disabled={busy?.converting} className="rounded-md bg-success hover:bg-success text-success-foreground"><ArrowRight size={16} className="mr-2" />{busy?.converting ? "Converting..." : "Convert to Deal"}</Button>}
          {permissions.update && !isSignedQuote(quote.status) && <Button onClick={onEdit} className="rounded-md bg-primary hover:bg-brand-active text-primary-foreground"><Pencil size={16} className="mr-2" />Edit</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

// ============================================
// MAIN QUOTES PAGE
// ============================================
// Helper: map backend QuoteEntity to frontend Quote type
function mapApiQuote(q: QuoteEntity): LinkedQuote {
  const clientName = q.client?.clientName || "";
  const lead = (q as any).lead;
  const leadName = [lead?.firstName, lead?.lastName].filter(Boolean).join(" ").trim() || lead?.companyName || "";
  const normalizedStatus = q.status.toLowerCase() === "rejected"
      ? "rejected"
      : q.status.toLowerCase();
  return {
    id: q.id,
    quoteNumber: q.quoteNumber,
    clientId: q.client?.id,
    clientName: clientName || leadName || "Unknown",
    clientEmail: q.contact?.email || undefined,
    leadId: (q as any).leadId || undefined,
    leadName: leadName || undefined,
    title: q.title || q.quoteNumber,
    description: q.description || undefined,
    projectName: q.linkedProjectName || undefined,
    proposalId: q.proposalId || undefined,
    contactId: q.contact?.id || undefined,
    contactName: q.contact?.contactName || undefined,
    contactEmail: q.contact?.email || undefined,
    items: (q.items || []).map((item, idx) => ({
      id: `item-${idx}`,
      description: item.description,
      quantity: item.quantity,
      rate: item.unitPrice,
      amount: item.total,
    })),
    subtotal: q.subtotal,
    taxRate: Number(q.taxRate || 0),
    tax: q.taxAmount,
    discount: q.discountAmount,
    total: q.total,
    status: normalizedStatus as Quote["status"],
    priority: "medium",
    validUntil: q.validUntil,
    createdAt: q.createdAt,
    updatedAt: q.updatedAt,
    sentAt: q.sentAt || undefined,
    acceptedAt: q.acceptedAt || undefined,
    publicToken: q.publicToken || undefined,
    viewCount: q.viewCount ?? 0,
    firstViewedAt: q.firstViewedAt || undefined,
    lastViewedAt: q.lastViewedAt || undefined,
    signedAt: q.signedAt || undefined,
    signedBy: q.signedBy || undefined,
    signatureType: q.signatureType || undefined,
    isContract: q.isContract ?? false,
    linkedProjectId: q.linkedProjectId || undefined,
    signedPdfFileId: q.signedPdfFileId || undefined,
    notes: q.notes || undefined,
    terms: q.terms || undefined,
    currency: q.currency || "CAD",
    createdBy: "System",
    roofEstimateId: q.roofEstimateId || undefined,
  };
}

const QuotesPage = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { toast } = useToast();
  const { isMobile } = useIsMobile();
  const canViewQuotes = useCanPerformAction("quotes", "view");
  const canCreateQuotes = useCanPerformAction("quotes", "create");
  const canUpdateQuotes = useCanPerformAction("quotes", "update");
  const canDeleteQuotes = useCanPerformAction("quotes", "delete");
  const canCreateDeals = useCanPerformAction("projects", "create");
  const canCreateContracts = useCanPerformAction("contracts", "create");
  const canCreateInvoices = useCanPerformAction("invoices", "create");
  const actionPermissions: QuoteActionPermissions = {
    create: canCreateQuotes,
    update: canUpdateQuotes,
    delete: canDeleteQuotes,
    createDeal: canCreateDeals,
    createContract: canCreateContracts,
    createInvoice: canCreateInvoices,
  };
  const canSelectQuotes = canUpdateQuotes || canDeleteQuotes;
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState("all");
  const [mobileStatusTab, setMobileStatusTab] = useState<(typeof mobileQuoteTabs)[number]["value"]>("all");
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");
  const [selectedQuotes, setSelectedQuotes] = useState<Set<string>>(new Set());
  const [currentQuote, setCurrentQuote] = useState<Quote | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [deleteQuoteId, setDeleteQuoteId] = useState<string | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [dismissedInsights, setDismissedInsights] = useState<string[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sendingQuoteIds, setSendingQuoteIds] = useState<Set<string>>(new Set());
  const [sendConfirm, setSendConfirm] = useState<{ ids: string[]; label: string; recipient?: string; bulk?: boolean } | null>(null);
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(
    typeof window !== "undefined" ? !window.navigator.onLine : false
  );
  const itemsPerPage = 10;

  // Fetch quotes from API
  const fetchQuotes = useCallback(async () => {
    if (!canViewQuotes) {
      setQuotes([]);
      setLoadError(false);
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      setLoadError(false);
      // Load every page so totals, KPIs and the list are not silently capped.
      const first = await getQuotes({ limit: 200, page: 1 });
      const all = [...first.data];
      const totalPages = Math.min(Number(first.meta?.totalPages) || 1, 50);
      for (let page = 2; page <= totalPages; page += 1) {
        const next = await getQuotes({ limit: 200, page });
        all.push(...next.data);
        if (next.data.length === 0) break;
      }
      setQuotes(all.map(mapApiQuote));
    } catch (err) {
      setLoadError(true);
      console.error("Failed to load proposals:", err);
      toast({ title: "Error", description: "Failed to load proposals", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [canViewQuotes, toast]);

  const { handlers, pullDistance, isRefreshing } = usePullToRefresh({
    enabled: isMobile,
    onRefresh: fetchQuotes,
  });

  useEffect(() => { fetchQuotes(); }, [fetchQuotes]);

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  useEffect(() => {
    if (searchParams.get("action") !== "create" && searchParams.get("create") !== "1") {
      return;
    }
    if (canCreateQuotes) {
      setCurrentQuote(null);
      setIsFormOpen(true);
      return;
    }

    setIsFormOpen(false);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("action");
    nextParams.delete("create");
    setSearchParams(nextParams, { replace: true });
  }, [canCreateQuotes, searchParams, setSearchParams]);

  useEffect(() => {
    const requestedQuoteId = searchParams.get("quoteId");
    if (!canViewQuotes || !requestedQuoteId || quotes.length === 0) {
      return;
    }

    const requestedQuote = quotes.find((quote) => quote.id === requestedQuoteId);
    if (requestedQuote) {
      setCurrentQuote(requestedQuote);
      setIsDetailOpen(true);
    }
  }, [canViewQuotes, quotes, searchParams]);

  useEffect(() => {
    const canKeepFormOpen = currentQuote ? canUpdateQuotes : canCreateQuotes;
    if (isFormOpen && !canKeepFormOpen) {
      setIsFormOpen(false);
      setCurrentQuote(null);
    }
    if (isDetailOpen && !canViewQuotes) {
      setIsDetailOpen(false);
      setCurrentQuote(null);
    }
    if (deleteQuoteId && !canDeleteQuotes) {
      setDeleteQuoteId(null);
    }
    if (!canSelectQuotes && selectedQuotes.size > 0) {
      setSelectedQuotes(new Set());
    }
  }, [canCreateQuotes, canDeleteQuotes, canSelectQuotes, canUpdateQuotes, canViewQuotes, currentQuote, deleteQuoteId, isDetailOpen, isFormOpen, selectedQuotes.size]);

  const closeQuoteForm = () => {
    setIsFormOpen(false);
    setCurrentQuote(null);
    if (searchParams.get("action") === "create" || searchParams.get("create") === "1") {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("action");
      nextParams.delete("create");
      nextParams.delete("dealId");
      setSearchParams(nextParams, { replace: true });
    }
  };

  const closeQuoteDetail = () => {
    setIsDetailOpen(false);
    if (searchParams.get("quoteId")) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("quoteId");
      setSearchParams(nextParams, { replace: true });
    }
  };

  // Stats
  const stats = useMemo(() => {
    const totalValue = quotes.reduce((s, q) => s + q.total, 0);
    const activeValue = quotes
      .filter(q => !isRejectedQuote(q.status) && q.status !== "expired" && !(isExpired(q.validUntil, q.status) && !isSignedQuote(q.status)))
      .reduce((s, q) => s + q.total, 0);
    const acceptedValue = quotes.filter(q => isSignedQuote(q.status)).reduce((s, q) => s + q.total, 0);
    const pendingValue = quotes.filter(q => ["draft", "sent", "viewed"].includes(q.status)).reduce((s, q) => s + q.total, 0);
    const conversionRate = quotes.length > 0 ? Math.round(((quotes.filter(q => isSignedQuote(q.status)).length) / quotes.length) * 100) : 0;
    const avgValue = quotes.length > 0 ? totalValue / quotes.length : 0;
    const expiringSoonCount = quotes.filter(q => {
      const d = getDaysUntilExpiry(q.validUntil);
      return d !== null && d >= 0 && d <= 7 && !isSignedQuote(q.status) && !isRejectedQuote(q.status) && q.status !== "expired";
    }).length;
    return { totalValue, activeValue, acceptedValue, pendingValue, conversionRate, avgValue, expiringSoonCount, totalCount: quotes.length };
  }, [quotes]);
  const failedInitialLoad = loadError && quotes.length === 0;

  // AI Insights
  const aiInsights = useMemo(() => getAiInsights(quotes).filter(i => !dismissedInsights.includes(i.id)), [quotes, dismissedInsights]);

  // Filtered quotes
  const filteredQuotes = useMemo(() => {
    let result = [...quotes];
    const activeStatusFilter = isMobile ? mobileStatusTab : statusFilter;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      result = result.filter(qt => qt.quoteNumber.toLowerCase().includes(q) || qt.title.toLowerCase().includes(q) || qt.clientName.toLowerCase().includes(q));
    }
    if (activeStatusFilter !== "all") {
      result = result.filter((qt) => {
        if (activeStatusFilter === "accepted") {
          return isSignedQuote(qt.status);
        }
        if (activeStatusFilter === "expired") {
          // Match the "Expired" chip: stored EXPIRED status or an open proposal past its valid-until date.
          return qt.status === "expired"
            || (isExpired(qt.validUntil, qt.status) && !isSignedQuote(qt.status) && !isRejectedQuote(qt.status));
        }
        return qt.status === activeStatusFilter;
      });
    }
    if (dateFilter !== "all") {
      const now = new Date();
      result = result.filter(qt => {
        const created = new Date(qt.createdAt);
        const diff = (now.getTime() - created.getTime()) / 86400000;
        if (dateFilter === "today") return diff < 1;
        if (dateFilter === "week") return diff < 7;
        if (dateFilter === "month") return diff < 30;
        if (dateFilter === "quarter") return diff < 90;
        if (dateFilter === "year") return diff < 365;
        return true;
      });
    }
    return result;
  }, [dateFilter, isMobile, mobileStatusTab, quotes, searchQuery, statusFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [dateFilter, mobileStatusTab, searchQuery, statusFilter]);

  // Bulk actions must only act on rows the user can see.
  useEffect(() => {
    setSelectedQuotes((current) => current.size ? new Set() : current);
  }, [currentPage, dateFilter, mobileStatusTab, searchQuery, statusFilter, viewMode]);

  const totalPages = Math.ceil(filteredQuotes.length / itemsPerPage);
  const paginatedQuotes = filteredQuotes.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  // Handlers
  const showPermissionDenied = useCallback((action: string) => {
    toast({
      title: "Permission required",
      description: `You do not have permission to ${action}.`,
      variant: "destructive",
    });
  }, [toast]);

  const openCreateQuote = () => {
    if (!canCreateQuotes) {
      showPermissionDenied("create proposals");
      return;
    }
    setCurrentQuote(null);
    setIsFormOpen(true);
  };

  /* Shell top bar "New Proposal" */
  useEffect(() => {
    const onCreate = () => {
      if (!canCreateQuotes) {
        showPermissionDenied("create proposals");
        return;
      }
      setCurrentQuote(null);
      setIsFormOpen(true);
    };
    window.addEventListener("zodo:proposals-create", onCreate);
    return () => window.removeEventListener("zodo:proposals-create", onCreate);
  }, [canCreateQuotes, showPermissionDenied]);

  const openEditQuote = (quote: Quote) => {
    if (!canUpdateQuotes) {
      showPermissionDenied("edit proposals");
      return;
    }
    setCurrentQuote(quote);
    setIsFormOpen(true);
  };

  const requestQuoteDelete = (quoteId: string) => {
    if (!canDeleteQuotes) {
      showPermissionDenied("delete proposals");
      return;
    }
    setDeleteQuoteId(quoteId);
  };

  const handleCreateQuote = async (data: QuoteMutation) => {
    if (!canCreateQuotes) {
      showPermissionDenied("create proposals");
      return false;
    }
    try {
      const apiPayload: Record<string, unknown> = { ...buildQuoteMutationPayload(data), contactId: data.contactId || null };
      await createQuote(apiPayload);
      toast({ title: "Proposal Created", description: "New proposal has been created successfully." });
      await fetchQuotes();
      return true;
    } catch (err) {
      console.error("Failed to create proposal:", err);
      toast({ title: "Error", description: apiErrorMessage(err, "Failed to create proposal"), variant: "destructive" });
      return false;
    }
  };

  const handleEditQuote = async (data: QuoteMutation) => {
    if (!canUpdateQuotes) {
      showPermissionDenied("edit proposals");
      return false;
    }
    if (!currentQuote) return false;
    try {
      const apiPayload: Record<string, unknown> = { ...buildQuoteMutationPayload(data, data.validUntil), contactId: data.contactId || null };
      await updateQuote(currentQuote.id, apiPayload);
      toast({ title: "Proposal Updated", description: `${currentQuote.quoteNumber} has been updated.` });
      await fetchQuotes();
      return true;
    } catch (err) {
      console.error("Failed to update proposal:", err);
      toast({ title: "Error", description: apiErrorMessage(err, "Failed to update proposal"), variant: "destructive" });
      return false;
    }
  };

  const handleDeleteQuote = async () => {
    if (!canDeleteQuotes) {
      setDeleteQuoteId(null);
      showPermissionDenied("delete proposals");
      return;
    }
    if (!deleteQuoteId) return;
    const qt = quotes.find(q => q.id === deleteQuoteId);
    try {
      await deleteQuoteApi(deleteQuoteId);
      setQuotes(prev => prev.filter(q => q.id !== deleteQuoteId));
      setDeleteQuoteId(null);
      setIsDetailOpen(false);
      toast({ title: "Proposal Deleted", description: `${qt?.quoteNumber || "Proposal"} has been deleted.` });
    } catch (err) {
      console.error("Failed to delete proposal:", err);
      toast({ title: "Error", description: apiErrorMessage(err, "Failed to delete proposal"), variant: "destructive" });
    }
  };

  /** Ask before emailing the customer; the actual send happens in confirmSend. */
  const handleSendQuote = (quoteId: string) => {
    if (!canUpdateQuotes) {
      showPermissionDenied("send proposals");
      return;
    }
    if (sendingQuoteIds.has(quoteId)) return;
    const quote = quotes.find(q => q.id === quoteId);
    setSendConfirm({ ids: [quoteId], label: quote?.quoteNumber || "this proposal", recipient: quote?.clientEmail || undefined });
  };

  const sendOne = async (quoteId: string) => {
    if (sendingQuoteIds.has(quoteId)) return;
    setSendingQuoteIds((current) => new Set(current).add(quoteId));
    try {
      await sendQuoteEmail(quoteId);
      await fetchQuotes();
      toast({ title: "Signature Request Sent", description: "Proposal link has been emailed to the recipient." });
    } catch (err) {
      console.error("Failed to send proposal:", err);
      toast({ title: "Error", description: apiErrorMessage(err, "Failed to send signature request"), variant: "destructive" });
    } finally {
      setSendingQuoteIds((current) => { const next = new Set(current); next.delete(quoteId); return next; });
    }
  };

  const handleConvertToJob = async (quoteId: string) => {
    if (!canCreateDeals) {
      showPermissionDenied("create deals");
      return;
    }
    if (convertingId) return;
    setConvertingId(quoteId);
    try {
      const project = await createProjectFromQuote(quoteId);
      setQuotes(prev => prev.map(q => q.id === quoteId ? { ...q, linkedProjectId: project.id } : q));
      toast({ title: "Converted to Deal", description: "Signed proposal has been converted into a deal." });
      navigate(`/deals?dealId=${project.id}`);
    } catch (err) {
      console.error("Failed to convert proposal into deal:", err);
      toast({ title: "Error", description: apiErrorMessage(err, "Failed to convert proposal into a deal"), variant: "destructive" });
    } finally {
      setConvertingId(null);
    }
  };

  const handleDownloadQuotePdf = async (quote: Quote) => {
    if (!canViewQuotes) {
      showPermissionDenied("download proposals");
      return;
    }
    try {
      const blob = await downloadQuotePdf(quote.id);
      downloadBlob(blob, `${quote.quoteNumber || "proposal"}.pdf`);
      toast({ title: "PDF Downloaded", description: `${quote.quoteNumber} is ready.` });
    } catch (err) {
      console.error("Failed to download proposal PDF:", err);
      toast({ title: "Error", description: apiErrorMessage(err, "Failed to download proposal PDF"), variant: "destructive" });
    }
  };

  const handlePrintQuotePdf = async (quote: Quote) => {
    if (!canViewQuotes) {
      showPermissionDenied("print proposals");
      return;
    }
    try {
      const blob = await downloadQuotePdf(quote.id);
      const url = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
      const frame = document.createElement("iframe");
      frame.style.position = "fixed";
      frame.style.width = "0";
      frame.style.height = "0";
      frame.style.border = "0";
      frame.title = `Print ${quote.quoteNumber}`;
      frame.src = url;
      frame.onload = () => {
        try {
          frame.contentWindow?.focus();
          frame.contentWindow?.print();
        } catch {
          window.open(url, "_blank", "noopener");
        }
        window.setTimeout(() => { frame.remove(); URL.revokeObjectURL(url); }, 60000);
      };
      document.body.appendChild(frame);
    } catch (err) {
      console.error("Failed to print proposal PDF:", err);
      toast({ title: "Error", description: apiErrorMessage(err, "Failed to load proposal PDF for printing"), variant: "destructive" });
    }
  };

  const handleDuplicate = async (quoteId: string) => {
    if (!canCreateQuotes) {
      showPermissionDenied("duplicate proposals");
      return;
    }
    const original = quotes.find(q => q.id === quoteId);
    if (!original || duplicatingId) return;
    setDuplicatingId(quoteId);
    try {
      const apiPayload: Record<string, unknown> = {
        ...buildQuoteMutationPayload(
          original,
          new Date(Date.now() + 30 * 86400000).toISOString(),
        ),
        contactId: (original as LinkedQuote).contactId || null,
      };
      await createQuote(apiPayload);
      toast({ title: "Proposal Duplicated", description: `New proposal created from ${original.quoteNumber}.` });
      await fetchQuotes();
    } catch (err) {
      console.error("Failed to duplicate proposal:", err);
      toast({ title: "Error", description: apiErrorMessage(err, "Failed to duplicate proposal"), variant: "destructive" });
    } finally {
      setDuplicatingId(null);
    }
  };

  const handleBulkDelete = async () => {
    if (!canDeleteQuotes) {
      showPermissionDenied("delete proposals");
      return;
    }
    try {
      const ids = Array.from(selectedQuotes);
      const results = await Promise.allSettled(ids.map(id => deleteQuoteApi(id)));
      const failed = countRejectedOperations(results);
      const deletedIds = new Set(ids.filter((_, index) => results[index].status === "fulfilled"));
      setQuotes(prev => prev.filter(q => !deletedIds.has(q.id)));
      toast({
        title: failed ? "Some proposals were not deleted" : "Proposals Deleted",
        description: failed
          ? `${deletedIds.size} deleted, ${failed} failed. Review your permissions and try again.`
          : `${deletedIds.size} proposals deleted.`,
        variant: failed ? "destructive" : "default",
      });
      setSelectedQuotes(new Set(ids.filter((_, index) => results[index].status === "rejected")));
    } catch (err) {
      console.error("Failed to bulk delete:", err);
      toast({ title: "Error", description: "Failed to delete some proposals", variant: "destructive" });
    }
  };

  const handleBulkSend = async () => {
    if (!canUpdateQuotes) {
      showPermissionDenied("send proposals");
      return;
    }
    const sendableIds = Array.from(selectedQuotes).filter(id => canSendForSignature(quotes.find(q => q.id === id)?.status));
    if (sendableIds.length === 0) {
      toast({ title: "Nothing to send", description: "Signed or expired proposals cannot be sent for signature.", variant: "destructive" });
      return;
    }
    setSendConfirm({ ids: sendableIds, label: `${sendableIds.length} proposal${sendableIds.length === 1 ? "" : "s"}`, bulk: true });
  };

  const sendMany = async (sendableIds: string[]) => {
    if (sendableIds.some((id) => sendingQuoteIds.has(id))) return;
    setSendingQuoteIds((current) => new Set([...current, ...sendableIds]));
    try {
      const results = await Promise.allSettled(sendableIds.map(id => sendQuoteEmail(id)));
      const failed = countRejectedOperations(results);
      await fetchQuotes();
      toast({
        title: failed ? "Some proposals were not sent" : "Signature Requests Sent",
        description: failed
          ? `${sendableIds.length - failed} sent, ${failed} failed. Check recipient email and tenant mail settings.`
          : "Selected proposals have been sent for signature.",
        variant: failed ? "destructive" : "default",
      });
      setSelectedQuotes(new Set(sendableIds.filter((_, index) => results[index].status === "rejected")));
    } catch (err) {
      console.error("Failed to bulk send:", err);
      toast({ title: "Error", description: "Failed to send some signature requests", variant: "destructive" });
    } finally {
      setSendingQuoteIds((current) => { const next = new Set(current); sendableIds.forEach((id) => next.delete(id)); return next; });
    }
  };

  const confirmSend = () => {
    if (!sendConfirm) return;
    const { ids, bulk } = sendConfirm;
    setSendConfirm(null);
    if (bulk) void sendMany(ids);
    else void sendOne(ids[0]);
  };

  const handleExport = () => {
    if (!canViewQuotes) {
      showPermissionDenied("export proposals");
      return;
    }
    const data = filteredQuotes.map((quote) => ({
      "Proposal #": quote.quoteNumber,
      Recipient: quote.leadId ? quote.leadName || quote.clientName : quote.clientName,
      Status: quote.status,
      "Valid Until": formatDate(quote.validUntil),
      Total: quote.total,
    }));

    if (data.length === 0) {
      toast({ title: "Nothing to export", description: "No proposals match the current filters." });
      return;
    }

    const csv = [
      Object.keys(data[0]).map(csvCell).join(","),
      ...data.map((row) => Object.values(row).map(csvCell).join(",")),
    ].join("\n");

    downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), "proposals.csv");

    toast({ title: "Exported", description: "Proposals exported to CSV successfully." });
  };

  const handleCreateContract = (quote: Quote) => {
    if (!canCreateContracts) {
      showPermissionDenied("create contracts");
      return;
    }
    if (!quote.linkedProjectId) return;
    const params = new URLSearchParams({ dealId: quote.linkedProjectId, quoteId: quote.id });
    navigate(`/contracts/new?${params}`);
  };

  const handleCreateInvoice = (quote: Quote) => {
    if (!canCreateInvoices) {
      showPermissionDenied("create invoices");
      return;
    }
    if (!quote.linkedProjectId) return;
    const params = new URLSearchParams({ dealId: quote.linkedProjectId, quoteId: quote.id });
    navigate(`/invoice/create?${params}`);
  };

  const handleMobileQuickAction = (quote: Quote) => {
    if (canUpdateQuotes && canSendForSignature(quote.status)) {
      handleSendQuote(quote.id);
      return;
    }
    if (canCreateDeals && isSignedQuote(quote.status) && !quote.linkedProjectId) {
      handleConvertToJob(quote.id);
      return;
    }
    setCurrentQuote(quote);
    setIsDetailOpen(true);
  };

  const toggleSelectAll = (checked: boolean) => {
    if (!canSelectQuotes) {
      setSelectedQuotes(new Set());
      return;
    }
    if (checked) setSelectedQuotes(new Set(paginatedQuotes.map(q => q.id)));
    else setSelectedQuotes(new Set());
  };

  const insightTone: Record<string, string> = { warning: "warn", success: "ok", info: "info", danger: "danger" };
  const insightIcon: Record<string, string> = { warning: "info", success: "checkCircle", info: "zap", danger: "close" };
  const showingFrom = filteredQuotes.length === 0 ? 0 : (currentPage - 1) * itemsPerPage + 1;
  const showingTo = Math.min(currentPage * itemsPerPage, filteredQuotes.length);
  const pager = (
    <div className="pager">
      <span>Showing <b>{showingFrom}-{showingTo}</b> of <b>{filteredQuotes.length}</b></span>
      {totalPages > 1 && (
        <div className="pager-btns">
          <Button variant="outline" size="sm" disabled={currentPage === 1} onClick={() => setCurrentPage((page) => Math.max(1, page - 1))} aria-label="Previous page">
            <Icon name="chevLeft" size={15} />
          </Button>
          {!isMobile && pagerItems(currentPage, totalPages).map((item, index) => item === "gap" ? (
            <span key={`gap-${index}`} className="muted" aria-hidden="true">…</span>
          ) : (
            <Button key={item} variant={currentPage === item ? "default" : "outline"} size="sm" onClick={() => setCurrentPage(item)} aria-current={currentPage === item ? "page" : undefined}>
              {item}
            </Button>
          ))}
          <Button variant="outline" size="sm" disabled={currentPage === totalPages} onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))} aria-label="Next page">
            <Icon name="chevRight" size={15} />
          </Button>
        </div>
      )}
    </div>
  );

  return (
    <>
    <div
      className="fin-ptr"
      onTouchStart={isMobile ? handlers.onTouchStart : undefined}
      onTouchMove={isMobile ? handlers.onTouchMove : undefined}
      onTouchEnd={isMobile ? handlers.onTouchEnd : undefined}
    >
      <FinPage>
          <PullToRefreshIndicator pullDistance={pullDistance} isRefreshing={isRefreshing} />

          {isOffline && (
            <div role="status" className="fin-alert warn">
              <Icon name="info" size={16} />
              <span>You&apos;re offline. Showing the latest loaded proposals until the connection comes back.</span>
            </div>
          )}

          <FinHead
            page="/proposals"
            sub={failedInitialLoad ? "Proposal data is unavailable." : `${stats.totalCount} proposals connected to your sales pipeline with ${formatCurrency(stats.activeValue)} in active value.`}
          >
            <Button variant="outline" onClick={() => fetchQuotes()} disabled={loading}>
              <Icon name="refresh" size={16} className={loading ? "fin-spin" : undefined} />Refresh
            </Button>
            {isMobile ? (
              <Button variant="outline" size="icon" onClick={() => setFiltersOpen(true)} aria-label="Filter proposals">
                <Icon name="filter" size={16} />
              </Button>
            ) : (
              <>
                <Button variant="outline" onClick={handleExport}>
                  <Icon name="download" size={16} />Export
                </Button>
                {canCreateQuotes && (
                  <Button onClick={openCreateQuote}>
                    <Icon name="plus" size={16} stroke={2.4} />New Proposal
                  </Button>
                )}
              </>
            )}
          </FinHead>

          {loadError && (
            <div role="alert" className="fin-alert danger fin-alert-row">
              <span>Proposals could not be loaded. {quotes.length ? "Showing the last loaded records." : "Records and totals are unavailable."}</span>
              <Button variant="outline" size="sm" onClick={() => void fetchQuotes()}>Retry</Button>
            </div>
          )}

          {/* AI Insights — derived from the loaded proposals */}
          {aiInsights.length > 0 && (
            <FinCard title={<><Icon name="sparkle" size={16} /> AI Insights</>} className="fin-insights">
              <div className="fin-insight-grid">
                {aiInsights.map(insight => (
                  <div key={insight.id} className={cn("fin-alert", insightTone[insight.type])}>
                    <Icon name={insightIcon[insight.type] ?? "info"} size={16} />
                    <div className="fin-insight-text">
                      <strong>{insight.title}</strong>
                      <span>{insight.message}</span>
                    </div>
                    <Button variant="ghost" size="icon" onClick={() => setDismissedInsights(p => [...p, insight.id])} aria-label={`Dismiss ${insight.title}`}>
                      <Icon name="close" size={13} stroke={2.4} />
                    </Button>
                  </div>
                ))}
              </div>
            </FinCard>
          )}

          {/* KPI strip (template Contacts `.ct-kpis`) */}
          {!failedInitialLoad && (
            <FinKpis
              tiles={[
                { id: "pipeline", label: "Total Pipeline", value: stats.totalValue, format: formatCurrency, icon: "dollar", tone: "var(--accent)", note: `${stats.totalCount} proposals` },
                { id: "signed", label: "Signed Value", value: stats.acceptedValue, format: formatCurrency, icon: "checkCircle", tone: "var(--green)", note: "Contracts ready to convert" },
                { id: "pending", label: "Pending", value: stats.pendingValue, format: formatCurrency, icon: "clock", tone: "var(--amber)", note: "Awaiting response" },
                { id: "win", label: "Win Rate", value: `${stats.conversionRate}%`, ring: Math.max(0, Math.min(1, Number(stats.conversionRate) / 100)), ringLabel: `${stats.conversionRate}%`, tone: "var(--teal)", note: "Conversion rate" },
                { id: "avg", label: "Avg. Value", value: stats.avgValue, format: formatCurrency, icon: "trend", tone: "var(--blue)", note: "Per proposal" },
                { id: "expiring", label: "Expiring Soon", value: stats.expiringSoonCount, icon: "calendar", tone: "var(--red)", note: "Within 7 days" },
              ]}
            />
          )}

          {isMobile ? (
            <>
              <FinCard className="ct-table-card">
                <FinToolbar>
                  <FinSearch value={searchQuery} onChange={setSearchQuery} placeholder="Search proposals..." className="grow" />
                  <Button type="button" variant="outline" onClick={() => setFiltersOpen(true)}>
                    <Icon name="filter" size={16} />Filter
                  </Button>
                </FinToolbar>
                <div className="fin-filters">
                  <Tabs value={mobileStatusTab} onValueChange={(value) => setMobileStatusTab(value as (typeof mobileQuoteTabs)[number]["value"])}>
                    <TabsList className="fin-tabs">
                      {mobileQuoteTabs.map((tab) => (
                        <TabsTrigger key={tab.value} value={tab.value}>
                          {tab.label}
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  </Tabs>
                  <p className="muted fin-hint">
                    {canDeleteQuotes
                      ? "Swipe right to view, swipe left to delete, and long press a proposal to start multi-select."
                      : "Tap a proposal to view its details."}
                  </p>
                </div>

                {canSelectQuotes && selectedQuotes.size > 0 && (
                  <div className="bulkbar">
                    <span className="grow">{selectedQuotes.size} selected</span>
                    {canUpdateQuotes && (
                      <Button size="sm" onClick={handleBulkSend}>
                        <Icon name="send" size={14} />Send
                      </Button>
                    )}
                    {canDeleteQuotes && (
                      <Button size="sm" variant="destructive" onClick={() => setBulkDeleteOpen(true)}>
                        <Icon name="trash" size={14} />Delete
                      </Button>
                    )}
                  </div>
                )}

                {loading ? (
                  <FinLoading label="Loading proposals..." />
                ) : failedInitialLoad ? null : filteredQuotes.length === 0 ? (
                  (searchQuery || mobileStatusTab !== "all" || dateFilter !== "all") ? (
                    <FinEmpty icon="file" title="No matching proposals" body="Try a different search or clear the filters."
                      action={<Button variant="outline" size="sm" onClick={() => { setSearchQuery(""); setMobileStatusTab("all"); setDateFilter("all"); }}>Clear filters</Button>} />
                  ) : (
                    <FinEmpty icon="file" title="No proposals found" body={canCreateQuotes ? "Create a proposal to start building your pipeline." : "No proposals are available to view."} />
                  )
                ) : (
                  <div className="fin-m-list">
                    {paginatedQuotes.map((quote) => {
                      const isSelected = selectedQuotes.has(quote.id);
                      const card = (
                        <MobileQuoteCard
                          quote={quote}
                          isSelected={isSelected}
                          onTap={() => { setCurrentQuote(quote); setIsDetailOpen(true); }}
                          onQuickAction={() => handleMobileQuickAction(quote)}
                          permissions={actionPermissions}
                        />
                      );
                      return canDeleteQuotes ? (
                        <SwipeActionCard
                          key={quote.id}
                          onView={() => { setCurrentQuote(quote); setIsDetailOpen(true); }}
                          onDelete={() => requestQuoteDelete(quote.id)}
                          onLongPress={canSelectQuotes ? () => {
                            const nextSelection = new Set(selectedQuotes);
                            if (isSelected) nextSelection.delete(quote.id);
                            else nextSelection.add(quote.id);
                            setSelectedQuotes(nextSelection);
                          } : undefined}
                          primaryLabel="View"
                          secondaryLabel="Delete"
                        >
                          {card}
                        </SwipeActionCard>
                      ) : (
                        <div key={quote.id}>{card}</div>
                      );
                    })}
                  </div>
                )}

                {!failedInitialLoad && pager}
              </FinCard>

              {canCreateQuotes && (
                <Button
                  type="button"
                  size="icon"
                  onClick={openCreateQuote}
                  aria-label="Create proposal"
                  className="mobile-create-fab fin-fab"
                >
                  <Icon name="plus" size={22} stroke={2.4} />
                </Button>
              )}
            </>
          ) : (
          <FinCard className="ct-table-card">
            <FinToolbar>
              <FinSearch value={searchQuery} onChange={(value) => { setSearchQuery(value); setCurrentPage(1); }} placeholder="Search proposals..." />
              <span className="grow" />
              <Select value={statusFilter} onValueChange={v => { setStatusFilter(v); setCurrentPage(1); }}>
                <SelectTrigger className="w-[160px]" aria-label="Filter by status"><SelectValue /></SelectTrigger>
                <SelectContent>{quoteStatusOptions.map(opt => (
                  <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                ))}</SelectContent>
              </Select>
              <Select value={dateFilter} onValueChange={v => { setDateFilter(v); setCurrentPage(1); }}>
                <SelectTrigger className="w-[140px]" aria-label="Filter by date"><SelectValue /></SelectTrigger>
                <SelectContent>{dateFilterOptions.map(opt => (
                  <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                ))}</SelectContent>
              </Select>
              <Segmented
                size="sm"
                iconOnly
                label="View"
                value={viewMode}
                onChange={(value: "list" | "grid") => setViewMode(value)}
                items={[
                  { value: "list", label: "List view", icon: "list" },
                  { value: "grid", label: "Grid view", icon: "grid" },
                ]}
              />
            </FinToolbar>

            {canSelectQuotes && selectedQuotes.size > 0 && (
              <div className="bulkbar">
                <span className="grow">{selectedQuotes.size} selected</span>
                {canUpdateQuotes && (
                  <Button size="sm" variant="outline" onClick={handleBulkSend}>
                    <Icon name="send" size={14} />Send for Signature
                  </Button>
                )}
                {canDeleteQuotes && (
                  <Button size="sm" variant="destructive" onClick={() => setBulkDeleteOpen(true)}>
                    <Icon name="trash" size={14} />Delete Selected
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => setSelectedQuotes(new Set())}>
                  Clear Selection
                </Button>
              </div>
            )}

            {loading ? (
              <FinLoading label="Loading proposals..." />
            ) : failedInitialLoad ? null : filteredQuotes.length === 0 ? (
              <FinEmpty
                icon="file"
                title="No proposals found"
                body={canCreateQuotes ? "Create your first proposal to get started" : "No proposals are available to view."}
                action={canCreateQuotes ? (
                  <Button onClick={openCreateQuote}>
                    <Icon name="plus" size={16} stroke={2.4} />Create Proposal
                  </Button>
                ) : null}
              />
            ) : viewMode === "list" ? (
              <>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th className="td-menu">
                          {canSelectQuotes && (
                            <Checkbox checked={paginatedQuotes.length > 0 && paginatedQuotes.every(q => selectedQuotes.has(q.id))}
                              onCheckedChange={toggleSelectAll}
                              aria-label="Select all proposals on this page" />
                          )}
                        </th>
                        <th>Proposal</th>
                        <th>Account / Lead</th>
                        <th>Valid Until</th>
                        <th>Status</th>
                        <th className="num">Amount</th>
                        <th className="num">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      <AnimatePresence>
                        {paginatedQuotes.map(q => (
                          <QuoteRow key={q.id} quote={q}
                            isSelected={selectedQuotes.has(q.id)}
                            onSelect={c => { const s = new Set(selectedQuotes); if (c) s.add(q.id); else s.delete(q.id); setSelectedQuotes(s); }}
                            onView={() => { setCurrentQuote(q); setIsDetailOpen(true); }}
                            onEdit={() => openEditQuote(q)}
                            onDelete={() => requestQuoteDelete(q.id)}
                            onSend={() => handleSendQuote(q.id)}
                            onDuplicate={() => handleDuplicate(q.id)}
                            onConvert={() => handleConvertToJob(q.id)}
                            onDownload={() => handleDownloadQuotePdf(q)}
                            onPrint={() => handlePrintQuotePdf(q)}
                            permissions={actionPermissions} />
                        ))}
                      </AnimatePresence>
                    </tbody>
                  </table>
                </div>
                {pager}
              </>
            ) : (
              <>
                <div className="co-grid">
                  {paginatedQuotes.map(q => (
                    <QuoteCard key={q.id} quote={q}
                      isSelected={selectedQuotes.has(q.id)}
                      onSelect={c => { const s = new Set(selectedQuotes); if (c) s.add(q.id); else s.delete(q.id); setSelectedQuotes(s); }}
                      onView={() => { setCurrentQuote(q); setIsDetailOpen(true); }}
                      onEdit={() => openEditQuote(q)}
                      onDelete={() => requestQuoteDelete(q.id)}
                      onSend={() => handleSendQuote(q.id)}
                      onConvert={() => handleConvertToJob(q.id)}
                      onDownload={() => handleDownloadQuotePdf(q)}
                      permissions={actionPermissions} />
                  ))}
                </div>
                {pager}
              </>
            )}
          </FinCard>
          )}

          <Drawer open={isMobile && filtersOpen} onOpenChange={setFiltersOpen}>
            <DrawerContent className="max-h-[85dvh] rounded-t-[24px] border-none bg-card px-0">
              <DrawerHeader className="px-5 pb-2 text-left">
                <DrawerTitle className="text-foreground">Filter Proposals</DrawerTitle>
                <DrawerDescription>
                  Refine the mobile proposals list by date range or export the current results.
                </DrawerDescription>
              </DrawerHeader>
              <div className="space-y-5 px-5 pb-6 pt-2">
                <div className="space-y-2">
                  <label className="text-sm font-medium text-muted-foreground">Date range</label>
                  <Select value={dateFilter} onValueChange={setDateFilter}>
                    <SelectTrigger className="h-11 rounded-xl border-border">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl">
                      {dateFilterOptions.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium text-muted-foreground">Export</label>
                  <Button type="button" variant="outline" onClick={handleExport} className="h-11 w-full rounded-xl border-border">
                    <Download size={16} className="mr-2" />
                    Export current results
                  </Button>
                </div>
              </div>
              <DrawerFooter className="border-t border-border bg-card px-5 pb-6 pt-4">
                <Button type="button" variant="outline" className="h-11 rounded-xl" onClick={() => { setDateFilter("all"); setFiltersOpen(false); }}>
                  Clear filters
                </Button>
                <Button type="button" className="h-11 rounded-xl bg-primary text-primary-foreground hover:bg-brand-active" onClick={() => setFiltersOpen(false)}>
                  Apply
                </Button>
              </DrawerFooter>
            </DrawerContent>
          </Drawer>
      </FinPage>
    </div>

      {/* Dialogs */}
      <QuoteFormDialog isOpen={isFormOpen && (currentQuote ? canUpdateQuotes : canCreateQuotes)} onClose={closeQuoteForm}
        quote={currentQuote} initialDealId={searchParams.get('dealId')} onSubmit={currentQuote ? handleEditQuote : handleCreateQuote} />

      <QuoteDetailDialog isOpen={isDetailOpen && canViewQuotes} onClose={closeQuoteDetail} quote={currentQuote}
        onEdit={() => { if (currentQuote) { setIsDetailOpen(false); openEditQuote(currentQuote); } }}
        onDelete={() => { if (currentQuote) { setIsDetailOpen(false); requestQuoteDelete(currentQuote.id); } }}
        onSend={() => { if (currentQuote) handleSendQuote(currentQuote.id); }}
        busy={{ sending: Boolean(currentQuote && sendingQuoteIds.has(currentQuote.id)), converting: Boolean(currentQuote && convertingId === currentQuote.id) }}
        onConvert={() => { if (currentQuote) handleConvertToJob(currentQuote.id); }}
        onDownload={() => { if (currentQuote) handleDownloadQuotePdf(currentQuote); }}
        onCreateContract={() => { if (currentQuote) handleCreateContract(currentQuote); }}
        onCreateInvoice={() => { if (currentQuote) handleCreateInvoice(currentQuote); }}
        onViewDeal={(dealId) => { closeQuoteDetail(); navigate(`/deals?dealId=${encodeURIComponent(dealId)}`); }}
        permissions={actionPermissions} />

      <AlertDialog open={!!sendConfirm} onOpenChange={(open) => { if (!open) setSendConfirm(null); }}>
        <AlertDialogContent className="rounded-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Send {sendConfirm?.label} for signature?</AlertDialogTitle>
            <AlertDialogDescription>
              {!sendConfirm?.bulk
                ? `The signing link will be emailed to ${sendConfirm?.recipient || "the proposal recipient"}.`
                : "A signing link will be emailed to the recipient of each selected proposal."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-md">Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmSend} className="rounded-md">Send</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={canDeleteQuotes && !!deleteQuoteId} onOpenChange={() => setDeleteQuoteId(null)}>
        <AlertDialogContent className="rounded-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Proposal</AlertDialogTitle>
            <AlertDialogDescription>Are you sure you want to delete this proposal? This action cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-md">Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteQuote} className="bg-destructive hover:bg-destructive rounded-md">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={canDeleteQuotes && bulkDeleteOpen && selectedQuotes.size > 0} onOpenChange={setBulkDeleteOpen}>
        <AlertDialogContent className="rounded-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {selectedQuotes.size} Proposal{selectedQuotes.size === 1 ? "" : "s"}</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete {selectedQuotes.size === 1 ? "this proposal" : `these ${selectedQuotes.size} proposals`}? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-md">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => { setBulkDeleteOpen(false); void handleBulkDelete(); }}
              className="bg-destructive hover:bg-destructive rounded-md"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export default QuotesPage;
