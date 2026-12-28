import { useEffect, useRef, useState } from 'react';
import { Download, KeyRound, Plus, Power, Search, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { postJSON } from '../../lib/api';
import { useQuery, useMutation } from '../../lib/useQuery';
import { canManageAccount } from '../../lib/permissions';
import { clientHash, newSalt } from '../../lib/password';
import { CategoryPill, SearchInput } from '../../components/ui';
import { useAuth } from '../../store/AuthContext';

const TABS = ['Workers', 'Categories', 'Sales Rules', 'Features', 'Shop', 'My account', 'Audit Trail', 'Backup'] as const;

interface UserRow {
  id: number;
  email: string;
  fullName: string;
  role: 'Manager' | 'Worker';
  isActive: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  lastLogin: string | null;
}

interface LogRow {
  id: number;
  userId: number;
  userName: string;
  action: string;
  description: string;
  amount: number | null;
  createdAt: string;
}

interface CategoryRow {
  id: number;
  name: string;
  sort: number;
  tracks_imei_default: number;
}

export default function Settings() {
  const { user } = useAuth();
  const [tab, setTab] = useState<(typeof TABS)[number]>('Workers');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newRole, setNewRole] = useState<'Worker' | 'Manager'>('Worker');
  const [promo, setPromo] = useState('12');
  const [maxDiscWorker, setMaxDiscWorker] = useState('0');
  const [maxDiscManager, setMaxDiscManager] = useState('90');
  const [logQuery, setLogQuery] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  // Shop identity
  const [shopName, setShopName] = useState('');
  const [shopPhone, setShopPhone] = useState('');
  const [shopAddress, setShopAddress] = useState('');
  const [receiptHeader, setReceiptHeader] = useState('');
  const [receiptFooter, setReceiptFooter] = useState('');
  const [orderPrefix, setOrderPrefix] = useState('');
  const [currency, setCurrency] = useState('GHS');

  // Sales rules
  const [defaultTaxPct, setDefaultTaxPct] = useState('0');
  const [defaultLowStock, setDefaultLowStock] = useState('3');
  const [paymentMethods, setPaymentMethods] = useState('["Cash","MoMo","Card","Transfer"]');
  const [momoNetworks, setMomoNetworks] = useState('["MTN","Telecel","AirtelTigo"]');
  const [refundReasons, setRefundReasons] = useState('["Faulty","Wrong item","Changed mind"]');

  // Features
  const [featuresImei, setFeaturesImei] = useState(true);
  const [featuresBarcode, setFeaturesBarcode] = useState(true);
  const [featuresHolds, setFeaturesHolds] = useState(true);
  const [featuresCustomers, setFeaturesCustomers] = useState(true);

  // Worker permissions
  const [workerPermRefund, setWorkerPermRefund] = useState(false);
  const [workerPermAddCustomer, setWorkerPermAddCustomer] = useState(true);
  const [workerPermHoldCart, setWorkerPermHoldCart] = useState(true);

  // Categories
  const [catName, setCatName] = useState('');
  const [catSort, setCatSort] = useState('0');
  const [catTracksImei, setCatTracksImei] = useState(false);
  const [editingCatId, setEditingCatId] = useState<number | null>(null);

  const { data: workers, refetch: refetchWorkers } = useQuery<UserRow[]>('/api/users', [], 30000);
  const { data: logs } = useQuery<LogRow[]>('/api/audit', [], 30000);
  const { data: settingsMap } = useQuery<Record<string, string>>('/api/settings', [], 30000);
  const { data: categories } = useQuery<CategoryRow[]>('/api/categories', [], 30000);

  useEffect(() => {
    if (!settingsMap) return;
    setPromo(settingsMap.promoPct ?? '12');
    setMaxDiscWorker(settingsMap['maxDiscountPct.Worker'] ?? '0');
    setMaxDiscManager(settingsMap['maxDiscountPct.Manager'] ?? '90');
    setDefaultTaxPct(settingsMap.defaultTaxPct ?? '0');
    setDefaultLowStock(settingsMap.defaultLowStock ?? '3');
    setPaymentMethods(settingsMap.paymentMethods ?? '["Cash","MoMo","Card","Transfer"]');
    setMomoNetworks(settingsMap.momoNetworks ?? '["MTN","Telecel","AirtelTigo"]');
    setRefundReasons(settingsMap.refundReasons ?? '["Faulty","Wrong item","Changed mind"]');
    const feats = JSON.parse(settingsMap.features ?? '{}');
    setFeaturesImei(feats.imei !== false);
    setFeaturesBarcode(feats.barcode !== false);
    setFeaturesHolds(feats.holds !== false);
    setFeaturesCustomers(feats.customers !== false);
    const perms = JSON.parse(settingsMap.workerPermissions ?? '{}');
    setWorkerPermRefund(perms.refund === true);
    setWorkerPermAddCustomer(perms.addCustomer !== false);
    setWorkerPermHoldCart(perms.holdCart !== false);
    setShopName(settingsMap.shopName ?? '');
    setShopPhone(settingsMap.shopPhone ?? '');
    setShopAddress(settingsMap.shopAddress ?? '');
    setReceiptHeader(settingsMap.receiptHeader ?? '');
    setReceiptFooter(settingsMap.receiptFooter ?? '');
    setOrderPrefix(settingsMap.orderPrefix ?? 'INV-');
    setCurrency(settingsMap.currency ?? 'GHS');
  }, [settingsMap]);

  const { run: createUserRun } = useMutation();
  const { run: updateUserRun } = useMutation();
  const { run: saveSettingRun } = useMutation();
  const { run: exportBackupRun } = useMutation();
  const { run: createCategoryRun } = useMutation();
  const { run: updateCategoryRun } = useMutation();
  const { run: deleteCategoryRun } = useMutation();

  /* ---------- Workers ---------- */

  async function createWorker(e: React.FormEvent) {
    e.preventDefault();
    const emailLower = email.trim().toLowerCase();
    if (!fullName.trim() || !emailLower || !password) {
      toast.error('Full name, email and password are required');
      return;
    }
    const exists = (workers ?? []).find((w) => w.email === emailLower);
    if (exists) {
      toast.error('Email already taken');
      return;
    }
    const salt = newSalt();
    const hashed = await clientHash(password, salt);
    const res = await createUserRun('/api/users', { fullName: fullName.trim(), email: emailLower, role: newRole, salt, clientHash: hashed });
    if (res) {
      setFullName(''); setEmail(''); setPassword('');
      toast.success(`Account ${emailLower} created`);
      void refetchWorkers();
    }
  }

  async function toggleActive(id: number, current: boolean) {
    const target = (workers ?? []).find((w) => w.id === id);
    if (!target || id === user?.id || !canManageAccount(user?.role, target.role)) {
      toast.error('You are not allowed to change this account');
      return;
    }
    const res = await updateUserRun(`/api/users/${id}`, { isActive: !current }, 'PATCH');
    if (res) {
      if (user?.id === id) void window.location.reload();
      void refetchWorkers();
    }
  }

  async function resetPassword(id: number, email: string) {
    const target = (workers ?? []).find((w) => w.id === id);
    if (!target || (id !== user?.id && !canManageAccount(user?.role, target.role))) {
      toast.error('You are not allowed to reset this password');
      return;
    }
    const next = prompt(`New password for ${email}:`);
    if (!next) return;
    const salt = newSalt();
    const hashed = await clientHash(next, salt);
    const res = await updateUserRun(`/api/users/${id}/password`, { salt, clientHash: hashed });
    if (res) toast.success('Password reset');
  }

  /* ---------- Categories ---------- */

  async function createCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!catName.trim()) { toast.error('Name is required'); return; }
    const res = await createCategoryRun('/api/categories', { name: catName.trim(), sort: Number(catSort) || 0, tracksImeiDefault: catTracksImei });
    if (res) {
      setCatName(''); setCatSort('0'); setCatTracksImei(false);
      toast.success('Category created');
    }
  }

  async function saveCategory(id: number) {
    const cat = (categories ?? []).find((c) => c.id === id);
    if (!cat) return;
    const res = await updateCategoryRun(`/api/categories/${id}`, {
      name: cat.name,
      sort: cat.sort,
      tracksImeiDefault: cat.tracks_imei_default === 1,
    }, 'PATCH');
    if (res) {
      setEditingCatId(null);
      toast.success('Category saved');
    }
  }

  async function deleteCategory(id: number) {
    if (!window.confirm('Delete this category? Move its products to another category first.')) return;
    const res = await deleteCategoryRun(`/api/categories/${id}`, undefined, 'DELETE');
    if (res) toast.success('Category deleted');
  }

  /* ---------- Settings save ---------- */

  async function saveSetting(key: string, value: string) {
    const res = await saveSettingRun('/api/settings', { key, value }, 'PUT');
    if (res) toast.success('Saved');
  }

  async function saveFeatureFlag(key: string, value: boolean) {
    const feats = JSON.parse(settingsMap?.features ?? '{}');
    feats[key] = value;
    await saveSetting('features', JSON.stringify(feats));
  }

  async function saveWorkerPermissions() {
    const perms = { refund: workerPermRefund, addCustomer: workerPermAddCustomer, holdCart: workerPermHoldCart };
    await saveSetting('workerPermissions', JSON.stringify(perms));
    toast.success('Worker permissions saved');
  }

  async function changeOwnPassword() {
    if (!user || !password) { toast.error('Enter a new password'); return; }
    if (password.length < 10) { toast.error('Password must be at least 10 characters'); return; }
    const salt = newSalt();
    const hashed = await clientHash(password, salt);
    const res = await updateUserRun(`/api/users/${user.id}/password`, { salt, clientHash: hashed });
    if (res) {
      setPassword('');
      toast.success('Password changed');
    }
  }

  /* ---------- Backup ---------- */

  async function exportDB() {
    const res = await exportBackupRun('/api/backup');
    if (res) {
      const blob = new Blob([JSON.stringify(res, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `shop-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast.success('Backup downloaded');
    }
  }

  async function importDB(file: File) {
    try {
      const res = await postJSON('/api/restore', { __file: file.name });
      if (res) {
        toast.success('Database restored — reloading');
        setTimeout(() => window.location.reload(), 800);
      }
    } catch {
      toast.error('Invalid backup file');
    }
  }

  const filteredLogs = (logs ?? []).filter((l) =>
    logQuery.trim() ? `${l.userName} ${l.description} ${l.action}`.toLowerCase().includes(logQuery.trim().toLowerCase()) : true,
  );

  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="text-[22px] font-bold tracking-tight text-ink">Settings</h1>
      <div className="mt-4 flex gap-2">
        {TABS.map((t) => (
          <CategoryPill key={t} active={tab === t} onClick={() => setTab(t)}>
            {t === 'Workers' ? 'Worker Accounts' : t === 'Audit Trail' ? 'Activity Audit Trail' : t}
          </CategoryPill>
        ))}
      </div>

      {/* ---------- Workers ---------- */}
      {tab === 'Workers' && (
        <>
          <form onSubmit={createWorker} className="mt-4 grid gap-2 rounded-[20px] bg-white p-4 shadow-soft md:grid-cols-4">
            <label className="text-xs font-semibold text-ink md:col-span-4">Account type
              <select value={newRole} onChange={(e) => setNewRole(e.target.value as 'Worker' | 'Manager')} className="ml-2 h-9 rounded-full bg-[#F9FAFB] px-3">
                <option>Worker</option>
                <option>Manager</option>
              </select>
            </label>
            <div className="md:col-span-1">
              <label className="text-xs font-semibold text-ink">Full name</label>
              <input value={fullName} onChange={(e) => setFullName(e.target.value)} className="mt-1 h-10 w-full rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100" />
            </div>
            <div>
              <label className="text-xs font-semibold text-ink">Email</label>
              <input value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 h-10 w-full rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100" />
            </div>
            <div>
              <label className="text-xs font-semibold text-ink">Password</label>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" className="mt-1 h-10 w-full rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100" />
            </div>
            <button type="submit" className="flex h-10 items-center justify-center gap-1.5 self-end rounded-full bg-gradient-to-br from-[#FF7A00] to-[#FF4D00] px-5 text-[13px] font-bold text-white shadow-glow">
              <Plus size={15} strokeWidth={2.5} /> Create account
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
                  {(workers ?? []).map((w) => (
                    <tr key={w.id} className="border-b border-[#F9FAFB] last:border-0">
                      <td className="px-5 py-3.5">
                        <p className="font-bold text-ink">{w.fullName}</p>
                        <p className="text-xs text-faint">{w.email}{w.lastLogin ? ` · last seen ${new Date(w.lastLogin).toLocaleDateString()}` : ''}</p>
                      </td>
                      <td className="px-5 py-3.5"><span className="rounded-full bg-[#F3F4F6] px-2.5 py-1 text-[11px] font-bold text-ink">{w.role}</span></td>
                      <td className="px-5 py-3.5 text-muted">—</td>
                      <td className="px-5 py-3.5">
                        <div className="flex gap-1.5">
                          <button onClick={() => void resetPassword(w.id, w.email)} disabled={w.id !== user?.id || !canManageAccount(user?.role, w.role)} title="Reset password" className="grid h-8 w-8 place-items-center rounded-full bg-[#F3F4F6] text-muted hover:text-ink disabled:opacity-40">
                            <KeyRound size={14} />
                          </button>
                          <button
                            onClick={() => void toggleActive(w.id, w.isActive)}
                            disabled={w.id === user?.id || !canManageAccount(user?.role, w.role)}
                            title={w.isActive ? 'Deactivate' : 'Activate'}
                            className="grid h-8 w-8 place-items-center rounded-full bg-[#F3F4F6] text-muted hover:text-red-500 disabled:opacity-40"
                          >
                            <Power size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* ---------- Categories ---------- */}
      {tab === 'Categories' && (
        <>
          <form onSubmit={createCategory} className="mt-4 grid gap-2 rounded-[20px] bg-white p-4 shadow-soft md:grid-cols-4">
            <div className="md:col-span-1">
              <label className="text-xs font-semibold text-ink">Category name</label>
              <input value={catName} onChange={(e) => setCatName(e.target.value)} className="mt-1 h-10 w-full rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100" />
            </div>
            <div>
              <label className="text-xs font-semibold text-ink">Sort order</label>
              <input value={catSort} onChange={(e) => setCatSort(e.target.value)} inputMode="numeric" className="mt-1 h-10 w-full rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100" />
            </div>
            <div className="flex items-end">
              <label className="flex items-center gap-2 mt-1 h-10 text-xs text-ink">
                <input type="checkbox" checked={catTracksImei} onChange={(e) => setCatTracksImei(e.target.checked)} className="rounded bg-[#F9FAFB] text-brand-600 focus:ring-brand-100" /> Track IMEI by default
              </label>
            </div>
            <button type="submit" className="flex h-10 items-center justify-center gap-1.5 self-end rounded-full bg-gradient-to-br from-[#FF7A00] to-[#FF4D00] px-5 text-[13px] font-bold text-white shadow-glow">
              <Plus size={15} strokeWidth={2.5} /> Add category
            </button>
          </form>

          <div className="mt-4 overflow-hidden rounded-[20px] bg-white shadow-soft">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[#F3F4F6] text-muted">
                    {['Name', 'Sort', 'Track IMEI', 'Products', 'Actions'].map((h) => (
                      <th key={h} className="px-5 py-3.5 font-semibold">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(categories ?? []).map((c) => {
                    const editing = editingCatId === c.id;
                    return (
                      <tr key={c.id} className="border-b border-[#F9FAFB] last:border-0">
                        <td className="px-5 py-3.5">
                          {editing ? (
                            <input defaultValue={c.name} className="h-8 w-full rounded-xl bg-[#F9FAFB] px-3 text-sm outline-none focus:ring-2 focus:ring-brand-100" onBlur={(e) => {
                              const cat = (categories as CategoryRow[]).find((x) => x.id === c.id);
                              if (cat) { cat.name = e.target.value; void saveCategory(c.id); }
                            }} />
                          ) : (
                            <p className="font-bold text-ink">{c.name}</p>
                          )}
                        </td>
                        <td className="px-5 py-3.5">
                          {editing ? (
                            <input defaultValue={String(c.sort)} inputMode="numeric" className="h-8 w-full rounded-xl bg-[#F9FAFB] px-3 text-sm outline-none focus:ring-2 focus:ring-brand-100" onBlur={(e) => {
                              const cat = (categories as CategoryRow[]).find((x) => x.id === c.id);
                              if (cat) { cat.sort = Number(e.target.value) || 0; void saveCategory(c.id); }
                            }} />
                          ) : (
                            <span className="text-muted">{c.sort}</span>
                          )}
                        </td>
                        <td className="px-5 py-3.5">
                          {editing ? (
                            <input type="checkbox" defaultChecked={c.tracks_imei_default === 1} className="rounded bg-[#F9FAFB] text-brand-600 focus:ring-brand-100" onChange={(e) => {
                              const cat = (categories as CategoryRow[]).find((x) => x.id === c.id);
                              if (cat) { cat.tracks_imei_default = e.target.checked ? 1 : 0; void saveCategory(c.id); }
                            }} />
                          ) : (
                            <span className={c.tracks_imei_default === 1 ? 'text-brand-600' : 'text-muted'}>{c.tracks_imei_default === 1 ? 'Yes' : 'No'}</span>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-muted">—</td>
                        <td className="px-5 py-3.5">
                          {editing ? (
                            <button onClick={() => setEditingCatId(null)} className="grid h-8 w-8 place-items-center rounded-full bg-[#F3F4F6] text-muted hover:text-ink" title="Cancel">
                              <XIcon />
                            </button>
                          ) : (
                            <div className="flex gap-1.5">
                              <button onClick={() => setEditingCatId(c.id)} className="grid h-8 w-8 place-items-center rounded-full bg-[#F3F4F6] text-ink hover:bg-[#E9EBEF]" title="Edit">
                                <PencilIcon />
                              </button>
                              <button onClick={() => void deleteCategory(c.id)} className="grid h-8 w-8 place-items-center rounded-full bg-[#F3F4F6] text-muted hover:text-red-500" title="Delete">
                                <TrashIcon />
                              </button>
                            </div>
                          )}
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

      {/* ---------- Sales Rules ---------- */}
      {tab === 'Sales Rules' && (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="rounded-[20px] bg-white p-5 shadow-soft">
            <p className="text-[15px] font-bold text-ink">Store promo</p>
            <p className="text-xs text-faint">Applied automatically at checkout</p>
            <div className="mt-3 flex gap-2">
              <input value={promo} onChange={(e) => setPromo(e.target.value)} inputMode="numeric" className="h-11 w-24 rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100" />
              <button onClick={() => void saveSetting('promoPct', promo)} className="h-11 rounded-full bg-ink px-5 text-[13px] font-bold text-white">Save {promo}%</button>
            </div>
            <div className="mt-4">
              <label className="block text-xs font-semibold text-ink mb-1">Default tax %</label>
              <input value={defaultTaxPct} onChange={(e) => setDefaultTaxPct(e.target.value)} inputMode="numeric" className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100" />
              <button onClick={() => void saveSetting('defaultTaxPct', defaultTaxPct)} className="mt-3 h-10 rounded-full bg-ink px-5 text-[13px] font-bold text-white">Save tax</button>
            </div>
          </div>
          <div className="rounded-[20px] bg-white p-5 shadow-soft">
            <label className="block text-xs font-semibold text-ink mb-1">Worker max discount %</label>
            <input value={maxDiscWorker} onChange={(e) => setMaxDiscWorker(e.target.value)} inputMode="numeric" className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100" />
            <button onClick={() => void saveSetting('maxDiscountPct.Worker', maxDiscWorker)} className="mt-3 h-10 rounded-full bg-ink px-5 text-[13px] font-bold text-white">Save worker max</button>
          </div>
          <div className="rounded-[20px] bg-white p-5 shadow-soft">
            <label className="block text-xs font-semibold text-ink mb-1">Manager max discount %</label>
            <input value={maxDiscManager} onChange={(e) => setMaxDiscManager(e.target.value)} inputMode="numeric" className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100" />
            <button onClick={() => void saveSetting('maxDiscountPct.Manager', maxDiscManager)} className="mt-3 h-10 rounded-full bg-ink px-5 text-[13px] font-bold text-white">Save manager max</button>
          </div>
          <div className="rounded-[20px] bg-white p-5 shadow-soft">
            <label className="block text-xs font-semibold text-ink mb-1">Default low-stock threshold</label>
            <input value={defaultLowStock} onChange={(e) => setDefaultLowStock(e.target.value)} inputMode="numeric" className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100" />
            <button onClick={() => void saveSetting('defaultLowStock', defaultLowStock)} className="mt-3 h-10 rounded-full bg-ink px-5 text-[13px] font-bold text-white">Save threshold</button>
          </div>
          <div className="rounded-[20px] bg-white p-5 shadow-soft">
            <label className="block text-xs font-semibold text-ink mb-1">Payment methods (JSON)</label>
            <input value={paymentMethods} onChange={(e) => setPaymentMethods(e.target.value)} className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100" />
            <button onClick={() => void saveSetting('paymentMethods', paymentMethods)} className="mt-3 h-10 rounded-full bg-ink px-5 text-[13px] font-bold text-white">Save payment methods</button>
          </div>
          <div className="rounded-[20px] bg-white p-5 shadow-soft">
            <label className="block text-xs font-semibold text-ink mb-1">MoMo networks (JSON)</label>
            <input value={momoNetworks} onChange={(e) => setMomoNetworks(e.target.value)} className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100" />
            <button onClick={() => void saveSetting('momoNetworks', momoNetworks)} className="mt-3 h-10 rounded-full bg-ink px-5 text-[13px] font-bold text-white">Save MoMo networks</button>
          </div>
          <div className="rounded-[20px] bg-white p-5 shadow-soft">
            <label className="block text-xs font-semibold text-ink mb-1">Refund reasons (JSON)</label>
            <input value={refundReasons} onChange={(e) => setRefundReasons(e.target.value)} className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100" />
            <button onClick={() => void saveSetting('refundReasons', refundReasons)} className="mt-3 h-10 rounded-full bg-ink px-5 text-[13px] font-bold text-white">Save refund reasons</button>
          </div>
        </div>
      )}

      {/* ---------- Features ---------- */}
      {tab === 'Features' && (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {[
            { key: 'imei', label: 'IMEI tracking', value: featuresImei, setValue: setFeaturesImei },
            { key: 'barcode', label: 'Barcode lookup', value: featuresBarcode, setValue: setFeaturesBarcode },
            { key: 'holds', label: 'Held carts', value: featuresHolds, setValue: setFeaturesHolds },
            { key: 'customers', label: 'Customer accounts', value: featuresCustomers, setValue: setFeaturesCustomers },
          ].map((f) => (
            <div key={f.key} className="rounded-[20px] bg-white p-5 shadow-soft">
              <label className="flex items-center justify-between text-[14px] font-bold text-ink cursor-pointer">
                {f.label}
                <input type="checkbox" checked={f.value} onChange={(e) => { f.setValue(e.target.checked); void saveFeatureFlag(f.key, e.target.checked); }} className="rounded bg-[#F9FAFB] text-brand-600 focus:ring-brand-100" />
              </label>
              <p className="mt-2 text-xs text-faint">Toggle {f.label.toLowerCase()} across the till.</p>
            </div>
          ))}
          <div className="rounded-[20px] bg-white p-5 shadow-soft md:col-span-2">
            <p className="text-[15px] font-bold text-ink">Worker permissions</p>
            <div className="mt-3 space-y-3">
              <label className="flex items-center gap-2 text-[13px] text-ink cursor-pointer">
                <input type="checkbox" checked={workerPermRefund} onChange={(e) => setWorkerPermRefund(e.target.checked)} className="rounded bg-[#F9FAFB] text-brand-600 focus:ring-brand-100" />
                Worker may refund
              </label>
              <label className="flex items-center gap-2 text-[13px] text-ink cursor-pointer">
                <input type="checkbox" checked={workerPermAddCustomer} onChange={(e) => setWorkerPermAddCustomer(e.target.checked)} className="rounded bg-[#F9FAFB] text-brand-600 focus:ring-brand-100" />
                Worker may add customers
              </label>
              <label className="flex items-center gap-2 text-[13px] text-ink cursor-pointer">
                <input type="checkbox" checked={workerPermHoldCart} onChange={(e) => setWorkerPermHoldCart(e.target.checked)} className="rounded bg-[#F9FAFB] text-brand-600 focus:ring-brand-100" />
                Worker may hold carts
              </label>
            </div>
            <button onClick={saveWorkerPermissions} className="mt-4 h-10 rounded-full bg-ink px-5 text-[13px] font-bold text-white">Save worker permissions</button>
          </div>
        </div>
      )}

      {/* ---------- Shop identity ---------- */}
      {tab === 'Shop' && (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="rounded-[20px] bg-white p-5 shadow-soft md:col-span-2">
            <label className="block text-xs font-semibold text-ink mb-1">Shop name</label>
            <input value={shopName} onChange={(e) => setShopName(e.target.value)} className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100" />
            <button onClick={() => void saveSetting('shopName', shopName)} className="mt-3 h-10 rounded-full bg-ink px-5 text-[13px] font-bold text-white">Save shop name</button>
          </div>
          <div className="rounded-[20px] bg-white p-5 shadow-soft">
            <label className="block text-xs font-semibold text-ink mb-1">Shop phone</label>
            <input value={shopPhone} onChange={(e) => setShopPhone(e.target.value)} className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100" />
            <button onClick={() => void saveSetting('shopPhone', shopPhone)} className="mt-3 h-10 rounded-full bg-ink px-5 text-[13px] font-bold text-white">Save phone</button>
          </div>
          <div className="rounded-[20px] bg-white p-5 shadow-soft md:col-span-2">
            <label className="block text-xs font-semibold text-ink mb-1">Shop address</label>
            <input value={shopAddress} onChange={(e) => setShopAddress(e.target.value)} className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100" />
            <button onClick={() => void saveSetting('shopAddress', shopAddress)} className="mt-3 h-10 rounded-full bg-ink px-5 text-[13px] font-bold text-white">Save address</button>
          </div>
          <div className="rounded-[20px] bg-white p-5 shadow-soft md:col-span-2">
            <label className="block text-xs font-semibold text-ink mb-1">Receipt header</label>
            <input value={receiptHeader} onChange={(e) => setReceiptHeader(e.target.value)} className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100" />
            <button onClick={() => void saveSetting('receiptHeader', receiptHeader)} className="mt-3 h-10 rounded-full bg-ink px-5 text-[13px] font-bold text-white">Save header</button>
          </div>
          <div className="rounded-[20px] bg-white p-5 shadow-soft md:col-span-2">
            <label className="block text-xs font-semibold text-ink mb-1">Receipt footer</label>
            <input value={receiptFooter} onChange={(e) => setReceiptFooter(e.target.value)} className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100" />
            <button onClick={() => void saveSetting('receiptFooter', receiptFooter)} className="mt-3 h-10 rounded-full bg-ink px-5 text-[13px] font-bold text-white">Save footer</button>
          </div>
          <div className="rounded-[20px] bg-white p-5 shadow-soft">
            <label className="block text-xs font-semibold text-ink mb-1">Order prefix</label>
            <input value={orderPrefix} onChange={(e) => setOrderPrefix(e.target.value)} className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100" />
            <button onClick={() => void saveSetting('orderPrefix', orderPrefix)} className="mt-3 h-10 rounded-full bg-ink px-5 text-[13px] font-bold text-white">Save prefix</button>
          </div>
          <div className="rounded-[20px] bg-white p-5 shadow-soft">
            <label className="block text-xs font-semibold text-ink mb-1">Currency</label>
            <input value={currency} onChange={(e) => setCurrency(e.target.value)} className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100" />
            <button onClick={() => void saveSetting('currency', currency)} className="mt-3 h-10 rounded-full bg-ink px-5 text-[13px] font-bold text-white">Save currency</button>
          </div>
        </div>
      )}

      {/* ---------- My account ---------- */}
      {tab === 'My account' && (
        <div className="mt-4 rounded-[20px] bg-white p-5 shadow-soft max-w-md">
          <p className="text-[15px] font-bold text-ink">Change your password</p>
          <p className="text-xs text-faint">10+ characters. You will stay signed in.</p>
          <div className="mt-4 space-y-3">
            <label className="block text-xs font-semibold text-ink">New password</label>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••••" className="mt-1 h-10 w-full rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100" />
            <button onClick={changeOwnPassword} className="w-full h-10 rounded-full bg-gradient-to-br from-[#FF7A00] to-[#FF4D00] text-[13px] font-bold text-white shadow-glow">
              Change password
            </button>
          </div>
          {user && (
            <div className="mt-6 border-t border-[#F3F4F6] pt-4 space-y-2 text-[13px]">
              <p><span className="font-semibold text-ink">Email:</span> {user.email}</p>
              <p><span className="font-semibold text-ink">Role:</span> {user.role}</p>
              <p><span className="font-semibold text-ink">Full name:</span> {user.fullName}</p>
            </div>
          )}
        </div>
      )}

      {/* ---------- Audit Trail ---------- */}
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
                  <span className="rounded-full bg-ink px-2.5 py-0.5 text-[11px] font-bold text-white">{l.action}</span>
                  <span className="text-ink"><span className="font-bold">{l.userName}</span> <span className="text-muted">{l.description}</span></span>
                </span>
                <span className="text-[11px] text-faint">{new Date(l.createdAt).toLocaleString()}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ---------- Backup ---------- */}
      {tab === 'Backup' && (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="rounded-[20px] bg-white p-5 shadow-soft">
            <p className="text-[15px] font-bold text-ink">Backup</p>
            <p className="text-xs text-faint">Export downloads a JSON snapshot (passwords are never included).</p>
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

function XIcon() { return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg> }
function PencilIcon() { return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 4L16 4L3 18.8L10.2 19.2L20 4L20 4L20 4Z"/><path d="M16 4L16 8L19.2 11.2L16 4L16 4Z"/><path d="M3 18.8L10.2 19.2L10 12L3 18.8Z"/></svg> }
function TrashIcon() { return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg> }
