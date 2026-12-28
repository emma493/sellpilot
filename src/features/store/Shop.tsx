import { useState } from 'react';
import { Minus, Package, Plus, Search } from 'lucide-react';
import { useStore } from './StoreLayout';
import { amount, input, priceLine, type Product } from '../../lib/online';
import { cn } from '../../lib/utils';

/** − 2 + for counted goods; a typed number for kg, litres and metres. Values are base units (or packs). */
export function Stepper({ value, scale, onChange }: { value: number; scale: number; onChange: (v: number) => void }) {
  const btn = 'grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gray-100 text-ink active:scale-90';
  return (
    <div className="flex items-center gap-1">
      <button type="button" aria-label="Less" className={btn} onClick={() => onChange(value - scale)}><Minus size={15} /></button>
      <input key={value} aria-label="Quantity" type="number" inputMode="decimal" min="0" step={scale > 1 ? 0.001 : 1} defaultValue={value / scale}
        onBlur={(e) => onChange(Math.round((Number(e.target.value) || 0) * scale))}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
        className="h-9 w-14 rounded-xl bg-gray-50 text-center text-sm font-bold outline-none" />
      <button type="button" aria-label="More" className={btn} onClick={() => onChange(value + scale)}><Plus size={15} /></button>
    </div>
  );
}

function Card({ p }: { p: Product }) {
  const { lines, setQty } = useStore();
  const [packId, setPackId] = useState<number | undefined>();
  const line = lines.find((l) => l.productId === p.id && l.packId === packId);
  const info = priceLine(p, line ?? { productId: p.id, packId, quantity: packId ? 1 : p.scale });
  const step = packId ? 1 : p.scale;

  return (
    <article className="flex flex-col rounded-2xl bg-white p-3 shadow-soft">
      <div className="grid aspect-square place-items-center overflow-hidden rounded-xl bg-gray-50">
        {p.image ? <img src={p.image} alt="" loading="lazy" className="h-full w-full object-cover" /> : <Package size={36} className="text-gray-300" />}
      </div>
      <h3 className="mt-2 text-sm font-bold text-ink">{p.name}</h3>
      <p className="text-base font-extrabold text-brand-600">{amount(info.price)} <span className="text-xs font-medium text-muted">/ {info.unit}</span></p>
      {p.wholesalePrice != null && p.wholesaleMin && !packId && (
        <p className={cn('text-[11px] font-semibold', info.bulk ? 'text-green-600' : 'text-muted')}>
          {amount(p.wholesalePrice)} each from {p.wholesaleMin / p.scale} {p.unit}{info.bulk ? ' ✓' : ''}
        </p>
      )}
      {p.packs.length > 0 && (
        <select aria-label="Buy as" className="mt-1 h-8 rounded-lg bg-gray-50 px-2 text-xs font-semibold" value={packId ?? ''} onChange={(e) => setPackId(Number(e.target.value) || undefined)}>
          <option value="">Single {p.unit}</option>
          {p.packs.map((k) => <option key={k.id} value={k.id}>{k.name} ({k.size / p.scale} {p.unit})</option>)}
        </select>
      )}
      <div className="mt-auto pt-3">
        {!p.inStock ? <p className="py-2 text-center text-xs font-bold text-red-600">Out of stock</p>
          : line ? <div className="flex justify-center"><Stepper value={line.quantity} scale={step} onChange={(q) => setQty(p.id, packId, q)} /></div>
          : <button onClick={() => setQty(p.id, packId, step)} className="flex h-9 w-full items-center justify-center gap-1 rounded-full bg-brand-600 text-xs font-bold text-white active:scale-95"><Plus size={14} /> Add</button>}
      </div>
    </article>
  );
}

export default function Shop() {
  const { catalog } = useStore();
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  if (!catalog) return <p className="py-20 text-center text-sm text-muted">Loading…</p>;
  const list = catalog.products.filter((p) => (!category || p.category === category) && `${p.name} ${p.brand}`.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <div className="space-y-3">
      <label className="relative block">
        <Search size={17} className="absolute left-4 top-3 text-muted" />
        <input aria-label="Search products" placeholder="Search products" value={q} onChange={(e) => setQ(e.target.value)} className={cn(input, 'bg-white pl-11')} />
      </label>
      <div className="no-scrollbar flex gap-2 overflow-x-auto">
        {['', ...catalog.categories].map((c) => (
          <button key={c || 'all'} onClick={() => setCategory(c)} className={cn('h-9 shrink-0 rounded-full px-4 text-[13px] font-bold', category === c ? 'bg-ink text-white' : 'bg-white text-ink')}>{c || 'All'}</button>
        ))}
      </div>
      {list.length === 0 && <p className="py-16 text-center text-sm text-muted">Nothing found.</p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{list.map((p) => <Card key={p.id} p={p} />)}</div>
    </div>
  );
}
