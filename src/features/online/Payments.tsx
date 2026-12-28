import { toast } from 'sonner';
import { OrderCard, type StaffOrder } from './OrderCard';
import { useQuery, useMutation } from '../../lib/useQuery';
import { amount, fromInput, toInput, input, primary, secondary } from '../../lib/online';

type Summary = { waiting: number; receivedToday: number; products: number; delivery: number; refunded: number; holding: { name: string; amount: number }[] };

/** Manager only. view = what is waiting for him, or refunds. */
export default function Payments({ view }: { view: 'confirm' | 'refunds' }) {
  const { data, refetch } = useQuery<StaffOrder[]>('/api/online/orders', [view], 10000);
  const { data: sum, refetch: resum } = useQuery<Summary>('/api/online/summary', [view], 10000);
  const { data: settings, refetch: reset } = useQuery<Record<string, string>>('/api/settings');
  const { run, busy, error } = useMutation();

  async function act(path: string, body: unknown = {}, method: 'POST' | 'PUT' = 'POST') {
    if (await run(path, body, method)) toast.success('Saved');
    refetch(); resum(); reset();
  }
  const list = data?.filter((o) => view === 'confirm'
    ? o.pay_status === 'Waiting'
    : (o.status === 'Delivered' || o.status === 'Cancelled') && o.pay_status === 'Confirmed') ?? [];

  function refund(o: StaffOrder) {
    const value = fromInput(window.prompt('Amount to refund:', toInput(o.total - o.refunded)) ?? '');
    if (!value) return;
    const reason = window.prompt('Reason:')?.trim();
    if (!reason) return;
    const restock = o.status === 'Delivered' && window.confirm('Did the goods come back to the shop? OK = add them back to stock.');
    void act(`/api/online/orders/${o.id}/refund`, { amount: value, reason, restock });
  }

  const stat = (label: string, value = 0) => <div className="rounded-2xl bg-white p-3 shadow-soft"><p className="text-[11px] font-bold uppercase text-muted">{label}</p><p className="text-lg font-extrabold text-ink">{amount(value)}</p></div>;

  return (
    <div className="mx-auto max-w-3xl space-y-3">
      <h1 className="text-[22px] font-bold text-ink">{view === 'confirm' ? 'Payments to confirm' : 'Refunds'}</h1>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        {stat('Waiting', sum?.waiting)}{stat('Received today', sum?.receivedToday)}{stat('Product sales', sum?.products)}{stat('Delivery fees', sum?.delivery)}{stat('Refunded', sum?.refunded)}
      </div>
      {view === 'confirm' && !!sum?.holding.length && <p className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">Still holding cash: {sum.holding.map((h) => `${h.name} ${amount(h.amount)}`).join(' · ')}</p>}
      {view === 'confirm' && settings && (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void act('/api/settings', { key: 'momoNumber', value: String(new FormData(e.currentTarget).get('momo') ?? '') }, 'PUT'); }}>
          <input name="momo" aria-label="Shop MoMo number" placeholder="MoMo number customers should pay" defaultValue={settings.momoNumber} className={`${input} bg-white`} />
          <button className={secondary}>Save</button>
        </form>
      )}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {list.length === 0 && <p className="rounded-2xl bg-white p-8 text-center text-sm text-muted">Nothing here.</p>}
      {list.map((o) => (
        <OrderCard key={o.id} o={o} history>
          {view === 'confirm' ? (
            <>
              <p className="w-full text-sm font-bold text-ink">{o.pay_method} {amount(o.total)} from {o.collected_by_name}</p>
              <button disabled={busy} className={primary} onClick={() => window.confirm(`Do you have ${amount(o.total)}?`) && void act(`/api/online/payments/${o.id}/confirm`)}>Received</button>
              <button disabled={busy} className={secondary} onClick={() => window.confirm('Mark as NOT received?') && void act(`/api/online/payments/${o.id}/reject`)}>Not received</button>
            </>
          ) : o.refunded < o.total ? <button disabled={busy} className={secondary} onClick={() => refund(o)}>Refund</button> : null}
        </OrderCard>
      ))}
    </div>
  );
}
