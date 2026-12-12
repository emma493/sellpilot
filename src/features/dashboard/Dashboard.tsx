import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Package, Receipt, Users, Wallet } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, BarChart, Bar, Cell } from 'recharts';
import { db } from '../../lib/db';
import { money, filterOrdersByDate, netRevenue, grossProfit, netProfit, itemsWithNoCostCount } from '../../lib/reports';
import { useDateRange } from '../../components/ui';
import { MetricCard } from '../../components/ui';

export default function Dashboard() {
  const { from, to, presets } = useDateRange();
  const orders = useLiveQuery(() => db.orders.where('timestamp').between(format(startOfDay(from), 'yyyy-MM-dd'), format(endOfDay(to), 'yyyy-MM-dd'), true, true).toArray(), []);
  const products = useLiveQuery(() => db.products.toArray(), []);
  const users = useLiveQuery(() => db.users.toArray(), []);
  const logs = useLiveQuery(() => db.workerLogs.orderBy('timestamp').reverse().limit(8).toArray(), []);

  const stats = useMemo(() => {
    const list = orders ?? [];
    const netRev = netRevenue(list);
    const gp = grossProfit(list);
    const np = netProfit(list, []);
    const noCost = itemsWithNoCostCount(list);
    return {
      revenue: netRev,
      orderCount: list.length,
      stock: (products ?? []).reduce((s, p) => s + (p.stock ?? 0), 0),
      workers: (users ?? []).filter((u) => u.role === 'Worker' && u.isActive).length,
      grossProfit: gp.profit,
      netProfit: np.netProfit,
      grossMargin: netRev > 0 ? gp.profit / netRev : 0,
      noCostCount: noCost.count,
      noCostProductNames: noCost.productNames,
    };
  }, [orders, products, users]);

  const trend = useMemo(() => {
    const list = orders ?? [];
    const netRev = netRevenue(list);
    const gp = grossProfit(list);
    const gpLines = gp.itemsWithNoCost.length;
    const buckets = new Map<string, { revenue: number; grossProfit: number }>();
    for (const o of list) {
      if (o.status === 'Refunded') continue;
      const day = new Date(o.timestamp).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      // Compute kept portion: for partially refunded orders, subtract refund amounts
      let amount = o.totalAmount;
      if (o.status === 'Partially refunded') {
        const refunded = (o.refunds ?? []).reduce((sum, r) => sum + (r.amount ?? 0), 0);
        amount = Math.max(0, o.totalAmount - refunded);
      }
      let gpAmount = 0;
      for (const i of o.items) {
        if (i.unitCost !== undefined && i.unitCost !== null) {
          gpAmount += (amount / o.totalAmount) * (i.unitCost * i.quantity); // proportional
        }
      }
      const cur = buckets.get(day) ?? { revenue: 0, grossProfit: 0 };
      buckets.set(day, { revenue: cur.revenue + amount, grossProfit: cur.grossProfit + gpAmount });
    }
    return [...buckets.entries()].slice(-14).map(([day, { revenue, grossProfit }]) => ({ day, revenue, grossProfit }));
  }, [orders]);

  const topModels = useMemo(() => {
    const qty = new Map<string, { qty: number; revenue: number }>();
    for (const o of orders ?? []) {
      if (o.status === 'Refunded') continue;
      for (const i of o.items) {
        const cur = qty.get(i.productName) ?? { qty: 0, revenue: 0 };
        cur.qty += i.quantity;
        cur.revenue += i.subtotal;
        qty.set(i.productName, cur);
      }
    }
    return [...qty.entries()].sort((a, b) => b[1].qty - a[1].qty).slice(0, 5);
  }, [orders]);

  const lowStock = useMemo(() => (products ?? []).filter((p) => (p.stock ?? 0) <= 5).slice(0, 5), [products]);

  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="text-[22px] font-bold tracking-tight text-ink">Dashboard</h1>
      <DateRangePicker />
      <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <MetricCard label="Total Sales" value={money(stats.revenue)} sub="Completed revenue" icon={<Wallet size={16} />} tint="bg-brand-50 text-brand-600" />
        <MetricCard label="Total Orders" value={String(stats.orderCount)} sub="All time orders" icon={<Receipt size={16} />} tint="bg-blue-50 text-blue-600" />
        <MetricCard label="Products in Stock" value={String(stats.stock)} sub="Units on hand" icon={<Package size={16} />} tint="bg-violet-50 text-violet-600" />
        <MetricCard label="Active Workers" value={String(stats.workers)} sub="On the team" icon={<Users size={16} />} tint="bg-green-50 text-green-600" />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <div className="rounded-[20x] bg-white p-5 shadow-soft lg:col-span-2">
          <p className="text-[15px] font-bold text-ink">Revenue trend</p>
          <p className="text-xs text-faint">Daily completed sales</p>
          <div className="mt-3 h-56">
            {trend.length === 0 ? (
              <p className="grid h-full place-items-center text-[13px] text-faint">No sales yet — complete a checkout to see the trend.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trend}>
                  <defs>
                    <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#FF5C00" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="#FF5C00" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="gross" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#10B981" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="#10B981" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#F3F4F6" />
                  <XAxis dataKey="day" tick={{ fontSize: 11 }} stroke="#9CA3AF" />
                  <YAxis tick={{ fontSize: 11 }} stroke="#9CA3AF" />
                  <Tooltip formatter={(v) => money(Number(v))} />
                  <Area type="monotone" dataKey="revenue" stroke="#FF5C00" strokeWidth={2.5} fill="url(#rev)" />
                  <Area type="monotone" dataKey="grossProfit" stroke="#10B981" strokeWidth={2} fill="url(#gross)" />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="rounded-[20x] bg-white p-5 shadow-soft">
          <p className="text-[15px] font-bold text-ink">Top selling models</p>
          <div className="mt-3 space-y-3">
            {topModels.length === 0 && <p className="text-[13px] text-faint">No sales data yet.</p>}
            {topModels.map(([name, v]) => (
              <div key={name} className="flex items-center justify-between text-[13px]">
                <span className="font-semibold text-ink">{name}</span>
                <span className="text-muted">×{v.qty} · <span className="font-bold text-ink">{money(v.revenue)}</span></span>
              </div>
            ))}
          </div>
          {lowStock.length > 0 && (
            <>
              <p className="mt-5 text-[15px] font-bold text-ink">Low stock alerts</p>
              <div className="mt-2 space-y-2">
                {lowStock.map((p) => (
                  <div key={p.id} className="flex items-center justify-between rounded-2xl bg-red-50 px-3 py-2 text-[13px]">
                    <span className="font-semibold text-ink">{p.name}</span>
                    <span className="font-bold text-red-500">{p.stock} left</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      <div className="mt-4 grid gap-2 lg:grid-cols-3">
        <div className="rounded-[20x] bg-white p-5 shadow-soft">
          <p className="text-[15px] font-bold text-ink">Gross profit</p>
          <p className="text-xs text-faint">∑(Net line price - Unit cost) × Qty</p>
          <div className="mt-2">
            <span className="text-[20px] font-bold text-brand-600">{money(stats.grossProfit)}</span>
            {stats.noCostCount > 0 && (
              <div className="mt-2 text-[11px] text-faint">
                {stats.noCostCount} items have no cost price{" "}
                {stats.noCostProductNames.length > 0 && (
                  <span>
                    • {stats.noCostProductNames.slice(0, 3).join(', ')}{stats.noCostProductNames.length > 3 && ` +${stats.noCostProductNames.length - 3} more`}
                  </span>
                )}
                <a href="/products" className="text-[11px] text-brand-600 underline">Fix them</a>
              </div>
            )}
          </div>
        </div>

        <div className="rounded-[20x] bg-white p-5 shadow-soft">
          <p className="text-[15px] font-bold text-ink">Margin</p>
          <p className="text-xs text-faint">Gross profit / Net revenue</p>
          <div className="mt-2">
            <span className="text-[20px] font-bold text-brand-600">{((stats.grossMargin * 100).toFixed(1))}%</span>
          </div>
        </div>

        <div className="rounded-[20x] bg-white p-5 shadow-soft">
          <p className="text-[15px] font-bold text-ink">Net profit</p>
          <p className="text-xs text-faint">Gross profit minus expenses</p>
          <div className="mt-2">
            <span className="text-[20px] font-bold text-green-600">{money(stats.netProfit)}</span>
          </div>
        </div>
      </div>

      <div className="mt-4 rounded-[20x] bg-white p-5 shadow-soft">
        <p className="text-[15px] font-bold text-ink">Revenue trend</p>
        <p className="text-xs text-faint">Daily revenue, gross profit & net profit</p>
        <div className="mt-3 h-56">
          {trend.length === 0 ? (
            <p className="grid h-full place-items-center text-[13px] text-faint">No sales yet — complete a checkout to see the trend.</p>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trend}>
                <defs>
                  <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#FF5C00" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="#FF5C00" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="gross" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#10B981" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="#10B981" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#F3F4F6" />
                <XAxis dataKey="day" tick={{ fontSize: 11 }} stroke="#9CA3AF" />
                <YAxis tick={{ fontSize: 11 }} stroke="#9CA3AF" />
                <Tooltip formatter={(v) => money(Number(v))} />
                <Area type="monotone" dataKey="revenue" stroke="#FF5C00" strokeWidth={2.5} fill="url(#rev)" />
                <Area type="monotone" dataKey="grossProfit" stroke="#10B981" strokeWidth={2} fill="url(#gross)" />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      <div className="mt-4 rounded-[20x] bg-white p-5 shadow-soft">
        <p className="text-[15px] font-bold text-ink">Recent activity</p>
        <div className="mt-3 space-y-2.5">
          {(logs ?? []).length === 0 && <p className="text-[13px] text-faint">Worker sign-ins and sales will stream here.</p>}
          {(logs ?? []).map((l) => (
            <div key={l.id} className="flex items-center justify-between gap-3 rounded-2xl bg-[#F9FAFB] px-4 py-2.5 text-[13px]">
              <span className="text-ink"><span className="font-bold">{l.workerName}</span> <span className="text-muted">{l.description}</span></span>
              <span className="shrink-0 text-[11px] text-faint">{new Date(l.timestamp).toLocaleString()}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}