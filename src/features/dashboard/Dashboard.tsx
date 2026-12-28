import { useMemo } from 'react';
import { Package, Receipt, Users, Wallet } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useQuery } from '../../lib/useQuery';
import { money } from '../../lib/utils';
import { MetricCard } from '../../components/ui';

interface DashboardOrder {
  id: number;
  orderNumber: string;
  total: number;
  status: string;
  createdAt: string;
  workerName: string;
  items: Array<{ productName: string; quantity: number; lineTotal: number }>;
}

interface DashboardProduct {
  id: number;
  name: string;
  stock: number;
}

interface DashboardUser {
  id: number;
  role: string;
  isActive: boolean;
}

interface DashboardLog {
  id: number;
  userName: string;
  description: string;
  createdAt: string;
}

export default function Dashboard() {
  const { data: orders } = useQuery<DashboardOrder[]>('/api/orders', [], 30000);
  const { data: products } = useQuery<DashboardProduct[]>('/api/products', [], 30000);
  const { data: users } = useQuery<DashboardUser[]>('/api/users', [], 30000);
  const { data: logs } = useQuery<DashboardLog[]>('/api/audit', [], 30000);

  const list = orders ?? [];
  const stats = useMemo(() => {
    const revenue = list.filter((o) => o.status !== 'Refunded').reduce((s, o) => s + o.total, 0);
    return {
      revenue,
      orderCount: list.length,
      stock: (products ?? []).reduce((s, p) => s + (p.stock ?? 0), 0),
      workers: (users ?? []).filter((u) => u.role === 'Worker' && u.isActive).length,
    };
  }, [list, products, users]);

  const trend = useMemo(() => {
    const buckets = new Map<string, number>();
    for (const o of list) {
      if (o.status === 'Refunded') continue;
      const day = new Date(o.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      buckets.set(day, (buckets.get(day) ?? 0) + o.total);
    }
    return [...buckets.entries()].slice(-14).map(([day, revenue]) => ({ day, revenue }));
  }, [list]);

  const topModels = useMemo(() => {
    const qty = new Map<string, { qty: number; revenue: number }>();
    for (const o of list) {
      if (o.status === 'Refunded') continue;
      for (const i of o.items) {
        const cur = qty.get(i.productName) ?? { qty: 0, revenue: 0 };
        cur.qty += i.quantity;
        cur.revenue += i.lineTotal;
        qty.set(i.productName, cur);
      }
    }
    return [...qty.entries()].sort((a, b) => b[1].qty - a[1].qty).slice(0, 5);
  }, [list]);

  const lowStock = useMemo(() => (products ?? []).filter((p) => (p.stock ?? 0) <= 5).slice(0, 5), [products]);

  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="text-[22px] font-bold tracking-tight text-ink">Dashboard</h1>

      <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <MetricCard label="Total Sales" value={money(stats.revenue)} sub="Completed revenue" icon={<Wallet size={16} />} tint="bg-brand-50 text-brand-600" />
        <MetricCard label="Total Orders" value={String(stats.orderCount)} sub="All time orders" icon={<Receipt size={16} />} tint="bg-blue-50 text-blue-600" />
        <MetricCard label="Products in Stock" value={String(stats.stock)} sub="Units on hand" icon={<Package size={16} />} tint="bg-violet-50 text-violet-600" />
        <MetricCard label="Active Workers" value={String(stats.workers)} sub="On the team" icon={<Users size={16} />} tint="bg-green-50 text-green-600" />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <div className="rounded-[20px] bg-white p-5 shadow-soft lg:col-span-2">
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
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#F3F4F6" />
                  <XAxis dataKey="day" tick={{ fontSize: 11 }} stroke="#9CA3AF" />
                  <YAxis tick={{ fontSize: 11 }} stroke="#9CA3AF" />
                  <Tooltip formatter={(v) => money(Number(v))} />
                  <Area type="monotone" dataKey="revenue" stroke="#FF5C00" strokeWidth={2.5} fill="url(#rev)" />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="rounded-[20px] bg-white p-5 shadow-soft">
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

      <div className="mt-4 rounded-[20px] bg-white p-5 shadow-soft">
        <p className="text-[15px] font-bold text-ink">Recent activity</p>
        <div className="mt-3 space-y-2.5">
          {(logs ?? []).length === 0 && <p className="text-[13px] text-faint">Worker sign-ins and sales will stream here.</p>}
          {(logs ?? []).map((l) => (
            <div key={l.id} className="flex items-center justify-between gap-3 rounded-2xl bg-[#F9FAFB] px-4 py-2.5 text-[13px]">
              <span className="text-ink"><span className="font-bold">{l.userName}</span> <span className="text-muted">{l.description}</span></span>
              <span className="shrink-0 text-[11px] text-faint">{new Date(l.createdAt).toLocaleString()}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
