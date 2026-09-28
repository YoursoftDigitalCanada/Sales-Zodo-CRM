import { useEffect, useState } from "react";
import { getClients } from "@/services/clientService";
import type { ClientEntity } from "@/features/clients/services/clients-service";
import { createInvoice } from "@/services/invoiceService";

type Props = {
  onSuccess: () => void;
};

export function AddInvoiceDialog({ onSuccess }: Props) {
  const [open, setOpen] = useState(false);
  const [clients, setClients] = useState<ClientEntity[]>([]);
  const [clientId, setClientId] = useState("");
  const [items, setItems] = useState([
    { itemName: "", quantity: 1, unitPrice: 0, total: 0 },
  ]);

  useEffect(() => {
    if (open) getClients().then(setClients);
  }, [open]);

  const updateItem = (index: number, patch: Partial<(typeof items)[number]>) => {
    setItems((current) => current.map((item, itemIndex) => {
      if (itemIndex !== index) return item;
      const updated = { ...item, ...patch };
      return { ...updated, total: updated.quantity * updated.unitPrice };
    }));
  };

  const addRow = () =>
    setItems([...items, { itemName: "", quantity: 1, unitPrice: 0, total: 0 }]);

  const total = items.reduce((s, i) => s + i.total, 0);

  const submit = async () => {
    if (!clientId) return alert("Select client");

    await createInvoice({
      clientId,
      invoiceNumber: `INV-${Date.now()}`,
      invoiceDate: new Date().toISOString(),
      dueDate: new Date().toISOString(),
      currency: "CAD",
      items: items.map((item) => ({
        itemName: item.itemName,
        description: item.itemName,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        amount: item.total,
        taxApplied: false,
      })),
      taxRate: 0,
      discountAmount: 0,
    });

    setOpen(false);
    setItems([{ itemName: "", quantity: 1, unitPrice: 0, total: 0 }]);
    onSuccess();
  };

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="bg-cyan-500 text-[#0F172A] px-4 py-2 rounded-md"
      >
        + Add Invoice
      </button>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 backdrop-blur-sm">
      <div className="bg-white w-[700px] rounded-md p-6">
        <h2 className="text-lg font-semibold mb-4">Create Invoice</h2>

        {/* Client */}
        <label className="block text-sm mb-1">Client</label>
        <select
          className="w-full border rounded p-2 mb-4"
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
        >
          <option value="">Select client</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.clientName || c.name || "Organization"}
            </option>
          ))}
        </select>

        {/* Items */}
        <div className="space-y-2">
          {items.map((item, i) => (
            <div key={i} className="grid grid-cols-4 gap-2">
              <input
                className="border p-2 rounded"
                placeholder="Item"
                value={item.itemName}
                onChange={(e) => updateItem(i, { itemName: e.target.value })}
              />
              <input
                type="number"
                className="border p-2 rounded"
                value={item.quantity}
                onChange={(e) => updateItem(i, { quantity: Number(e.target.value) })}
              />
              <input
                type="number"
                className="border p-2 rounded"
                value={item.unitPrice}
                onChange={(e) => updateItem(i, { unitPrice: Number(e.target.value) })}
              />
              <input
                disabled
                className="border p-2 rounded bg-white/5"
                value={item.total}
              />
            </div>
          ))}
        </div>

        <button onClick={addRow} className="text-sm text-cyan-600 mt-2">
          + Add Item
        </button>

        {/* Footer */}
        <div className="flex justify-between items-center mt-6">
          <span className="font-semibold">Total: CAD {total.toFixed(2)}</span>
          <div className="space-x-2">
            <button
              onClick={() => setOpen(false)}
              className="px-4 py-2 border rounded"
            >
              Cancel
            </button>
            <button
              onClick={submit}
              className="px-4 py-2 bg-cyan-500 text-[#0F172A] rounded"
            >
              Save Invoice
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
