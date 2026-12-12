import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Phone, Plus, Repeat, Star, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { db } from '../../lib/db';
import { money, todayISO, normalizeGhPhone } from '../../lib/utils';
import { EmptyState, MetricCard, SearchInput } from '../../components/ui';

export default function Customers() {
  const [query, setQuery] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [phoneError, setPhoneError] = useState('');

  function handlePhoneBlur() {
    if (!phone.trim()) {
      setPhoneError('');
      return;
    }
    if (!normalizeGhPhone(phone.trim())) {
      setPhoneError('Invalid Ghana phone number. Use +233 24 123 4567.');
    } else {
      setPhoneError('');
    }
  }
  const customers = useLiveQuery(() => db.customers.orderBy('totalSpend').reverse().toArray(), []);
  const allOrders = useLiveQuery(() => db.orders.toArray(), []);

  const balanceOf = (order: Order) => {
    const paid = (order.payments ?? []).reduce((sum, p) => sum + p.amount, 0);
    return Number((order.totalAmount - paid).toFixed(2));
  };

  const metrics = useMemo(() => {
    const list = customers ?? [];
    const spend = list.reduce((s, c) => s + c.totalSpend, 0);
    return {
      total: list.length,
      repeat: list.filter((c) => c.orderCount > 1).length,
      aov: orders?.length ? (orders.filter((o) => o.status !== 'Refunded').reduce((s, o) => s + o.totalAmount, 0) / Math.max(1, orders.length)) : 0,
      spend,
    };
  }, [customers, orders]);

  const customerBalances = useMemo(() => {
    const map = new Map<number, number>();
    for (const c of (customers ?? [])) {
      const cOrders = allOrders?.filter((o) => o.customerId === c.id) ?? [];
      const unpaid = cOrders.filter((o) => o.status !== 'Refunded' && o.status !== 'Completed').reduce((sum, o) => sum + balanceOf(o), 0);
      map.set(c.id, Number(unpaid.toFixed(2)));
    }
    return map;
  }, [customers, allOrders]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return customers ?? [];
    return (customers ?? []).filter((c) => `${c.name} ${c.phone}`.toLowerCase().includes(q));
  }, [customers, query]);

  async function addCustomer(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      toast.error('Name is required');
      return;
    }
    if (!phone.trim()) {
      toast.error('Phone is required');
      return;
    }
    const normalized = normalizeGhPhone(phone.trim());
    if (!normalized) {
      toast.error('Invalid Ghana phone number. Use +233 24 123 4567.');
      return;
    }
    await db.customers.add({
      name: name.trim(),
      phone: normalized,
      totalSpend: 0,
      orderCount: 0,
      createdAt: todayISO(),
    });
    setName('');
    setPhone('');
    setPhoneError('');
    toast.success('Customer added');
  }

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[22px] font-bold tracking-tight text-ink">Customers</h1>
        <SearchInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search…" className="w-44 md:w-56" />
      </div>

      <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <MetricCard label="Total Customers" value={String(metrics.total)} sub="In directory" icon={<Phone size={16} />} tint="bg-blue-50 text-blue-600" />
        <MetricCard label="Repeat Buyers" value={String(metrics.repeat)} sub="2+ purchases" icon={<Repeat size={16} />} tint="bg-violet-50 text-violet-600" />
        <MetricCard label="Avg. Order Value" value={money(metrics.aov)} sub="Across all orders" icon={<Star size={16} />} tint="bg-brand-50 text-brand-600" />
        <MetricCard label="Lifetime Spend" value={money(metrics.spend)} sub="Tracked customers" icon={<Star size={16} />} tint="bg-green-50 text-green-600" />
      </div>

      <form onSubmit={addCustomer} className="mt-4 flex flex-wrap items-end gap-2 rounded-[20px] bg-white p-4 shadow-soft">
        <div className="min-w-40 flex-1">
          <label className="text-xs font-semibold text-ink">Full name</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Doe" className="mt-1 h-10 w-full rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100" />
        </div>
        <div className="min-w-40 flex-1">
          <label className="text-xs font-semibold text-ink">Phone number</label>
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            onBlur={handlePhoneBlur}
            className={`mt-1 h-10 w-full rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100 ${phoneError ? 'focus:ring-red-500 border-red-500' : ''}`}
            placeholder="+233 24 123 4567"
          />
          {phoneError && <p className="mt-1 text-[11px] text-red-500 font-semibold">{phoneError}</p>}
        </div>
        <button type="submit" className="flex h-10 items-center gap-1.5 rounded-full bg-gradient-to-br from-[#FF7A00] to-[#FF4D00] px-5 text-[13px] font-bold text-white shadow-glow">
          <Plus size={15} strokeWidth={2.5} /> Add Customer
        </button>
      </form>

      {filtered.length === 0 ? (
        <div className="mt-4"><EmptyState title="No customers yet" hint="Add your first customer above. Purchase history and spend badges build up automatically." /></div>
      ) : (
        <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((c) => (
            <div key={c.id} className="rounded-[20px] bg-white p-5 shadow-soft">
              <div className="flex items-start justify-between">
                <div className="grid h-11 w-11 place-items-center rounded-full bg-ink text-sm font-bold text-white">
                  {c.name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()}
                </div>
                <button onClick={() => void db.customers.delete(c.id!)} title="Delete" className="grid h-8 w-8 place-items-center rounded-full bg-[#F9FAFB] text-faint hover:text-red-500">
                  <Trash2 size={13} />
                </button>
              </div>
              <p className="mt-3 text-[15px] font-bold text-ink">{c.name}</p>
              <p className="text-[13px] text-muted">{c.phone}</p>
              <div className="mt-3 flex items-center gap-2">
                <span className="rounded-full bg-brand-50 px-2.5 py-1 text-[11px] font-bold text-brand-600">{money(c.totalSpend)} spend</span>
                <span className="rounded-full bg-[#F3F4F6] px-2.5 py-1 text-[11px] font-bold text-ink">{c.orderCount} orders</span>
                {customerBalances.get(c.id!) > 0 && <span className="ml-2 rounded-full bg-red-500 text-white text-[10px] font-bold">Owes GH₵{customerBalances.get(c.id!)}</span>}
              </div>
              {c.lastPurchase && <p className="mt-2 text-[11px] text-faint">Last purchase {new Date(c.lastPurchase).toLocaleDateString()}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
