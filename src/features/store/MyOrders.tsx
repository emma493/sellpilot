import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { toast } from 'sonner';
import { useStore } from './StoreLayout';
import { useQuery, useMutation } from '../../lib/useQuery';
import { PICKUP_STEPS, STATUS_STYLE, STEPS, amount, primary } from '../../lib/online';
import { cn } from '../../lib/utils';

type Order = {
  id: number; number: string; status: string; fulfilment: string; items_total: number; delivery_fee: number; cancel_reason: string | null;
  created_at: string; pay_method: string | null; pay_status: string | null; delivery_name: string | null; canConfirm: boolean;
  items: { id: number; product_id: number; name: string; unit_name: string; quantity: number; qty_scale: number; line_total: number }[];
};

export default function MyOrders() {
  const { data, error, refetch } = useQuery<Order[]>('/api/shop/orders', [], 15000);
  const { run, busy, error: actionError } = useMutation();
  const { catalog, setQty } = useStore();

  if (error) return <div className="py-20 text-center"><p className="text-sm text-muted">Sign in to see your orders.</p><Link to="/account?next=/my-orders" className={cn(primary, 'mt-4 inline-flex items-center')}>Sign in</Link></div>;
  if (!data) return null;
  if (!data.length) return <p className="py-20 text-center text-sm text-muted">No orders yet.</p>;

  async function act(id: number, what: 'confirm' | 'cancel', question: string) {
    if (!window.confirm(question)) return;
    if (await run(`/api/shop/orders/${id}/${what}`, {})) toast.success(what === 'confirm' ? 'Thank you!' : 'Order cancelled');
    refetch();
  }

  function again(o: Order) {
    // Adds what is still sold, at today's prices.
    for (const i of o.items) {
      const p = catalog?.products.find((x) => x.id === i.product_id && x.inStock);
      if (!p) continue;
      const pack = p.packs.find((k) => k.name === i.unit_name && k.size === i.qty_scale);
      setQty(p.id, pack?.id, pack ? i.quantity / pack.size : i.quantity);
    }
    toast.success('Added to your order');
  }

  return (
    <div className="mx-auto max-w-lg space-y-3">
      {actionError && <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-600">{actionError}</p>}
      {data.map((o) => {
        const steps = o.fulfilment === 'pickup' ? PICKUP_STEPS : STEPS;
        const at = steps.indexOf(o.status);
        const open = o.status !== 'Delivered' && o.status !== 'Cancelled';
        return (
          <article key={o.id} className="rounded-3xl bg-white p-4 shadow-soft">
            <div className="flex items-center justify-between">
              <div><p className="font-extrabold text-ink">{o.number}</p><p className="text-xs text-muted">{new Date(o.created_at).toLocaleString('en-GH')}</p></div>
              <span className={cn('rounded-full px-3 py-1 text-xs font-bold', STATUS_STYLE[o.status])}>{o.status}</span>
            </div>
            {open && (
              <ol className="mt-4 flex">
                {steps.map((s, i) => (
                  <li key={s} className="relative flex-1 text-center">
                    {i > 0 && <span className={cn('absolute right-1/2 top-3 h-0.5 w-full', i <= at ? 'bg-brand-600' : 'bg-gray-100')} />}
                    <span className={cn('relative z-10 mx-auto grid h-6 w-6 place-items-center rounded-full text-[10px] font-bold', i <= at ? 'bg-brand-600 text-white' : 'bg-gray-100 text-muted')}>{i <= at ? <Check size={13} /> : i + 1}</span>
                    <span className="mt-1 block text-[10px] font-semibold text-muted">{s}</span>
                  </li>
                ))}
              </ol>
            )}
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer font-bold text-brand-600">{o.items.length} {o.items.length === 1 ? 'item' : 'items'} · {amount(o.items_total + o.delivery_fee)}</summary>
              <ul className="mt-2 space-y-1">
                {o.items.map((i) => <li key={i.id} className="flex justify-between gap-2"><span>{i.quantity / i.qty_scale} {i.unit_name} · {i.name}</span><span>{amount(i.line_total)}</span></li>)}
                {o.fulfilment === 'delivery' && <li className="flex justify-between text-muted"><span>Delivery</span><span>{o.status === 'Pending' ? 'Not agreed yet' : amount(o.delivery_fee)}</span></li>}
              </ul>
            </details>
            <p className="mt-2 text-xs text-muted">
              {o.pay_method ? (o.pay_status === 'Confirmed' ? 'Payment confirmed' : o.pay_method === 'Cash' ? 'Cash received' : 'Checking your MoMo payment') : 'Not paid yet'}
              {o.delivery_name && o.status === 'On the way' && ` · ${o.delivery_name} is bringing your order`}
              {o.cancel_reason && ` · ${o.cancel_reason}`}
            </p>
            {o.canConfirm && <button disabled={busy} className={cn(primary, 'mt-3 w-full animate-pop')} onClick={() => void act(o.id, 'confirm', 'Have you received everything?')}>Confirm received</button>}
            {o.status === 'Pending' && <button disabled={busy} className="mt-3 w-full text-sm font-bold text-red-600" onClick={() => void act(o.id, 'cancel', 'Cancel this order?')}>Cancel order</button>}
            {!open && <button className="mt-3 w-full text-sm font-bold text-brand-600" onClick={() => again(o)}>Order again</button>}
          </article>
        );
      })}
    </div>
  );
}
