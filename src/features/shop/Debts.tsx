import { Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { useMutation, useQuery } from '../../lib/useQuery';
import { money } from '../../lib/utils';

type Debt = { id: number; order_number: string; customer_name: string; customer_phone: string; total: number; balance_due: number };

export default function Debts() {
  const { data, refetch } = useQuery<Debt[]>('/api/debts');
  const { run, busy, error } = useMutation();

  async function pay(d: Debt) {
    const amount = Math.round(Number(window.prompt(`How much is ${d.customer_name} paying?`, String(d.balance_due))));
    if (!amount) return;
    if (await run(`/api/orders/${d.id}/pay-debt`, { amount, method: 'Cash' })) { toast.success('Payment saved'); refetch(); }
  }

  return (
    <div className="space-y-3">
      <h1 className="text-[22px] font-bold text-ink">Who owes us</h1>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {data?.length === 0 && <p className="rounded-2xl bg-white p-8 text-center text-muted">Nobody owes anything.</p>}
      {data?.map((d) => (
        <div key={d.id} className="flex flex-wrap items-center gap-3 rounded-2xl bg-white p-4 shadow-soft">
          <Wallet className="text-brand-600" />
          <div className="min-w-0 flex-1">
            <p className="font-bold text-ink">{d.customer_name}</p>
            <p className="text-xs text-muted">{d.customer_phone} · {d.order_number}</p>
          </div>
          <p className="font-extrabold text-ink">{money(d.balance_due)}</p>
          <button disabled={busy} onClick={() => void pay(d)} className="h-9 rounded-full bg-ink px-4 text-xs font-bold text-white">Record payment</button>
        </div>
      ))}
    </div>
  );
}
