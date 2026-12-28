import { useState } from 'react';
import {
  BadgePercent,
  Clock,
  Minus,
  Plus,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import type { CartLine, Product } from '../../lib/db';
import { placeholderSVG, productImageSrc } from '../../lib/images';
import { money } from '../../lib/utils';
import { toast } from 'sonner';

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
  onLineDisc: (
    lineId: number,
    pct: number,
    overrideByEmail?: string,
    overridePassword?: string,
  ) => Promise<{ applied: number; clamped: boolean; overrideUsed: boolean; needsOverride: boolean }>;
  onRemove: (lineId: number) => void;
  onClear: () => void;
  onCheckout: () => void;
  busy?: boolean;
  /** lineId -> selected IMEIs for tracked products */
  selectedImeis: Record<number, string[]>;
  /** productId -> available in-stock IMEIs */
  availableImeis: Record<number, string[]>;
  onSelectImei: (lineId: number, imei: string) => void;
  /** Held carts */
  holdCount: number;
  onResumeHold: (heldCartId: number) => void;
  onDeleteHold: (heldCartId: number) => void;
  /** Max discount this worker may apply */
  maxSaleDisc: number;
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
  selectedImeis,
  availableImeis,
  onSelectImei,
  holdCount,
  onResumeHold,
  onDeleteHold,
  maxSaleDisc,
}: CartPanelProps) {
  const count = detailed.reduce((s, d) => s + d.line.quantity, 0);
  const [heldOpen, setHeldOpen] = useState(false);
  const [heldCarts, setHeldCarts] = useState<Array<{ id: number; workerName: string; label?: string; heldAt: string; total: number; lineCount: number }>>([]);

  async function loadHeldCarts() {
    try {
      const res = await fetch('/api/holds');
      const holds = await res.json();
      setHeldCarts(
        Array.isArray(holds) ? holds.map((h: any) => ({
          id: h.id,
          workerName: h.workerName,
          label: h.label,
          heldAt: h.heldAt,
          total: h.total,
          lineCount: h.lines?.length ?? 0,
        })) : [],
      );
    } catch {
      toast.error('Failed to load held carts');
    }
  }

  async function handleLineDisc(lineId: number, pct: number) {
    const res = await onLineDisc(lineId, pct);
    if (res.needsOverride && !res.clamped) {
      toast.error('Discount above limit needs a manager override');
    }
  }

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-[20px] font-bold text-ink">
          Cart
          <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-extrabold text-brand-600">{count}</span>
        </h2>
        <div className="flex gap-2">
          {detailed.length > 0 && (
            <button
              onClick={onClear}
              className="rounded-full bg-[#FFF4EE] px-3 py-1 text-[11px] font-bold text-brand-600 transition hover:bg-brand-100"
            >
              Clear
            </button>
          )}
          <button
            onClick={async () => {
              await loadHeldCarts();
              setHeldOpen(true);
            }}
            className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${
              holdCount > 0
                ? 'bg-red-50 text-red-600 border border-red-200 hover:bg-red-100'
                : 'bg-[#F3F4F6] text-ink hover:bg-[#E9EBEF]'
            }`}
          >
            <Clock size={12} />
            Held {holdCount > 0 ? `(${holdCount})` : ''}
          </button>
        </div>
      </div>

      <div className="thin-scroll mt-4 max-h-[320px] space-y-3 overflow-y-auto pr-0.5">
        {detailed.length === 0 && (
          <div className="grid place-items-center rounded-2xl bg-[#F9FAFB] px-4 py-8 text-center">
            <ShoppingCart size={28} className="text-faint" />
            <p className="mt-2 text-[13px] font-bold text-ink">Cart is empty</p>
            <p className="mt-0.5 text-[12px] text-muted">Tap any product to add it — it appears here instantly.</p>
          </div>
        )}
        {detailed.map((d) => {
          const tracksImei = d.product.tracksImei ?? false;
          const lineImeis = selectedImeis[d.line.id ?? 0] ?? [];
          const availImeis = availableImeis[d.product.id ?? 0] ?? [];
          const remaining = tracksImei ? d.line.quantity - lineImeis.length : 0;
          const imeiComplete = !tracksImei || lineImeis.length >= d.line.quantity;

          return (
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
                  {tracksImei && (
                    <div className="mt-2">
                      <label className="block text-[11px] font-semibold text-ink mb-1">
                        Select IMEI ({lineImeis.length}/{d.line.quantity})
                      </label>
                      <div className="flex flex-wrap gap-1 mb-1">
                        {lineImeis.map((imei) => (
                          <button
                            key={imei}
                            onClick={() => onSelectImei(d.line.id ?? 0, imei)}
                            className="flex items-center gap-1 px-2 py-1 rounded-full bg-[#F3F4F6] text-[11px] font-bold text-ink transition hover:bg-brand-50 hover:text-white"
                          >
                            {imei}
                            <X size={10} className="text-faint hover:text-white" />
                          </button>
                        ))}
                        {remaining > 0 && (
                          <select
                            onChange={(e) => {
                              const imei = e.target.value;
                              if (imei) onSelectImei(d.line.id ?? 0, imei);
                              e.target.value = '';
                            }}
                            className="w-full h-8 rounded-xl bg-[#F9FAFB] px-2 text-[11px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
                          >
                            <option value="">Select IMEI…</option>
                            {availImeis
                              .filter((i) => !lineImeis.includes(i))
                              .map((i) => (
                                <option key={i} value={i}>
                                  {i}
                                </option>
                              ))}
                          </select>
                        )}
                        {remaining > 0 && availImeis.length === 0 && (
                          <span className="text-[11px] text-red-500 font-bold">No in-stock IMEIs</span>
                        )}
                      </div>
                      {!imeiComplete && (
                        <p className="mt-0.5 text-[11px] text-red-500 font-bold">
                          Need {remaining} more IMEI{'s'}{remaining > 1 ? 's' : ''}
                        </p>
                      )}
                    </div>
                  )}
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
                      max={maxSaleDisc}
                      value={d.line.discountPct ?? 0}
                      title="Line discount %"
                      onChange={(e) =>
                        d.line.id != null && handleLineDisc(d.line.id, Number(e.target.value) || 0)
                      }
                      className="h-6 w-14 rounded-full bg-white px-2 text-center text-[11px] font-bold text-ink shadow-soft outline-none"
                    />
                    <span className="text-[11px] text-faint">% off</span>
                    <span className="ml-auto text-[13px] font-extrabold text-brand-600">
                      {money(Math.round(Number(d.product.price) * d.line.quantity * (1 - (d.line.discountPct ?? 0) / 100)))}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-4 flex items-center justify-between rounded-2xl border border-dashed border-gray-200 bg-[#F9FAFB] px-3.5 py-3">
        <span className="flex items-center gap-2 text-[13px] font-semibold text-ink">
          <BadgePercent size={16} className="text-ink" />
          Sale discount ({saleDiscount}%)
        </span>
        <span className="rounded-full bg-brand-50 px-3 py-1 text-[11px] font-bold text-brand-600">Auto applied</span>
      </div>

      <div className="mt-3 flex gap-2">
        <input
          type="number"
          min={0}
          max={90}
          value={saleDiscount}
          onChange={(e) => setSaleDiscount(Number(e.target.value) || 0)}
          className="flex-1 h-10 rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100"
        />
        <button
          onClick={() => setTax(Math.max(0, Number(tax) || 0))}
          className="h-10 rounded-full bg-[#F3F4F6] px-4 text-[13px] font-bold text-ink transition hover:bg-[#E9EBEF]"
        >
          Tax {tax}%
        </button>
      </div>

      <div className="mt-4 flex items-center justify-between pt-3 border-t border-[#F3F4F6] text-[15px] font-extrabold text-ink">
        <span>Subtotal</span>
        <span>{money(sub)}</span>
      </div>
      <div className="flex items-center justify-between text-[13px] text-muted">
        <span>Sale discount</span>
        <span>-{money(disc)}</span>
      </div>
      <div className="flex items-center justify-between text-[13px] text-muted">
        <span>Tax</span>
        <span>{money(taxAmt)}</span>
      </div>
      <div className="mt-2 flex items-center justify-between pt-2 border-t border-[#F3F4F6] text-[17px] font-extrabold text-ink">
        <span>Total</span>
        <span>{money(total)}</span>
      </div>

      <div className="mt-4 flex gap-2">
        <button
          onClick={onCheckout}
          disabled={detailed.length === 0 || busy}
          className="flex-1 h-11 rounded-full bg-gradient-to-br from-[#FF7A00] to-[#FF4D00] text-[13px] font-bold text-white shadow-glow transition disabled:opacity-60"
        >
          {busy ? 'Processing…' : 'Create Order'}
        </button>
      </div>

      {/* Held carts drawer */}
      <div className={`fixed inset-0 z-40 ${heldOpen ? '' : 'hidden'}`} role="dialog" aria-modal="true">
        <div className="absolute inset-0 bg-black/40" onClick={() => setHeldOpen(false)} />
        <div className="absolute inset-y-0 right-0 flex w-[420px] max-w-[92vw] flex-col rounded-l-[24px] bg-white p-5 shadow-shell">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-[15px] font-bold text-ink">Held carts</h3>
            <button
              onClick={() => setHeldOpen(false)}
              className="grid h-9 w-9 place-items-center rounded-full bg-[#F3F4F6] text-ink"
            >
              <X size={16} />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto thin-scroll space-y-3">
            {heldCarts.length === 0 && (
              <p className="grid h-full place-items-center text-[13px] text-faint">No held carts.</p>
            )}
            {heldCarts.map((h) => (
              <div
                key={h.id}
                onClick={() => {
                  onResumeHold(h.id);
                  setHeldOpen(false);
                }}
                className="flex items-center justify-between p-3 rounded-2xl bg-[#F9FAFB] cursor-pointer hover:bg-[#EDEEF1] transition"
              >
                <div>
                  <p className="text-[13px] font-bold text-ink">{h.label || `Hold #${h.id}`}</p>
                  <p className="text-[11px] text-muted">{h.workerName} · {new Date(h.heldAt).toLocaleString()}</p>
                </div>
                <div className="text-right">
                  <p className="text-[13px] font-bold text-ink">{money(h.total)}</p>
                  <p className="text-[11px] text-muted">{h.lineCount} line{h.lineCount === 1 ? '' : 's'}</p>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteHold(h.id);
                  }}
                  className="ml-2 grid h-8 w-8 place-items-center rounded-full bg-[#F3F4F6] text-muted hover:text-red-500"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
