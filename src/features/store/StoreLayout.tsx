import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { ClipboardList, ShoppingBag, Store, UserRound } from 'lucide-react';
import { Brand } from '../../components/Brand';
import { useQuery } from '../../lib/useQuery';
import { amount, priceLine, type CartLine, type Catalog } from '../../lib/online';
import { cn } from '../../lib/utils';

type StoreValue = {
  catalog: Catalog | null; lines: CartLine[]; total: number;
  setQty: (productId: number, packId: number | undefined, quantity: number) => void; clear: () => void;
};
const StoreContext = createContext<StoreValue | null>(null);
export const useStore = () => useContext(StoreContext)!;

const KEY = 'web-cart';
function load(): CartLine[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; }
}

function StoreProvider({ children }: { children: ReactNode }) {
  const { data: catalog } = useQuery<Catalog>('/api/shop/catalog');
  const [saved, setSaved] = useState<CartLine[]>(load);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* private mode */ } }, [saved]);

  // Forget lines whose product or pack has gone.
  const lines = saved.filter((l) => catalog?.products.some((p) => p.id === l.productId && p.inStock && (!l.packId || p.packs.some((k) => k.id === l.packId))));
  const total = lines.reduce((n, l) => n + priceLine(catalog!.products.find((p) => p.id === l.productId)!, l).total, 0);

  function setQty(productId: number, packId: number | undefined, quantity: number) {
    setSaved((all) => {
      const same = (l: CartLine) => l.productId === productId && l.packId === packId;
      if (quantity <= 0) return all.filter((l) => !same(l));
      return all.some(same) ? all.map((l) => (same(l) ? { ...l, quantity } : l)) : [...all, { productId, packId, quantity }];
    });
  }
  return <StoreContext.Provider value={{ catalog, lines, total, setQty, clear: () => setSaved([]) }}>{children}</StoreContext.Provider>;
}

const TABS = [
  { to: '/', label: 'Shop', icon: Store },
  { to: '/my-orders', label: 'Orders', icon: ClipboardList },
  { to: '/profile', label: 'Profile', icon: UserRound },
];

function Frame() {
  const { lines, total } = useStore();
  const { pathname } = useLocation();
  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-gray-100 bg-white px-4 md:px-8">
        <Link to="/"><Brand /></Link>
        <nav className="hidden gap-1 md:flex">
          {TABS.map((t) => (
            <NavLink key={t.to} to={t.to} end className={({ isActive }) => cn('rounded-full px-4 py-2 text-sm font-bold', isActive ? 'bg-brand-50 text-brand-600' : 'text-muted')}>{t.label}</NavLink>
          ))}
        </nav>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl p-4 pb-24"><Outlet /></div>
      </main>

      {lines.length > 0 && pathname === '/' && (
        <Link to="/checkout" className="mx-3 mb-2 flex animate-rise items-center gap-3 rounded-full bg-ink px-5 py-3.5 text-sm font-bold text-white shadow-shell md:mx-auto md:w-96">
          <ShoppingBag size={18} /> {lines.length} {lines.length === 1 ? 'item' : 'items'} · {amount(total)}
          <span className="ml-auto">View order →</span>
        </Link>
      )}

      <nav className="grid shrink-0 grid-cols-3 border-t border-gray-100 bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
        {TABS.map((t) => (
          <NavLink key={t.to} to={t.to} end className={({ isActive }) => cn('flex flex-col items-center gap-1 py-2.5 text-[11px] font-bold', isActive ? 'text-brand-600' : 'text-muted')}>
            <t.icon size={21} /> {t.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

export default function StoreLayout() {
  return <StoreProvider><Frame /></StoreProvider>;
}
