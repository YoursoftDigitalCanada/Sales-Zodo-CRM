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

interface Invoice {
  id: string; // This is the GUID from backend
  invoiceNumber: string;
  clientName: string;
  issueDate: string | null;
  status: string;
  total: number;
  currency: string;
}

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
});

const LIST_FILTER_KEYS = ['clientId', 'contactId', 'projectId', 'quoteId', 'contractId'] as const;

export default function InvoiceList() {
  const navigate = useNavigate();
  const { toast } = useToast();
  useInvoiceCreateShortcut(); // shell top bar "Create Invoice"
  const [searchParams] = useSearchParams();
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
      const data = await getInvoices(filters);
      setInvoices((Array.isArray(data) ? data : []).map((row) => toInvoiceRow(row as Record<string, any>)));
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
        {loading ? (
          <FinLoading label="Loading invoices..." />
        ) : loadError ? (
          <FinEmpty
            icon="receipt"
            title="Could not load invoices"
            body={loadError}
            action={<Button variant="secondary" onClick={() => void fetchInvoices()}>Retry</Button>}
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
                            <button type="button" onClick={() => navigate(`/invoice/${inv.id}`)} style={{ all: "unset", cursor: "pointer" }} title="View invoice">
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
                    <td className="nowrap muted">{inv.issueDate ? new Date(inv.issueDate).toLocaleDateString() : "—"}</td>
                    <td>
                      <FinChip tone={inv.status ? statusTone(inv.status) : "blue"}>{inv.status || 'DRAFT'}</FinChip>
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
                            <DropdownMenuItem onClick={() => handleDelete(inv)} className="rounded-md text-destructive focus:text-destructive">
                              <Icon name="trash" size={15} className="mr-2" /> Delete
                            </DropdownMenuItem>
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
