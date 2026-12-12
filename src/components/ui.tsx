import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';
import { useState } from 'react';
import { Search, SlidersHorizontal, Star, X } from 'lucide-react';
import { cn, money } from '../lib/utils';
import type { Order } from '../lib/db';

export function SearchInput({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className={cn('relative', className)}>
      <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-faint" />
      <input
        {...props}
        className="h-10 w-full rounded-full bg-[#F9FAFB] pl-10 pr-4 text-[13px] text-ink placeholder:text-faint outline-none ring-brand-600/0 transition focus:bg-white focus:ring-2 focus:ring-brand-100"
      />
    </div>
  );
}

export function FilterButton({ onClick, label = 'Filter' }: { onClick?: () => void; label?: string }) {
  return (
    <button
      onClick={onClick}
      className="flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-[#F3F4F6] bg-white px-4 text-[13px] font-medium text-ink transition hover:border-brand-200 hover:bg-brand-50"
    >
      {label}
      <SlidersHorizontal size={13} className="text-muted" />
    </button>
  );
}

export function GradientButton({ className, children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { children: ReactNode }) {
  return (
    <button
      {...props}
      className={cn(
        'flex h-10 items-center justify-center gap-1.5 rounded-full bg-gradient-to-br from-[#FF7A00] to-[#FF4D00] px-5 text-[13px] font-bold text-white shadow-glow transition hover:brightness-105 active:scale-[0.98] disabled:opacity-60',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function CategoryPill({ active, children, onClick }: { active?: boolean; children: ReactNode; onClick?: () => void }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'h-9 shrink-0 rounded-full px-4 text-[13px] font-medium transition',
        active ? 'bg-ink font-semibold text-white' : 'bg-[#F3F4F6] text-[#4B5563] hover:bg-[#E9EBEF]',
      )}
    >
      {children}
    </button>
  );
}

/** Scrollable brand tab bar (Jumia-style): All + every brand with counts. */
export function BrandTabs({
  brands,
  active,
  onChange,
  total,
}: {
  brands: Array<{ name: string; count: number }>;
  active: string;
  onChange: (brand: string) => void;
  total: number;
}) {
  const tabs = [{ name: 'All', count: total }, ...brands];
  return (
    <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar" role="tablist" aria-label="Phone brands">
      {tabs.map((t) => (
        <button
          key={t.name}
          role="tab"
          aria-selected={active === t.name}
          onClick={() => onChange(t.name)}
          className={cn(
            'flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-[13px] font-medium transition',
            active === t.name ? 'bg-ink font-semibold text-white' : 'bg-[#F3F4F6] text-[#4B5563] hover:bg-[#E9EBEF]',
          )}
        >
          {t.name}
          <span
            className={cn(
              'rounded-full px-1.5 py-0.5 text-[10px] font-bold',
              active === t.name ? 'bg-white/20 text-white' : 'bg-white text-faint',
            )}
          >
            {t.count}
          </span>
        </button>
      ))}
    </div>
  );
}

/** Orange discount badge (Jumia-style `-18%`). */
export function DiscountBadge({ pct }: { pct: number }) {
  if (pct <= 0) return null;
  return (
    <span className="rounded-md bg-brand-600 px-1.5 py-0.5 text-[11px] font-extrabold text-white shadow-soft">
      -{pct}%
    </span>
  );
}

/** Star rating row with review count. */
export function RatingStars({ rating, count, className }: { rating: number; count?: number; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1', className)}>
      <span className="inline-flex items-center gap-0.5" aria-label={`Rated ${rating} out of 5`}>
        {[1, 2, 3, 4, 5].map((i) => (
          <Star
            key={i}
            size={11}
            className={i <= Math.round(rating) ? 'fill-amber-400 text-amber-400' : 'fill-gray-200 text-gray-200'}
          />
        ))}
      </span>
      {count != null && count > 0 && <span className="text-[11px] text-faint">({count.toLocaleString()})</span>}
    </span>
  );
}

/** Native sort dropdown styled as a pill. */
export function SortSelect<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: Array<{ value: T; label: string }>;
}) {
  return (
    <label className="flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-[#F3F4F6] bg-white px-4 text-[13px] font-medium text-ink">
      <span className="hidden text-muted sm:inline">Sort by:</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="max-w-[150px] cursor-pointer bg-transparent font-semibold outline-none"
        aria-label="Sort products"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Right slide-over shell used for filters on mobile (and anything else). */
export function SlideOver({
  open,
  onClose,
  title,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="absolute inset-y-0 right-0 flex w-[400px] max-w-[92vw] flex-col rounded-l-[24px] bg-white shadow-shell">
        <div className="flex items-center justify-between border-b border-[#F3F4F6] px-5 py-4">
          <h3 className="text-[16px] font-bold text-ink">{title}</h3>
          <button
            onClick={onClose}
            title="Close"
            className="grid h-9 w-9 place-items-center rounded-full bg-[#F3F4F6] text-ink transition hover:bg-[#E9EBEF]"
          >
            <X size={16} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 thin-scroll">{children}</div>
        {footer && <div className="border-t border-[#F3F4F6] p-4">{footer}</div>}
      </div>
    </div>
  );
}

/** Removable active-filter chips row. */
export function FilterChips({
  chips,
  onClearAll,
}: {
  chips: Array<{ key: string; label: string; clear: () => void }>;
  onClearAll: () => void;
}) {
  if (chips.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {chips.map((c) => (
        <button
          key={c.key}
          onClick={c.clear}
          title={`Remove filter ${c.label}`}
          className="flex items-center gap-1 rounded-full bg-ink py-1 pl-3 pr-2 text-[12px] font-semibold text-white transition hover:brightness-125"
        >
          {c.label}
          <X size={12} />
        </button>
      ))}
      <button onClick={onClearAll} className="text-[12px] font-bold text-brand-600 hover:underline">
        Clear all
      </button>
    </div>
  );
}

export function MetricCard({ label, value, sub, icon, tint }: { label: string; value: string; sub: string; icon: ReactNode; tint: string }) {
  return (
    <div className="rounded-[20px] bg-white p-5 shadow-soft">
      <div className="flex items-center justify-between">
        <p className="text-[13px] font-medium text-muted">{label}</p>
        <span className={cn('grid h-9 w-9 place-items-center rounded-full', tint)}>{icon}</span>
      </div>
      <p className="mt-2 text-[22px] font-bold tracking-tight text-ink">{value}</p>
      <p className="mt-1 text-xs text-faint">{sub}</p>
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const styles =
    status === 'Completed'
      ? 'bg-green-50 text-green-600'
      : status === 'Pending'
        ? 'bg-yellow-50 text-yellow-600'
        : 'bg-red-50 text-red-500';
  return <span className={cn('rounded-full px-2.5 py-1 text-[11px] font-bold', styles)}>{status}</span>;
}

export function EmptyState({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="grid place-items-center rounded-[20px] bg-white px-6 py-16 text-center shadow-soft">
      <p className="text-[15px] font-bold text-ink">{title}</p>
      <p className="mt-1 max-w-xs text-[13px] text-muted">{hint}</p>
    </div>
  );
}

export interface RefundModalProps {
  order: Order;
  onConfirm: (items: { productId: number; quantity: number; imeis?: string[] }[], reason: string) => void;
  onClose: () => void;
  busy?: boolean;
}

export function RefundModal({ order, onConfirm, onClose, busy }: RefundModalProps) {
  const [reason, setReason] = useState('');
  const [qtys, setQtys] = useState<Record<number, number>>({});

  const reasons = ['Customer returned', 'Faulty', 'Wrong item', 'Other'];

  // Refundable quantity per item = sold - already refunded.
  const refundableByItem = new Map<number, number>();
  for (const item of order.items) {
    const alreadyRefunded = (order.refunds ?? []).reduce((sum, r) => {
      const ri = r.items.find((x) => x.productId === item.productId);
      return sum + (ri ? ri.quantity : 0);
    }, 0);
    refundableByItem.set(item.productId, Math.max(0, item.quantity - alreadyRefunded));
  }

  const totalRefundAmount = order.items.reduce((sum, item) => {
    const qty = qtys[item.productId] ?? 0;
    if (qty === 0) return sum;
    const totalSubtotal = order.items.reduce((s, i) => s + i.subtotal, 0);
    if (totalSubtotal <= 0) return sum;
    const unitValue = (item.subtotal / item.quantity) * (order.totalAmount / totalSubtotal);
    return sum + Number((unitValue * qty).toFixed(2));
  }, 0);

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') onClose();
  }

  function adjustQty(productId: number, delta: number) {
    const current = qtys[productId] ?? 0;
    const refundable = refundableByItem.get(productId) ?? 0;
    const next = Math.max(0, Math.min(refundable, current + delta));
    setQtys((prev) => ({ ...prev, [productId]: next }));
  }

  const selectedItems = order.items.filter((i) => (qtys[i.productId] ?? 0) > 0);
  const hasSelection = selectedItems.length > 0;
  const isFaulty = reason === 'Faulty';

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4"
      onClick={onClose}
      onKeyDown={handleKeyDown}
    >
      <div
        className="w-full max-w-md rounded-[28px] bg-white p-6 shadow-shell"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-[18px] font-bold text-ink">Refund {order.orderNumber}</h3>
          <button onClick={onClose} className="rounded-full text-faint hover:text-ink">
            <X size={16} />
          </button>
        </div>

        <p className="mt-1 text-xs text-muted">
          {order.items.map((i) => `${i.productName} ×${i.quantity}`).join(', ')} ·
          {money(order.totalAmount)}
        </p>

        <div className="mt-4">
          <label className="block text-xs font-semibold text-ink mb-1">Items to refund</label>
          <div className="mt-2 space-y-2">
            {order.items.map((item) => {
              const refundable = refundableByItem.get(item.productId) ?? 0;
              const qty = qtys[item.productId] ?? 0;
              const totalSubtotal = order.items.reduce((s, i) => s + i.subtotal, 0);
              const unitRefund = totalSubtotal > 0
                ? Number(((item.subtotal / item.quantity) * (order.totalAmount / totalSubtotal)).toFixed(2))
                : 0;
              const itemRefund = Number((unitRefund * qty).toFixed(2));
              return (
                <div key={item.productId} className="flex justify-between items-center mb-1">
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-ink truncate">{item.productName}</p>
                    <p className="text-[11px] text-muted">
                      Sold ×{item.quantity} · refundable ×{refundable}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => adjustQty(item.productId, -1)}
                      disabled={qty <= 0}
                      className="h-7 w-7 rounded-full bg-[#F3F4F6] text-[11px] font-bold text-ink transition hover:bg-[#E9EBEF] disabled:opacity-50"
                    >
                      −
                    </button>
                    <span className="w-8 text-center text-[12px] font-bold text-ink">{qty}</span>
                    <button
                      onClick={() => adjustQty(item.productId, 1)}
                      disabled={qty >= refundable}
                      className="h-7 w-7 rounded-full bg-[#F3F4F6] text-[11px] font-bold text-ink transition hover:bg-[#E9EBEF] disabled:opacity-50"
                    >
                      +
                    </button>
                    <span className="text-[11px] font-bold text-ink">{money(itemRefund)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="mt-4">
          <label className="block text-xs font-semibold text-ink mb-1">Reason</label>
          <select
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
          >
            <option value="">Select a reason</option>
            {reasons.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        <div className="mt-4">
          <label className="block text-xs font-semibold text-ink mb-1">Refund amount</label>
          <p className="text-[16px] font-extrabold text-ink">{money(totalRefundAmount)}</p>
          {isFaulty && (
            <p className="mt-1 text-[11px] text-red-500 font-semibold">
              Faulty items will be recorded as damaged, not restocked.
            </p>
          )}
        </div>

        <div className="mt-6 flex gap-2">
          <button
            onClick={onClose}
            className="h-11 flex-1 rounded-full bg-[#F3F4F6] text-[13px] font-bold text-ink transition hover:bg-[#E9EBEF]"
          >
            Cancel
          </button>
          <button
            onClick={() => {
              if (!reason || !hasSelection) return;
              const items = selectedItems.map((i) => ({
                productId: i.productId,
                quantity: qtys[i.productId]!,
                imeis: i.imeis,
              }));
              onConfirm(items, reason);
            }}
            disabled={busy || !hasSelection || !reason}
            className="h-11 flex-[2] rounded-full bg-gradient-to-br from-red-500 to-red-600 text-[13px] font-bold text-white shadow-glow transition disabled:opacity-60"
          >
            {busy ? 'Processing…' : `Refund ${money(totalRefundAmount)}`}
          </button>
        </div>
      </div>
    </div>
  );
}
