import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  BadgeCheck, CreditCard, Image as ImageIcon, LayoutGrid, Menu, Package, PanelLeftClose, PanelLeftOpen, PieChart,
  RotateCcw, Settings, ShoppingCart, Truck, UserCog, Users, Wallet, X, type LucideIcon,
} from 'lucide-react';
import { Brand } from './Brand';
import { useConfig } from '../store/ConfigContext';
import { useQuery } from '../lib/useQuery';
import { cn } from '../lib/utils';

type Item = { to: string; label: string; icon: LucideIcon; badge?: number; show?: boolean };

/** Manager layout: menu on the left (slides in on phones). */
export function ManagerShell({ topBar, children }: { topBar: ReactNode; children: ReactNode }) {
  const { has } = useConfig();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [small, setSmall] = useState(false);
  const { data: orders } = useQuery<{ status: string; pay_status: string | null }[]>('/api/online/orders', [], 20000);
  useEffect(() => setOpen(false), [pathname]);

  const groups: [string, Item[]][] = [
    ['Overview', [{ to: '/dashboard', label: 'Dashboard', icon: LayoutGrid }, { to: '/analytics', label: 'Analytics', icon: PieChart }]],
    ['Sales', [{ to: '/cart', label: 'Till', icon: ShoppingCart }, { to: '/orders', label: 'In-shop sales', icon: CreditCard },
      { to: '/online-orders', label: 'Online orders', icon: Truck, badge: orders?.filter((o) => o.status === 'Pending').length }]],
    ['Money', [{ to: '/payments', label: 'Payments to confirm', icon: BadgeCheck, badge: orders?.filter((o) => o.pay_status === 'Waiting').length },
      { to: '/refunds', label: 'Refunds', icon: RotateCcw }, { to: '/debts', label: 'Debts', icon: Wallet, show: has('credit') }]],
    ['Stock', [{ to: '/products', label: 'Products', icon: Package }, { to: '/image-audit', label: 'Photos', icon: ImageIcon }]],
    ['People', [{ to: '/customers', label: 'Customers', icon: Users, show: has('customers') }, { to: '/team', label: 'Staff', icon: UserCog }]],
    ['Shop', [{ to: '/settings', label: 'Settings', icon: Settings }]],
  ];
  const waiting = groups.flatMap(([, i]) => i).reduce((n, i) => n + (i.badge ?? 0), 0);

  return (
    <div className="flex h-full overflow-hidden">
      {open && <button aria-label="Close menu" className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={() => setOpen(false)} />}
      <aside className={cn('fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-gray-100 bg-white transition-transform lg:static lg:translate-x-0',
        open ? 'translate-x-0' : '-translate-x-full', small && 'lg:w-[72px]')}>
        <div className="flex h-[72px] shrink-0 items-center justify-between px-4">
          <span className={cn('min-w-0', small && 'lg:hidden')}><Brand /></span>
          <button aria-label="Close menu" className="lg:hidden" onClick={() => setOpen(false)}><X size={20} /></button>
          <button aria-label={small ? 'Widen menu' : 'Shrink menu'} className="hidden text-muted lg:block" onClick={() => setSmall(!small)}>{small ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}</button>
        </div>
        <nav className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 pb-4">
          {groups.map(([name, items]) => (
            <div key={name}>
              <p className={cn('px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-muted', small && 'lg:hidden')}>{name}</p>
              {items.filter((i) => i.show !== false).map((i) => (
                <NavLink key={i.to} to={i.to} title={i.label}
                  className={({ isActive }) => cn('relative flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-semibold', isActive ? 'bg-brand-50 text-brand-600' : 'text-[#374151] hover:bg-gray-50')}>
                  <i.icon size={18} className="shrink-0" />
                  <span className={cn(small && 'lg:hidden')}>{i.label}</span>
                  {!!i.badge && <span className={cn('ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white', small && 'lg:absolute lg:right-0 lg:top-0')}>{i.badge}</span>}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center border-b border-gray-100 bg-white">
          <button aria-label="Open menu" className="relative ml-3 grid h-10 w-10 place-items-center lg:hidden" onClick={() => setOpen(true)}>
            <Menu size={22} />{waiting > 0 && <span className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-red-600" />}
          </button>
          <div className="min-w-0 flex-1">{topBar}</div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 md:p-6">{children}</div>
      </div>
    </div>
  );
}
