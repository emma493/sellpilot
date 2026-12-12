import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Trophy } from 'lucide-react';
import { db } from '../../lib/db';
import { money, filterOrdersByDate, netRevenue, grossProfit, netProfit, itemsWithNoCostCount, workerRevenueByWorker, revenueByBrand, revenueByCategory, revenueByHour } from '../../lib/reports';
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

  // Build product maps for brand/category lookup
  const brandProductMap = new Map((products ?? []).map((p) => [p.id, p.brand]));
  const categoryProductMap = new Map((products ?? []).map((p) => [p.id, p.category]));

  // Worker revenue by worker
  const workerMetrics = workerRevenueByWorker(list);

  // Brand revenue by brand
  const brandMetrics = revenueByBrand(list, brandProductMap);

  // Category revenue by category
  const categoryMetrics = revenueByCategory(list, categoryProductMap);

  // Hourly revenue by hour (0-23)
  const hourMetrics = revenueByHour(list);

  // Sort helpers - sort by revenue high to low (except hour which is chronological)
  const sortedWorkers = [...workerMetrics.entries()].sort((a, b) => b[1].revenue - a[1].revenue);
  const sortedBrands = [...brandMetrics.entries()].sort((a, b) => b[1].revenue - a[1].revenue);
  const sortedCategories = [...categoryMetrics.entries()].sort((a, b) => b[1].revenue - a[1].revenue);
  const sortedHours = [...hourMetrics.entries()].sort((a, b) => a[0] - b[0]);

  const [tab, setTab] = useState<'Worker' | 'Brand' | 'Category' | 'Hour'>('Worker');

  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="text-[22px] font-bold tracking-tight text-ink">Analytics</h1>
      <DateRangePicker />

      <div className="mt-4 flex border-b border-[#EEE]">
        <button
          onClick={() => setTab('Worker')}
          className={tab === 'Worker' ? 'bg-brand-50 text-brand-600 border-b-2 border-brand-600' : 'text-[#374151] border-b'}
        >
          Worker
        </button>
        <button
          onClick={() => setTab('Brand')}
          className={tab === 'Brand' ? 'bg-brand-50 text-brand-600 border-b-2 border-brand-600' : 'text-[#374151] border-b'}
        >
          Brand
        </button>
        <button
          onClick={() => setTab('Category')}
          className={tab === 'Category' ? 'bg-brand-50 text-brand-600 border-b-2 border-brand-600' : 'text-[#374151] border-b'}
        >
          Category
        </button>
        <button
          onClick={() => setTab('Hour')}
          className={tab === 'Hour' ? 'bg-brand-50 text-brand-600 border-b-2 border-brand-600' : 'text-[#374151] border-b'}
        >
          Hour
        </button>
      </div>

      {tab === 'Worker' && (
        <div className="mt-4">
          <p className="text-[15px] font-bold text-ink">Worker sales</p>
          <p className="text-xs text-faint">Revenue and units per worker</p>
          <div className="mt-3">
            {sortedWorkers.length === 0 ? (
              <p className="text-[13px] text-faint">No sales yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <TableContainer>
                  <Table>
                    <TableHead>
                      <TableRow>
                        <TableHeadCell>Worker</TableHeadCell>
                        <TableHeadCell align="right">Revenue</TableHeadCell>
                        <TableHeadCell align="right">Units</TableHeadCell>
                        <TableHeadCell align="right">Orders</TableHeadCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {sortedWorkers.map(([name, metrics]) => (
                        <TableRow key={name}>
                          <TableCell component="th" scope="row">
                            <span className="font-semibold text-ink">{name}</span>
                          </TableCell>
                          <TableCell align="right">{money(metrics.revenue)}</TableCell>
                          <TableCell align="right">{metrics.units}</TableCell>
                          <TableCell align="right">{metrics.orders}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'Brand' && (
        <div className="mt-4">
          <p className="text-[15px] font-bold text-ink">Revenue by brand</p>
          <p className="text-xs text-faint">Horizontal bars sorted high to low</p>
          <div className="mt-3">
            {sortedBrands.length === 0 ? (
              <p className="text-[13px] text-faint">No sales yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <BarChart data={sortedBrands.map(([brand, m]) => ({ brand, revenue: m.revenue, units: m.units }))} layout="horizontal" margin={{ top: 20, right: 20, bottom: 20, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#F3F4F6" />
                  <XAxis dataKey="revenue" tick={{ fontSize: 11 }} stroke="#9CA3AF" />
                  <YAxis dataKey="brand" tick={{ fontSize: 11 }} stroke="#111827" />
                  <Tooltip formatter={(v) => money(Number(v))} />
                  <Bar dataKey="revenue" fill="#FF5C00" radius={[0, 8, 8, 0]} />
                  <Bar dataKey="units" fill="#10B981" radius={[0, 8, 8, 0]} />
                </BarChart>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'Category' && (
        <div className="mt-4">
          <p className="text-[15px] font-bold text-ink">Revenue by category</p>
          <p className="text-xs text-faint">Horizontal bars sorted high to low</p>
          <div className="mt-3">
            {sortedCategories.length === 0 ? (
              <p className="text-[13px] text-faint">No sales yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <BarChart data={sortedCategories.map(([cat, m]) => ({ category: cat, revenue: m.revenue, units: m.units }))} layout="horizontal" margin={{ top: 20, right: 20, bottom: 20, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#F3F4F6" />
                  <XAxis dataKey="revenue" tick={{ fontSize: 11 }} stroke="#9CA3AF" />
                  <YAxis dataKey="category" tick={{ fontSize: 11 }} stroke="#111827" />
                  <Tooltip formatter={(v) => money(Number(v))} />
                  <Bar dataKey="revenue" fill="#FF5C00" radius={[0, 8, 8, 0]} />
                  <Bar dataKey="units" fill="#10B981" radius={[0, 8, 8, 0]} />
                </BarChart>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'Hour' && (
        <div className="mt-4">
          <p className="text-[15px] font-bold text-ink">Sales by hour</p>
          <p className="text-xs text-faint">24-bar chart showing 12pm and 5pm rushes</p>
          <div className="mt-3">
            {sortedHours.length === 0 ? (
              <p className="text-[13px] text-faint">No sales yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <BarChart data={sortedHours.map(([hour, m]) => ({ hour: `${hour}:00`, revenue: m.revenue, units: m.units }))} layout="horizontal" margin={{ top: 20, right: 20, bottom: 20, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#F3F4F6" />
                  <XAxis dataKey="hour" tick={{ fontSize: 11 }} stroke="#9CA3AF" />
                  <YAxis dataKey="revenue" tick={{ fontSize: 11 }} stroke="#111827" />
                  <Tooltip formatter={(v) => money(Number(v))} />
                  <Bar dataKey="revenue" fill="#FF5C00" radius={[0, 8, 8, 0]} />
                </BarChart>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}