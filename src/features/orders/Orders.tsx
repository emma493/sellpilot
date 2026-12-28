import { useEffect, useMemo, useState } from 'react';
import { Eye, Printer } from 'lucide-react';
import { money } from '../../lib/utils';
import { toast } from 'sonner';
import { CategoryPill, EmptyState, RefundModal, SearchInput, StatusBadge } from '../../components/ui';
import { useAuth } from '../../store/AuthContext';
import { isManagement } from '../../lib/permissions';
import ReceiptModal from '../pos/ReceiptModal';
import { useQuery, useMutation } from '../../lib/useQuery';

interface Order {
  id: number;
  orderNumber: string;
  workerId: number;
  workerName: string;
  customerId: number | null;
  customerName: string | null;
  customerPhone: string | null;
  items: Array<{
    productId: number;
    productName: string;
    specs: string;
    color: string;
    quantity: number;
    unitPrice: number;
    unitCost: number | null;
    discountPct: number;
    lineTotal: number;
    imeis: string[];
    refundedQty: number;
  }>;
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  tendered: number;
  changeDue: number;
  status: string;
  createdAt: string;
}

interface Receipt {
  orderNumber: string;
  lines: Array<{
    productId: number;
    productName: string;
    quantity: number;
    unitPrice: number;
    discountPct: number;
    subtotal: number;
    imeis?: string[];
  }>;
  sub: number;
  disc: number;
  tax: number;
  total: number;
  tendered: number;
  change: number;
  pay: string;
  cashier: string;
  ts: string;
}

/** Convert a saved Order into a LastReceipt for printing. */
export function orderToReceipt(o: Order): Receipt {
  return {
    orderNumber: o.orderNumber,
    lines: o.items.map((i) => ({
      productId: i.productId,
      productName: i.productName,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
      discountPct: i.discountPct,
      subtotal: i.lineTotal,
      imeis: i.imeis,
    })),
    sub: o.subtotal,
    disc: o.discount,
    tax: o.tax,
    total: o.total,
    tendered: o.tendered,
    change: o.changeDue,
    pay: 'Cash',
    cashier: o.workerName,
    ts: o.createdAt,
  };
}

