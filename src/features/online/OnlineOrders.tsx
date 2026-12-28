import { useState } from 'react';
import { toast } from 'sonner';
import { OrderCard, type StaffOrder } from './OrderCard';
import { useQuery, useMutation } from '../../lib/useQuery';
import { useAuth } from '../../store/AuthContext';
import { fromInput, input, primary, secondary } from '../../lib/online';
import { cn } from '../../lib/utils';

const TABS = ['Pending', 'Processing', 'On the way', 'Ready for pickup', 'Delivered', 'Cancelled'];
type Person = { id: number; fullName: string };

/** Worker processes orders here; the Manager sees everything. Refreshes every 15 seconds. */
export default function OnlineOrders() {
  const { user } = useAuth();
  const { data, error, refetch } = useQuery<StaffOrder[]>('/api/online/orders', [], 15000);
  const { data: people } = useQuery<Person[]>('/api/online/delivery-people');
  const [tab, setTab] = useState('Pending');
  const { run, error: actionError, busy } = useMutation();

  async function act(o: StaffOrder, what: string, body: unknown = {}) {
    if (await run(`/api/online/orders/${o.id}/${what}`, body)) toast.success('Saved');
    refetch();
  }
  const ask = (q: string) => window.prompt(q)?.trim();

  return (
    <div className="mx-auto max-w-3xl space-y-3">
      <h1 className="text-[22px] font-bold text-ink">Online orders</h1>
      <div className="no-scrollbar flex gap-2 overflow-x-auto">
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={cn('h-9 shrink-0 rounded-full px-4 text-[13px] font-bold', tab === t ? 'bg-ink text-white' : 'bg-white text-ink')}>
            {t} ({data?.filter((o) => o.status === t).length ?? 0})
          </button>
        ))}
      </div>
      {(error || actionError) && <p role="alert" className="rounded-2xl bg-red-50 p-3 text-sm text-red-600">{actionError || error}</p>}
      {data?.filter((o) => o.status === tab).map((o) => {
        const inCare = o.worker_id === user?.id;
        const canAct = inCare || user?.role === 'Manager';
        const out = o.status === 'On the way' || o.status === 'Ready for pickup';
        const paid = o.pay_method === 'Cash' || o.pay_status === 'Confirmed';
        return (
          <OrderCard key={o.id} o={o} history>
            {o.status === 'Pending' && !o.worker_id && <button disabled={busy} className={primary} onClick={() => void act(o, 'take')}>Take order</button>}
            {o.status === 'Pending' && !!o.worker_id && canAct && <ProcessForm o={o} people={people ?? []} busy={busy} onSubmit={(b) => act(o, 'process', b)} />}
            {o.status === 'Processing' && canAct && (
              <>
                {!o.pay_method && <button className={secondary} onClick={() => { const reference = ask('MoMo transaction ID:'); if (reference) void act(o, 'momo-paid', { reference }); }}>Paid by MoMo</button>}
                <Dispatch o={o} people={people ?? []} busy={busy || o.pay_status === 'Waiting'} onSubmit={(deliveryId) => act(o, 'dispatch', { deliveryId })} />
              </>
            )}
            {o.status === 'Ready for pickup' && canAct && !o.pay_method && (
              <>
                <button className={secondary} onClick={() => void act(o, 'collect', { method: 'Cash' })}>Took cash</button>
                <button className={secondary} onClick={() => { const reference = ask('MoMo transaction ID:'); if (reference) void act(o, 'collect', { method: 'MoMo', reference }); }}>Paid by MoMo</button>
              </>
            )}
            {out && inCare && paid && <button className={secondary} onClick={() => { const reason = ask('Why can the customer not confirm?'); if (reason) void act(o, 'confirm', { reason }); }}>Confirm for customer</button>}
            {o.status === 'On the way' && canAct && !o.pay_method && <button className={secondary} onClick={() => { const reason = ask('Why was it not delivered?'); if (reason) void act(o, 'failed', { reason }); }}>Could not deliver</button>}
            {o.status !== 'Delivered' && o.status !== 'Cancelled' && (canAct || !o.worker_id) && (
              <button className="ml-auto text-sm font-bold text-red-600" onClick={() => { const reason = ask(o.status === 'Pending' ? 'Reason for cancelling:' : 'Only cancel when the goods are back in the shop. Reason:'); if (reason) void act(o, 'cancel', { reason }); }}>Cancel order</button>
            )}
          </OrderCard>
        );
      })}
    </div>
  );
}

/** After the call: final quantities and the delivery price. */
function ProcessForm({ o, people, busy, onSubmit }: { o: StaffOrder; people: Person[]; busy: boolean; onSubmit: (b: unknown) => void }) {
  const [qty, setQty] = useState<Record<number, string>>(() => Object.fromEntries(o.items.map((i) => [i.id, String(i.quantity / i.qty_scale)])));
  const [fee, setFee] = useState('');
  const [deliveryId, setDeliveryId] = useState('');
  const delivery = o.fulfilment === 'delivery';
  return (
    <form className="w-full space-y-2 rounded-2xl bg-gray-50 p-3" onSubmit={(e) => {
      e.preventDefault();
      // Packs are whole numbers: multiply by the pack size. Measured goods: by 1000.
      const quantities = Object.fromEntries(o.items.map((i) => [i.id, Math.round(Number(qty[i.id]) * i.qty_scale)]));
      onSubmit({ quantities, deliveryFee: delivery ? fromInput(fee) : 0, deliveryId: Number(deliveryId) || undefined });
    }}>
      <p className="text-xs font-bold text-ink">After the call (set 0 to remove an item)</p>
      {o.items.map((i) => (
        <label key={i.id} className="flex items-center gap-2 text-xs">
          <span className="flex-1">{i.name} ({i.unit_name})</span>
          <input type="number" min="0" step="any" required className={cn(input, '!h-9 !w-24 bg-white')} value={qty[i.id]} onChange={(e) => setQty({ ...qty, [i.id]: e.target.value })} />
        </label>
      ))}
      {delivery && (
        <div className="flex gap-2">
          <input aria-label="Delivery price" placeholder="Delivery price" type="number" min="0" required className={cn(input, 'bg-white')} value={fee} onChange={(e) => setFee(e.target.value)} />
          <select aria-label="Delivery person" className={cn(input, 'bg-white')} value={deliveryId} onChange={(e) => setDeliveryId(e.target.value)}>
            <option value="">Delivery person (later)</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}
          </select>
        </div>
      )}
      <button disabled={busy} className={primary}>Start processing</button>
    </form>
  );
}

function Dispatch({ o, people, busy, onSubmit }: { o: StaffOrder; people: Person[]; busy: boolean; onSubmit: (id?: number) => void }) {
  const [id, setId] = useState(String(o.delivery_id ?? ''));
  if (o.fulfilment === 'pickup') return <button disabled={busy} className={primary} onClick={() => onSubmit()}>Ready for pickup</button>;
  return (
    <>
      <select aria-label="Delivery person" className={cn(input, '!w-48')} value={id} onChange={(e) => setId(e.target.value)}>
        <option value="">Delivery person</option>
        {people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}
      </select>
      <button disabled={busy || !id} className={primary} onClick={() => onSubmit(Number(id))}>On the way</button>
      {o.pay_status === 'Waiting' && <p className="w-full text-xs font-bold text-amber-700">Waiting for the Manager to confirm the MoMo</p>}
    </>
  );
}
