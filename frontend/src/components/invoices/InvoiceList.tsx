import { Plus, Download, MoreVertical, Edit, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { getInvoices, deleteInvoice, downloadInvoicePdf } from "@/services/invoiceService";

interface Invoice {
  id: string; // This is the GUID from backend
  invoiceNumber: string;
  clientName: string;
  invoiceDate: string;
  status: string;
  total: number;
  items: any[];
}

export default function InvoiceList() {
  const navigate = useNavigate();
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  // State to track which dropdown is open (by Invoice ID)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  useEffect(() => {
    fetchInvoices();
  }, []);

  const fetchInvoices = async () => {
    try {
      const data = await getInvoices() as any;
      setInvoices(data || []);
    } catch (err) {
      console.error("Failed to load invoices", err);
    }
  };

  // --- ACTIONS ---

  const handleDownload = (invoice: Invoice) => {
    downloadInvoicePdf(invoice.id).catch((error) => {
      console.error("Download error", error);
    });
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Are you sure you want to delete this invoice?")) return;

    try {
      await deleteInvoice(id);
      // Remove from UI immediately
      setInvoices(prev => prev.filter(inv => inv.id !== id));
      setOpenMenuId(null); // Close menu
    } catch (error) {
      console.error("Delete error", error);
    }
  };

  const handleEdit = (id: string) => {
    // Navigate to the edit page (You need to create this route next!)
    navigate(`/invoice/${id}/edit`);
  };

  return (
    <div className="page-shell" onClick={() => setOpenMenuId(null)}>
      {/* ^^^ clicking anywhere else closes the menu */}

      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="page-title">Invoices</h1>
          <p className="page-subtitle">Manage your billing and payments</p>
        </div>
        <button
          onClick={(e) => { e.stopPropagation(); navigate('/invoice/create'); }}
          className="inline-flex h-9 items-center gap-2 rounded-control bg-primary px-3 text-[13px] font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-brand-active"
        >
          <Plus size={20} /> Create New Invoice
        </button>
      </div>

      <div className="surface-card overflow-visible">
        {/* overflow-visible is important for dropdowns to show! */}
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-subtle/50 text-muted-foreground text-sm border-b border-border">
              <th className="p-4 font-semibold">Invoice #</th>
              <th className="p-4 font-semibold">Client</th>
              <th className="p-4 font-semibold">Date</th>
              <th className="p-4 font-semibold">Status</th>
              <th className="p-4 font-semibold text-right">Amount (CAD)</th>
              <th className="p-4 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {invoices.map((inv) => (
              <tr key={inv.id} className="border-b border-border hover:bg-subtle transition-colors">
                <td className="p-4 font-medium text-primary">{inv.invoiceNumber}</td>
                <td className="p-4 text-foreground">{inv.clientName}</td>
                <td className="p-4 text-muted-foreground text-sm">{new Date(inv.invoiceDate).toLocaleDateString()}</td>
                <td className="p-4">
                  <span className="px-3 py-1 rounded-full text-xs font-medium bg-info text-info border border-info">
                    {inv.status || 'Saved'}
                  </span>
                </td>
                <td className="p-4 text-right font-semibold text-foreground">
                  {new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(inv.total)}
                </td>

                {/* --- ACTION COLUMN --- */}
                <td className="p-4 text-right relative">
                  <div className="flex items-center justify-end gap-2">
                    {/* Download Icon */}
                    <button
                      onClick={(e) => { e.stopPropagation(); handleDownload(inv); }}
                      className="p-2 text-primary hover:bg-primary/10 rounded transition-colors"
                    >
                      <Download size={18} />
                    </button>

                    {/* 3-Dot Menu Button */}
                    <div className="relative">
                      <button
                        onClick={(e) => {
                          e.stopPropagation(); // Prevent closing immediately
                          setOpenMenuId(openMenuId === inv.id ? null : inv.id);
                        }}
                        className="p-2 text-muted-foreground hover:text-muted-foreground hover:bg-brand-hover rounded transition-colors"
                      >
                        <MoreVertical size={18} />
                      </button>

                      {/* --- THE DROPDOWN MENU --- */}
                      {openMenuId === inv.id && (
                        <div className="absolute right-0 mt-2 w-48 bg-card rounded-md shadow-card z-50 border border-border animate-in fade-in zoom-in-95 duration-100 origin-top-right">
                          <div className="py-1">
                            <button
                              onClick={(e) => { e.stopPropagation(); handleEdit(inv.id); }}
                              className="w-full text-left px-4 py-2 text-sm text-border hover:bg-subtle flex items-center"
                            >
                              <Edit size={16} className="mr-2 text-info" /> Update
                            </button>
                            <button
                              onClick={(e) => { e.stopPropagation(); handleDelete(inv.id); }}
                              className="w-full text-left px-4 py-2 text-sm text-destructive hover:bg-destructive flex items-center"
                            >
                              <Trash2 size={16} className="mr-2" /> Delete
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
