import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Eye, Printer } from 'lucide-react';
import { db, type LastReceipt, type Order, type OrderStatus } from '../../lib/db';
import { money } from '../../lib/utils';
import { CategoryPill, EmptyState, RefundModal, SearchInput, StatusBadge } from '../../components/ui';
import { useAuth } from '../../store/AuthContext';
import ReceiptModal from '../pos/ReceiptModal';

const TABS = ['All Orders', 'Completed', 'Refunded'] as const;

/** Convert a saved Order into a LastReceipt for printing. */
export function orderToReceipt(o: Order): LastReceipt {
  return {
    orderNumber: o.orderNumber,
    lines: o.items.map((i) => ({
      productId: i.productId,
      productName: i.productName,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
      discountPct: 0,
      subtotal: i.subtotal,
      imeis: i.imeis,
    })),
    sub: o.subtotal,
    disc: o.discount,
    tax: Number((o.totalAmount - o.subtotal + o.discount).toFixed(2)),
    total: o.totalAmount,
    tendered: o.totalAmount,
    change: 0,
    pay: o.paymentMethod,
    cashier: o.workerName,
    ts: o.timestamp,
    payments: o.payments,
  };
}

export default function Orders() {
  const { user } = useAuth();
  const [tab, setTab] = useState<(typeof TABS)[number]>('All Orders');
  const [query, setQuery] = useState('');
  const [view, setView] = useState<Order | null>(null);
  const [printReceipt, setPrintReceipt] = useState<LastReceipt | null>(null);
  const [refundModalOpen, setRefundModalOpen] = useState(false);
  const [refundTarget, setRefundTarget] = useState<Order | null>(null);
  const [refundBusy, setRefundBusy] = useState(false);

  const all = useLiveQuery(() => db.orders.orderBy('timestamp').reverse().toArray(), []);
  const scoped = useMemo(() => {
    let list = all ?? [];
    // Workers only see their own orders; managers see everything.
    if (user?.role === 'Worker') list = list.filter((o) => o.workerId === user.id);
    if (tab !== 'All Orders') list = list.filter((o) => o.status === (tab as OrderStatus));
    const q = query.trim().toLowerCase();
    if (q) list = list.filter((o) => `${o.orderNumber} ${o.workerName}`.toLowerCase().includes(q));
    return list;
  }, [all, tab, query, user]);

  async function refund(o: Order) {
    if (o.id == null) return;
    setRefundTarget(o);
    setRefundModalOpen(true);
  }

  async function handleRefundConfirm(reason: string) {
    const o = refundTarget;
    if (!o || o.id == null) return;
    setRefundBusy(true);
    try {
      await db.transaction(
        'rw',
        [db.orders, db.products, db.workerLogs, db.customers, db.stockMovements, db.serials],
        async () => {
        await db.orders.update(o.id!, {
          status: 'Refunded',
          refundReason: reason,
          refundedAt: new Date().toISOString(),
          refundedBy: user!.fullName,
        });
        for (const item of o.items) {
          const p = await db.products.get(item.productId);
          if (p) {
            const before = p.stock ?? 0;
            let after: number;
            if (p.tracksImei) {
              // Flip the sold serials back to in_stock.
              const lineImeis = item.imeis ?? [];
              for (const imei of lineImeis) {
                const serial = await db.serials.where('imei').equals(imei).first();
                if (serial && serial.status === 'sold' && serial.orderNumber === o.orderNumber) {
                  await db.serials.update(serial.id!, {
                    status: 'in_stock',
                    orderNumber: undefined,
                    soldAt: undefined,
                  });
                }
              }
              after = await db.serials
                .where('productId')
                .equals(item.productId)
                .filter((s) => s.status === 'in_stock')
                .count();
            } else {
              after = before + item.quantity;
            }
            await db.products.update(item.productId, { stock: after });
            await db.stockMovements.add({
              productId: item.productId,
              type: 'refund',
              delta: item.quantity,
              before,
              after,
              note: `Refund ${o.orderNumber}`,
              userId: user!.id!,
              userName: user!.fullName,
              timestamp: new Date().toISOString(),
            });
          }
        }
        // Reverse the customer's lifetime totals for this refunded order.
        if (o.customerId != null) {
          const customer = await db.customers.get(o.customerId);
          if (customer) {
            await db.customers.update(o.customerId, {
              totalSpend: Math.max(0, Number((customer.totalSpend - o.totalAmount).toFixed(2))),
              orderCount: Math.max(0, (customer.orderCount ?? 0) - 1),
            });
          }
        }
        await db.workerLogs.add({
          workerId: user!.id!,
          workerName: user!.fullName,
          actionType: 'ORDER_CANCELLED',
          description: `Refunded Order ${o.orderNumber} (${money(o.totalAmount)}) · reason: ${reason} · by ${user!.fullName}`,
          amount: o.totalAmount,
          timestamp: new Date().toISOString(),
        });
      });
    } finally {
      setRefundBusy(false);
      setRefundModalOpen(false);
      setRefundTarget(null);
    }
  }

// Auto-print when a receipt is queued for printing (after it renders).
useEffect(() => {
  if (printReceipt) {
    const t = setTimeout(() => window.print(), 50);
    return () => clearTimeout(t);
  }
}, [printReceipt]);

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[22px] font-bold tracking-tight text-ink">{user?.role === 'Manager' ? 'Purchases' : 'My Orders'}</h1>
        <SearchInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search…" className="w-44 md:w-56" />
      </div>

      <div className="mt-4 flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        {TABS.map((t) => (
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
                  <td className="px-5 py-3.5 text-muted">{new Date(o.timestamp).toLocaleString()}</td>
                  <td className="px-5 py-3.5">
                    <span className="rounded-full bg-[#F3F4F6] px-2.5 py-1 text-[11px] font-bold text-ink">{o.workerName}</span>
                  </td>
                  <td className="px-5 py-3.5 text-muted">
                    {o.customerName ? o.customerName : ''}
                  </td>
                  <td className="max-w-[220px] truncate px-5 py-3.5 text-muted">
                    {o.items.map((i) => `${i.productName} ×${i.quantity}`).join(', ')}
                  </td>
                  <td className="px-5 py-3.5 font-bold text-ink">{money(o.totalAmount)}</td>
                  <td className="px-5 py-3.5"><StatusBadge status={o.status} /></td>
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
                      {user?.role === 'Manager' && o.status === 'Completed' && (
                        <button onClick={() => refund(o)} title="Refund" className="rounded-full bg-red-50 px-3 text-[11px] font-bold text-red-500 transition hover:bg-red-100">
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
            <p className="mt-1 text-xs text-muted">{new Date(view.timestamp).toLocaleString()} · {view.workerName}{view.customerName ? ' · ' + view.customerName : ''} · {view.paymentMethod}</p>
            <div className="mt-4 space-y-2 border-t border-[#F3F4F6] pt-4 text-[13px]">
              {view.items.map((i, idx) => (
                <div key={idx} className="flex justify-between">
                  <span className="text-ink">{i.productName} <span className="text-faint">×{i.quantity}</span></span>
                  <span className="font-bold">{money(i.subtotal)}</span>
                </div>
              ))}
              <div className="flex justify-between pt-2 text-muted"><span>Subtotal</span><span>{money(view.subtotal)}</span></div>
              <div className="flex justify-between text-muted"><span>Discount</span><span className="text-brand-600">-{money(view.discount)}</span></div>
              <div className="flex justify-between border-t border-[#F3F4F6] pt-2 text-[15px] font-extrabold text-ink">
                <span>Total</span><span>{money(view.totalAmount)}</span>
              </div>
            </div>
            <button onClick={() => setView(null)} className="mt-5 h-11 w-full rounded-full bg-ink text-sm font-bold text-white">Close</button>
          </div>
        </div>
      )}

      <ReceiptModal receipt={printReceipt} onClose={() => setPrintReceipt(null)} />

      {refundModalOpen && refundTarget && (
        <RefundModal
          order={refundTarget}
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
