import { useState } from 'react';
import { Check, Minus, Plus, Trash2 } from 'lucide-react';
import type { CartLine, Product } from '../lib/db';
import { productImageSrc, placeholderSVG } from '../lib/images';
import { cn, money } from '../lib/utils';

export default function CartItem({
  line,
  product,
  onQty,
  onRemove,
}: {
  line: CartLine;
  product: Product;
  onQty: (delta: number) => void;
  onRemove: () => void;
}) {
  const [err, setErr] = useState(false);
  const [selected, setSelected] = useState(true);
  const src = err ? placeholderSVG(product.name, product.specs) : productImageSrc(product);

  return (
    <div className="flex items-center gap-3 rounded-2xl bg-[#F9FAFB] p-3">
      <button
        onClick={() => setSelected((s) => !s)}
        title="Select item"
        className={cn(
          'grid h-5 w-5 shrink-0 place-items-center rounded-md border transition',
          selected ? 'border-ink bg-ink text-white' : 'border-gray-300 bg-white text-transparent',
        )}
      >
        <Check size={12} strokeWidth={3} />
      </button>
      <div className="grid h-16 w-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-cardbg">
        <img src={src} alt={product.name} onError={() => setErr(true)} className="max-h-14 w-auto object-contain" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p className="truncate text-[13px] font-bold text-ink">{product.name}</p>
          <button onClick={onRemove} title="Remove" className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white text-faint shadow-soft transition hover:text-red-500">
            <Trash2 size={12} />
          </button>
        </div>
        <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted">
          <span className="rounded-full bg-[#EDEEF1] px-2 py-0.5 font-semibold">{line.selectedSpecs}</span>
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-gray-400" />
            {line.selectedColor}
          </span>
        </p>
        <div className="mt-1.5 flex items-center justify-between">
          <div className="flex items-center gap-2 rounded-full bg-white px-1 py-0.5 shadow-soft">
            <button onClick={() => onQty(-1)} className="grid h-6 w-6 place-items-center rounded-full text-muted transition hover:bg-gray-100" title="Decrease">
              <Minus size={12} />
            </button>
            <span className="min-w-4 text-center text-[13px] font-bold text-ink">{line.quantity}</span>
            <button onClick={() => onQty(1)} className="grid h-6 w-6 place-items-center rounded-full bg-brand-600 text-white transition hover:brightness-110" title="Increase">
              <Plus size={12} strokeWidth={2.5} />
            </button>
          </div>
          <p className="text-[11px] text-muted">
            Total <span className="font-bold text-ink">{money(product.price * line.quantity)}</span>
          </p>
        </div>
      </div>
    </div>
  );
}
