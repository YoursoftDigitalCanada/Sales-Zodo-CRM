// src/pages/InvoiceDetail.tsx
import { useEffect, useState, type CSSProperties } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { Button, FinCard, FinChip, FinEmpty, FinHead, FinKpis, FinLoading, FinPage, Icon, statusTone } from "./finance-tpl/kit";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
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

const formatCurrency = (amount?: number, currency = "CAD") => {
  if (amount === undefined || amount === null) return "$0.00";
  return new Intl.NumberFormat("en-CA", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
};

const formatDate = (dateString?: string | null) => {
  if (!dateString) return "-";
  return new Date(dateString).toLocaleDateString("en-CA", {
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

const isOverdue = (dueDate?: string, status?: string) => {
  const s = status?.toUpperCase();
  if (!dueDate || s === "PAID" || s === "CANCELLED") return false;
  return new Date(dueDate) < new Date();
};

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
  const [paymentSheetOpen, setPaymentSheetOpen] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("BANK_TRANSFER");
  const [paymentNotes, setPaymentNotes] = useState("");
  const [paymentReference, setPaymentReference] = useState("");

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    getInvoiceById(id)
      .then((data) => setInvoice(data))
      .catch(() => {
        toast({ title: "Error", description: "Failed to load invoice.", variant: "destructive" });
      })
      .finally(() => setLoading(false));
  }, [id, toast]);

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
    const amount = Number(paymentAmount);
    const outstanding = Math.max(Number(invoice.amountDue ?? 0), 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast({ title: "Invalid amount", description: "Enter a payment amount greater than zero.", variant: "destructive" });
      return;
    }
    if (outstanding > 0 && amount > outstanding + 0.005) {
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

  const handleDuplicate = async () => {
    if (!invoice) return;
    if (!invoice.items?.length) {
      toast({
        title: "Nothing to duplicate",
        description: "This invoice has no line items to copy.",
        variant: "destructive",
      });
      return;
    }
    setActionLoading("duplicate");
    try {
      const invoicePrefix = await getInvoiceCreationDefaults()
        .then((defaults) => defaults.invoicePrefix || "INV-")
        .catch(() => "INV-");
      const duplicate = await createInvoice(buildDuplicateInvoicePayload(invoice, { invoicePrefix }));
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
    const payment = invoice.payments?.find((item) => item.id === paymentId);
    let refundAmount: number | undefined;
    if (status === "PARTIALLY_REFUNDED") {
      const input = window.prompt("Refund amount", payment ? String(Math.round((payment.amount / 2) * 100) / 100) : "0");
      if (input === null) return;
      refundAmount = Number(input);
      if (!Number.isFinite(refundAmount) || refundAmount <= 0 || (payment && refundAmount >= payment.amount)) {
        toast({
          title: "Invalid refund amount",
          description: payment
            ? `Enter an amount above zero and below ${formatCurrency(payment.amount, invoice.currency)}. Use Refund for the full amount.`
            : "Enter a refund amount above zero.",
          variant: "destructive",
        });
        return;
      }
    }
    const confirmed = await confirmDialog(`Mark this payment as ${status.replaceAll("_", " ").toLowerCase()}?`);
    if (!confirmed) return;
    setActionLoading(`payment-${paymentId}`);
    try {
      const updated = await updateInvoicePaymentStatus(invoice.id, paymentId, { status, refundAmount });
      setInvoice(updated);
      toast({ title: "Payment Updated", description: "Invoice balance and bookkeeping sync were updated." });
    } catch (error) {
      toast({ title: "Error", description: apiErrorMessage(error, "Failed to update payment status."), variant: "destructive" });
    } finally {
      setActionLoading(null);
    }
  };

  useEffect(() => {
    if (!invoice) return;
    const outstanding = Math.max(Number(invoice.amountDue ?? invoice.total - invoice.amountPaid), 0);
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
    return (
      <FinPage>
        <FinCard>
          <FinEmpty
            icon="receipt"
            title="Invoice Not Found"
            body="The invoice you're looking for doesn't exist or has been deleted."
            action={<Button onClick={() => navigate("/invoice")}>Back to Invoices</Button>}
          />
        </FinCard>
      </FinPage>
    );
  }

  const overdue = isOverdue(invoice.dueDate, invoice.status);
  const effectiveStatus = overdue && invoice.status?.toUpperCase() !== "PAID" ? "OVERDUE" : invoice.status?.toUpperCase();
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

  const canCollect = invoice.status?.toUpperCase() !== "PAID" && invoice.status?.toUpperCase() !== "CANCELLED";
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
            {canCollect && (
              <>
                <Button variant="outline" onClick={handleSend} disabled={!!actionLoading}>
                  {busyIcon("send", "send")}
                  Send
                </Button>
                <Button variant="outline" onClick={() => setPaymentSheetOpen(true)} disabled={!!actionLoading}>
                  {busyIcon("paid", "dollar")}
                  Record Payment
                </Button>
              </>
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

      {(invoice.project || invoice.quote || invoice.contract) && (
        <SectionCard title="Sales Relationships" icon={FileText}>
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
        {isMobile ? (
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

      {(invoice.payments?.length || invoice.sentAt || invoice.paidAt) && (
        <SectionCard title="Activity" icon={CreditCard}>
          <div className="fin-m-list">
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
      )}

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
                <span className="font-semibold text-foreground">{formatCurrency(invoice.amountDue, invoice.currency)}</span>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium text-muted-foreground">Amount</label>
              <Input
                inputMode="decimal"
                value={paymentAmount}
                onChange={(event) => setPaymentAmount(event.target.value)}
                className="h-11 rounded-xl border-border"
              />
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium text-muted-foreground">Method</label>
              <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                <SelectTrigger className="h-11 rounded-xl border-border">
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
              <label className="text-sm font-medium text-muted-foreground">Reference</label>
              <Input
                value={paymentReference}
                onChange={(event) => setPaymentReference(event.target.value)}
                placeholder="Cheque #, transaction ID, or confirmation number"
                className="h-11 rounded-xl border-border"
              />
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium text-muted-foreground">Notes</label>
              <Textarea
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
              disabled={!!actionLoading || invoice.status?.toUpperCase() === "PAID" || invoice.status?.toUpperCase() === "CANCELLED"}
            >
              <Icon name="send" size={15} />
              Send
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setPaymentSheetOpen(true)}
              disabled={!!actionLoading || invoice.status?.toUpperCase() === "PAID" || invoice.status?.toUpperCase() === "CANCELLED"}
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
            <Button
              type="button"
              size="sm"
              onClick={handleDuplicate}
              disabled={!!actionLoading}
            >
              <Icon name="copy" size={15} />
              Duplicate
            </Button>
          </div>
        </div>
      )}
    </>
  );
};

export default InvoiceDetailPage;
