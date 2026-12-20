import { useNavigate, useSearchParams } from 'react-router-dom';
import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { useToast } from "@/components/ui/use-toast";
import { getInvoices, deleteInvoice, downloadInvoicePdf } from "@/services/invoiceService";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar } from "@/components/planora/tpl/ui";
import { Button, FinCard, FinChip, FinEmpty, FinHead, FinLoading, FinPage, Icon, statusTone } from "@/pages/finance-tpl/kit";
import { useInvoiceCreateShortcut } from "@/features/invoices/hooks/useInvoiceCreateShortcut";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { parseCalendarDate } from "@/features/invoices/utils/invoice-print";

interface Invoice {
  id: string; // This is the GUID from backend
  invoiceNumber: string;
  clientName: string;
  issueDate: string | null;
  status: string;
  total: number;
  currency: string;
  amountPaid: number;
  paymentCount: number;
  sentAt: string;
  viewedAt: string;
  paidAt: string;
}

const STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Draft',
  SENT: 'Sent',
  VIEWED: 'Viewed',
  PAID: 'Paid',
  PARTIALLY_PAID: 'Partially Paid',
  OVERDUE: 'Overdue',
  CANCELLED: 'Cancelled',
  REFUNDED: 'Refunded',
};

const statusLabel = (status: string) => {
  const key = (status || 'DRAFT').toUpperCase();
  return STATUS_LABELS[key] || key.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (char) => char.toUpperCase());
};

// The backend only deletes drafts that were never sent, viewed or paid and have no payments.
const canDeleteInvoiceRow = (invoice: Invoice) =>
  (invoice.status || 'DRAFT').toUpperCase() === 'DRAFT'
  && !invoice.sentAt
  && !invoice.viewedAt
  && !invoice.paidAt
  && invoice.amountPaid <= 0
  && invoice.paymentCount === 0;

const formatIssueDate = (value: string | null) => {
  const date = parseCalendarDate(value);
  return date ? date.toLocaleDateString('en-CA', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
};

const FILTER_LABELS: Record<string, string> = {
  clientId: 'Client',
  contactId: 'Contact',
  projectId: 'Deal',
  quoteId: 'Proposal',
  contractId: 'Contract',
};

const PAGE_SIZE = 100;
const MAX_PAGES = 50;

const formatMoney = (value: number, currency: string) => {
  try {
    return new Intl.NumberFormat('en-CA', { style: 'currency', currency: currency || 'CAD' }).format(value);
  } catch {
    return `${currency || 'CAD'} ${value.toFixed(2)}`;
  }
};

const asText = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : '');

// Map the backend invoice record (issueDate, clientBusinessName, client.clientName, Decimal totals)
// to the row shape used by this table.
const toInvoiceRow = (raw: Record<string, any>): Invoice => ({
  id: String(raw.id),
  invoiceNumber: asText(raw.invoiceNumber) || String(raw.id).slice(0, 8),
  clientName:
    asText(raw.clientBusinessName)
    || asText(raw.client?.companyName)
    || asText(raw.client?.clientName)
    || asText(raw.contact?.contactName)
    || asText(raw.clientEmail),
  issueDate: asText(raw.issueDate) || asText(raw.invoiceDate) || asText(raw.createdAt) || null,
  status: asText(raw.status),
  total: Number(raw.total ?? 0) || 0,
  currency: asText(raw.currency) || 'CAD',
  amountPaid: Number(raw.amountPaid ?? 0) || 0,
  paymentCount: Array.isArray(raw.payments) ? raw.payments.length : 0,
  sentAt: asText(raw.sentAt),
  viewedAt: asText(raw.viewedAt),
  paidAt: asText(raw.paidAt),
});

const LIST_FILTER_KEYS = ['clientId', 'contactId', 'projectId', 'quoteId', 'contractId'] as const;

