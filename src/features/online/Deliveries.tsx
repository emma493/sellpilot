import { toast } from 'sonner';
import { OrderCard, type StaffOrder } from './OrderCard';
import { useQuery, useMutation } from '../../lib/useQuery';
import { useAuth } from '../../store/AuthContext';
import { amount, primary, secondary } from '../../lib/online';

/** The delivery person's whole app. Refreshes every 10 seconds so "Payment confirmed" shows quickly. */
export default function Deliveries() {
  const { user } = useAuth();
  const { data, error, refetch } = useQuery<StaffOrder[]>('/api/online/orders', [], 10000);
  const { run, busy, error: actionError } = useMutation();
  const holding = data?.filter((o) => o.collected_by === user?.id && o.pay_status === 'Held') ?? [];
  const cash = holding.reduce((n, o) => n + o.total, 0);

  async function act(path: string, body: unknown) {
    if (await run(path, body)) toast.success('Saved');
    refetch();
  }

  return (
    <div className="mx-auto max-w-lg space-y-3">
      <h1 className="text-[22px] font-bold text-ink">My deliveries</h1>
      {(error || actionError) && <p role="alert" className="rounded-2xl bg-red-50 p-3 text-sm text-red-600">{actionError || error}</p>}
      {cash > 0 && (
        <div className="rounded-3xl bg-ink p-4 text-white">
          <p className="text-xs opacity-70">Cash to hand in</p>
          <p className="text-2xl font-extrabold">{amount(cash)}</p>
          <button disabled={busy} className={`${primary} mt-2`} onClick={() => window.confirm(`Have you given ${amount(cash)} to the Manager?`) && void act('/api/online/handover', { orderIds: holding.map((o) => o.id) })}>Hand over</button>
        </div>
      )}
      {data?.length === 0 && <p className="py-16 text-center text-sm text-muted">No deliveries for you.</p>}
      {data?.map((o) => (
        <OrderCard key={o.id} o={o}>
          {o.status === 'On the way' && !o.pay_method && (
            <>
              <p className="w-full text-sm font-bold text-ink">Collect {amount(o.total)}</p>
              <button disabled={busy} className={primary} onClick={() => window.confirm(`Did you receive ${amount(o.total)} in cash?`) && void act(`/api/online/orders/${o.id}/collect`, { method: 'Cash' })}>Got the cash</button>
              <button disabled={busy} className={secondary} onClick={() => { const reference = window.prompt('MoMo transaction ID (sent to the Manager\'s number):')?.trim(); if (reference) void act(`/api/online/orders/${o.id}/collect`, { method: 'MoMo', reference }); }}>Paid by MoMo</button>
              <button className="ml-auto text-sm font-bold text-red-600" onClick={() => { const reason = window.prompt('Why could you not deliver?')?.trim(); if (reason) void act(`/api/online/orders/${o.id}/failed`, { reason }); }}>Could not deliver</button>
            </>
          )}
          {o.status === 'On the way' && o.pay_method === 'MoMo' && o.pay_status !== 'Confirmed' && <p className="w-full rounded-2xl bg-amber-100 p-3 text-center text-sm font-extrabold text-amber-800">Do NOT offload yet. Waiting for the Manager.</p>}
          {o.status === 'On the way' && (o.pay_method === 'Cash' || o.pay_status === 'Confirmed') && <p className="w-full rounded-2xl bg-green-100 p-3 text-center text-sm font-extrabold text-green-800">Offload, then ask the customer to tap Confirm before you leave.</p>}
        </OrderCard>
      ))}
    </div>
  );
}
