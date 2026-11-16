// src/pages/Quotes.tsx
import { useState, useMemo, useEffect, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
// import { Sidebar } from "@/components/Sidebar"; // Removed: global sidebar in App.tsx
import { Button } from "@/components/ui/button";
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
import { WorkspaceHero } from "@/components/crm/WorkspaceUi";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import {
  ListCardSkeleton,
  PullToRefreshIndicator,
  SwipeActionCard,
  usePullToRefresh,
} from "@/features/clients/components/responsive-helpers";
import { cn } from "@/lib/utils";
import {
  Plus, Search, Eye, Pencil, Trash2, MoreVertical, MoreHorizontal, Filter,
  LayoutGrid, List, ChevronDown, ChevronLeft, ChevronRight, Download, Upload,
  RefreshCw, X, Sparkles, Copy, Send, Mail, Printer, CheckCircle2, XCircle,
  AlertCircle, Clock3, FileText, DollarSign, TrendingUp, TrendingDown,
  ArrowUp, ArrowDown, Activity, Zap, FileDown, FilePlus, AlertTriangle,
  Hash, Calendar, CalendarDays, Target, Users, ArrowRight, FileStack,
  type LucideIcon,
} from "lucide-react";
import {
  Quote, QuoteItem, quoteStatusOptions, dateFilterOptions,
  getInitials, formatCurrency, formatDate, getRelativeTime, getDaysUntilExpiry,
  isExpired, getStatusConfig, getAiInsights, isSignedQuote, isRejectedQuote, canSendForSignature,
  buildQuoteMutationPayload, countRejectedOperations, getQuoteTaxRate,
} from "./quotes-data";
import {
  getQuotes, createQuote, updateQuote, deleteQuote as deleteQuoteApi,
  sendQuoteEmail, downloadQuotePdf, type QuoteEntity,
} from "@/features/quotes";
import { createProjectFromQuote } from "@/features/projects";
import { getDealById, getDeals, type ProjectEntity } from "@/features/projects/services/projects-service";
import { getClients, type ClientEntity } from "@/features/clients/services/clients-service";
import { getLeads, type LeadEntity } from "@/features/leads/services/leads-service";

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
const StatCard = ({ title, value, subtitle, icon: Icon, color, trend, delay = 0 }: {
  title: string; value: string | number; subtitle: string; icon: LucideIcon;
  color: "teal" | "gold" | "purple" | "green" | "red" | "blue"; trend?: { value: number; positive: boolean }; delay?: number;
}) => {
  const colorClasses: Record<string, { bg: string; light: string; text: string }> = {
    teal: { bg: "bg-primary", light: "bg-primary/10", text: "text-primary" },
    gold: { bg: "bg-warning", light: "bg-warning/10", text: "text-warning" },
    purple: { bg: "bg-primary", light: "bg-primary/10", text: "text-primary" },
    green: { bg: "bg-success", light: "bg-success/10", text: "text-success" },
    red: { bg: "bg-destructive", light: "bg-destructive/10", text: "text-destructive" },
    blue: { bg: "bg-primary", light: "bg-primary/10", text: "text-info" },
  };
  const colors = colorClasses[color];
  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay }}
      whileHover={{ y: -4 }}
      className="relative bg-card rounded-card p-[18px] border border-border hover:border-primary/30 hover:shadow-lg transition-all overflow-hidden group">
      <div className={cn("absolute -right-4 -top-4 w-20 h-20 rounded-full opacity-10 group-hover:opacity-20 transition-all", colors.bg)} />
      <div className="relative flex items-start justify-between">
        <div>
          <p className="text-sm text-muted-foreground mb-1">{title}</p>
          <div className="flex items-baseline gap-2">
            <p className="text-xl sm:text-2xl font-bold text-foreground">{value}</p>
            {trend && (
              <span className={cn("flex items-center text-xs font-semibold", trend.positive ? "text-success" : "text-destructive")}>
                {trend.positive ? <ArrowUp size={12} /> : <ArrowDown size={12} />}{trend.value}%
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-1">{subtitle}</p>
        </div>
        <div className={cn("w-10 h-10 rounded-md flex items-center justify-center", colors.light)}>
          <Icon size={18} className={colors.text} />
        </div>
      </div>
    </motion.div>
  );
};

