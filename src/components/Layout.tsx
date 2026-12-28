import { useState } from 'react';
import { Navigate, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Bell,
  CreditCard,
  Image as ImageIcon,
  LayoutGrid,
  LogOut,
  Package,
  PieChart,
  Settings as SettingsIcon,
  ShoppingBag,
  ShoppingCart,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import { useQuery } from '../lib/useQuery';
import { Brand } from './Brand';
import { ManagerShell } from './SideMenu';
import { useConfig } from '../store/ConfigContext';
import { useAuth, type SessionUser } from '../store/AuthContext';
import { cn } from '../lib/utils';
import { initials } from '../lib/utils';
import { toast } from 'sonner';
import { useCart } from '../store/CartContext';
import { isManagement } from '../lib/permissions';
import type { Role } from '../lib/db';

interface Product {
  id: number;
  name: string;
  stock: number;
  lowStockThreshold: number;
}

function navFor(user: SessionUser | null) {
  if (isManagement(user?.role)) {
    return [
      { to: '/dashboard', label: 'Dashboard', icon: LayoutGrid },
      { to: '/products', label: 'Products', icon: Package },
      { to: '/cart', label: 'Till', icon: ShoppingCart },
      { to: '/online-orders', label: 'Online orders', icon: Truck },
      { to: '/orders', label: 'Purchases', icon: CreditCard },
      { to: '/customers', label: 'Customers', icon: Users },
      { to: '/debts', label: 'Debts', icon: Wallet },
      { to: '/analytics', label: 'Analytics', icon: PieChart },
      { to: '/image-audit', label: 'Photos', icon: ImageIcon },
      { to: '/settings', label: 'Settings', icon: SettingsIcon },
    ];
  }
  if (user?.role === 'Delivery') return [{ to: '/deliveries', label: 'My deliveries', icon: Truck }];
  return [
    { to: '/products', label: 'Products', icon: Package },
    { to: '/orders', label: 'My Orders', icon: ShoppingBag },
    { to: '/cart', label: 'Cart', icon: ShoppingCart },
  ];
}

function TopBar({ side = false }: { side?: boolean }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { has } = useConfig();
  const items = navFor(user).filter((i) => (i.to !== '/customers' || has('customers')) && (i.to !== '/debts' || has('credit')));
  const { cartCount } = useCart();
  const { data: products } = useQuery<Product[]>('/api/products', [], 30000);
  const list = products ?? [];
  const lowStock = list.filter(
    (p) => p.stock > 0 && p.stock <= (p.lowStockThreshold ?? 3),
  );
  const lowCount = lowStock.length;
  const [bellOpen, setBellOpen] = useState(false);

  return (
    <header className="flex h-[72px] shrink-0 items-center justify-between gap-4 border-b border-[#F3F4F6] bg-white px-6">
      {side ? <span /> : (
        <button onClick={() => navigate('/staff')} className="flex items-center gap-2">
          <Brand />
        </button>
      )}

      <nav className="hidden items-center gap-1 lg:flex">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[15px] font-semibold transition',
                isActive ? 'bg-brand-50 text-brand-600' : 'text-[#374151] hover:bg-gray-50',
              )
            }
          >
            {({ isActive }) => (
              <>
                <item.icon size={15} className={isActive ? 'text-brand-600' : 'text-muted'} />
                {item.label}
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="flex items-center gap-2">
        {isManagement(user?.role) && (
          <div className="relative">
            <button
              onClick={(e) => {
                e.stopPropagation();
                setBellOpen(!bellOpen);
              }}
              title="Low stock"
              className="grid h-10 w-10 place-items-center rounded-full border border-[#F3F4F6] relative text-muted transition hover:text-ink"
            >
              <Bell size={16} />
              {lowCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-red-600 text-[10px] font-bold text-white">
                  {lowCount}
                </span>
              )}
            </button>
            {bellOpen && lowStock.length > 0 && (
              <div className="absolute right-0 mt-2 w-56 rounded-[20px] bg-white border border-[#F3F4F6] shadow-shell z-50">
                <p className="px-4 py-2 text-[11px] font-bold text-ink uppercase tracking-wider">Low stock</p>
                <div className="py-1">
                  {lowStock.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => {
                        navigate('/products');
                        setBellOpen(false);
                      }}
                      className="flex w-full items-center gap-3 px-4 py-2 text-left text-sm hover:bg-[#F9FAFB]"
                    >
                      <span className="truncate text-ink">{p.name}</span>
                      <span className="ml-auto text-[11px] font-bold text-red-600">{p.stock} left</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
        {user?.role === 'Worker' && (
          <button
            title="Open cart"
            onClick={() => navigate('/cart')}
            className="relative grid h-10 w-10 place-items-center rounded-full border border-[#F3F4F6] text-muted transition hover:text-ink"
          >
            <ShoppingCart size={16} />
            {cartCount > 0 && (
              <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-brand-600 px-1 text-[10px] font-extrabold text-white">
                {cartCount}
              </span>
            )}
          </button>
        )}
        <div title={user?.fullName} className="grid h-10 w-10 place-items-center rounded-full bg-ink text-[13px] font-bold text-white">
          {user ? initials(user.fullName) : '?'}
        </div>
        <button
          onClick={async () => {
            // Holds are now on the server; check via API
            try {
              const res = await fetch('/api/holds');
              const holds = await res.json();
              if (Array.isArray(holds) && holds.length > 0) {
                toast.error(
                  `Cannot sign out: ${holds.length} held cart(s) exist. Resume or delete them first.`,
                );
                return;
              }
            } catch {
              // If we can't check, allow sign out
            }
            await logout();
            navigate('/login');
          }}
          title="Sign out"
          className="grid h-10 w-10 place-items-center rounded-full border border-[#F3F4F6] text-muted transition hover:text-red-500"
        >
          <LogOut size={16} />
        </button>
      </div>
    </header>
  );
}

export function Shell() {
  const { user } = useAuth();
  if (isManagement(user?.role)) return <ManagerShell topBar={<TopBar side />}><Outlet /></ManagerShell>;
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TopBar />
      {/* Mobile nav */}
      <MobileNav />
      <div className="min-h-0 flex-1 overflow-y-auto p-4 md:p-6">
        <Outlet />
      </div>
    </div>
  );
}

function MobileNav() {
  const { user } = useAuth();
  const { has } = useConfig();
  const items = navFor(user).filter((i) => (i.to !== '/customers' || has('customers')) && (i.to !== '/debts' || has('credit')));
  return (
    <nav className="flex gap-1 overflow-x-auto border-b border-[#F3F4F6] bg-white px-4 py-2 lg:hidden no-scrollbar">
      {items.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          className={({ isActive }) =>
            cn(
              'flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-semibold',
              isActive ? 'bg-brand-50 text-brand-600' : 'text-[#374151]',
            )
          }
        >
          <item.icon size={14} />
          {item.label}
        </NavLink>
      ))}
    </nav>
  );
}

export function Protected({ roles, children }: { roles?: Role[]; children?: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="grid h-full place-items-center text-sm text-muted">Loading…</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) {
    return <Navigate to="/staff" replace />;
  }
  return <>{children ?? <Outlet />}</>;
}
