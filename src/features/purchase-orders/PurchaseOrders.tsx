import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Supplier, type Product, type Order, type PurchaseOrder, type PurchaseOrderLine } from '../../lib/db';
import { cn, money } from '../../lib/utils';
import { useAuth } from '../../store/AuthContext';
import { toast } from 'sonner';
import { Plus, Minus, Check, X } from 'lucide-react';

function useValidatePOLines(lines: PurchaseOrderLine[]) {
  const [errors, setErrors] = useState<{ productId: number; message: string }[]>([]);
  const seen = new Set<number>();
  for (const line of lines) {
    if (line.quantity <= 0) {
      setErrors((prev) => [...prev, { productId: line.productId, message: 'Quantity must be > 0' }]);
    }
    if (seen.has(line.productId)) {
      setErrors((prev) => [...prev, { productId: line.productId, message: 'Duplicate product line' }]);
    }
    seen.add(line.productId);
  }
  return errors;
}

export default function PurchaseOrders() {
  const { user, role } = useAuth();

  const suppliers = useLiveQuery(() => db.suppliers.orderBy('name').toArray(), []);
  const products = useLiveQuery(() => db.products.where('isArchived').equals(false).toArray(), []);
  const purchaseOrders = useLiveQuery(() => db.purchaseOrders.orderBy('createdAt').reverse().toArray(), []);

  const [formSupplier, setFormSupplier] = useState<number | undefined>(undefined);
  const [formPONumber, setFormPONumber] = useState<string>('');
  const [formStatus, setFormStatus] = useState<'Draft' | 'Ordered' | 'Partly received' | 'Received' | 'Cancelled'>('Draft');
  const [formNote, setFormNote] = useState<string>('');
  const formPORef = useRef<HTMLFormElement>(null);

  const [newLineProduct, setNewLineProduct] = useState<number | undefined>(undefined);
  const [newLineQuantity, setNewLineQuantity] = useState<number>(1);
  const newLineCostRef = useRef<HTMLInputElement>(null);

  const [editLineId, setEditLineId] = useState<number | null>(null);
  const [editLineQuantity, setEditLineQuantity] = useState<number>(1);
  const [editLineCost, setEditLineCost] = useState<number>(0);

  // --- Add PO ---
  async function handleAddPO() {
    if (!formSupplier || !formPONumber.trim()) {
      toast.error('Supplier and PO number are required');
      return;
    }
    const lines = (purchaseOrders ?? []).filter((po) => po.poNumber === formPONumber.trim() && po.status === 'Draft').map((po) => po.lines).flat();
    if (lines.length === 0) {
      toast.error('Add at least one line to the PO first');
      return;
    }

    const newPO: PurchaseOrder = {
      id: undefined,
      poNumber: formPONumber.trim(),
      supplierId: formSupplier,
      status: 'Draft',
      lines: [],
      paidAmount: 0,
      createdAt: new Date().toISOString(),
      note: formNote.trim() || undefined,
    };

    try {
      await db.purchaseOrders.add(newPO);
      toast.success('Purchase order created: ' + formPONumber);
      setFormSupplier(undefined);
      setFormPONumber('');
      setFormStatus('Draft');
      setFormNote('');
      formPORef.current?.reset();
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to create purchase order');
    }
  }

  // --- Receive PO ---
  async function handleReceivePO(poId: number, receivedLines: PurchaseOrderLine[], imeiInputs: string[]) {
    const po = purchaseOrders?.find((po) => po.id === poId);
    if (!po) return;

    // Calculate weighted average cost for each product
    for (const line of receivedLines) {
      const product = products?.find((p) => p.id === line.productId);
      if (!product) continue;

      const stockBefore = product.stock ?? 0;
      const oldCost = product.costPrice ?? 0;
      const qtyReceived = line.received;

      // New cost = (Stock_before * Old_cost + Qty_received * Unit_cost) / (Stock_before + Qty_received)
      const newCost = stockBefore > 0
        ? Number(((stockBefore * oldCost + qtyReceived * line.unitCost) / (stockBefore + qtyReceived)).toFixed(2))
        : line.unitCost;

      // Update product cost price
      await db.products.update(product.id!, { costPrice: newCost });

      // Adjust stock with 'restock' type and PO reference
      await db.stockMovements.add({
        id: undefined,
        productId: line.productId,
        type: 'restock',
        delta: qtyReceived,
        before: stockBefore,
        after: stockBefore + qtyReceived,
        note: `PO-${po.poNumber} received`,
        orderNumber: po.poNumber,
        userId: user!.id!,
        userName: user!.fullName,
        timestamp: new Date().toISOString(),
      });

      // If IMEI-tracked product, ask for IMEIs
      if (product.tracksImei && qtyReceived > 0) {
        const imeiList = imeiInputs.filter((v: string) => v.trim()).map((v: string) => v.trim());
        // For now, just log; in a full UI you'd show a modal
        console.log('IMEIs for product', product.name, ':', imeiList);
      }
    }

    // Update PO status
    const allReceived = receivedLines.reduce((acc, line) => acc + line.received, 0);
    const totalOrdered = po.lines.reduce((acc, line) => acc + line.quantity, 0);
    const newStatus = allReceived >= totalOrdered ? 'Received' : allReceived > 0 ? 'Partly received' : po.status;

    await db.purchaseOrders.update(poId, {
      status: newStatus,
      lines: [...po.lines.map((l) => ({ ...l, received: l.received + receivedLines.find((rl) => rl.productId === l.productId)?.received ?? 0))]),
    });

    toast.success('Purchase order received');
  }

  // --- Form state for adding line ---
  const [showAddLine, setShowAddLine] = useState(false);

  return (
    <div className="p-4">
      <h2 className="text-[20px] font-bold text-ink mb-4">Purchase Orders</h2>

      {/* --- Create PO form --- */}
      <div className="rounded-[20x] bg-white p-5 shadow-soft mb-6">
        <p className="text-[15px] font-bold text-ink">Create Purchase Order</p>
        <form ref={formPORef} onSubmit={(e) => {
          e.preventDefault();
          handleAddPO();
        }}>
          <div className="grid grid-cols-2 gap-4 mb-4">
            <div>
              <label className="block text-xs font-semibold text-muted mb-1">Supplier</label>
              <select
                value={formSupplier}
                onChange={(e) => setFormSupplier(Number(e.target.value))}
                className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
              >
                <option value="">Select supplier</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id!}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-muted mb-1">PO Number</label>
              <input
                value={formPONumber}
                onChange={(e) => setFormPONumber(e.target.value)}
                className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
                placeholder="PO-0012"
                required
              />
            </div>
          </div>

          <div className="mb-4">
            <label className="block text-xs font-semibold text-muted mb-1">Status</label>
            <select
              value={formStatus}
              onChange={(e) => setFormStatus(e.target.value as any)}
              className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
            >
              <option value="Draft">Draft</option>
              <option value="Ordered">Ordered</option>
              <option value="Partly received">Partly received</option>
              <option value="Received">Received</option>
              <option value="Cancelled">Cancelled</option>
            </select>
          </div>

          <div className="mb-4">
            <label className="block text-xs font-semibold text-muted mb-1">Note</label>
            <input
              value={formNote}
              onChange={(e) => setFormNote(e.target.value)}
              className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
              placeholder="e.g. Urgent order for stock fill"
            />
          </div>

          <button
            type="submit"
            className="w-full h-11 rounded-full bg-ink px-5 text-[13px] font-bold text-white transition hover:brightness-105"
          >
            Create PO
          </button>
        </form>
      </div>

      {/* --- Add line to Draft PO --- */}
      {role === 'Manager' && (
        <div className="rounded-[20x] bg-white p-5 shadow-soft mb-6">
          <p className="text-[15px] font-bold text-ink">Add Line to Draft PO</p>
          <form>
            <div className="grid grid-cols-3 gap-4 mb-4">
              <select
                className="col-span-2 w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
                onChange={(e) => setNewLineProduct(Number(e.target.value))}
              >
                <option value="">Select product</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id!}>
                    {p.name} (stock: {p.stock ?? 0})
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                value={newLineQuantity}
                onChange={(e) => setNewLineQuantity(Number(e.target.value))}
                className="col-3 w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
                placeholder="Qty"
                required
              />
              <input
                type="number"
                min={0}
                step="0.01"
                value={newLineCost}
                onChange={(e) => setEditLineCost(Number(e.target.value))}
                className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
                placeholder="Unit cost"
                required
              />
            </div>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => setShowAddLine(false)}
                className="flex-1 h-10 rounded-full bg-[#F3F4F6] text-[13px] font-bold text-ink transition hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => setShowAddLine(false)}
                className="flex-[2] h-10 rounded-full bg-gradient-to-br from-[#FF7A00] to-[#FF4D00] text-[13px] font-bold text-white shadow-glow transition:hover:brightness-105"
                disabled={!newLineProduct || newLineQuantity <= 0}
              >
                Add line
              </button>
            </div>
          </form>
        </div>
      )}

      {/* --- Purchase Orders list --- */}
      <div className="rounded-[20x] bg-white p-5 shadow-soft">
        <p className="text-[15px] font-bold text-ink">Purchase Order History</p>

        {purchaseOrders.length === 0 ? (
          <p className="text-[13px] text-muted">No purchase orders yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-[#F3F4F6] text-muted">
                  <th className="px-5 py-3.5 font-semibold">PO #</th>
                  <th className="px-5 py-3.5 font-semibold">Supplier</th>
                  <th className="px-5 py-3.5 font-semibold">Status</th>
                  <th className="px-5 py-3.5 font-semibold">Total Qty</th>
                  <th className="px-5 py-3.5 font-semibold">Received</th>
                  <th className="px-5 py-3.5 font-semibold">Owed</th>
                  <th className="px-5 py-3.5 font-semibold" /> </th>
                </tr>
              </thead>
              <tbody>
                {purchaseOrders.map((po) => {
                  const totalQty = po.lines.reduce((sum, line) => sum + line.quantity, 0);
                  const receivedQty = po.lines.reduce((sum, line) => sum + line.received, 0);
                  const owed = totalQty - receivedQty;
                  const statusLabel = po.status;
                  return (
                    <tr key={po.id} className="border-b border-[#F9FAFB] hover:bg-[#FDFDFD]">
                      <td className="px-5 py-3.5 font-bold text-ink">{po.poNumber}</td>
                      <td className="px-5 py-3.5 text-muted">
                        {suppliers?.find((s) => s.id === po.supplierId)?.name || '—'}
                      </td>
                      <td className="px-5 py-3.5">
                        <span className={cn('rounded-full text-[11px] font-bold', po.status === 'Received' ? 'bg-green-50 text-green-600' : po.status === 'Cancelled' ? 'bg-red-50 text-red-600' : 'bg-yellow-50 text-orange-600')}>
                          {po.status}
                        </span>
                      </td>
                      <td className="px-5 py-3.5">{totalQty}</td>
                      <td className="px-5 py-3.5">{receivedQty}</td>
                      <td className="px-5 py-3.5">
                        {owed > 0 ? `${money(owed)} value` : '—'}
                      </td>
                      <td className="px-5 py-3.5">
                        {role === 'Manager' && (
                          <button
                            onClick={() => handleReceivePO(po.id!, po.lines, [])}
                            title="Receive"
                            className="rounded-full bg-green-50 px-2 text-[11px] font-bold text-green-600 transition:hover:bg-green-100"
                          >
                            Receive
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}