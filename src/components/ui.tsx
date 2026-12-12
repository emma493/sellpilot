import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';
import { useState, useEffect } from 'react';
import { Search, SlidersHorizontal, Star, X } from 'lucide-react';
import { cn, money } from '../lib/utils';
import { subDays, subMonths, startOfDay, endOfDay, startOfMonth, endOfMonth, format, formatDistance } from 'date-fns';
import type { Order } from '../lib/db';
import { useNavigate, useSearchParams, useLocation } from 'react-router-dom';

export function SearchInput({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className={cn('relative', className)}>
      <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-faint" />
      <input
        {...props}
        className="w-full h-10 rounded-full bg-[#F9FAFB] pl-10 pr-4 text-[13px] text-ink placeholder:text-faint outline-none ring-brand-600/0 transition focus:bg-white focus:ring-2 focus:ring-brand-100"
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
        'flex h-10 items-center justify-center gap-1.5 rounded-full bg-gradient-to-br from-[#FF7A00] to-[#FF4D00] px-5 text-[13px] font-bold text-white shadow-glow transition:hover:brightness-105 active:scale-[0.98] disabled:opacity-60',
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
        active ? 'bg-brand-50 text-brand-600' : 'text-[#374151] hover:bg-gray-50',
      )}
    >
      {children}
    </button>
  );
}

/** Date range presets and hook, persisted in URL query. */
export function useDateRange() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const defaultFrom = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const defaultTo = new Date();
  const [from, setFrom] = useState<Date>(defaultFrom);
  const [to, setTo] = useState<Date>(defaultTo);
  useEffect(() => {
    const params = new URLSearchParams(searchParams.toString());
    const fromParam = params.get('from');
    const toParam = params.get('to');
    if (fromParam || toParam) {
      if (fromParam) setFrom(new Date(fromParam));
      if (toParam) setTo(new Date(toParam));
    }
  }, [searchParams]);
  useEffect(() => {
    const params = new URLSearchParams();
    params.set('from', format(startOfDay(from), 'yyyy-MM-dd'));
    params.set('to', format(endOfDay(to), 'yyyy-MM-dd'));
    const search = params.toString();
    if (search) navigate(`?${search}`, { replace: true });
  }, [from, to, navigate]);
  const presets = {
    Today: { from: startOfDay(new Date()), to: endOfDay(new Date()) },
    Yesterday: { from: startOfDay(subDays(new Date(), 1)), to: endOfDay(subDays(new Date(), 1)) },
    'Last 7 days': { from: startOfDay(subDays(new Date(), 6)), to: endOfDay(new Date()) },
    'Last 30 days': { from: startOfDay(subDays(new Date(), 29)), to: endOfDay(new Date()) },
    This month: { from: startOfMonth(new Date()), to: endOfMonth(new Date()) },
    Last month: { from: startOfMonth(subMonths(new Date(), 1)), to: endOfMonth(subMonths(new Date(), 1)) },
    Custom: null,
  };
  return { from, to, presets, format: (d: Date) => format(d, 'MMM d, yyyy') };
}

/** DateRangePicker UI component. */
export function DateRangePicker({ className, preset }: { className?: string; preset?: keyof typeof presets }) {
  const { from, to, presets, format } = useDateRange();
  return (
    <div className={cn('rounded-[20x] bg-white p-4 shadow-soft', className)}>
      <p className={cn('text-[12px] text-faint mb-2', preset ? 'mb-3' : null)}>Date range</p>
      <div className={cn('grid grid-cols-2 gap-2 mb-3', preset ? 'mb-4' : null)}>
        {Object.entries(presets).map(([key, range]) => {
          const isPreset = preset === key;
          return (
            <button
              key={key}
              onClick={() => setFrom(range.from) && setTo(range.to)}
              className={cn(
                'rounded-full px-3 py-1.5 text-[11px] font-semibold transition',
                isPreset ? 'bg-brand-50 text-brand-600' : 'text-[#374151] hover:bg-gray-50',
              )}
            >
              {key}
            </button>
          );
        })}
      </div>
      <div className={cn('grid grid-cols-2 gap-2', preset ? 'mt-4' : null)}>
        <input
          type="date"
          value={format(startOfDay(from), 'yyyy-MM-dd')}
          onChange={(e) => setFrom(new Date(e.target.value))}
          className="h-10 rounded-2xl bg-[#F9FAFB] px-3 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
        />
        <input
          type="date"
          value={format(endOfDay(to), 'yyyy-MM-dd')}
          onChange={(e) => setTo(new Date(e.target.value))}
          className="h-10 rounded-2xl bg-[#F9FAFB] px-3 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
        />
      </div>
      <p className={cn('text-[11px] text-faint mt-2', preset ? 'mt-2' : null)}>
        {preset ? `Preset: ${preset}` : 'Custom range'}
      </p>
    </div>
  );
}