export default function InvoiceList() {
  const navigate = useNavigate();
  const { toast } = useToast();
  useInvoiceCreateShortcut(); // shell top bar "Create Invoice"
  const [searchParams, setSearchParams] = useSearchParams();
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const filterQuery = searchParams.toString();

  const fetchInvoices = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      // Honour deep-link filters such as /invoice/list?contactId=... (used by the contact drawer).
      const params = new URLSearchParams(filterQuery);
      const filters: Record<string, string> = {};
      LIST_FILTER_KEYS.forEach((key) => {
        const value = params.get(key);
        if (value) filters[key] = value;
      });
      // The API caps a page at 100, so walk every page instead of silently stopping at the first.
      const rows: Record<string, any>[] = [];
      for (let page = 1; page <= MAX_PAGES; page += 1) {
        const data = await getInvoices({ ...filters, page, limit: PAGE_SIZE });
        const pageRows = Array.isArray(data) ? (data as Record<string, any>[]) : [];
        rows.push(...pageRows);
        if (pageRows.length < PAGE_SIZE) break;
      }
      setInvoices(rows.map((row) => toInvoiceRow(row)));
    } catch (err: any) {
      console.error("Failed to load invoices", err);
      setLoadError(err?.response?.data?.message || "Could not load invoices.");
    } finally {
      setLoading(false);
    }
  }, [filterQuery]);

  useEffect(() => {
    void fetchInvoices();
  }, [fetchInvoices]);

  // --- ACTIONS ---

  const handleDownload = (invoice: Invoice) => {
    downloadInvoicePdf(invoice.id, `${invoice.invoiceNumber}.pdf`).catch((error: any) => {
      console.error("Download error", error);
      toast({
        title: "Download failed",
        description: error?.response?.data?.message || "Could not download the invoice PDF.",
        variant: "destructive",
      });
    });
  };

  const handleDelete = async (invoice: Invoice) => {
    if (!await confirmDialog(`Delete invoice ${invoice.invoiceNumber}? This cannot be undone.`)) return;

    try {
      await deleteInvoice(invoice.id);
      // Remove from UI immediately
      setInvoices(prev => prev.filter(inv => inv.id !== invoice.id));
      toast({ title: "Invoice deleted", description: `${invoice.invoiceNumber} was deleted.` });
    } catch (error: any) {
      console.error("Delete error", error);
      toast({
        title: "Delete failed",
        description: error?.response?.data?.message || "Could not delete the invoice.",
        variant: "destructive",
      });
    }
  };

  const activeFilters = LIST_FILTER_KEYS
    .map((key) => ({ key, value: searchParams.get(key) }))
    .filter((entry): entry is { key: (typeof LIST_FILTER_KEYS)[number]; value: string } => Boolean(entry.value));

  const clearFilters = () => {
    const next = new URLSearchParams(searchParams);
    LIST_FILTER_KEYS.forEach((key) => next.delete(key));
    setSearchParams(next, { replace: true });
  };

  const handleEdit = (id: string) => {
    navigate(`/invoice/${id}/edit`);
  };

  return (
    <FinPage>
      <FinHead page="/invoice" title="Invoices" sub="Manage your billing and payments">
        <Button onClick={() => navigate('/invoice/create')}>
          <Icon name="plus" size={16} stroke={2.4} /> Create New Invoice
        </Button>
      </FinHead>

      <FinCard className="ct-table-card">
        {activeFilters.length > 0 ? (
          <div className="bulkbar" role="status">
            <span className="grow">
              Filtered by {activeFilters.map((entry) => FILTER_LABELS[entry.key] || entry.key).join(', ')}
              {!loading && !loadError ? ` · ${invoices.length} invoice${invoices.length === 1 ? '' : 's'}` : ''}
            </span>
            <Button size="sm" variant="outline" onClick={clearFilters}>
              <Icon name="close" size={14} stroke={2.4} /> Clear filter
            </Button>
          </div>
        ) : null}
        {loading ? (
          <FinLoading label="Loading invoices..." />
        ) : loadError ? (
          <FinEmpty
            icon="receipt"
            title="Could not load invoices"
            body={loadError}
            action={<Button variant="secondary" onClick={() => void fetchInvoices()}>Retry</Button>}
          />
        ) : invoices.length === 0 && activeFilters.length > 0 ? (
          <FinEmpty
            icon="search"
            title="No invoices match this filter"
            body="There are no invoices linked to this record yet."
            action={<Button variant="outline" onClick={clearFilters}>Show all invoices</Button>}
          />
        ) : invoices.length === 0 ? (
          <FinEmpty
            icon="receipt"
            title="No invoices yet"
            body="Invoices you create will be listed here."
            action={
              <Button onClick={() => navigate('/invoice/create')}>
                <Icon name="plus" size={16} stroke={2.4} /> Create New Invoice
              </Button>
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Invoice #</th>
                  <th>Client</th>
                  <th>Date</th>
                  <th>Status</th>
                  <th className="num">Amount</th>
                  <th className="num">Actions</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td>
                      <div className="person">
                        <span className="ct-kpi-ic fin-row-ic" style={{ "--kc": "var(--accent)" } as CSSProperties}>
                          <Icon name="receipt" size={18} />
                        </span>
                        <div className="person-text">
                          <strong>
                            <button
                              type="button"
                              onClick={() => navigate(`/invoice/${inv.id}`)}
                              className="rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                              style={{ background: "none", border: 0, padding: 0, font: "inherit", color: "inherit", cursor: "pointer" }}
                              title="View invoice"
                            >
                              {inv.invoiceNumber}
                            </button>
                          </strong>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="person">
                        <Avatar name={inv.clientName || "?"} size={30} />
                        <div className="person-text">
                          <strong>{inv.clientName || "No client"}</strong>
                        </div>
                      </div>
                    </td>
                    <td className="nowrap muted">{formatIssueDate(inv.issueDate)}</td>
                    <td>
                      <FinChip tone={inv.status ? statusTone(inv.status) : "blue"}>{statusLabel(inv.status)}</FinChip>
                    </td>
                    <td className="num"><strong>{formatMoney(inv.total, inv.currency)}</strong></td>
                    <td className="td-menu">
                      <div className="fin-row-actions">
                        <Button variant="ghost" size="icon" onClick={() => handleDownload(inv)} aria-label={`Download ${inv.invoiceNumber}`} title="Download PDF">
                          <Icon name="download" size={16} />
                        </Button>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label={`Actions for ${inv.invoiceNumber}`}>
                              <Icon name="dotsV" size={16} />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-48 rounded-md">
                            <DropdownMenuItem onClick={() => navigate(`/invoice/${inv.id}`)} className="rounded-md">
                              <Icon name="eye" size={15} className="mr-2" /> View
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleEdit(inv.id)} className="rounded-md">
                              <Icon name="pencil" size={15} className="mr-2" /> Update
                            </DropdownMenuItem>
                            {canDeleteInvoiceRow(inv) ? (
                              <DropdownMenuItem onClick={() => handleDelete(inv)} className="rounded-md text-destructive focus:text-destructive">
                                <Icon name="trash" size={15} className="mr-2" /> Delete
                              </DropdownMenuItem>
                            ) : null}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </FinCard>
    </FinPage>
  );
}
