// src/pages/InvoiceDetail.tsx
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { Button, FinCard, FinChip, FinEmpty, FinHead, FinKpis, FinLoading, FinPage, Icon, statusTone } from "./finance-tpl/kit";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";
import {
  createInvoice,
  getInvoiceById,
  getInvoiceCreationDefaults,
  recordInvoicePayment,
  sendInvoice,
  downloadInvoicePdf,
  saveInvoicePdfToDocuments,
  updateInvoicePaymentStatus,
} from "@/services/invoiceService";
import type { InvoiceDetailEntity, RecordInvoicePaymentPayload } from "@/features/invoices/services/invoice-service";
import { buildDuplicateInvoicePayload } from "@/features/invoices/utils/invoice-duplicate";
import { DuplicateInvoiceDialog, duplicateInvoiceDraftPath } from "@/components/invoices/DuplicateInvoiceDialog";
import { parseCalendarDate } from "@/features/invoices/utils/invoice-print";
import { useIsMobile } from "@/hooks/useIsMobile";
import {
  Send,
  Loader2,
  CheckCircle2,
  Receipt,
  Building2,
  Users,
  FileText,
  Clock3,
  AlertTriangle,
  XCircle,
  Eye,
  Hash,
  Mail,
  Phone,
  MapPin,
  CreditCard,
  BanknoteIcon,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useInvoiceCreateShortcut } from "@/features/invoices/hooks/useInvoiceCreateShortcut";
import { confirmDialog } from "@/components/ui/confirm-dialog";

// ============================================
// TYPES
// ============================================

type InvoiceData = InvoiceDetailEntity;

// ============================================
// UTILITIES
// ============================================

