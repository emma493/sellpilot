import type { ReactNode } from 'react';
import { MapPin, Phone } from 'lucide-react';
import { STATUS_STYLE, amount, payLabel } from '../../lib/online';
import { cn } from '../../lib/utils';

export type StaffOrder = {
  id: number; number: string; name: string; phone: string; status: string; fulfilment: 'delivery' | 'pickup'; address: string; note: string;
  pay_choice: string; items_total: number; delivery_fee: number; total: number; worker_id: number | null; delivery_id: number | null;
  worker_name: string | null; delivery_name: string | null; pay_method: string | null; pay_status: string | null; pay_reference: string | null;
  collected_by: number | null; collected_by_name: string | null; refunded: number; cancel_reason: string | null; confirmed_by: string | null; created_at: string;
  items: { id: number; name: string; unit_name: string; quantity: number; qty_scale: number; unit_price: number; line_total: number }[];
  events: { id: number; text: string; by_name: string; created_at: string }[];
};

export function OrderCard({ o, children, history = false }: { o: StaffOrder; children?: ReactNode; history?: boolean }) {
  return (
    <article className="rounded-3xl bg-white p-4 shadow-soft">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-extrabold text-ink">{o.number}</p>
        <span className={cn('rounded-full px-3 py-1 text-xs font-bold', STATUS_STYLE[o.status])}>{o.status}</span>
        <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-bold text-ink">{payLabel(o.pay_method, o.pay_status)}</span>
        <span className="ml-auto text-xs text-muted">{new Date(o.created_at).toLocaleString('en-GH')}</span>
      </div>
      <div className="mt-2 flex items-center gap-2 text-sm">
        <b className="text-ink">{o.name}</b>
        <a href={`tel:${o.phone}`} className="flex items-center gap-1 rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand-600"><Phone size={12} /> {o.phone}</a>
      </div>
      <p className="mt-1 flex items-start gap-1 text-xs text-muted"><MapPin size={13} className="shrink-0" /> {o.fulfilment === 'pickup' ? 'Pick up at the shop' : o.address}</p>
      {o.note && <p className="mt-1 text-xs italic text-muted">“{o.note}”</p>}
      <table className="mt-3 w-full text-sm">
        <tbody>
          {o.items.map((i) => (
            <tr key={i.id} className="border-t border-gray-50">
              <td className="py-1">{i.name}</td>
              <td className="py-1 text-xs text-muted">{i.quantity / i.qty_scale} {i.unit_name} × {amount(i.unit_price)}</td>
              <td className="py-1 text-right">{amount(i.line_total)}</td>
            </tr>
          ))}
          {o.fulfilment === 'delivery' && <tr className="border-t border-gray-50"><td className="py-1" colSpan={2}>Delivery</td><td className="py-1 text-right">{o.status === 'Pending' ? '—' : amount(o.delivery_fee)}</td></tr>}
          <tr className="border-t border-gray-200 font-extrabold"><td className="py-1" colSpan={2}>Total</td><td className="py-1 text-right">{amount(o.total)}</td></tr>
        </tbody>
      </table>
      <p className="mt-2 text-xs text-muted">
        {[o.worker_name && `Worker: ${o.worker_name}`, o.delivery_name && `Delivery: ${o.delivery_name}`, o.pay_reference && `MoMo ID: ${o.pay_reference}`,
          o.confirmed_by && `Confirmed by: ${o.confirmed_by}`, o.cancel_reason && `Cancelled: ${o.cancel_reason}`, o.refunded > 0 && `Refunded ${amount(o.refunded)}`].filter(Boolean).join(' · ')}
      </p>
      {history && (
        <details className="mt-1 text-xs text-muted">
          <summary className="cursor-pointer font-bold">History</summary>
          {o.events.map((e) => <p key={e.id}>{new Date(e.created_at).toLocaleString('en-GH')} — {e.text} ({e.by_name})</p>)}
        </details>
      )}
      {children && <div className="mt-3 flex flex-wrap items-center gap-2">{children}</div>}
    </article>
  );
}
