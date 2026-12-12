import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Trophy } from 'lucide-react';
import { db } from '../../lib/db';
import { money, filterOrdersByDate, netRevenue, grossProfit, netProfit, itemsWithNoCostCount } from '../../lib/reports';
import { useDateRange } from '../../components/ui';

const BRAND_COLORS = ['#FF5C00', '#111827', '#7C3AED', '#0EA5E9', '#10B981', '#F43F5E'];

export default function Analytics() {
  const { from, to, presets } = useDateRange();
  const orders = useLiveQuery(() => db.orders.where('timestamp').between(format(startOfDay(from), 'yyyy-MM-dd'), format(endOfDay(to), 'yyyy-MM-dd'), true, true).toArray(), []);
  const products = useLiveQuery(() => db.products.toArray(), []);

  const brandStats = useMemo(() => {
    const rev = new Map<string, { revenue: number; qty: number }>();
    const nameToBrand = new Map((products ?? []).map((p) => [p.name, p.brand]));
    const list = filterOrdersByDate(orders ?? [], startOfDay(from), endOfDay(to));
    for (const o of list) {
      if (o.status === 'Refunded') continue;
      // Compute kept portion
      let kept = o.totalAmount;
      if (o.status === 'Partially refunded') {
        const refunded = (o.refunds ?? []).reduce((sum, r) => sum + (r.amount ?? 0), 0);
        kept = Math.max(0, o.totalAmount - refunded);
      } else if (o.status === 'Part-paid') {
        const paid = (o.payments ?? []).reduce((sum, p) => sum + (p.amount ?? 0), 0);
        kept = paid;
      }
      for (const i of o.items) {
        const brand = nameToBrand.get(i.productName) ?? 'Other';
        const cur = rev.get(brand) ?? { revenue: 0, qty: 0 };
        cur.revenue += i.subtotal * (kept / o.totalAmount); // proportionate share
        cur.qty += i.quantity;
        rev.set(brand, cur);
      }
    }
    return [...rev.entries()]
      .map(([brand, v]) => ({ brand, ...v }))
      .sort((a, b) => b.revenue - a.revenue);
  }, [orders, products]);

  const leaderboard = useMemo(() => {
    const map = new Map<number, { name: string; revenue: number; phones: number; orders: number }>();
    const list = filterOrdersByDate(orders ?? [], startOfDay(from), endOfDay(to));
    for (const o of list) {
      if (o.status === 'Refunded') continue;
      // Compute kept portion for this order
      let kept = o.totalAmount;
      if (o.status === 'Partially refunded') {
        const refunded = (o.refunds ?? []).reduce((sum, r) => sum + (r.amount ?? 0), 0);
        kept = Math.max(0, o.totalAmount - refunded);
      } else if (o.status === 'Part-paid') {
        const paid = (o.payments ?? []).reduce((sum, p) => sum + (p.amount ?? 0), 0);
        kept = paid;
      }
      const cur = map.get(o.workerId) ?? { name: o.workerName, revenue: 0, phones: 0, orders: 0 };
      cur.revenue += kept;
      cur.orders += 1;
      cur.phones += o.items.reduce((s, i) => s + i.quantity, 0);
      map.set(o.workerId, cur);
    }
    return [...map.values()].sort((a, b) => b.revenue - a.revenue);
  }, [orders]);

  const marginRows = useMemo(() => {
    return (products ?? []).map((p) => ({
      name: p.name,
      price: p.price,
      original: p.originalPrice,
      margin: p.originalPrice - p.price,
      marginPct: Math.round(((p.originalPrice - p.price) / Math.max(1, p.originalPrice)) * 100),
    }));
  }, [products]);

  const list = filterOrdersByDate(orders ?? [], startOfDay(from), endOfDay(to));
  const gp = grossProfit(list);
  const np = netProfit(list, []);
  const noCost = itemsWithNoCostCount(list);
  const margin = netRevenue(list) > 0 ? gp.profit / netRevenue(list) : 0;

  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="text-[22px] font-bold tracking-tight text-ink">Analytics</h1>
      <DateRangePicker />
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="rounded-[20x] bg-white p-5 shadow-soft">
          <p className="text-[15px] font-bold text-ink">Revenue by brand</p>
          <p className="text-xs text-faint">Completed sales only</p>
          <div className="mt-3 h-64">
            {brandStats.length === 0 ? (
              <p className="grid h-full place-items-center text-[13px] text-faint">No sales yet.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={brandStats} layout="vertical" margin={{ left: 8, right: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#F3F4F6" />
                  <XAxis type="number" tick={{ fontSize: 11 }} stroke="#9CA3AF" tickFormatter={(v) => `₵${Number(v) >= 1000 ? `${(Number(v) / 1000).toFixed(1)}k` : v}`} />
                  <YAxis type="category" dataKey="brand" width={80} tick={{ fontSize: 12 }} stroke="#111827" />
                  <Tooltip formatter={(v) => money(Number(v))} />
                  <Bar dataKey="revenue" radius={[0, 8, 8, 0]}>
                    {brandStats.map((_, i) => (
                      <Cell key={i} fill={BRAND_COLORS[i % BRAND_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="rounded-[20x] bg-white p-5 shadow-soft">
          <p className="flex items-center gap-2 text-[15px] font-bold text-ink"><Trophy size={16} className="text-brand-600" /> Worker sales leaderboard</p>
          <div className="mt-3 space-y-2.5">
            {leaderboard.length === 0 && <p className="text-[13px] text-faint">Rankings appear after the first sale.</p>}
            {leaderboard.map((w, i) => (
              <div key={w.name} className="flex items-center gap-3 rounded-2xl bg-[#F9FAFB] px-4 py-3">
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-[13px] font-extrabold ${i === 0 ? 'bg-gradient-to-br from-[#FF7A00] to-[#FF4D00] text-white' : 'bg-[#EDEEF1] text-ink'}`}>
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-bold text-ink">{w.name}</p>
                  <p className="text-[11px] text-muted">{w.phones} phones · {w.orders} orders</p>
                </div>
                <p className="text-[13px] font-extrabold text-ink">{money(w.revenue)}</p>
              </div>
            )}
          )}
        </div>
      </div>

      <div className="mt-4 grid gap-4">
        <div className="rounded-[20x] bg-white p-5 shadow-soft">
          <p className="text-[15px] font-bold text-ink">Gross profit</p>
          <p className="text-xs text-faint">∑(Net line price - Unit cost) × Qty</p>
          <div className="mt-2">
            <span className="text-[20px] font-bold text-brand-600">{money(gp.profit)}</span>
            {noCost.count > 0 && (
              <div className="mt-2 text-[11px] text-faint">
                {noCost.count} items have no cost price
              </div>
            )}
          </div>
        </div>

        <div className="rounded-[20x] bg-white p-5 shadow-soft">
          <p className="text-[15px] font-bold text-ink">Margin</p>
          <p className="text-xs text-faint">Gross profit / Net revenue</p>
          <div className="mt-2">
            <span className="text-[20px] font-bold text-brand-600">{((margin * 100).toFixed(1))}%</span>
          </div>
        </div>

        <div className="rounded-[20x] bg-white p-5 shadow-soft">
          <p className="text-[15px] font-bold text-ink">Net profit</p>
          <p className="text-xs text-faint">Gross profit minus expenses</p>
          <div className="mt-2">
            <span className="text-[20px] font-bold text-green-600">{money(np.netProfit)}</span>
          </div>
        </div>
      </div>

      <div className="mt-4 overflow-hidden rounded-[20x] bg-white shadow-soft">
        <p className="px-5 pt-5 text-[15px] font-bold text-ink">Product margins</p>
        <p className="px-5 text-xs text-faint">Discount depth per model (original vs current price)</p>
        <div className="overflow-x-auto p-2">
          <table className="w-full min-w-[560px] text-left text-[13px]">
            <thead>
              {['Model', 'Current', 'Original', 'Discount', 'Depth'].map((h) => (
                <th key={h} className="px-4 py-3 font-semibold">{h}</th>
              ))}
            )}
            <tbody>
              {marginRows.map((r) => (
                <tr key={r.name} className="border-t border-[#F9FAFB]">
                  <td className="px-4 py-3 font-bold text-ink">{r.name}</td>
                  <td className="px-4 py-3 font-bold text-brand-600">{money(r.price)}</td>
                  <td className="px-4 py-3 text-faint line-through">{money(r.original)}</td>
                  <td className="px-4 py-3 font-semibold text-ink">-{money(r.margin)}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <div className="h-2 w-24 overflow-hidden rounded-full bg-[#F3F4F6]">
                        <div className="h-full rounded-full bg-gradient-to-r from-[#FF7A00] to-[#FF4D00]" style={{ width: `${Math.min(100, r.marginPct * 4)}%` }} />
                      </div>
                      <span className="text-xs text-muted">{r.marginPct}%</span>
                    </div>
                  </td>
                </tr>
              ))
            )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}