// ============================================
// QUOTE ROW (Table View)
// ============================================
const QuoteRow = ({ quote, isSelected, onSelect, onView, onEdit, onDelete, onSend, onDuplicate, onConvert, onDownload, permissions }: {
  quote: Quote; isSelected: boolean; onSelect: (c: boolean) => void;
  onView: () => void; onEdit: () => void; onDelete: () => void;
  onSend: () => void; onDuplicate: () => void; onConvert: () => void; onDownload: () => void;
  permissions: QuoteActionPermissions;
}) => {
  const statusConfig = getStatusConfig(quote.status);
  const StatusIcon = statusConfig.icon;
  const expired = isExpired(quote.validUntil, quote.status);
  const daysLeft = getDaysUntilExpiry(quote.validUntil);

  return (
    <motion.tr initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className={cn("group hover:bg-background/80 transition-colors cursor-pointer border-b border-border last:border-0", isSelected && "bg-primary/5")}
      onClick={onView}>
      <td className="py-4 px-4" onClick={e => e.stopPropagation()}>
        {(permissions.update || permissions.delete) && (
          <Checkbox checked={isSelected} onCheckedChange={onSelect} aria-label={`Select ${quote.quoteNumber}`} className="border-border data-[state=checked]:bg-primary data-[state=checked]:border-primary" />
        )}
      </td>
      <td className="py-4 px-4">
        <div className="flex items-center gap-3">
          <div className={cn("w-10 h-10 rounded-md flex items-center justify-center", expired ? "bg-destructive" : "bg-primary/10")}>
            <FileStack size={18} className={expired ? "text-destructive" : "text-primary"} />
          </div>
          <div>
            <p className="font-semibold text-foreground group-hover:text-primary transition-colors">{quote.quoteNumber}</p>
            {quote.title && quote.title !== quote.quoteNumber && <p className="text-xs text-muted-foreground truncate max-w-[200px]">{quote.title}</p>}
          </div>
        </div>
      </td>
      <td className="py-4 px-4">
        <div className="flex items-center gap-3">
          <div className={cn("w-8 h-8 rounded-md flex items-center justify-center text-xs font-semibold",
            quote.leadId ? "bg-warning/10 text-warning" : "bg-subtle text-foreground")}>
            {getInitials(quote.leadId ? (quote.leadName || quote.clientName) : quote.clientName)}
          </div>
          <div>
            <p className="text-sm font-medium text-foreground">{quote.leadId ? (quote.leadName || quote.clientName) : quote.clientName}</p>
            <span className={cn("inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded-full mt-0.5",
              quote.leadId ? "bg-warning/10 text-warning" : "bg-primary/10 text-primary")}>
              {quote.leadId ? "Lead" : "Client"}
            </span>
          </div>
        </div>
      </td>
      <td className="py-4 px-4">
        <div className={cn("flex items-center gap-2", expired ? "text-destructive" : "text-muted-foreground")}>
          <CalendarDays size={14} className={expired ? "text-destructive" : "text-muted-foreground"} />
          <div>
            <p className="text-sm">{formatDate(quote.validUntil)}</p>
            {daysLeft !== null && !isSignedQuote(quote.status) && !isRejectedQuote(quote.status) && (
              <p className={cn("text-xs", expired ? "text-destructive font-semibold" : "text-muted-foreground")}>
                {expired ? `Expired ${Math.abs(daysLeft)} days ago` : daysLeft === 0 ? "Expires today" : `${daysLeft} days left`}
              </p>
            )}
          </div>
        </div>
      </td>
      <td className="py-4 px-4">
        <span className={cn("inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold",
          expired && !isSignedQuote(quote.status) && !isRejectedQuote(quote.status) ? "bg-warning text-warning" : statusConfig.bg,
          expired && !isSignedQuote(quote.status) && !isRejectedQuote(quote.status) ? "" : statusConfig.text)}>
          {expired && !isSignedQuote(quote.status) && !isRejectedQuote(quote.status) ? <AlertTriangle size={12} /> : <StatusIcon size={12} />}
          {expired && !isSignedQuote(quote.status) && !isRejectedQuote(quote.status) ? "Expired" : quote.status.charAt(0).toUpperCase() + quote.status.slice(1)}
        </span>
      </td>
      <td className="py-4 px-4 text-right">
        <p className="font-bold text-foreground">{formatCurrency(quote.total)}</p>
        <p className="text-xs text-muted-foreground">{quote.items.length} items</p>
      </td>
      <td className="py-4 px-4" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
          {permissions.update && canSendForSignature(quote.status) && (
            <motion.button whileHover={{ scale: 1.1 }} whileTap={{ scale: 0.9 }} onClick={onSend}
              className="p-2 rounded-md hover:bg-primary/10 text-primary transition-colors" title="Send for Signature" aria-label={`Send ${quote.quoteNumber} for signature`}>
              <Send size={16} />
            </motion.button>
          )}
          {permissions.createDeal && isSignedQuote(quote.status) && !quote.linkedProjectId && (
            <motion.button whileHover={{ scale: 1.1 }} whileTap={{ scale: 0.9 }} onClick={onConvert}
              className="p-2 rounded-md hover:bg-success text-success transition-colors" title="Convert to Deal" aria-label={`Convert ${quote.quoteNumber} to a deal`}>
              <ArrowRight size={16} />
            </motion.button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="p-2 rounded-md hover:bg-brand-hover text-muted-foreground transition-colors" aria-label={`Actions for ${quote.quoteNumber}`}><MoreVertical size={16} /></button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48 rounded-md">
              <DropdownMenuItem onClick={onView} className="rounded-md"><Eye size={14} className="mr-2" />View Proposal</DropdownMenuItem>
              {permissions.update && !isSignedQuote(quote.status) && <DropdownMenuItem onClick={onEdit} className="rounded-md"><Pencil size={14} className="mr-2" />Edit Proposal</DropdownMenuItem>}
              {permissions.create && <DropdownMenuItem onClick={onDuplicate} className="rounded-md"><Copy size={14} className="mr-2" />Duplicate</DropdownMenuItem>}
              {(permissions.update || permissions.create) && <DropdownMenuSeparator />}
              {permissions.update && canSendForSignature(quote.status) && <DropdownMenuItem onClick={onSend} className="rounded-md"><Send size={14} className="mr-2" />Send for Signature</DropdownMenuItem>}
              <DropdownMenuItem onClick={onDownload} className="rounded-md"><FileDown size={14} className="mr-2" />Download PDF</DropdownMenuItem>
              <DropdownMenuItem className="rounded-md"><Printer size={14} className="mr-2" />Print</DropdownMenuItem>
              {permissions.createDeal && isSignedQuote(quote.status) && !quote.linkedProjectId && (
                <><DropdownMenuSeparator /><DropdownMenuItem onClick={onConvert} className="rounded-md text-success"><ArrowRight size={14} className="mr-2" />Convert to Deal</DropdownMenuItem></>
              )}
              {permissions.delete && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="rounded-md text-destructive focus:text-destructive focus:bg-destructive" onClick={onDelete}>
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
  const statusConfig = getStatusConfig(quote.status);
  const StatusIcon = statusConfig.icon;
  const expired = isExpired(quote.validUntil, quote.status);
  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.9 }}
      whileHover={{ y: -4 }}
      className={cn("bg-card rounded-card border border-border overflow-hidden cursor-pointer group",
        "hover:border-primary/30 hover:shadow-lg transition-all",
        isSelected && "border-primary bg-primary/5", expired && "border-warning")}
      onClick={onView}>
      <div className={cn("h-1", expired ? "bg-warning" : statusConfig.dot)} />
      <div className="p-5">
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-3">
            {(permissions.update || permissions.delete) && (
              <Checkbox checked={isSelected} onCheckedChange={onSelect} onClick={e => e.stopPropagation()}
                aria-label={`Select ${quote.quoteNumber}`}
                className="border-border data-[state=checked]:bg-primary data-[state=checked]:border-primary" />
            )}
            <div className={cn("w-11 h-11 rounded-md flex items-center justify-center", expired ? "bg-warning" : "bg-subtle")}>
              <FileStack size={20} className={expired ? "text-warning" : "text-primary"} />
            </div>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild onClick={e => e.stopPropagation()}>
              <button className="p-1.5 rounded-md hover:bg-brand-hover text-muted-foreground opacity-0 group-hover:opacity-100 transition-all" aria-label={`Actions for ${quote.quoteNumber}`}>
                <MoreHorizontal size={16} />
              </button>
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
        <div className="mb-3">
          <div className="flex items-center gap-2 mb-1">
            <h3 className="font-bold text-foreground group-hover:text-primary transition-colors">{quote.quoteNumber}</h3>
            <span className={cn("inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold",
              expired && !isSignedQuote(quote.status) && !isRejectedQuote(quote.status) ? "bg-warning text-warning" : statusConfig.bg,
              expired && !isSignedQuote(quote.status) && !isRejectedQuote(quote.status) ? "" : statusConfig.text)}>
              {expired && !isSignedQuote(quote.status) && !isRejectedQuote(quote.status) ? <AlertTriangle size={10} /> : <StatusIcon size={10} />}
              {expired && !isSignedQuote(quote.status) && !isRejectedQuote(quote.status) ? "Expired" : quote.status.charAt(0).toUpperCase() + quote.status.slice(1)}
            </span>
          </div>
          {quote.title && quote.title !== quote.quoteNumber && <p className="text-xs text-muted-foreground truncate">{quote.title}</p>}
        </div>
        <div className="flex items-center gap-2 mb-4">
          <div className="w-7 h-7 rounded-md bg-subtle flex items-center justify-center text-muted-foreground text-xs font-semibold">
            {getInitials(quote.clientName)}
          </div>
          <span className="text-sm text-muted-foreground">{quote.clientName}</span>
        </div>
        <div className="flex items-center justify-between pt-4 border-t border-border">
          <div>
            <p className="text-xs text-muted-foreground">Total</p>
            <p className="text-lg font-bold text-foreground">{formatCurrency(quote.total)}</p>
          </div>
          <div className="text-right">
            <p className="text-xs text-muted-foreground">Valid Until</p>
            <p className={cn("text-sm font-medium", expired ? "text-warning" : "text-muted-foreground")}>{formatDate(quote.validUntil)}</p>
          </div>
        </div>
        <div className="flex gap-2 mt-4 pt-4 border-t border-border" onClick={e => e.stopPropagation()}>
          {permissions.update && canSendForSignature(quote.status) ? (
            <Button size="sm" onClick={onSend} className="flex-1 bg-primary hover:bg-brand-active text-primary-foreground rounded-md h-9">
              <Send size={14} className="mr-1.5" />Send for Signature
            </Button>
          ) : permissions.createDeal && isSignedQuote(quote.status) && !quote.linkedProjectId ? (
            <Button size="sm" onClick={onConvert} className="flex-1 bg-success hover:bg-success text-success-foreground rounded-md h-9">
              <ArrowRight size={14} className="mr-1.5" />Convert to Deal
            </Button>
          ) : (
            <Button size="sm" onClick={onView} className="flex-1 bg-primary hover:bg-brand-active text-primary-foreground rounded-md h-9">
              <Eye size={14} className="mr-1.5" />View
            </Button>
          )}
          {permissions.update && !isSignedQuote(quote.status) ? (
            <Button size="sm" variant="outline" onClick={onEdit} className="flex-1 rounded-md h-9 border-border">
              <Pencil size={14} className="mr-1.5" />Edit
            </Button>
          ) : (
            <Button size="sm" variant="outline" onClick={onView} className="flex-1 rounded-md h-9 border-border">
              <Eye size={14} className="mr-1.5" />View
            </Button>
          )}
        </div>
      </div>
    </motion.div>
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
  const statusConfig = getStatusConfig(quote.status);
  const StatusIcon = statusConfig.icon;
  const expired = isExpired(quote.validUntil, quote.status);
  const recipientLabel = quote.leadId ? "Lead" : "Client";
  const quickLabel =
    permissions.update && canSendForSignature(quote.status)
      ? "Send"
      : permissions.createDeal && isSignedQuote(quote.status) && !quote.linkedProjectId
        ? "Convert"
        : "View";

  return (
    <motion.button
      type="button"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      onClick={onTap}
      className={cn(
        "w-full rounded-2xl border border-border bg-card p-4 text-left shadow-sm transition-all",
        isSelected && "border-primary bg-primary/5"
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex items-start gap-3">
          <div className={cn("flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl", expired ? "bg-warning" : "bg-primary/10")}>
            <FileStack size={18} className={expired ? "text-warning" : "text-primary"} />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-foreground">{quote.quoteNumber}</p>
            <p className="truncate text-sm text-muted-foreground">{quote.leadId ? quote.leadName || quote.clientName : quote.clientName}</p>
            <div className="mt-1 inline-flex rounded-full bg-background px-2 py-1 text-[11px] font-medium text-muted-foreground">
              {recipientLabel}
            </div>
          </div>
        </div>
        <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold", statusConfig.bg, statusConfig.text)}>
          <StatusIcon size={11} />
          {quote.status}
        </span>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-background px-3 py-2">
          <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Amount</p>
          <p className="mt-1 text-base font-semibold text-foreground">{formatCurrency(quote.total)}</p>
        </div>
        <div className="rounded-xl bg-background px-3 py-2">
          <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Valid Until</p>
          <p className={cn("mt-1 text-sm font-semibold", expired ? "text-warning" : "text-foreground")}>
            {formatDate(quote.validUntil)}
          </p>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-3 border-t border-border pt-3">
        <div>
          <p className="text-xs text-muted-foreground">Created</p>
          <p className="text-sm font-medium text-muted-foreground">{formatDate(quote.createdAt)}</p>
        </div>
        <Button
          type="button"
          size="sm"
          onClick={(event) => {
            event.stopPropagation();
            onQuickAction();
          }}
          className="h-9 rounded-xl bg-primary px-3 text-primary-foreground hover:bg-brand-active"
        >
          {quickLabel}
        </Button>
      </div>
    </motion.button>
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
  discount: 0, tax: 13,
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

  useEffect(() => {
    if (isOpen) {
      getClients().then(setClients).catch(() => { });
      getLeads().then(setLeads).catch(() => { });
      getDeals({ limit: 100 }).then(setDeals).catch(() => { });
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    if (quote) {
      setFormData({
        title: quote.title, clientId: quote.clientId || "", clientName: quote.clientName,
        contactId: (quote as LinkedQuote).contactId || "", contactName: (quote as LinkedQuote).contactName || "", contactEmail: (quote as LinkedQuote).contactEmail || "",
        clientEmail: quote.clientEmail || "", clientCompany: quote.clientCompany || "",
        leadId: quote.leadId || "", leadName: quote.leadName || "",
        projectName: quote.projectName || "", linkedProjectId: quote.linkedProjectId || "",
        description: quote.description || "", notes: quote.notes || "", terms: quote.terms || "",
        validUntil: quote.validUntil ? new Date(quote.validUntil).toISOString().split("T")[0] : "",
        priority: quote.priority, status: quote.status,
        items: quote.items.length > 0 ? quote.items : [{ id: "new-1", description: "", quantity: 1, rate: 0, amount: 0 }],
        discount: quote.discount, tax: getQuoteTaxRate(quote),
      });
      setRecipientType(quote.leadId ? "lead" : "client");
    } else {
      setFormData(emptyQuoteForm());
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
      setFormData((current) => ({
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
      }));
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
      const newItems = [...prev.items];
      (newItems[index] as any)[field] = value;
      if (field === "quantity" || field === "rate") {
        newItems[index].amount = Number(newItems[index].quantity) * Number(newItems[index].rate);
      }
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

  const subtotal = formData.items.reduce((sum, item) => sum + item.amount, 0);
  const taxAmount = subtotal * (formData.tax / 100);
  const total = subtotal + taxAmount - formData.discount;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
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
        items: formData.items, subtotal, taxRate: formData.tax, tax: taxAmount, discount: formData.discount, total,
        currency: "CAD",
      });
      if (saved) onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  const hasRecipient = recipientType === "client" ? !!formData.clientId : !!formData.leadId;

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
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
              <div><Label className="text-xs text-muted-foreground">Proposal Title *</Label>
                <Input value={formData.title} onChange={e => setFormData(p => ({ ...p, title: e.target.value }))}
                  placeholder="e.g. Professional Services Plan" className="mt-1 rounded-md" required />
              </div>
              <div><Label className="text-xs text-muted-foreground">Deal</Label>
                <Select value={formData.linkedProjectId || 'none'} onValueChange={(value) => { void selectDeal(value); }}>
                  <SelectTrigger className="mt-1 rounded-md"><SelectValue placeholder="Select a deal" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No deal</SelectItem>
                    {deals.map((deal) => <SelectItem key={deal.id} value={deal.id}>{deal.name}</SelectItem>)}
                  </SelectContent>
                </Select>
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
                  onClick={() => setRecipientType("client")}>
                  <Users className="inline w-3.5 h-3.5 mr-1.5" />Client
                </button>
                <button type="button"
                  className={cn("px-4 py-1.5 rounded-full text-sm font-medium transition-all",
                    recipientType === "lead"
                      ? "bg-warning text-warning-foreground shadow-sm"
                      : "bg-sunken text-muted-foreground hover:bg-border")}
                  onClick={() => setRecipientType("lead")}>
                  <Target className="inline w-3.5 h-3.5 mr-1.5" />Lead
                </button>
              </div>
            </div>

            {/* Account / Lead Selector */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label className="text-xs text-muted-foreground">
                  {recipientType === "client" ? "Account Name *" : "Lead Name *"}
                </Label>
                <div className="relative mt-1">
                  <Input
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
                            <p className="px-3 py-2 text-sm text-muted-foreground">No accounts found</p>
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
                              <p className="px-3 py-2 text-sm text-muted-foreground">No leads found</p>
                            )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
              <div><Label className="text-xs text-muted-foreground">Email</Label>
                <Input value={formData.clientEmail} onChange={e => setFormData(p => ({ ...p, clientEmail: e.target.value }))}
                  placeholder="contact@example.com" type="email" className="mt-1 rounded-md" />
              </div>
            </div>
            {formData.contactId && (
              <p className="text-sm text-muted-foreground">Linked contact: {formData.contactName || formData.contactEmail || "Deal primary contact"}</p>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 sm:gap-4">
              <div><Label className="text-xs text-muted-foreground">Company</Label>
                <Input value={formData.clientCompany} onChange={e => setFormData(p => ({ ...p, clientCompany: e.target.value }))}
                  placeholder="Company, account, or buying group" className="mt-1 rounded-md" />
              </div>
              <div><Label className="text-xs text-muted-foreground">Valid Until</Label>
                <Input type="date" value={formData.validUntil} onChange={e => setFormData(p => ({ ...p, validUntil: e.target.value }))}
                  className="mt-1 rounded-md" />
              </div>
              <div><Label className="text-xs text-muted-foreground">Priority</Label>
                <Select value={formData.priority} onValueChange={v => setFormData(p => ({ ...p, priority: v as Quote["priority"] }))}>
                  <SelectTrigger className="mt-1 rounded-md"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="low">Low</SelectItem><SelectItem value="medium">Medium</SelectItem><SelectItem value="high">High</SelectItem></SelectContent>
                </Select>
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
                            className="rounded p-1 text-muted-foreground hover:bg-destructive hover:text-destructive"
                          >
                            <X size={14} />
                          </button>
                        )}
                      </div>
                      <div className="space-y-3">
                        <div>
                          <Label className="text-xs text-muted-foreground">Description</Label>
                          <Input
                            value={item.description}
                            onChange={e => updateItem(idx, "description", e.target.value)}
                            placeholder="Implementation, onboarding, license, support, or professional services"
                            className="mt-1 rounded-md text-sm"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <Label className="text-xs text-muted-foreground">Qty</Label>
                            <Input
                              type="number"
                              value={item.quantity}
                              onChange={e => updateItem(idx, "quantity", Number(e.target.value))}
                              className="mt-1 rounded-md text-center text-sm"
                              min={0.01}
                              step="any"
                            />
                          </div>
                          <div>
                            <Label className="text-xs text-muted-foreground">Rate</Label>
                            <Input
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
                          <span className="whitespace-nowrap text-sm font-semibold tabular-nums text-foreground">{formatCurrency(item.amount)}</span>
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
                          <td className="px-3 py-2"><Input value={item.description} onChange={e => updateItem(idx, "description", e.target.value)}
                            placeholder="Implementation, onboarding, license, support, or professional services" className="h-8 rounded-md text-sm" /></td>
                          <td className="px-3 py-2"><Input type="number" value={item.quantity} onChange={e => updateItem(idx, "quantity", Number(e.target.value))}
                            className="h-8 rounded-md text-sm text-center" min={0.01} step="any" /></td>
                          <td className="px-3 py-2"><Input type="number" value={item.rate} onChange={e => updateItem(idx, "rate", Number(e.target.value))}
                            className="h-8 rounded-md text-sm text-right tabular-nums" min={0} step="0.01" /></td>
                          <td className="px-3 py-2 text-right font-medium text-foreground whitespace-nowrap tabular-nums">{formatCurrency(item.amount)}</td>
                          <td className="px-2 py-2">
                            {formData.items.length > 1 && (
                              <button type="button" onClick={() => removeItem(idx)} className="p-1 rounded hover:bg-destructive text-muted-foreground hover:text-destructive"><X size={14} /></button>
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
                  <div className="flex justify-between text-sm"><span className="text-muted-foreground">Subtotal</span><span className="font-medium">{formatCurrency(subtotal)}</span></div>
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-muted-foreground">Tax (%)</span>
                    <Input type="number" value={formData.tax} onChange={e => setFormData(p => ({ ...p, tax: Number(e.target.value) }))}
                      className="w-16 h-7 text-xs text-center rounded-md" min={0} max={100} />
                    <span className="font-medium w-20 text-right">{formatCurrency(taxAmount)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-muted-foreground">Discount</span>
                    <Input type="number" value={formData.discount} onChange={e => setFormData(p => ({ ...p, discount: Number(e.target.value) }))}
                      className="w-20 h-7 text-xs text-center rounded-md" min={0} />
                  </div>
                  <div className="flex justify-between text-base font-bold pt-2 border-t border-border">
                    <span>Total</span><span className="text-primary">{formatCurrency(total)}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Notes & Terms */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div><Label className="text-xs text-muted-foreground">Notes</Label>
                <Textarea value={formData.notes} onChange={e => setFormData(p => ({ ...p, notes: e.target.value }))}
                  placeholder="Internal notes about stakeholders, budget, timeline, or next steps..." className="mt-1 rounded-md h-20" />
              </div>
              <div><Label className="text-xs text-muted-foreground">Terms & Conditions</Label>
                <Textarea value={formData.terms} onChange={e => setFormData(p => ({ ...p, terms: e.target.value }))}
                  placeholder="Payment schedule, approval terms, renewal conditions, and legal notes..." className="mt-1 rounded-md h-20" />
              </div>
            </div>
          </div>
          <DialogFooter className={cn("gap-3 border-t border-border", isMobile ? "p-4 pt-4 flex-col" : "p-6 pt-0")}>
            <Button type="button" variant="outline" onClick={onClose} className={cn("rounded-md", isMobile && "w-full")}>Cancel</Button>
            <Button type="submit" disabled={!formData.title || !hasRecipient || isSubmitting}
              className={cn("bg-primary hover:bg-brand-active text-primary-foreground rounded-md", isMobile && "w-full")}>
              {isSubmitting ? "Saving..." : quote ? <><CheckCircle2 size={16} className="mr-2" />Update Proposal</> : <><Plus size={16} className="mr-2" />Create Proposal</>}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

// ============================================
// QUOTE DETAIL DIALOG
// ============================================
const QuoteDetailDialog = ({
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
}: {
  isOpen: boolean; onClose: () => void; quote: Quote | null;
  onEdit: () => void; onDelete: () => void; onSend: () => void; onConvert: () => void; onDownload: () => void;
  onCreateContract: () => void; onCreateInvoice: () => void;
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
          <div className="flex items-start justify-between">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <h2 className="text-xl font-bold text-foreground">{quote.quoteNumber}</h2>
                <span className={cn("inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold", statusConfig.bg, statusConfig.text)}>
                  <StatusIcon size={12} />{quote.status.charAt(0).toUpperCase() + quote.status.slice(1)}
                </span>
                {quote.priority === "high" && <span className="px-2 py-0.5 bg-destructive text-destructive rounded-full text-xs font-semibold">High Priority</span>}
              </div>
              {quote.title && quote.title !== quote.quoteNumber && <p className="text-sm text-muted-foreground">{quote.title}</p>}
            </div>
            <p className="text-xl sm:text-2xl font-bold text-primary">{formatCurrency(quote.total)}</p>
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
              Contact: <a className="font-medium text-primary hover:underline" href={`/contacts?contactId=${encodeURIComponent(linkedQuote.contactId)}`}>{linkedQuote.contactName || linkedQuote.contactEmail || "Open contact"}</a>
              {linkedQuote.contactEmail && <span className="ml-2">{linkedQuote.contactEmail}</span>}
            </div>
          )}
          {/* Dates */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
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
              <table className="w-full text-sm">
                <thead><tr className="bg-background text-muted-foreground">
                  <th className="text-left px-3 py-2 text-xs font-medium">Description</th>
                  <th className="text-center px-3 py-2 text-xs font-medium">Qty</th>
                  <th className="text-right px-3 py-2 text-xs font-medium">Rate</th>
                  <th className="text-right px-3 py-2 text-xs font-medium">Amount</th>
                </tr></thead>
                <tbody>
                  {quote.items.map(item => (
                    <tr key={item.id} className="border-t border-border">
                      <td className="px-3 py-2 text-foreground">{item.description}</td>
                      <td className="px-3 py-2 text-center text-muted-foreground">{item.quantity}</td>
                      <td className="px-3 py-2 text-right text-muted-foreground">{formatCurrency(item.rate)}</td>
                      <td className="px-3 py-2 text-right font-medium text-foreground">{formatCurrency(item.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="px-3 py-2 bg-background space-y-1">
                <div className="flex justify-between text-sm"><span className="text-muted-foreground">Subtotal</span><span>{formatCurrency(quote.subtotal)}</span></div>
                <div className="flex justify-between text-sm"><span className="text-muted-foreground">Tax</span><span>{formatCurrency(quote.tax)}</span></div>
                {quote.discount > 0 && <div className="flex justify-between text-sm"><span className="text-muted-foreground">Discount</span><span className="text-success">-{formatCurrency(quote.discount)}</span></div>}
                <div className="flex justify-between text-base font-bold pt-1 border-t border-border"><span>Total</span><span className="text-primary">{formatCurrency(quote.total)}</span></div>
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
            <Button variant="outline" onClick={onDelete} className="rounded-md text-destructive border-destructive hover:bg-destructive">
              <Trash2 size={16} className="mr-2" />Delete
            </Button>
          )}
          <div className="flex-1" />
          {quote.linkedProjectId && <Button variant="outline" onClick={() => window.location.assign(`/deals?dealId=${quote.linkedProjectId}`)} className="rounded-md"><Target size={16} className="mr-2" />View Deal</Button>}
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
          {permissions.update && canSendForSignature(quote.status) && <Button onClick={onSend} className="rounded-md bg-primary hover:bg-brand-active text-primary-foreground"><Send size={16} className="mr-2" />Send for Signature</Button>}
          {permissions.createDeal && isSignedQuote(quote.status) && !quote.linkedProjectId && <Button onClick={onConvert} className="rounded-md bg-success hover:bg-success text-success-foreground"><ArrowRight size={16} className="mr-2" />Convert to Deal</Button>}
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
  const [currentPage, setCurrentPage] = useState(1);
  const [dismissedInsights, setDismissedInsights] = useState<string[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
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
      const result = await getQuotes({ limit: 200 });
      setQuotes(result.data.map(mapApiQuote));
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
    const acceptedValue = quotes.filter(q => isSignedQuote(q.status)).reduce((s, q) => s + q.total, 0);
    const pendingValue = quotes.filter(q => ["draft", "sent", "viewed"].includes(q.status)).reduce((s, q) => s + q.total, 0);
    const conversionRate = quotes.length > 0 ? Math.round(((quotes.filter(q => isSignedQuote(q.status)).length) / quotes.length) * 100) : 0;
    const avgValue = quotes.length > 0 ? totalValue / quotes.length : 0;
    const expiringSoonCount = quotes.filter(q => {
      const d = getDaysUntilExpiry(q.validUntil);
      return d !== null && d >= 0 && d <= 7 && !isSignedQuote(q.status) && !isRejectedQuote(q.status) && q.status !== "expired";
    }).length;
    return { totalValue, acceptedValue, pendingValue, conversionRate, avgValue, expiringSoonCount, totalCount: quotes.length };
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
      toast({ title: "Error", description: "Failed to create proposal", variant: "destructive" });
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
      toast({ title: "Error", description: "Failed to update proposal", variant: "destructive" });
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
      toast({ title: "Error", description: "Failed to delete proposal", variant: "destructive" });
    }
  };

  const handleSendQuote = async (quoteId: string) => {
    if (!canUpdateQuotes) {
      showPermissionDenied("send proposals");
      return;
    }
    try {
      await sendQuoteEmail(quoteId);
      await fetchQuotes();
      toast({ title: "Signature Request Sent", description: "Proposal link has been emailed to the recipient." });
    } catch (err: any) {
      console.error("Failed to send proposal:", err);
      const msg = err?.response?.data?.message || "Failed to send signature request";
      toast({ title: "Error", description: msg, variant: "destructive" });
    }
  };

  const handleConvertToJob = async (quoteId: string) => {
    if (!canCreateDeals) {
      showPermissionDenied("create deals");
      return;
    }
    try {
      const project = await createProjectFromQuote(quoteId);
      setQuotes(prev => prev.map(q => q.id === quoteId ? { ...q, linkedProjectId: project.id } : q));
      toast({ title: "Converted to Deal", description: "Signed proposal has been converted into a deal." });
      navigate(`/deals?dealId=${project.id}`);
    } catch (err) {
      console.error("Failed to convert proposal into deal:", err);
      toast({ title: "Error", description: "Failed to convert proposal into a deal", variant: "destructive" });
    }
  };

  const handleDownloadQuotePdf = async (quote: Quote) => {
    if (!canViewQuotes) {
      showPermissionDenied("download proposals");
      return;
    }
    try {
      const blob = await downloadQuotePdf(quote.id);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${quote.quoteNumber || "proposal"}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      toast({ title: "PDF Downloaded", description: `${quote.quoteNumber} is ready.` });
    } catch (err) {
      console.error("Failed to download proposal PDF:", err);
      toast({ title: "Error", description: "Failed to download proposal PDF", variant: "destructive" });
    }
  };

  const handleDuplicate = async (quoteId: string) => {
    if (!canCreateQuotes) {
      showPermissionDenied("duplicate proposals");
      return;
    }
    const original = quotes.find(q => q.id === quoteId);
    if (!original) return;
    try {
      const apiPayload: Record<string, unknown> = buildQuoteMutationPayload(
        original,
        new Date(Date.now() + 30 * 86400000).toISOString(),
      );
      await createQuote(apiPayload);
      toast({ title: "Proposal Duplicated", description: `New proposal created from ${original.quoteNumber}.` });
      fetchQuotes();
    } catch (err) {
      console.error("Failed to duplicate proposal:", err);
      toast({ title: "Error", description: "Failed to duplicate proposal", variant: "destructive" });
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
    }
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

    const csv = [
      Object.keys(data[0] || {}).join(","),
      ...data.map((row) => Object.values(row).join(",")),
    ].join("\n");

    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "proposals.csv";
    anchor.click();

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

  return (
    <div className="flex h-screen min-w-0 overflow-x-hidden bg-background">
      <div
        className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden"
        onTouchStart={isMobile ? handlers.onTouchStart : undefined}
        onTouchMove={isMobile ? handlers.onTouchMove : undefined}
        onTouchEnd={isMobile ? handlers.onTouchEnd : undefined}
      >
        <div className={cn("mx-auto w-full max-w-[1600px] min-w-0 overflow-x-hidden p-6", isMobile && "px-4 pb-24 pt-4")}>
          <PullToRefreshIndicator pullDistance={pullDistance} isRefreshing={isRefreshing} />

          {isOffline && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              className="mb-4 flex items-center gap-3 rounded-2xl border border-warning bg-warning px-4 py-3 text-sm text-warning"
            >
              <AlertTriangle size={16} className="shrink-0" />
              You&apos;re offline. Showing the latest loaded proposals until the connection comes back.
            </motion.div>
          )}
          <div className="mb-6">
            <WorkspaceHero eyebrow="Sales Documents" title="Customer" accent="Proposals" description={failedInitialLoad ? "Proposal data is unavailable." : `${stats.totalCount} proposals connected to your sales pipeline with ${formatCurrency(stats.totalValue)} in active value.`} icon={FileStack} actions={
            <>
              <Button variant="outline" size="sm" className="rounded-md border-border" onClick={() => fetchQuotes()} disabled={loading}>
                <RefreshCw size={16} className={`mr-2 ${loading ? "animate-spin" : ""}`} />Refresh
              </Button>
              {isMobile ? (
                <Button variant="outline" size="sm" className="rounded-md border-border" onClick={() => setFiltersOpen(true)}>
                  <Filter size={16} />
                </Button>
              ) : (
                <>
                  <Button variant="outline" size="sm" className="rounded-md border-border" onClick={handleExport}>
                    <Download size={16} className="mr-2" />Export
                  </Button>
                  {canCreateQuotes && (
                    <Button size="sm" className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md" onClick={openCreateQuote}>
                      <Plus size={16} className="mr-2" />New Proposal
                    </Button>
                  )}
                </>
              )}
            </>
            } />
          </div>

          {loadError && (
            <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive bg-destructive px-4 py-3 text-sm text-destructive">
              <span>Proposals could not be loaded. {quotes.length ? "Showing the last loaded records." : "Records and totals are unavailable."}</span>
              <Button variant="outline" size="sm" onClick={() => void fetchQuotes()}>Retry</Button>
            </div>
          )}

          {/* AI Insights Strip */}
          <AnimatePresence>
            {aiInsights.length > 0 && (
              <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}
                className="mb-6">
                <div className="flex items-center gap-2 mb-3">
                  <div className="flex items-center gap-1.5 px-2 py-1 bg-gradient-to-r from-primary/10 to-primary/10 rounded-full">
                    <Sparkles size={12} className="text-primary" />
                    <span className="text-xs font-semibold text-primary">AI Insights</span>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                  {aiInsights.map(insight => (
                    <motion.div key={insight.id} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.9 }}
                      className={cn("p-3 rounded-md border flex items-start gap-3 group",
                        insight.type === "warning" && "bg-warning border-warning",
                        insight.type === "success" && "bg-success border-success",
                        insight.type === "info" && "bg-info border-info",
                        insight.type === "danger" && "bg-destructive border-destructive")}>
                      <div className={cn("w-8 h-8 rounded-md flex items-center justify-center shrink-0",
                        insight.type === "warning" && "bg-warning", insight.type === "success" && "bg-success",
                        insight.type === "info" && "bg-info", insight.type === "danger" && "bg-destructive")}>
                        {insight.type === "warning" && <AlertTriangle size={16} className="text-warning" />}
                        {insight.type === "success" && <CheckCircle2 size={16} className="text-success" />}
                        {insight.type === "info" && <Zap size={16} className="text-info" />}
                        {insight.type === "danger" && <XCircle size={16} className="text-destructive" />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold text-foreground">{insight.title}</p>
                        <p className="text-xs text-muted-foreground">{insight.message}</p>
                      </div>
                      <button onClick={() => setDismissedInsights(p => [...p, insight.id])}
                        className="p-1 rounded hover:bg-card/50 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity">
                        <X size={12} />
                      </button>
                    </motion.div>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Stats Cards */}
          {!failedInitialLoad && <div
            className={cn(
              "mb-6 w-full max-w-full",
              isMobile
                ? "flex gap-3 overflow-x-auto overscroll-x-contain pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                : "grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6"
            )}
          >
            <div className={cn(isMobile && "w-[calc(100vw-2rem)] max-w-[220px] shrink-0")}><StatCard title="Total Pipeline" value={formatCurrency(stats.totalValue)} subtitle={`${stats.totalCount} proposals`} icon={DollarSign} color="teal" delay={0} /></div>
            <div className={cn(isMobile && "w-[calc(100vw-2rem)] max-w-[220px] shrink-0")}><StatCard title="Signed Value" value={formatCurrency(stats.acceptedValue)} subtitle="Contracts ready to convert" icon={CheckCircle2} color="green" delay={0.05} /></div>
            <div className={cn(isMobile && "w-[calc(100vw-2rem)] max-w-[220px] shrink-0")}><StatCard title="Pending" value={formatCurrency(stats.pendingValue)} subtitle="Awaiting response" icon={Clock3} color="gold" delay={0.1} /></div>
            <div className={cn(isMobile && "w-[calc(100vw-2rem)] max-w-[220px] shrink-0")}><StatCard title="Win Rate" value={`${stats.conversionRate}%`} subtitle="Conversion rate" icon={Target} color="purple" delay={0.15} /></div>
            <div className={cn(isMobile && "w-[calc(100vw-2rem)] max-w-[220px] shrink-0")}><StatCard title="Avg. Value" value={formatCurrency(stats.avgValue)} subtitle="Per proposal" icon={TrendingUp} color="blue" delay={0.2} /></div>
            <div className={cn(isMobile && "w-[calc(100vw-2rem)] max-w-[220px] shrink-0")}><StatCard title="Expiring Soon" value={stats.expiringSoonCount} subtitle="Within 7 days" icon={AlertTriangle} color="red" delay={0.25} /></div>
          </div>}

          {isMobile ? (
            <div className="space-y-4">
              <div className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-sm">
                <div className="relative">
                  <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Search proposals..."
                    className="h-11 rounded-xl border-border pl-10"
                  />
                  {searchQuery && (
                    <button onClick={() => setSearchQuery("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground">
                      <X size={14} />
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1 overflow-x-auto overscroll-x-contain [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    <Tabs value={mobileStatusTab} onValueChange={(value) => setMobileStatusTab(value as (typeof mobileQuoteTabs)[number]["value"])}>
                      <TabsList className="inline-flex w-max rounded-2xl bg-background p-1">
                        {mobileQuoteTabs.map((tab) => (
                          <TabsTrigger key={tab.value} value={tab.value} className="rounded-xl px-4 text-xs">
                            {tab.label}
                          </TabsTrigger>
                        ))}
                      </TabsList>
                    </Tabs>
                  </div>
                  <Button type="button" variant="outline" onClick={() => setFiltersOpen(true)} className="h-10 shrink-0 rounded-xl border-border px-3">
                    <Filter size={16} className="mr-2" />
                    Filter
                  </Button>
                </div>

                <p className="text-xs text-muted-foreground">
                  {canDeleteQuotes
                    ? "Swipe right to view, swipe left to delete, and long press a proposal to start multi-select."
                    : "Tap a proposal to view its details."}
                </p>
              </div>

              {canSelectQuotes && selectedQuotes.size > 0 && (
                <div className="sticky top-4 z-20 rounded-2xl border border-border bg-card p-3 shadow-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-foreground">{selectedQuotes.size} selected</span>
                    <div className="flex items-center gap-2">
                      {canUpdateQuotes && (
                        <Button size="sm" onClick={handleBulkSend} className="h-9 rounded-xl bg-primary text-primary-foreground hover:bg-brand-active">
                          <Send size={14} className="mr-1.5" />
                          Send
                        </Button>
                      )}
                      {canDeleteQuotes && (
                        <Button size="sm" variant="outline" onClick={handleBulkDelete} className="h-9 rounded-xl border-destructive text-destructive hover:bg-destructive">
                          <Trash2 size={14} className="mr-1.5" />
                          Delete
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {loading ? (
                <ListCardSkeleton rows={4} />
              ) : failedInitialLoad ? null : filteredQuotes.length === 0 ? (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="rounded-2xl border border-border bg-card p-10 text-center shadow-sm">
                  <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-subtle">
                    <FileStack size={32} className="text-muted-foreground" />
                  </div>
                  <h3 className="text-lg font-semibold text-foreground">No proposals found</h3>
                  <p className="mt-2 text-sm text-muted-foreground">Create a proposal to start building your pipeline.</p>
                </motion.div>
              ) : (
                <div className="space-y-3">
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

              {!failedInitialLoad && <div className="flex items-center justify-between rounded-2xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground shadow-sm">
                <span>
                  Showing {filteredQuotes.length === 0 ? 0 : (currentPage - 1) * itemsPerPage + 1}-
                  {Math.min(currentPage * itemsPerPage, filteredQuotes.length)} of {filteredQuotes.length}
                </span>
                {totalPages > 1 && (
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" onClick={() => setCurrentPage((page) => Math.max(1, page - 1))} disabled={currentPage === 1} className="h-9 rounded-xl border-border px-3">
                      <ChevronLeft size={16} />
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))} disabled={currentPage === totalPages} className="h-9 rounded-xl border-border px-3">
                      <ChevronRight size={16} />
                    </Button>
                  </div>
                )}
              </div>}

              {canCreateQuotes && (
                <Button
                  type="button"
                  onClick={openCreateQuote}
                  aria-label="Create proposal"
                  className="mobile-create-fab fixed bottom-5 right-5 z-40 h-14 w-14 rounded-full bg-primary p-0 text-primary-foreground shadow-lg hover:bg-brand-active"
                >
                  <Plus size={22} />
                </Button>
              )}
            </div>
          ) : (
          <>
          {/* Toolbar */}
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}
            className="bg-card rounded-card border border-border p-4 mb-6">
            <div className="flex items-center gap-3 flex-wrap">
              {/* Search */}
              <div className="relative flex-1 min-w-[240px]">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input value={searchQuery} onChange={e => { setSearchQuery(e.target.value); setCurrentPage(1); }}
                  placeholder="Search proposals..." className="pl-10 rounded-md border-border h-10" />
                {searchQuery && (
                  <button onClick={() => setSearchQuery("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                    <X size={14} />
                  </button>
                )}
              </div>
              {/* Status Filter */}
              <Select value={statusFilter} onValueChange={v => { setStatusFilter(v); setCurrentPage(1); }}>
                <SelectTrigger className="w-[160px] rounded-md border-border h-10"><SelectValue /></SelectTrigger>
                <SelectContent>{quoteStatusOptions.map(opt => (
                  <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                ))}</SelectContent>
              </Select>
              {/* Date Filter */}
              <Select value={dateFilter} onValueChange={v => { setDateFilter(v); setCurrentPage(1); }}>
                <SelectTrigger className="w-[140px] rounded-md border-border h-10"><SelectValue /></SelectTrigger>
                <SelectContent>{dateFilterOptions.map(opt => (
                  <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                ))}</SelectContent>
              </Select>
              {/* View Toggle */}
              <div className="flex border border-border rounded-md overflow-hidden">
                <button onClick={() => setViewMode("list")} className={cn("p-2.5 transition-colors", viewMode === "list" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-background")}><List size={16} /></button>
                <button onClick={() => setViewMode("grid")} className={cn("p-2.5 transition-colors", viewMode === "grid" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-background")}><LayoutGrid size={16} /></button>
              </div>
            </div>
            {/* Bulk Actions */}
            <AnimatePresence>
              {canSelectQuotes && selectedQuotes.size > 0 && (
                <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}
                  className="flex items-center gap-3 mt-3 pt-3 border-t border-border">
                  <span className="text-sm text-muted-foreground">{selectedQuotes.size} selected</span>
                  {canUpdateQuotes && (
                    <Button size="sm" variant="outline" className="rounded-md h-8 text-xs" onClick={handleBulkSend}>
                      <Send size={14} className="mr-1" />Send for Signature
                    </Button>
                  )}
                  {canDeleteQuotes && (
                    <Button size="sm" variant="outline" className="rounded-md h-8 text-xs text-destructive border-destructive hover:bg-destructive" onClick={handleBulkDelete}>
                      <Trash2 size={14} className="mr-1" />Delete Selected
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" className="rounded-md h-8 text-xs" onClick={() => setSelectedQuotes(new Set())}>
                    Clear Selection
                  </Button>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>

          {/* Content */}
          {loading ? (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
              className="bg-card rounded-card border border-border p-16 text-center">
              <RefreshCw size={32} className="text-primary animate-spin mx-auto mb-4" />
              <p className="text-muted-foreground">Loading proposals...</p>
            </motion.div>
          ) : failedInitialLoad ? null : filteredQuotes.length === 0 ? (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
              className="bg-card rounded-card border border-border p-16 text-center">
              <div className="w-16 h-16 rounded-full bg-subtle flex items-center justify-center mx-auto mb-4">
                <FileStack size={32} className="text-muted-foreground" />
              </div>
              <h3 className="text-lg font-semibold text-foreground mb-2">No proposals found</h3>
              <p className={cn("text-muted-foreground", canCreateQuotes && "mb-6")}>{canCreateQuotes ? "Create your first proposal to get started" : "No proposals are available to view."}</p>
              {canCreateQuotes && (
                <Button className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md" onClick={openCreateQuote}>
                  <Plus size={16} className="mr-2" />Create Proposal
                </Button>
              )}
            </motion.div>
          ) : viewMode === "list" ? (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
              className="bg-card rounded-card border border-border overflow-hidden">
              <div className="responsive-table">
                <table className="w-full">
                  <thead>
                    <tr className="bg-background border-b border-border">
                      <th className="py-3 px-4 text-left">
                        {canSelectQuotes && (
                          <Checkbox checked={selectedQuotes.size === paginatedQuotes.length && paginatedQuotes.length > 0}
                            onCheckedChange={toggleSelectAll}
                            aria-label="Select all proposals on this page"
                            className="border-border data-[state=checked]:bg-primary data-[state=checked]:border-primary" />
                        )}
                      </th>
                      <th className="py-3 px-4 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Proposal</th>
                      <th className="py-3 px-4 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Account / Lead</th>
                      <th className="py-3 px-4 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Valid Until</th>
                      <th className="py-3 px-4 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Status</th>
                      <th className="py-3 px-4 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider">Amount</th>
                      <th className="py-3 px-4 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider">Actions</th>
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
                          permissions={actionPermissions} />
                      ))}
                    </AnimatePresence>
                  </tbody>
                </table>
              </div>
              {/* Pagination */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between p-4 border-t border-border">
                  <p className="text-sm text-muted-foreground">
                    Showing {(currentPage - 1) * itemsPerPage + 1}-{Math.min(currentPage * itemsPerPage, filteredQuotes.length)} of {filteredQuotes.length}
                  </p>
                  <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" disabled={currentPage === 1} onClick={() => setCurrentPage(p => p - 1)}
                      className="rounded-md h-8"><ChevronLeft size={16} /></Button>
                    {Array.from({ length: totalPages }, (_, i) => (
                      <Button key={i} variant={currentPage === i + 1 ? "default" : "outline"} size="sm"
                        onClick={() => setCurrentPage(i + 1)}
                        className={cn("rounded-md h-8 w-8", currentPage === i + 1 && "bg-primary hover:bg-brand-active text-primary-foreground")}>
                        {i + 1}
                      </Button>
                    ))}
                    <Button variant="outline" size="sm" disabled={currentPage === totalPages} onClick={() => setCurrentPage(p => p + 1)}
                      className="rounded-md h-8"><ChevronRight size={16} /></Button>
                  </div>
                </div>
              )}
            </motion.div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              <AnimatePresence>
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
              </AnimatePresence>
            </div>
          )}
          </>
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
        </div>
      </div>

      {/* Dialogs */}
      <QuoteFormDialog isOpen={isFormOpen && (currentQuote ? canUpdateQuotes : canCreateQuotes)} onClose={closeQuoteForm}
        quote={currentQuote} initialDealId={searchParams.get('dealId')} onSubmit={currentQuote ? handleEditQuote : handleCreateQuote} />

      <QuoteDetailDialog isOpen={isDetailOpen && canViewQuotes} onClose={closeQuoteDetail} quote={currentQuote}
        onEdit={() => { if (currentQuote) { setIsDetailOpen(false); openEditQuote(currentQuote); } }}
        onDelete={() => { if (currentQuote) { setIsDetailOpen(false); requestQuoteDelete(currentQuote.id); } }}
        onSend={() => { if (currentQuote) handleSendQuote(currentQuote.id); setIsDetailOpen(false); }}
        onConvert={() => { if (currentQuote) handleConvertToJob(currentQuote.id); }}
        onDownload={() => { if (currentQuote) handleDownloadQuotePdf(currentQuote); }}
        onCreateContract={() => { if (currentQuote) handleCreateContract(currentQuote); }}
        onCreateInvoice={() => { if (currentQuote) handleCreateInvoice(currentQuote); }}
        permissions={actionPermissions} />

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
    </div>
  );
};

export default QuotesPage;
