import { Plus, Trash2 } from 'lucide-react';
import { UNITS, type UnitId } from '../../../shared/business';
import { useConfig } from '../../store/ConfigContext';
import { scaleOf, toBase } from '../../lib/qty';

export type Extras = {
  unit: UnitId;
  wholesalePrice: string;
  wholesaleMin: string;
  expiryDate: string;
  warrantyMonths: string;
  packs: { name: string; size: string; price: string }[];
};

export const emptyExtras = (unit: UnitId = 'piece'): Extras =>
  ({ unit, wholesalePrice: '', wholesaleMin: '', expiryDate: '', warrantyMonths: '', packs: [] });

export const extrasBody = (e: Extras) => ({
  unit: e.unit,
  wholesalePrice: e.wholesalePrice ? Number(e.wholesalePrice) : null,
  wholesaleMinQty: e.wholesaleMin ? toBase(e.wholesaleMin, e.unit) : null,
  expiryDate: e.expiryDate || null,
  warrantyMonths: e.warrantyMonths ? Number(e.warrantyMonths) : null,
  packs: e.packs.filter((p) => p.name && Number(p.size) > 0).map((p) => ({
    name: p.name,
    size: toBase(p.size, e.unit),
    price: Number(p.price) || 0,
  })),
});

const input = 'mt-1 h-10 w-full rounded-2xl bg-gray-50 px-4 text-[13px] outline-none focus:ring-2 focus:ring-brand-100';
const label = 'block text-xs font-semibold text-ink';

export function ProductExtras({ value, onChange }: { value: Extras; onChange: (v: Extras) => void }) {
  const { units, has } = useConfig();
  const set = <K extends keyof Extras>(k: K, v: Extras[K]) => onChange({ ...value, [k]: v });
  const pack = (i: number, k: 'name' | 'size' | 'price', v: string) =>
    set('packs', value.packs.map((p, j) => (j === i ? { ...p, [k]: v } : p)));

  return (
    <div className="space-y-4">
      <label className={label}>Sold by
        <select className={input} value={value.unit} onChange={(e) => set('unit', e.target.value as UnitId)}>
          {units.map((u) => <option key={u} value={u}>{UNITS[u].label}</option>)}
        </select>
        {scaleOf(value.unit) > 1 && <span className="mt-1 block font-normal text-muted">Decimals allowed, e.g. 2.5</span>}
      </label>
      {has('wholesale') && (
        <div className="grid grid-cols-2 gap-3">
          <label className={label}>Wholesale price<input type="number" min="0" className={input} value={value.wholesalePrice} onChange={(e) => set('wholesalePrice', e.target.value)} /></label>
          <label className={label}>From quantity<input type="number" min="0" className={input} value={value.wholesaleMin} onChange={(e) => set('wholesaleMin', e.target.value)} /></label>
        </div>
      )}
      {has('expiry') && <label className={label}>Expiry date<input type="date" className={input} value={value.expiryDate} onChange={(e) => set('expiryDate', e.target.value)} /></label>}
      {has('warranty') && <label className={label}>Warranty (months)<input type="number" min="0" className={input} value={value.warrantyMonths} onChange={(e) => set('warrantyMonths', e.target.value)} /></label>}
      {has('packs') && (
        <div>
          <p className={label}>Cartons / packs</p>
          {value.packs.map((p, i) => (
            <div key={i} className="mt-2 flex gap-2">
              <input aria-label="Pack name" placeholder="Carton" className={input} value={p.name} onChange={(e) => pack(i, 'name', e.target.value)} />
              <input aria-label="Quantity inside" placeholder="24" type="number" className={input} value={p.size} onChange={(e) => pack(i, 'size', e.target.value)} />
              <input aria-label="Pack price" placeholder="Price" type="number" className={input} value={p.price} onChange={(e) => pack(i, 'price', e.target.value)} />
              <button type="button" aria-label="Remove pack" onClick={() => set('packs', value.packs.filter((_, j) => j !== i))} className="mt-1 text-red-600"><Trash2 size={16} /></button>
            </div>
          ))}
          <button type="button" onClick={() => set('packs', [...value.packs, { name: '', size: '', price: '' }])} className="mt-2 flex items-center gap-1 text-xs font-bold text-brand-600"><Plus size={14} /> Add pack</button>
        </div>
      )}
    </div>
  );
}
