import { Navigate, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Bell,
  CreditCard,
  Heart,
  Image as ImageIcon,
  LayoutGrid,
  LogOut,
  Package,
  PieChart,
  Settings as SettingsIcon,
  ShoppingBag,
  ShoppingCart,
  Users,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useAuth, type SessionUser } from '../store/AuthContext';
import { db } from '../lib/db';
import { cn } from '../lib/utils';
import { initials } from '../lib/utils';

function navFor(user: SessionUser | null) {
  if (user?.role === 'Manager') {
    return [
      { to: '/dashboard', label: 'Dashboard', icon: LayoutGrid },
      { to: '/products', label: 'Products', icon: Package },
      { to: '/orders', label: 'Purchases', icon: CreditCard },
      { to: '/customers', label: 'Customers', icon: Users },
      { to: '/analytics', label: 'Analytics', icon: PieChart },
      { to: '/image-audit', label: 'Image Audit', icon: ImageIcon },
      { to: '/settings', label: 'Settings', icon: SettingsIcon },
    ];
  }
  return [
    { to: '/products', label: 'Products', icon: Package },
    { to: '/orders', label: 'My Orders', icon: ShoppingBag },
    { to: '/cart', label: 'Cart', icon: ShoppingCart },
  ];
}

function TopBar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const items = navFor(user);
  const cartLines = useLiveQuery(() => db.cart.toArray(), []);
  const cartCount = (cartLines ?? []).reduce((s, l) => s + l.quantity, 0);

  return (
    <header className="flex h-[72px] shrink-0 items-center justify-between gap-4 border-b border-[#F3F4F6] bg-white px-6">
      <button onClick={() => navigate(user?.role === 'Manager' ? '/dashboard' : '/products')} className="flex items-center gap-2">
        <span className="grid h-7 w-7 place-items-center rounded-full bg-gradient-to-br from-[#FF7A00] to-[#FF4D00] text-[13px] font-black text-white">
          S
        </span>
        <span className="text-[20px] font-extrabold tracking-tight text-ink">
          Sell<span className="text-brand-600">Pilot</span>
        </span>
      </button>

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
        <button title="Notifications" className="grid h-10 w-10 place-items-center rounded-full border border-[#F3F4F6] text-muted transition hover:text-ink">
          <Bell size={16} />
        </button>
        <button title="Wishlist" className="grid h-10 w-10 place-items-center rounded-full border border-[#F3F4F6] text-muted transition hover:text-ink">
          <Heart size={16} />
        </button>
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
          onClick={() => {
            logout();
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
  const items = navFor(user);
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

export function Protected({ roles, children }: { roles?: Array<'Manager' | 'Worker'>; children?: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="grid h-full place-items-center text-sm text-muted">Loading…</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) {
    return <Navigate to={user.role === 'Manager' ? '/dashboard' : '/products'} replace />;
  }
  return <>{children ?? <Outlet />}</>;
}
