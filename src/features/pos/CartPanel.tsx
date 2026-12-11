import { useState } from 'react';
import { BadgePercent, Minus, Plus, ShoppingCart, Trash2, X } from 'lucide-react';
import type { CartLine, Product } from '../../lib/db';
import { lineTotal } from '../../lib/cartOps';
import { placeholderSVG, productImageSrc } from '../../lib/images';
import { cn, money } from '../../lib/utils';

export interface DetailedLine {
  line: CartLine;
  product: Product;
}

interface CartPanelProps {
  detailed: DetailedLine[];
  sub: number;
  disc: number;
  taxAmt: number;
  total: number;
  saleDiscount: number;
  setSaleDiscount: (n: number) => void;
  tax: number;
  setTax: (n: number) => void;
  onQty: (lineId: number, delta: number) => void;
  onLineDisc: (lineId: number, pct: number) => void;
  onRemove: (lineId: number) => void;
  onClear: () => void;
  onCheckout: () => void;
  busy?: boolean;
}

function LineThumb({ product }: { product: Product }) {
  const [err, setErr] = useState(false);
  const src = err ? placeholderSVG(product.name, product.specs) : productImageSrc(product);
  return (
    <div className="grid h-16 w-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-cardbg">
      <img src={src} alt={product.name} onError={() => setErr(true)} className="max-h-14 w-auto object-contain" />
    </div>
  );
}

export default function CartPanel({
  detailed,
  sub,
  disc,
  taxAmt,
  total,
  saleDiscount,
  setSaleDiscount,
  tax,
  setTax,
  onQty,
  onLineDisc,
  onRemove,
  onClear,
  onCheckout,
  busy,
}: CartPanelProps) {
  const count = detailed.reduce((s, d) => s + d.line.quantity, 0);

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-[20px] font-bold text-ink">
          Cart
          <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-extrabold text-brand-600">{count}</span>
        </h2>
        {detailed.length > 0 && (
          <button
            onClick={onClear}
            className="rounded-full bg-[#FFF4EE] px-3 py-1 text-[11px] font-bold text-brand-600 transition hover:bg-brand-100"
          >
            Clear
          </button>
        )}
      </div>

      <div className="thin-scroll mt-4 max-h-[320px] space-y-3 overflow-y-auto pr-0.5">
        {detailed.length === 0 && (
          <div className="grid place-items-center rounded-2xl bg-[#F9FAFB] px-4 py-8 text-center">
            <ShoppingCart size={28} className="text-faint" />
            <p className="mt-2 text-[13px] font-bold text-ink">Cart is empty</p>
            <p className="mt-0.5 text-[12px] text-muted">Tap any product to add it — it appears here instantly.</p>
          </div>
        )}
        {detailed.map((d) => (
          <div key={d.line.id} className="rounded-2xl bg-[#F9FAFB] p-3">
            <div className="flex items-start gap-3">
              <LineThumb product={d.product} />
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <p className="truncate text-[13px] font-bold text-ink">{d.product.name}</p>
                  <button
                    onClick={() => d.line.id != null && onRemove(d.line.id)}
                    title="Remove"
                    className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white text-faint shadow-soft transition hover:text-red-500"
                  >
                    <X size={13} />
                  </button>
                </div>
                <p className="mt-0.5 text-[11px] text-muted">
                  {money(d.product.price)} each
                  <span className="text-faint"> · {d.line.selectedSpecs}</span>
                </p>
                <div className="mt-1.5 flex items-center gap-2">
                  <button
                    onClick={() => d.line.id != null && onQty(d.line.id, -1)}
                    title="Decrease"
                    className="grid h-6 w-6 place-items-center rounded-full bg-white text-muted shadow-soft transition hover:bg-gray-100"
                  >
                    <Minus size={12} />
                  </button>
                  <span className="min-w-4 text-center text-[13px] font-bold text-ink">{d.line.quantity}</span>
                  <button
                    onClick={() => d.line.id != null && onQty(d.line.id, 1)}
                    title="Increase"
                    className="grid h-6 w-6 place-items-center rounded-full bg-ink text-white transition hover:brightness-125"
                  >
                    <Plus size={12} strokeWidth={2.5} />
                  </button>
                  <input
                    type="number"
                    min={0}
                    max={90}
                    value={d.line.discountPct ?? 0}
                    title="Line discount %"
                    onChange={(e) => d.line.id != null && onLineDisc(d.line.id, Number(e.target.value))}
                    className="h-6 w-14 rounded-full bg-white px-2 text-center text-[11px] font-bold text-ink shadow-soft outline-none"
                  />
                  <span className="text-[11px] text-faint">% off</span>
                  <span className="ml-auto text-[13px] font-extrabold text-brand-600">
                    {money(lineTotal(d.product.price, d.line.quantity, d.line.discountPct))}
                  </span>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-4 flex items-center justify-between rounded-2xl border border-dashed border-gray-200 bg-[#F9FAFB] px-3.5 py-3">
        <span className="flex items-center gap-2 text-[13px] font-semibold text-ink">
          <BadgePercent size={16} className="text-ink" />
          Sale discount ({saleDiscount}%)
        </span>
        <span className="rounded-full bg-brand-50 px-3 py-1 text-[11px] font-bold text-brand-600">Auto applied</span>
      </div>

      <div className="mt-3 flex gap-2">
        <label className="flex-1 text-xs font-semibold text-muted">
          Sale disc %
          <input
            type="number"
            min={0}
            max={90}
            value={saleDiscount}
            onChange={(e) => setSaleDiscount(Math.min(90, Math.max(0, Number(e.target.value))))}
            className="mt-1 h-10 w-full rounded-2xl bg-[#F3F4F6] px-3 text-[13px] font-bold text-ink outline-none focus:ring-2 focus:ring-brand-100"
          />
        </label>
        <label className="flex-1 text-xs font-semibold text-muted">
          Tax %
          <input
            type="number"
            min={0}
            value={tax}
            onChange={(e) => setTax(Math.max(0, Number(e.target.value)))}
            className="mt-1 h-10 w-full rounded-2xl bg-[#F3F4F6] px-3 text-[13px] font-bold text-ink outline-none focus:ring-2 focus:ring-brand-100"
          />
        </label>
      </div>

      <div className="mt-4 space-y-2.5 text-[13px]">
        <div className="flex justify-between text-muted">
          <span>Subtotal</span>
          <span className="font-bold text-ink">{money(sub)}</span>
        </div>
        <div className="flex justify-between text-muted">
          <span>Discount</span>
          <span className="font-bold text-brand-600">-{money(disc)}</span>
        </div>
        <div className="flex justify-between text-muted">
          <span>Tax</span>
          <span className="font-bold text-ink">{money(taxAmt)}</span>
        </div>
        <div className="border-t border-[#E5E7EB]" />
        <div className="flex justify-between">
          <span className="text-muted">Total Payment</span>
          <span className="text-[18px] font-extrabold text-ink">{money(total)}</span>
        </div>
      </div>

      <button
        onClick={onCheckout}
        disabled={busy || detailed.length === 0}
        className={cn(
          'mt-4 h-[54px] w-full rounded-full bg-gradient-to-br from-[#FF7A00] to-[#FF4D00] text-[15px] font-bold text-white shadow-glow transition hover:brightness-105 active:scale-[0.99] disabled:opacity-50',
        )}
      >
        {busy ? 'Processing…' : `Checkout · ${money(total)}`}
      </button>
      <p className="mt-2 flex items-center justify-center gap-1 text-[11px] text-faint">
        <Trash2 size={11} className="hidden" /> Stock is checked again at checkout.
      </p>
    </div>
  );
}