const formatCurrency = (amount?: number | null, currency = "CAD") => {
  const value = typeof amount === "number" && Number.isFinite(amount) ? amount : Number(amount ?? 0) || 0;
  try {
    return new Intl.NumberFormat("en-CA", {
      style: "currency",
      currency: currency || "CAD",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${currency || "CAD"} ${value.toFixed(2)}`;
  }
};

// Issue/due dates are calendar dates: read them as local dates (same as the invoice list) so
// UTC-midnight values don't show a day early in Canadian time zones.
const formatDate = (dateString?: string | null) => {
  if (!dateString) return "-";
  const date = parseCalendarDate(dateString);
  if (!date) return "-";
  return date.toLocaleDateString("en-CA", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const getStatusConfig = (status: string) => {
  const s = status?.toUpperCase() || "DRAFT";
  const configs: Record<string, { bg: string; text: string; icon: LucideIcon; label: string }> = {
    DRAFT: { bg: "bg-sunken", text: "text-body-text", icon: FileText, label: "Draft" },
    SENT: { bg: "bg-info", text: "text-info", icon: Send, label: "Sent" },
    VIEWED: { bg: "bg-primary", text: "text-primary", icon: Eye, label: "Viewed" },
    PAID: { bg: "bg-success", text: "text-success", icon: CheckCircle2, label: "Paid" },
    PARTIALLY_PAID: { bg: "bg-warning", text: "text-warning", icon: Clock3, label: "Partially Paid" },
    OVERDUE: { bg: "bg-destructive", text: "text-destructive", icon: AlertTriangle, label: "Overdue" },
    CANCELLED: { bg: "bg-sunken", text: "text-muted-foreground", icon: XCircle, label: "Cancelled" },
  };
  return configs[s] || configs.DRAFT;
};

const apiErrorMessage = (error: unknown, fallback: string) => {
  const message = (error as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  return typeof message === "string" && message.trim() ? message : fallback;
};

// Overdue only once the due date has fully passed, and never for unsent drafts.
const isOverdue = (dueDate?: string, status?: string) => {
  const s = status?.toUpperCase();
  if (s === "OVERDUE") return true;
  if (!dueDate || s === "PAID" || s === "CANCELLED" || s === "REFUNDED" || s === "DRAFT") return false;
  const due = parseCalendarDate(dueDate);
  if (!due) return false;
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  return due < today;
};

const getOutstanding = (invoice: InvoiceDetailEntity) => {
  const due = Number(invoice.amountDue);
  if (invoice.amountDue !== undefined && invoice.amountDue !== null && Number.isFinite(due)) return Math.max(due, 0);
  return Math.max((Number(invoice.total) || 0) - (Number(invoice.amountPaid) || 0), 0);
};

const parseMoneyInput = (value: string) => Number(value.replace(/[,\s$]/g, ""));

// ============================================
// SUB-COMPONENTS
// ============================================

const InfoRow = ({ icon: RowIcon, label, value }: { icon: LucideIcon; label: string; value?: string | null }) => {
  if (!value) return null;
  return (
    <div className="fin-info-row">
      <RowIcon size={15} />
      <div>
        <small>{label}</small>
        <strong>{value}</strong>
      </div>
    </div>
  );
};

/** Template `.card` with a `.card-head` (icon tile + title). */
const SectionCard = ({ title, icon: SectionIcon, children }: { title: string; icon: LucideIcon; children: React.ReactNode }) => (
  <FinCard
    title={
      <span className="fin-sec-title">
        <span className="ct-kpi-ic fin-sec-ic" style={{ "--kc": "var(--accent)" } as CSSProperties}>
          <SectionIcon size={16} />
        </span>
        {title}
      </span>
    }
  >
    <div className="fin-sec-body">{children}</div>
  </FinCard>
);

// ============================================
// MAIN COMPONENT
// ============================================

const InvoiceDetailPage = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { isMobile } = useIsMobile();
  useInvoiceCreateShortcut(); // shell top bar "Create Invoice"
  const [invoice, setInvoice] = useState<InvoiceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [duplicateDialogOpen, setDuplicateDialogOpen] = useState(false);
  const [paymentSheetOpen, setPaymentSheetOpen] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("BANK_TRANSFER");
  const [paymentNotes, setPaymentNotes] = useState("");
  const [paymentReference, setPaymentReference] = useState("");
  const [loadError, setLoadError] = useState<{ notFound: boolean; message: string } | null>(null);
  const [refundTarget, setRefundTarget] = useState<{ paymentId: string; amount: number } | null>(null);
  const [refundAmountInput, setRefundAmountInput] = useState("");
  const location = useLocation();
  const activityRef = useRef<HTMLDivElement | null>(null);

  const loadInvoice = useCallback(() => {
    if (!id) return;
    setLoading(true);
    setLoadError(null);
    getInvoiceById(id)
      .then((data) => setInvoice(data))
      .catch((error) => {
        const status = (error as { response?: { status?: number } })?.response?.status;
        setInvoice(null);
        setLoadError({
          notFound: status === 404,
          message: apiErrorMessage(error, "We couldn't load this invoice. Check your connection and try again."),
        });
      })
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    loadInvoice();
  }, [loadInvoice]);

  // "View History" in the invoice list links here with #activity.
  useEffect(() => {
    if (!invoice || location.hash !== "#activity") return;
    activityRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [invoice, location.hash]);

  const handleSend = async () => {
    if (!invoice) return;
    setActionLoading("send");
    const recipient = invoice.clientEmail || invoice.client?.primaryEmail || invoice.contact?.email || undefined;
    if (!recipient) {
      setActionLoading(null);
      toast({
        title: "Recipient email missing",
        description: "Add a client email to this invoice before sending it.",
        variant: "destructive",
      });
      return;
    }
    const confirmed = await confirmDialog(
      `Email invoice ${invoice.invoiceNumber} to ${recipient} now? The client receives it immediately with the PDF attached.`,
      { title: "Send invoice", confirmLabel: "Send invoice" },
    );
    if (!confirmed) {
      setActionLoading(null);
      return;
    }
    try {
      await sendInvoice(invoice.id, recipient);
      toast({ title: "Invoice Sent!", description: `Invoice ${invoice.invoiceNumber} has been sent to ${recipient}.` });
      const updated = await getInvoiceById(invoice.id);
      setInvoice(updated);
    } catch (error) {
      toast({ title: "Error", description: apiErrorMessage(error, "Failed to send invoice."), variant: "destructive" });
    } finally {
      setActionLoading(null);
    }
  };

  const handleRecordPayment = async () => {
    if (!invoice) return;
    const amount = parseMoneyInput(paymentAmount);
    const outstanding = getOutstanding(invoice);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast({ title: "Invalid amount", description: "Enter a payment amount greater than zero.", variant: "destructive" });
      return;
    }
    if (amount > outstanding + 0.005) {
      toast({
        title: "Amount exceeds balance",
        description: `The outstanding balance is ${formatCurrency(outstanding, invoice.currency)}.`,
        variant: "destructive",
      });
      return;
    }
    setActionLoading("paid");
    try {
      await recordInvoicePayment(invoice.id, {
        amount: Math.round(amount * 100) / 100,
        paymentMethod: paymentMethod as RecordInvoicePaymentPayload["paymentMethod"],
        reference: paymentReference.trim() || undefined,
        notes: paymentNotes.trim() || undefined,
      });
      toast({
        title: "Payment Recorded",
        description: `Payment recorded against ${invoice.invoiceNumber}.`,
      });
      const updated = await getInvoiceById(invoice.id);
      setInvoice(updated);
      setPaymentSheetOpen(false);
      setPaymentNotes("");
      setPaymentReference("");
    } catch (error) {
      toast({ title: "Error", description: apiErrorMessage(error, "Failed to record payment."), variant: "destructive" });
    } finally {
      setActionLoading(null);
    }
  };

  const handleDuplicate = () => {
    if (!invoice) return;
    if (!invoice.items?.length) {
      toast({
        title: "Nothing to duplicate",
        description: "This invoice has no line items to copy.",
        variant: "destructive",
      });
      return;
    }
    setDuplicateDialogOpen(true);
  };

  const openDuplicateDraft = () => {
    if (invoice) navigate(duplicateInvoiceDraftPath(invoice.id));
  };

  const duplicateInvoiceNow = async () => {
    if (!invoice) return;
    setActionLoading("duplicate");
    try {
      const defaults = await getInvoiceCreationDefaults().catch(() => null);
      const duplicate = await createInvoice(
        buildDuplicateInvoicePayload(invoice, {
          invoicePrefix: defaults?.invoicePrefix || "INV-",
          invoiceNumber: defaults?.nextInvoiceNumber,
        }),
      );
      toast({
        title: "Invoice Duplicated",
        description: `Created ${duplicate.invoiceNumber}.`,
      });
      navigate(`/invoice/${duplicate.id}/edit`);
    } catch (error) {
      toast({ title: "Error", description: apiErrorMessage(error, "Failed to duplicate invoice."), variant: "destructive" });
    } finally {
      setActionLoading(null);
    }
  };

  const handleDownload = async () => {
    if (!invoice) return;
    setActionLoading("download");
    try {
      await downloadInvoicePdf(invoice.id, `${invoice.invoiceNumber}.pdf`);
      toast({ title: "Downloaded", description: "PDF downloaded successfully." });
    } catch (error) {
      toast({ title: "Error", description: apiErrorMessage(error, "Failed to download PDF."), variant: "destructive" });
    } finally {
      setActionLoading(null);
    }
  };

  const handleSaveDocument = async () => {
    if (!invoice) return;
    setActionLoading("save-document");
    try {
      await saveInvoicePdfToDocuments(invoice.id);
      toast({ title: "Saved to Documents", description: "Invoice PDF is linked to this invoice." });
    } catch (error) {
      toast({ title: "Error", description: apiErrorMessage(error, "Failed to save invoice PDF to Documents."), variant: "destructive" });
    } finally {
      setActionLoading(null);
    }
  };

  const handlePaymentStatus = async (
    paymentId: string,
    status: "FAILED" | "REFUNDED" | "PARTIALLY_REFUNDED" | "VOIDED",
  ) => {
    if (!invoice) return;
    if (status === "PARTIALLY_REFUNDED") {
      // Ask for the amount in an in-app dialog (submitPartialRefund finishes the update).
      const payment = invoice.payments?.find((item) => item.id === paymentId);
      setRefundTarget({ paymentId, amount: Number(payment?.amount || 0) });
      setRefundAmountInput(payment ? String(Math.round((payment.amount / 2) * 100) / 100) : "");
      return;
    }
    const confirmed = await confirmDialog(`Mark this payment as ${status.replaceAll("_", " ").toLowerCase()}?`);
    if (!confirmed) return;
    await applyPaymentStatus(paymentId, status);
  };

  const applyPaymentStatus = async (
    paymentId: string,
    status: "FAILED" | "REFUNDED" | "PARTIALLY_REFUNDED" | "VOIDED",
    refundAmount?: number,
  ): Promise<boolean> => {
    if (!invoice) return false;
    setActionLoading(`payment-${paymentId}`);
    try {
      const updated = await updateInvoicePaymentStatus(invoice.id, paymentId, { status, refundAmount });
      setInvoice(updated);
      toast({ title: "Payment Updated", description: "Invoice balance and bookkeeping sync were updated." });
      return true;
    } catch (error) {
      toast({ title: "Error", description: apiErrorMessage(error, "Failed to update payment status."), variant: "destructive" });
      return false;
    } finally {
      setActionLoading(null);
    }
  };

  const refundAmountValue = parseMoneyInput(refundAmountInput);
  const refundAmountError = !refundTarget || !refundAmountInput.trim()
    ? null
    : !Number.isFinite(refundAmountValue) || refundAmountValue <= 0
      ? "Enter an amount above zero."
      : refundAmountValue >= refundTarget.amount
        ? `Enter less than ${formatCurrency(refundTarget.amount, invoice?.currency)}. Use Refund for the full amount.`
        : null;

  const submitPartialRefund = async () => {
    if (!refundTarget || refundAmountError || !(refundAmountValue > 0)) return;
    const done = await applyPaymentStatus(refundTarget.paymentId, "PARTIALLY_REFUNDED", Math.round(refundAmountValue * 100) / 100);
    if (done) setRefundTarget(null);
  };

  useEffect(() => {
    if (!invoice) return;
    const outstanding = getOutstanding(invoice);
    setPaymentAmount(outstanding > 0 ? String(outstanding) : "");
  }, [invoice]);

  const paymentMethodOptions = [
    { value: "BANK_TRANSFER", label: "Bank Transfer", icon: Building2 },
    { value: "CASH", label: "Cash", icon: BanknoteIcon },
    { value: "CREDIT_CARD", label: "Credit Card", icon: CreditCard },
    { value: "DEBIT_CARD", label: "Debit Card", icon: CreditCard },
    { value: "E_TRANSFER", label: "E-Transfer", icon: Wallet },
    { value: "CHECK", label: "Cheque", icon: FileText },
    { value: "OTHER", label: "Other", icon: Receipt },
  ];

  // Loading state
  if (loading) {
    return (
      <FinPage>
        <FinCard>
          <FinLoading label="Loading invoice..." />
        </FinCard>
      </FinPage>
    );
  }

  if (!invoice) {
    const failedToLoad = loadError && !loadError.notFound;
    return (
      <FinPage>
        <FinCard>
          <FinEmpty
            icon={failedToLoad ? "info" : "receipt"}
            title={failedToLoad ? "Could not load invoice" : "Invoice Not Found"}
            body={failedToLoad ? loadError.message : "The invoice you're looking for doesn't exist or has been deleted."}
            action={
              <>
                {failedToLoad ? (
                  <Button variant="outline" onClick={loadInvoice}>
                    <Icon name="refresh" size={15} />
                    Retry
                  </Button>
                ) : null}
                <Button onClick={() => navigate("/invoice")}>Back to Invoices</Button>
              </>
            }
          />
        </FinCard>
      </FinPage>
    );
  }

  const overdue = isOverdue(invoice.dueDate, invoice.status);
  const effectiveStatus = overdue ? "OVERDUE" : invoice.status?.toUpperCase();
  const statusConfig = getStatusConfig(effectiveStatus || "DRAFT");

  const clientName = invoice.client?.clientName || invoice.clientBusinessName || "Client";
  const clientEmail = invoice.clientEmail || invoice.client?.primaryEmail;
  const clientPhone = invoice.clientPhone || invoice.client?.primaryPhone;
  const contactPhone = invoice.contact?.mobilePhone || invoice.contact?.officePhone;
  const clientAddr = invoice.clientAddress
    ? [invoice.clientAddress.address, invoice.clientAddress.city, invoice.clientAddress.province, invoice.clientAddress.postalCode].filter(Boolean).join(", ")
    : invoice.client
      ? [invoice.client.streetAddress, invoice.client.city, invoice.client.province, invoice.client.postalCode, invoice.client.country].filter(Boolean).join(", ")
      : "";

  const bizAddr = invoice.businessAddress
    ? [invoice.businessAddress.address, invoice.businessAddress.city, invoice.businessAddress.province, invoice.businessAddress.postalCode].filter(Boolean).join(", ")
    : "";

  const upperStatus = invoice.status?.toUpperCase() || "DRAFT";
  const outstandingAmount = getOutstanding(invoice);
  // Mirror the backend: payments need an open balance on a non-cancelled invoice; sending is refused
  // once an invoice has any payment or is closed.
  const canCollect = !["PAID", "CANCELLED", "REFUNDED"].includes(upperStatus) && outstandingAmount > 0;
  const canSend =
    !["PAID", "PARTIALLY_PAID", "CANCELLED", "REFUNDED"].includes(upperStatus) &&
    !(Number(invoice.amountPaid) > 0) &&
    !(invoice.payments && invoice.payments.length > 0);
  const busyIcon = (key: string, name: string) =>
    actionLoading === key ? <Icon name="refresh" size={15} className="fin-spin" /> : <Icon name={name} size={15} />;

  return (
    <>
    <FinPage className={cn(isMobile && "fin-has-mbar")}>
      <FinHead
        page="/invoice"
        eyebrow="Invoices"
        title={invoice.invoiceNumber}
        sub={
          <span className="fin-head-sub">
            <FinChip tone={effectiveStatus === "OVERDUE" ? "red" : statusTone(effectiveStatus)}>{statusConfig.label}</FinChip>
            <span>Billed to {clientName}</span>
          </span>
        }
      >
        <Button variant="outline" size="icon" onClick={() => navigate("/invoice")} aria-label="Back to invoices" title="Back to invoices">
          <Icon name="arrowLeft" size={17} />
        </Button>
        {!isMobile && (
          <>
            {canSend && (
              <Button variant="outline" onClick={handleSend} disabled={!!actionLoading}>
                {busyIcon("send", "send")}
                Send
              </Button>
            )}
            {canCollect && (
              <Button variant="outline" onClick={() => setPaymentSheetOpen(true)} disabled={!!actionLoading}>
                {busyIcon("paid", "dollar")}
                Record Payment
              </Button>
            )}
            <Button variant="outline" onClick={() => navigate(`/invoice/${invoice.id}/edit`)} disabled={!!actionLoading}>
              <Icon name="pencil" size={15} />
              Edit
            </Button>
            <Button variant="outline" onClick={handleDownload} disabled={!!actionLoading}>
              {busyIcon("download", "download")}
              PDF
            </Button>
            <Button variant="outline" onClick={handleSaveDocument} disabled={!!actionLoading}>
              {busyIcon("save-document", "file")}
              Save Document
            </Button>
            <Button onClick={handleDuplicate} disabled={!!actionLoading}>
              {busyIcon("duplicate", "copy")}
              Duplicate
            </Button>
          </>
        )}
      </FinHead>

      {/* Summary (template Contacts `.ct-kpis`) */}
      <FinKpis
        tiles={[
          { id: "total", label: "Total Amount", value: formatCurrency(invoice.total, invoice.currency), icon: "dollar", tone: "var(--accent)" },
          { id: "paid", label: "Amount Paid", value: formatCurrency(invoice.amountPaid, invoice.currency), icon: "checkCircle", tone: "var(--green)" },
          { id: "due", label: "Amount Due", value: formatCurrency(invoice.amountDue, invoice.currency), icon: overdue ? "info" : "clock", tone: overdue ? "var(--red)" : "var(--amber)" },
          { id: "dueDate", label: "Due Date", value: formatDate(invoice.dueDate), icon: "calendar", tone: overdue ? "var(--red)" : "var(--muted)" },
        ]}
      />

      <div className="fin-grid-2">
        <SectionCard title="Billed By" icon={Building2}>
          <p className="fin-party">{invoice.businessName || "Your Business"}</p>
          <InfoRow icon={Mail} label="Email" value={invoice.businessEmail} />
          <InfoRow icon={Phone} label="Phone" value={invoice.businessPhone} />
          <InfoRow icon={MapPin} label="Address" value={bizAddr} />
          <InfoRow icon={Hash} label="GST/HST #" value={invoice.businessGstHstNumber} />
        </SectionCard>

        <SectionCard title="Billed To" icon={Users}>
          <p className="fin-party">{clientName}</p>
          <InfoRow icon={Mail} label="Email" value={clientEmail} />
          <InfoRow icon={Phone} label="Phone" value={clientPhone} />
          <InfoRow icon={MapPin} label="Address" value={clientAddr} />
          <InfoRow icon={Hash} label="GST/HST #" value={invoice.clientGstHstNumber} />
          <InfoRow icon={Users} label="Primary Contact" value={invoice.contact?.contactName} />
          <InfoRow icon={Mail} label="Contact Email" value={invoice.contact?.email || undefined} />
          <InfoRow icon={Phone} label="Contact Phone" value={contactPhone || undefined} />
        </SectionCard>
      </div>

      {(
        <SectionCard title={invoice.project || invoice.quote || invoice.contract ? "Sales Relationships" : "Related Records"} icon={FileText}>
          <div className="fin-links">
            {invoice.project ? (
              <Button variant="outline" onClick={() => navigate(`/deals?dealId=${invoice.project?.id}`)}>
                <Icon name="briefcase" size={15} />
                Deal: {invoice.project.name || invoice.project.projectNumber || "Open"}
              </Button>
            ) : null}
            {invoice.quote ? (
              <Button variant="outline" onClick={() => navigate(`/proposals?quoteId=${invoice.quote?.id}`)}>
                <Icon name="file" size={15} />
                Proposal: {invoice.quote.quoteNumber}
              </Button>
            ) : null}
            {invoice.contract ? (
              <Button variant="outline" onClick={() => navigate(`/contracts?contractId=${invoice.contract?.id}`)}>
                <Icon name="note" size={15} />
                Contract: {invoice.contract.contractNumber}
              </Button>
            ) : null}
            <Button variant="outline" onClick={() => navigate(`/bookkeeping?invoiceId=${invoice.id}`)}>
              <Icon name="chart" size={15} />
              View Bookkeeping
            </Button>
            <Button variant="outline" onClick={() => navigate(`/documents?linkedEntityType=Invoice&linkedEntityId=${invoice.id}`)}>
              <Icon name="layers" size={15} />
              View Documents
            </Button>
          </div>
        </SectionCard>
      )}

      {/* Line Items */}
      <SectionCard title="Invoice Items" icon={Receipt}>
        {!invoice.items?.length ? (
          <FinEmpty
            icon="receipt"
            title="No line items"
            body="This invoice has no items yet. Edit the invoice to add what you're billing for."
            action={
              <Button variant="outline" onClick={() => navigate(`/invoice/${invoice.id}/edit`)}>
                <Icon name="pencil" size={15} />
                Edit Invoice
              </Button>
            }
          />
        ) : isMobile ? (
          <div className="fin-m-list">
            {(invoice.items || []).map((item, index) => (
              <div key={item.id || index} className="fin-inset">
                <div className="fin-item-head">
                  <div className="person-text">
                    <small>Item {index + 1}</small>
                    <strong>{item.description || "-"}</strong>
                  </div>
                  <strong className="fin-text-accent">{formatCurrency(item.amount, invoice.currency)}</strong>
                </div>
                <div className="fin-dl">
                  <div>
                    <small>Qty</small>
                    <strong>{Number(item.quantity || 0).toFixed(2)}</strong>
                  </div>
                  <div>
                    <small>Rate</small>
                    <strong>{formatCurrency(item.unitPrice, invoice.currency)}</strong>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Description</th>
                  <th className="num">Qty</th>
                  <th className="num">Rate</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {(invoice.items || []).map((item, index) => (
                  <tr key={item.id || index}>
                    <td className="muted">{index + 1}</td>
                    <td><strong>{item.description || "-"}</strong></td>
                    <td className="num muted">{Number(item.quantity || 0).toFixed(2)}</td>
                    <td className="num muted">{formatCurrency(item.unitPrice, invoice.currency)}</td>
                    <td className="num"><strong>{formatCurrency(item.amount, invoice.currency)}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Totals */}
        <div className={cn("fin-totals", isMobile && "full")}>
          <div>
            <span>Subtotal</span>
            <strong>{formatCurrency(invoice.subtotal, invoice.currency)}</strong>
          </div>
          {(invoice.discountAmount || 0) > 0 && (
            <div>
              <span>Discount</span>
              <strong className="fin-text-green">-{formatCurrency(invoice.discountAmount, invoice.currency)}</strong>
            </div>
          )}
          {(invoice.taxAmount || 0) > 0 && (
            <div>
              <span>Tax{invoice.taxRate ? ` (${invoice.taxRate}%)` : ""}</span>
              <strong>{formatCurrency(invoice.taxAmount, invoice.currency)}</strong>
            </div>
          )}
          <div className="grand">
            <span>Total</span>
            <strong>{formatCurrency(invoice.total, invoice.currency)}</strong>
          </div>
          {(invoice.amountPaid || 0) > 0 && (
            <>
              <div>
                <span>Paid</span>
                <strong className="fin-text-green">{formatCurrency(invoice.amountPaid, invoice.currency)}</strong>
              </div>
              <div className="grand">
                <span>Balance Due</span>
                <strong className={cn(overdue && "fin-text-red")}>{formatCurrency(invoice.amountDue, invoice.currency)}</strong>
              </div>
            </>
          )}
        </div>
      </SectionCard>

      {/* Notes & Terms */}
      {(invoice.notes || invoice.terms) && (
        <div className="fin-grid-2">
          {invoice.notes && (
            <SectionCard title="Notes" icon={FileText}>
              <p className="fin-prose">{invoice.notes}</p>
            </SectionCard>
          )}
          {invoice.terms && (
            <SectionCard title="Terms & Conditions" icon={FileText}>
              <p className="fin-prose">{invoice.terms}</p>
            </SectionCard>
          )}
        </div>
      )}

      <div id="activity" ref={activityRef}>
        <SectionCard title="Activity" icon={CreditCard}>
          <div className="fin-m-list">
            {invoice.createdAt ? (
              <div className="fin-inset fin-item-head">
                <span className="muted">Invoice created</span>
                <strong>{formatDate(invoice.createdAt)}</strong>
              </div>
            ) : null}
            {invoice.sentAt ? (
              <div className="fin-inset fin-item-head">
                <span className="muted">Invoice sent</span>
                <strong>{formatDate(invoice.sentAt)}</strong>
              </div>
            ) : null}
            {invoice.payments?.map((payment) => (
              <div key={payment.id} className="fin-inset">
                <div className="fin-item-head">
                  <div className="person-text">
                    <strong>{payment.paymentMethod.replaceAll("_", " ")}</strong>
                    <small>
                      {formatDate(payment.paymentDate)}
                      {payment.status ? ` · ${payment.status.replaceAll("_", " ")}` : ""}
                    </small>
                  </div>
                  <strong className={cn(["REFUNDED", "VOIDED", "FAILED"].includes(String(payment.status || "").toUpperCase()) ? "muted" : "fin-text-green")}>
                    {formatCurrency(payment.amount, invoice.currency)}
                  </strong>
                </div>
                {(payment.refundAmount || 0) > 0 ? (
                  <p className="fin-hint fin-text-amber">Refunded: {formatCurrency(payment.refundAmount, invoice.currency)}</p>
                ) : null}
                {payment.reference || payment.notes ? (
                  <p className="fin-hint muted">
                    {[payment.reference, payment.notes].filter(Boolean).join(" · ")}
                  </p>
                ) : null}
                {String(payment.status || "SUCCESSFUL").toUpperCase() === "SUCCESSFUL" ? (
                  <div className="fin-links fin-pay-actions">
                    <Button size="sm" variant="outline" disabled={!!actionLoading} onClick={() => handlePaymentStatus(payment.id, "PARTIALLY_REFUNDED")}>
                      <Icon name="replay" size={14} />
                      Partial Refund
                    </Button>
                    <Button size="sm" variant="outline" disabled={!!actionLoading} onClick={() => handlePaymentStatus(payment.id, "REFUNDED")}>
                      Refund
                    </Button>
                    <Button size="sm" variant="outline" className="fin-btn-danger" disabled={!!actionLoading} onClick={() => handlePaymentStatus(payment.id, "VOIDED")}>
                      Void
                    </Button>
                    <Button size="sm" variant="outline" disabled={!!actionLoading} onClick={() => handlePaymentStatus(payment.id, "FAILED")}>
                      Failed
                    </Button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </SectionCard>
      </div>

      {/* Invoice Meta */}
      <p className="muted fin-meta">
        Invoice #{invoice.invoiceNumber} · Created {formatDate(invoice.createdAt)} · {invoice.currency}
      </p>
    </FinPage>

      <Drawer open={paymentSheetOpen} onOpenChange={setPaymentSheetOpen}>
        <DrawerContent className="max-h-[88dvh]">
          <DrawerHeader>
            <DrawerTitle>Record Payment</DrawerTitle>
            <DrawerDescription>
              Apply a payment to {invoice.invoiceNumber} without leaving the invoice.
            </DrawerDescription>
          </DrawerHeader>
          <div className="space-y-5 px-5 pb-6">
            <div className="rounded-2xl bg-background p-4">
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Outstanding</span>
                <span className="font-semibold text-foreground">{formatCurrency(outstandingAmount, invoice.currency)}</span>
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor="invoice-detail-payment-amount" className="text-sm font-medium text-muted-foreground">Amount</label>
              <Input
                id="invoice-detail-payment-amount"
                inputMode="decimal"
                value={paymentAmount}
                onChange={(event) => setPaymentAmount(event.target.value)}
                className="h-11 rounded-xl border-border"
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="invoice-detail-payment-method" className="text-sm font-medium text-muted-foreground">Method</label>
              <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                <SelectTrigger id="invoice-detail-payment-method" className="h-11 rounded-xl border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  {paymentMethodOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <label htmlFor="invoice-detail-payment-reference" className="text-sm font-medium text-muted-foreground">Reference</label>
              <Input
                id="invoice-detail-payment-reference"
                value={paymentReference}
                onChange={(event) => setPaymentReference(event.target.value)}
                placeholder="Cheque #, transaction ID, or confirmation number"
                className="h-11 rounded-xl border-border"
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="invoice-detail-payment-notes" className="text-sm font-medium text-muted-foreground">Notes</label>
              <Textarea
                id="invoice-detail-payment-notes"
                value={paymentNotes}
                onChange={(event) => setPaymentNotes(event.target.value)}
                placeholder="Confirmation note or collection details..."
                className="min-h-[96px] rounded-2xl border-border"
              />
            </div>
          </div>
          <DrawerFooter className="border-t bg-card">
            <Button
              type="button"
              variant="outline"
              className="h-11 rounded-xl"
              onClick={() => setPaymentSheetOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="h-11 rounded-xl bg-primary text-primary-foreground hover:bg-brand-active"
              onClick={handleRecordPayment}
              disabled={!!actionLoading || !paymentAmount}
            >
              {actionLoading === "paid" ? <Loader2 size={16} className="mr-2 animate-spin" /> : <CreditCard size={16} className="mr-2" />}
              Record Payment
            </Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>

      {isMobile && (
        <div className="pl-tpl fin-mbar">
          <div className="fin-mbar-grid">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleSend}
              disabled={!!actionLoading || !canSend}
            >
              <Icon name="send" size={15} />
              Send
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setPaymentSheetOpen(true)}
              disabled={!!actionLoading || !canCollect}
            >
              <Icon name="dollar" size={15} />
              Payment
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleDownload}
              disabled={!!actionLoading}
            >
              <Icon name="download" size={15} />
              PDF
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" size="sm" disabled={!!actionLoading} aria-label="More invoice actions">
                  <Icon name="dotsH" size={15} />
                  More
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" side="top" className="w-48 rounded-md">
                <DropdownMenuItem onClick={() => navigate(`/invoice/${invoice.id}/edit`)} className="rounded-md">
                  <Icon name="pencil" size={15} className="mr-2" />
                  Edit
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleSaveDocument} className="rounded-md">
                  <Icon name="file" size={15} className="mr-2" />
                  Save Document
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleDuplicate} className="rounded-md">
                  <Icon name="copy" size={15} className="mr-2" />
                  Duplicate
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      )}

      <Dialog open={!!refundTarget} onOpenChange={(open) => { if (!open && !actionLoading) setRefundTarget(null); }}>
        <DialogContent className="sm:max-w-[420px] rounded-md">
          <DialogHeader>
            <DialogTitle>Partial refund</DialogTitle>
            <DialogDescription>
              Refund part of this {formatCurrency(refundTarget?.amount, invoice.currency)} payment. The invoice balance and
              bookkeeping are updated.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <label htmlFor="invoice-partial-refund-amount" className="text-sm font-medium text-muted-foreground">
              Refund amount ({invoice.currency || "CAD"})
            </label>
            <Input
              id="invoice-partial-refund-amount"
              inputMode="decimal"
              value={refundAmountInput}
              onChange={(event) => setRefundAmountInput(event.target.value)}
              aria-invalid={!!refundAmountError || undefined}
              aria-describedby={refundAmountError ? "invoice-partial-refund-error" : undefined}
              className="h-11 rounded-xl border-border"
              autoFocus
            />
            {refundAmountError ? (
              <p id="invoice-partial-refund-error" className="text-xs text-destructive">{refundAmountError}</p>
            ) : null}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setRefundTarget(null)} disabled={!!actionLoading}>
              Cancel
            </Button>
            <Button
              onClick={() => void submitPartialRefund()}
              disabled={!!actionLoading || !!refundAmountError || !(refundAmountValue > 0)}
            >
              {actionLoading?.startsWith("payment-") ? <Loader2 size={16} className="mr-2 animate-spin" /> : null}
              Refund amount
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <DuplicateInvoiceDialog
        open={duplicateDialogOpen}
        invoiceNumber={invoice.invoiceNumber}
        onOpenChange={setDuplicateDialogOpen}
        onSaveNow={() => void duplicateInvoiceNow()}
        onOpenDraft={openDuplicateDraft}
      />
    </>
  );
};

export default InvoiceDetailPage;
