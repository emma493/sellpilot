import { useEffect, useRef, useState } from 'react';
import {
  BadgePercent,
  Clock,
  Minus,
  Plus,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import type { CartLine, Product, Role } from '../../lib/db';
import { lineTotal, maxDiscountFor } from '../../lib/cartOps';
import { placeholderSVG, productImageSrc } from '../../lib/images';
import { cn, money } from '../../lib/utils';
import { toast } from 'sonner';
import { listHolds } from '../../lib/heldCartOps';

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
  /** Worker context for discount limits */
  workerId: number;
  workerName: string;
  workerRole: Role;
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
  workerRole,
}: CartPanelProps) {
  const count = detailed.reduce((s, d) => s + d.line.quantity, 0);
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideLineId, setOverrideLineId] = useState<number | null>(null);
  const [overridePct, setOverridePct] = useState(0);
  const [overrideEmail, setOverrideEmail] = useState('');
  const [maxSaleDisc, setMaxSaleDisc] = useState(5);
  const overridePasswordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    maxDiscountFor(workerRole).then(setMaxSaleDisc);
  }, [workerRole]);

  async function handleLineDisc(lineId: number, pct: number) {
    const res = await onLineDisc(lineId, pct);
    if (res.needsOverride && !res.clamped) {
      setOverrideLineId(lineId);
      setOverridePct(pct);
      setOverrideEmail('');
      setOverrideOpen(true);
    }
  }

  async function applyOverride() {
    if (!overrideLineId) return;
    const res = await onLineDisc(
      overrideLineId,
      overridePct,
      overrideEmail,
      overridePasswordRef.current?.value,
    );
    setOverrideOpen(false);
    setOverrideLineId(null);
    setOverridePct(0);
    setOverrideEmail('');
    if (overridePasswordRef.current) overridePasswordRef.current.value = '';
    if (res.clamped && !res.overrideUsed) {
      toast.error('Invalid manager credentials. Discount clamped.');
    }
  }
  const [heldOpen, setHeldOpen] = useState(false);
  const [heldCarts, setHeldCarts] = useState<Array<{ id: number; workerName: string; label?: string; heldAt: string; total: number; lineCount: number }>>([]);

  async function loadHeldCarts() {
    const holds = await listHolds();
    setHeldCarts(
      holds.map((h) => ({
        id: h.id!,
        workerName: h.workerName,
        label: h.label,
        heldAt: h.heldAt,
        total: h.total,
        lineCount: h.lines.length,
      })),
    );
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
                      {money(lineTotal(d.product.price, d.line.quantity, d.line.discountPct))}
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
        <label className="flex-1 text-xs font-semibold text-muted">
          Sale disc % (max {maxSaleDisc}%)
          <input
            type="number"
            min={0}
            max={maxSaleDisc}
            value={saleDiscount}
            onChange={(e) => {
              const v = Math.min(maxSaleDisc, Math.max(0, Number(e.target.value) || 0));
              setSaleDiscount(v);
            }}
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

      {/* Held carts slide-over */}
      <div
        className={cn(
          'fixed inset-0 z-50 grid place-items-center bg-black/40',
          heldOpen ? '' : 'hidden',
        )}
        onClick={() => setHeldOpen(false)}
      >
        <div
          className="absolute inset-y-0 right-0 flex w-[360px] max-w-[92vw] flex-col rounded-l-[24px] bg-white shadow-shell"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between border-b border-[#F3F4F6] px-5 py-4">
            <h3 className="text-[16px] font-bold text-ink">Held Carts</h3>
            <button
              onClick={() => setHeldOpen(false)}
              title="Close"
              className="grid h-9 w-9 place-items-center rounded-full bg-[#F3F4F6] text-ink transition hover:bg-[#E9EBEF]"
            >
              <X size={16} />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 thin-scroll">
            {heldCarts.length === 0 ? (
              <div className="text-center py-8">
                <p className="text-[13px] text-muted">No held carts.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {heldCarts.map((h) => (
                  <div
                    key={h.id}
                    className="border border-[#F3F4F6] rounded-2xl p-3 bg-[#F9FAFB]"
                  >
                    <div className="flex justify-between items-start mb-2">
                      <div>
                        <p className="text-sm font-bold text-ink truncate">
                          {h.label || `Hold ${h.id}`}
                        </p>
                        <p className="text-[11px] text-muted">
                          {new Date(h.heldAt).toLocaleString()} · {h.workerName}
                        </p>
                      </div>
                      <button
                        onClick={() => {
                          setHeldOpen(false);
                          onResumeHold(h.id);
                        }}
                        className="h-7 w-7 rounded-full bg-brand-50 text-brand-600 flex items-center justify-center hover:bg-brand-100"
                        title="Resume"
                      >
                        <Plus size={11} />
                      </button>
                    </div>
                    <div className="flex justify-between items-center mb-2">
                      <span className="text-xs text-muted">{h.lineCount} item{h.lineCount === 1 ? '' : 's'}</span>
                      <span className="text-xs font-bold text-ink">{money(h.total)}</span>
                    </div>
                    <button
                      onClick={() => {
                        setHeldOpen(false);
                        onDeleteHold(h.id);
                      }}
                      className="text-[11px] font-bold text-red-500 transition hover:text-red-700"
                    >
                      Delete hold
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="border-t border-[#F3F4F6] p-4">
            <button
              onClick={() => setHeldOpen(false)}
              className="w-full h-10 rounded-full bg-[#F3F4F6] text-[13px] font-bold text-ink transition hover:bg-[#E9EBEF]"
            >
              Close
            </button>
          </div>
        </div>
      </div>

      {/* Manager override dialog */}
      {overrideOpen && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/40"
          onClick={() => setOverrideOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-[28px] bg-white p-6 shadow-shell"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[18px] font-bold text-ink">Manager Override</h3>
              <button
                onClick={() => setOverrideOpen(false)}
                className="rounded-full text-faint hover:text-ink"
              >
                <X size={16} />
              </button>
            </div>
            <p className="mt-1 text-xs text-muted">
              Discount {overridePct}% exceeds your {maxSaleDisc}% limit. Enter manager credentials.
            </p>
            <div className="mt-4 space-y-3">
              <label className="block text-xs font-semibold text-ink mb-1">Manager email</label>
              <input
                value={overrideEmail}
                onChange={(e) => setOverrideEmail(e.target.value)}
                placeholder="manager@example.com"
                className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
              />
              <label className="block text-xs font-semibold text-ink mb-1">Manager password</label>
              <input
                ref={overridePasswordRef}
                type="password"
                autoFocus
                placeholder="••••••••"
                className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') applyOverride();
                }}
              />
            </div>
            <div className="mt-6 flex gap-2">
              <button
                onClick={() => setOverrideOpen(false)}
                className="h-11 flex-1 rounded-full bg-[#F3F4F6] text-[13px] font-bold text-ink transition hover:bg-[#E9EBEF]"
              >
                Cancel
              </button>
              <button
                onClick={applyOverride}
                className="h-11 flex-[2] rounded-full bg-gradient-to-br from-[#FF7A00] to-[#FF4D00] text-[13px] font-bold text-white shadow-glow transition hover:brightness-105"
              >
                Authorize
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
