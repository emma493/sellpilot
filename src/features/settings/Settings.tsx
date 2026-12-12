import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Download, KeyRound, Plus, Power, Search, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { db, type Customer, type Order, type Product, type Setting, type User, type WorkerLog } from '../../lib/db';
import { genSalt, hashPassword } from '../../lib/crypto';
import { money, todayISO } from '../../lib/utils';
import { CategoryPill, SearchInput } from '../../components/ui';
import { useAuth } from '../../store/AuthContext';

const TABS = ['Workers', 'Audit Trail', 'Backup'] as const;

export default function Settings() {
  const { user, refresh } = useAuth();
  const [tab, setTab] = useState<(typeof TABS)[number]>('Workers');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('manager@example.com');
  const [password, setPassword] = useState('');
  const [logQuery, setLogQuery] = useState('');
  const [promo, setPromo] = useState('12');
const [maxDiscWorker, setMaxDiscWorker] = useState('5');
const [maxDiscManager, setMaxDiscManager] = useState('90');
  const fileRef = useRef<HTMLInputElement>(null);

  const workers = useLiveQuery(() => db.users.orderBy('createdAt').toArray(), []);
  const logs = useLiveQuery(() => db.workerLogs.orderBy('timestamp').reverse().limit(200).toArray(), []);
  const promoSetting = useLiveQuery(() => db.settings.where('key').equals('promoPct').first());
  const maxDiscWorkerSetting = useLiveQuery(() => db.settings.where('key').equals('maxDiscountPct.Worker').first());
  const maxDiscManagerSetting = useLiveQuery(() => db.settings.where('key').equals('maxDiscountPct.Manager').first());
  useEffect(() => {
    if (promoSetting) setPromo(promoSetting.value);
    if (maxDiscWorkerSetting) setMaxDiscWorker(maxDiscWorkerSetting.value);
    if (maxDiscManagerSetting) setMaxDiscManager(maxDiscManagerSetting.value);
  }, [promoSetting, maxDiscWorkerSetting, maxDiscManagerSetting]);

  const salesByWorker = useLiveQuery(async () => {
    const orders = await db.orders.toArray();
    const map = new Map<number, { revenue: number; count: number }>();
    for (const o of orders) {
      if (o.status === 'Refunded') continue;
      const cur = map.get(o.workerId) ?? { revenue: 0, count: 0 };
      cur.revenue += o.totalAmount;
      cur.count += 1;
      map.set(o.workerId, cur);
    }
    return map;
  }, []);

  async function createWorker(e: React.FormEvent) {
    e.preventDefault();
    const emailLower = email.trim().toLowerCase();
    if (!fullName.trim() || !emailLower || !password) {
      toast.error('Full name, email and password are required');
      return;
    }
    const exists = await db.users.where('email').equals(emailLower).first();
    if (exists) {
      toast.error('Email already taken');
      return;
    }
    const salt = genSalt();
    await db.users.add({
      email: emailLower,
      passwordHash: await hashPassword(password, salt),
      salt,
      role: 'Worker',
      fullName: fullName.trim(),
      isActive: true,
      createdAt: todayISO(),
    });
    setFullName('');
    setEmail('');
    setPassword('');
    toast.success(`Worker ${emailLower} created`);
  }

  async function toggleActive(id: number, current: boolean) {
    await db.users.update(id, { isActive: !current });
    if (user?.id === id) void refresh();
  }

  async function resetPassword(id: number, email: string) {
    const next = prompt(`New password for ${email}:`);
    if (!next) return;
    const salt = genSalt();
    await db.users.update(id, { salt, passwordHash: await hashPassword(next, salt) });
    toast.success('Password reset');
  }

  async function savePromo() {
    const v = Math.min(90, Math.max(0, Number(promo) || 0));
    const existing = await db.settings.where('key').equals('promoPct').first();
    if (existing?.id != null) await db.settings.update(existing.id, { value: String(v) });
    else await db.settings.add({ key: 'promoPct', value: String(v) });
    toast.success(`Promo set to ${v}%`);
  }

  async function saveMaxDiscWorker() {
    const v = Math.min(90, Math.max(0, Number(maxDiscWorker) || 0));
    const existing = await db.settings.where('key').equals('maxDiscountPct.Worker').first();
    if (existing?.id != null) await db.settings.update(existing.id, { value: String(v) });
    else await db.settings.add({ key: 'maxDiscountPct.Worker', value: String(v) });
    setMaxDiscWorker(String(v));
    toast.success(`Worker max discount set to ${v}%`);
  }

  async function saveMaxDiscManager() {
    const v = Math.min(90, Math.max(0, Number(maxDiscManager) || 0));
    const existing = await db.settings.where('key').equals('maxDiscountPct.Manager').first();
    if (existing?.id != null) await db.settings.update(existing.id, { value: String(v) });
    else await db.settings.add({ key: 'maxDiscountPct.Manager', value: String(v) });
    setMaxDiscManager(String(v));
    toast.success(`Manager max discount set to ${v}%`);
  }

  async function exportDB() {
    const dump = {
      version: 1,
      exportedAt: todayISO(),
      users: await db.users.toArray(),
      products: await db.products.toArray(),
      orders: await db.orders.toArray(),
      workerLogs: await db.workerLogs.toArray(),
      customers: await db.customers.toArray(),
      settings: await db.settings.toArray(),
    };
    const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `sellpilot-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function importDB(file: File) {
    try {
      const dump = JSON.parse(await file.text()) as Record<string, Array<Record<string, unknown>>>;
      await db.transaction('rw', [db.users, db.products, db.orders, db.workerLogs, db.customers, db.settings], async () => {
        if (dump.users) {
          await db.users.clear();
          await db.users.bulkAdd(dump.users as unknown as User[]);
        }
        if (dump.products) {
          await db.products.clear();
          const rows = (dump.products as unknown as Product[]).map((p) => {
            const { imageBlob: _b, ...rest } = p;
            return rest as Product;
          });
          await db.products.bulkAdd(rows);
        }
        if (dump.orders) {
          await db.orders.clear();
          await db.orders.bulkAdd(dump.orders as unknown as Order[]);
        }
        if (dump.workerLogs) {
          await db.workerLogs.clear();
          await db.workerLogs.bulkAdd(dump.workerLogs as unknown as WorkerLog[]);
        }
        if (dump.customers) {
          await db.customers.clear();
          await db.customers.bulkAdd(dump.customers as unknown as Customer[]);
        }
        if (dump.settings) {
          await db.settings.clear();
          await db.settings.bulkAdd(dump.settings as unknown as Setting[]);
        }
      });
      toast.success('Database restored — reloading');
      setTimeout(() => window.location.reload(), 800);
    } catch {
      toast.error('Invalid backup file');
    }
  }

  const filteredLogs = (logs ?? []).filter((l) =>
    logQuery.trim() ? `${l.workerName} ${l.description} ${l.actionType}`.toLowerCase().includes(logQuery.trim().toLowerCase()) : true,
  );

  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="text-[22px] font-bold tracking-tight text-ink">Settings</h1>
      <div className="mt-4 flex gap-2">
        {TABS.map((t) => (
          <CategoryPill key={t} active={tab === t} onClick={() => setTab(t)}>
            {t === 'Workers' ? 'Worker Accounts' : t === 'Audit Trail' ? 'Activity Audit Trail' : 'Backup & Promo'}
          </CategoryPill>
        ))}
      </div>

      {tab === 'Workers' && (
        <>
          <form onSubmit={createWorker} className="mt-4 grid gap-2 rounded-[20px] bg-white p-4 shadow-soft md:grid-cols-4">
            <div className="md:col-span-1">
              <label className="text-xs font-semibold text-ink">Full name</label>
              <input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Alex Carter" className="mt-1 h-10 w-full rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100" />
            </div>
            <div>
              <label className="text-xs font-semibold text-ink">Email</label>
              <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="manager@example.com" className="mt-1 h-10 w-full rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100" />
            </div>
            <div>
              <label className="text-xs font-semibold text-ink">Password</label>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" className="mt-1 h-10 w-full rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100" />
            </div>
            <button type="submit" className="flex h-10 items-center justify-center gap-1.5 self-end rounded-full bg-gradient-to-br from-[#FF7A00] to-[#FF4D00] px-5 text-[13px] font-bold text-white shadow-glow">
              <Plus size={15} strokeWidth={2.5} /> Create Worker
            </button>
          </form>

          <div className="mt-4 overflow-hidden rounded-[20px] bg-white shadow-soft">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[#F3F4F6] text-muted">
                    {['Worker', 'Role', 'Sales', 'Status', 'Actions'].map((h) => (
                      <th key={h} className="px-5 py-3.5 font-semibold">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(workers ?? []).map((w) => {
                    const s = salesByWorker?.get(w.id!);
                    return (
                      <tr key={w.id} className="border-b border-[#F9FAFB] last:border-0">
                        <td className="px-5 py-3.5">
                          <p className="font-bold text-ink">{w.fullName}</p>
                          <p className="text-xs text-faint">{w.email}{w.lastLogin ? ` · last seen ${new Date(w.lastLogin).toLocaleDateString()}` : ''}</p>
                        </td>
                        <td className="px-5 py-3.5"><span className="rounded-full bg-[#F3F4F6] px-2.5 py-1 text-[11px] font-bold text-ink">{w.role}</span></td>
                        <td className="px-5 py-3.5 text-muted">{s ? `${s.count} orders · ${money(s.revenue)}` : '—'}</td>
                        <td className="px-5 py-3.5">
                          <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${w.isActive ? 'bg-green-50 text-green-600' : 'bg-gray-100 text-gray-500'}`}>
                            {w.isActive ? 'Active' : 'Disabled'}
                          </span>
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex gap-1.5">
                            <button onClick={() => void resetPassword(w.id!, w.email)} title="Reset password" className="grid h-8 w-8 place-items-center rounded-full bg-[#F3F4F6] text-muted hover:text-ink">
                              <KeyRound size={14} />
                            </button>
                            <button
                              onClick={() => void toggleActive(w.id!, w.isActive)}
                              title={w.isActive ? 'Deactivate' : 'Activate'}
                              disabled={w.id === user?.id}
                              className="grid h-8 w-8 place-items-center rounded-full bg-[#F3F4F6] text-muted hover:text-red-500 disabled:opacity-40"
                            >
                              <Power size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {tab === 'Audit Trail' && (
        <div className="mt-4 rounded-[20px] bg-white p-5 shadow-soft">
          <div className="flex items-center gap-2">
            <Search size={15} className="text-faint" />
            <SearchInput value={logQuery} onChange={(e) => setLogQuery(e.target.value)} placeholder="Search worker, action…" className="max-w-sm flex-1" />
          </div>
          <div className="mt-4 space-y-2">
            {filteredLogs.length === 0 && <p className="py-8 text-center text-[13px] text-faint">No audit entries match.</p>}
            {filteredLogs.map((l) => (
              <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#F9FAFB] px-4 py-2.5 text-[13px]">
                <span className="flex items-center gap-2">
                  <span className="rounded-full bg-ink px-2.5 py-0.5 text-[11px] font-bold text-white">{l.actionType}</span>
                  <span className="text-ink"><span className="font-bold">{l.workerName}</span> <span className="text-muted">{l.description}</span></span>
                </span>
                <span className="text-[11px] text-faint">{new Date(l.timestamp).toLocaleString()}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'Backup' && (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="rounded-[20px] bg-white p-5 shadow-soft">
            <p className="text-[15px] font-bold text-ink">Store promo</p>
            <p className="text-xs text-faint">Applied automatically at checkout</p>
            <div className="mt-3 flex gap-2">
              <input value={promo} onChange={(e) => setPromo(e.target.value)} inputMode="numeric" className="h-11 w-24 rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100" />
              <button onClick={() => void savePromo()} className="h-11 rounded-full bg-ink px-5 text-[13px] font-bold text-white">Save {promo}%</button>
            </div>
          </div>
          <div className="rounded-[20px] bg-white p-5 shadow-soft">
            <p className="text-[15px] font-bold text-ink">Max Discount by Role</p>
            <p className="text-xs text-faint">Workers and Managers have separate discount ceilings</p>
            <div className="mt-3 flex gap-2">
              <div className="flex-1">
                <label className="block text-xs font-semibold text-muted mb-1">Worker max %</label>
                <input
                  value={maxDiscWorker}
                  onChange={(e) => setMaxDiscWorker(e.target.value)}
                  inputMode="numeric"
                  className="h-11 w-full rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100"
                />
              </div>
              <button onClick={() => void saveMaxDiscWorker()} className="h-11 rounded-full bg-ink px-5 text-[13px] font-bold text-white">
                Save
              </button>
            </div>
            <div className="mt-2 flex gap-2">
              <div className="flex-1">
                <label className="block text-xs font-semibold text-muted mb-1">Manager max %</label>
                <input
                  value={maxDiscManager}
                  onChange={(e) => setMaxDiscManager(e.target.value)}
                  inputMode="numeric"
                  className="h-11 w-full rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100"
                />
              </div>
              <button onClick={() => void saveMaxDiscManager()} className="h-11 rounded-full bg-ink px-5 text-[13px] font-bold text-white">
                Save
              </button>
            </div>
          </div>
          <div className="rounded-[20px] bg-white p-5 shadow-soft">
            <p className="text-[15px] font-bold text-ink">Offline backup</p>
            <p className="text-xs text-faint">Export restores on any device (images re-fetch when online)</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button onClick={() => void exportDB()} className="flex h-11 items-center gap-2 rounded-full bg-gradient-to-br from-[#FF7A00] to-[#FF4D00] px-5 text-[13px] font-bold text-white shadow-glow">
                <Download size={15} /> Export JSON
              </button>
              <button onClick={() => fileRef.current?.click()} className="flex h-11 items-center gap-2 rounded-full bg-[#F3F4F6] px-5 text-[13px] font-bold text-ink">
                <Upload size={15} /> Import / Restore
              </button>
              <input ref={fileRef} type="file" accept="application/json" className="hidden" onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void importDB(f);
                e.target.value = '';
              }} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