export default function Orders() {
  const { user } = useAuth();
  const [tab, setTab] = useState<('All Orders' | 'Completed' | 'Partially refunded' | 'Refunded')>('All Orders');
  const [query, setQuery] = useState('');
  const [view, setView] = useState<Order | null>(null);
  const [printReceipt, setPrintReceipt] = useState<Receipt | null>(null);
  const [refundModalOpen, setRefundModalOpen] = useState(false);
  const [refundTarget, setRefundTarget] = useState<Order | null>(null);
  const [refundBusy, setRefundBusy] = useState(false);

  const { data: all } = useQuery<Order[]>('/api/orders', [], 30000);
  const list = all ?? [];
  const scoped = useMemo(() => {
    let filtered = list;
    // Workers only see their own orders; managers see everything.
    if (user?.role === 'Worker') filtered = filtered.filter((o) => o.workerId === user.id);
    if (tab !== 'All Orders') filtered = filtered.filter((o) => o.status === tab);
    const q = query.trim().toLowerCase();
    if (q) filtered = filtered.filter((o) => `${o.orderNumber} ${o.workerName}`.toLowerCase().includes(q));
    return filtered;
  }, [list, tab, query, user]);

  const { run: refundRun } = useMutation();

  async function refund(o: Order) {
    setRefundTarget(o);
    setRefundModalOpen(true);
  }

  async function handleRefundConfirm(
    items: { productId: number; quantity: number; imeis?: string[] }[],
    reason: string,
  ) {
    const o = refundTarget;
    if (!o || o.id == null) return;
    setRefundBusy(true);
    try {
      const res = await refundRun(`/api/orders/${o.id}/refund`, {
        items: items.map((i) => ({ orderItemId: i.productId, quantity: i.quantity, reason })),
        restock: true,
      });
      if (!res) {
        toast.error('Refund failed');
      }
    } finally {
      setRefundBusy(false);
      setRefundModalOpen(false);
      setRefundTarget(null);
    }
  }

  useEffect(() => {
    if (printReceipt) {
      const t = setTimeout(() => window.print(), 50);
      return () => clearTimeout(t);
    }
  }, [printReceipt]);

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[22px] font-bold tracking-tight text-ink">{isManagement(user?.role) ? 'Purchases' : 'My Orders'}</h1>
        <SearchInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search…" className="w-44 md:w-56" />
      </div>

      <div className="mt-4 flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        {(['All Orders', 'Completed', 'Partially refunded', 'Refunded'] as const).map((t) => (
          <CategoryPill key={t} active={tab === t} onClick={() => setTab(t)}>
            {t}
          </CategoryPill>
        ))}
      </div>

      <div className="mt-5 overflow-hidden rounded-[20px] bg-white shadow-soft">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-[13px]">
            <thead>
              <tr className="border-b border-[#F3F4F6] text-muted">
                {['Order ID', 'Date / Time', 'Worker', 'Customer', 'Items', 'Total', 'Status', 'Action'].map((h) => (
                  <th key={h} className="px-5 py-3.5 font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {scoped.map((o) => (
                <tr key={o.id} className="border-b border-[#F9FAFB] transition last:border-0 hover:bg-[#FDFDFD]">
                  <td className="px-5 py-3.5 font-bold text-ink">{o.orderNumber}</td>
                  <td className="px-5 py-3.5 text-muted">{new Date(o.createdAt).toLocaleString()}</td>
                  <td className="px-5 py-3.5">
                    <span className="rounded-full bg-[#F3F4F6] px-2.5 py-1 text-[11px] font-bold text-ink">{o.workerName}</span>
                  </td>
                  <td className="px-5 py-3.5 text-muted">
                    {o.customerName ? o.customerName : ''}
                  </td>
                  <td className="max-w-[220px] truncate px-5 py-3.5 text-muted">
                    {o.items.map((i) => `${i.productName} ×${i.quantity}`).join(', ')}
                  </td>
                  <td className="px-5 py-3.5 font-bold text-ink">{money(o.total)}</td>
                  <td className="px-5 py-3.5"><StatusBadge status={o.status as 'Completed' | 'Partially refunded' | 'Refunded'} /></td>
                  <td className="px-5 py-3.5">
                    <div className="flex gap-1.5">
                      <button onClick={() => setView(o)} title="View receipt" className="grid h-8 w-8 place-items-center rounded-full bg-[#F3F4F6] text-muted transition hover:bg-brand-50 hover:text-brand-600">
                        <Eye size={14} />
                      </button>
                      <button
                        onClick={() => setPrintReceipt(orderToReceipt(o))}
                        title="Print invoice"
                        className="grid h-8 w-8 place-items-center rounded-full bg-[#F3F4F6] text-muted transition hover:bg-brand-50 hover:text-brand-600"
                      >
                        <Printer size={14} />
                      </button>
                      {isManagement(user?.role) && (o.status === 'Completed' || o.status === 'Partially refunded') && (
                        <button
                          onClick={() => refund(o)}
                          title="Refund"
                          className="rounded-full bg-red-50 px-3 text-[11px] font-bold text-red-500 transition hover:bg-red-100"
                        >
                          Refund
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {scoped.length === 0 && (
          <div className="p-6">
            <EmptyState title="No orders yet" hint="Completed checkouts appear here with worker, items and payment totals." />
          </div>
        )}
      </div>

      {view && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4" onClick={() => setView(null)}>
          <div className="w-full max-w-md rounded-[28px] bg-white p-6 shadow-shell" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-[18px] font-bold text-ink">Receipt {view.orderNumber}</h3>
              <StatusBadge status={view.status} />
            </div>
            <p className="mt-1 text-xs text-muted">{new Date(view.createdAt).toLocaleString()} · {view.workerName}{view.customerName ? ' · ' + view.customerName : ''}</p>
            <div className="mt-4 space-y-2 border-t border-[#F3F4F6] pt-4 text-[13px]">
              {view.items.map((i, idx) => (
                <div key={idx} className="flex justify-between">
                  <span className="text-ink">{i.productName} <span className="text-faint">×{i.quantity}</span></span>
                  <span className="font-bold">{money(i.lineTotal)}</span>
                </div>
              ))}
              <div className="flex justify-between pt-2 text-muted"><span>Subtotal</span><span>{money(view.subtotal)}</span></div>
            </div>
            <button onClick={() => setView(null)} className="mt-5 h-11 w-full rounded-full bg-ink text-sm font-bold text-white">Close</button>
          </div>
        </div>
      )}

      <ReceiptModal receipt={printReceipt} onClose={() => setPrintReceipt(null)} />

      {refundModalOpen && refundTarget && (
        <RefundModal
          order={refundTarget as any}
          onConfirm={handleRefundConfirm}
          onClose={() => {
            setRefundModalOpen(false);
            setRefundTarget(null);
          }}
          busy={refundBusy}
        />
      )}
    </div>
  );
}
