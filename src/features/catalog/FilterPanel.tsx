import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn, money } from '../../lib/utils';
import { PRICE_BUCKETS, type ProductFilterState } from './useProductFilters';

function Section({ title, children, defaultOpen = true }: { title: string; children: React.ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-[#F3F4F6] py-4 last:border-0">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between text-left">
        <span className="text-[13px] font-bold uppercase tracking-wide text-ink">{title}</span>
        <ChevronDown size={15} className={cn('text-muted transition', open ? 'rotate-180' : '')} />
      </button>
      {open && <div className="mt-3 space-y-2">{children}</div>}
    </div>
  );
}

function CheckRow({
  checked,
  label,
  onToggle,
}: {
  checked: boolean;
  label: React.ReactNode;
  onToggle: () => void;
}) {
  return (
    <button onClick={onToggle} className="flex w-full items-center gap-2.5 rounded-lg px-1 py-1 text-left transition hover:bg-[#F9FAFB]">
      <span
        className={cn(
          'grid h-[18px] w-[18px] shrink-0 place-items-center rounded-md border text-[11px] font-black transition',
          checked ? 'border-brand-600 bg-brand-600 text-white' : 'border-gray-300 bg-white text-transparent',
        )}
      >
        ✓
      </span>
      <span className="text-[13px] text-[#374151]">{label}</span>
    </button>
  );
}

/** Jumia-style filter sections. Render inside the desktop sidebar or mobile drawer. */
export default function FilterPanel({ f }: { f: ProductFilterState }) {
  const bucketActive = (min: number | null, max: number | null) => f.minPrice === min && f.maxPrice === max;
  return (
    <div>
      <Section title="Price">
        <div className="flex items-center gap-2">
          <input
            type="number"
            min={0}
            placeholder="Min"
            value={f.minPrice ?? ''}
            onChange={(e) => f.setMinPrice(e.target.value === '' ? null : Math.max(0, Number(e.target.value)))}
            className="h-9 w-full rounded-xl bg-[#F3F4F6] px-3 text-[13px] font-semibold text-ink outline-none focus:ring-2 focus:ring-brand-100"
            aria-label="Minimum price"
          />
          <span className="text-faint">–</span>
          <input
            type="number"
            min={0}
            placeholder="Max"
            value={f.maxPrice ?? ''}
            onChange={(e) => f.setMaxPrice(e.target.value === '' ? null : Math.max(0, Number(e.target.value)))}
            className="h-9 w-full rounded-xl bg-[#F3F4F6] px-3 text-[13px] font-semibold text-ink outline-none focus:ring-2 focus:ring-brand-100"
            aria-label="Maximum price"
          />
        </div>
        <div className="flex flex-wrap gap-1.5 pt-1">
          {PRICE_BUCKETS.map((b) => (
            <button
              key={b.label}
              onClick={() => f.applyBucket(b)}
              className={cn(
                'rounded-full px-3 py-1.5 text-[12px] font-semibold transition',
                bucketActive(b.min, b.max) ? 'bg-ink text-white' : 'bg-[#F3F4F6] text-[#4B5563] hover:bg-[#E9EBEF]',
              )}
            >
              {b.label}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-faint">
          {money(f.priceBounds.lo)} – {money(f.priceBounds.hi)} in catalog
        </p>
      </Section>

      {f.ramOptions.length > 0 && (
        <Section title="RAM">
          <div className="flex flex-wrap gap-1.5">
            {f.ramOptions.map((r) => (
              <button
                key={r}
                onClick={() => f.toggleRam(r)}
                className={cn(
                  'rounded-full px-3 py-1.5 text-[12px] font-semibold transition',
                  f.rams.includes(r) ? 'bg-ink text-white' : 'bg-[#F3F4F6] text-[#4B5563] hover:bg-[#E9EBEF]',
                )}
              >
                {r}GB
              </button>
            ))}
          </div>
        </Section>
      )}

      {f.storageOptions.length > 0 && (
        <Section title="Storage">
          <div className="flex flex-wrap gap-1.5">
            {f.storageOptions.map((s) => (
              <button
                key={s}
                onClick={() => f.toggleStorage(s)}
                className={cn(
                  'rounded-full px-3 py-1.5 text-[12px] font-semibold transition',
                  f.storages.includes(s) ? 'bg-ink text-white' : 'bg-[#F3F4F6] text-[#4B5563] hover:bg-[#E9EBEF]',
                )}
              >
                {s}GB
              </button>
            ))}
          </div>
        </Section>
      )}

      {f.colorOptions.length > 0 && (
        <Section title="Color" defaultOpen={false}>
          {f.colorOptions.map((c) => (
            <CheckRow key={c} checked={f.colors.includes(c)} label={c} onToggle={() => f.toggleColor(c)} />
          ))}
        </Section>
      )}

      <Section title="Rating">
        {[4, 3].map((r) => (
          <CheckRow
            key={r}
            checked={f.minRating === r}
            label={`${r}★ & above`}
            onToggle={() => f.setMinRating(f.minRating === r ? 0 : r)}
          />
        ))}
      </Section>

      <Section title="Availability">
        <CheckRow
          checked={f.inStockOnly}
          label="In stock only"
          onToggle={() => f.setInStockOnly(!f.inStockOnly)}
        />
        <CheckRow
          checked={f.onSaleOnly}
          label="On sale (discounted)"
          onToggle={() => f.setOnSaleOnly(!f.onSaleOnly)}
        />
      </Section>
    </div>
  );
}
