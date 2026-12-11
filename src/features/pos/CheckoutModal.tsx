import { useState } from 'react';
import { Banknote, CreditCard, ArrowLeftRight } from 'lucide-react';
import { cn, money, normalizeGhPhone } from '../../lib/utils';

const METHODS = [
  { id: 'Cash', icon: Banknote },
  { id: 'Card', icon: CreditCard },
  { id: 'Transfer', icon: ArrowLeftRight },
];

interface CheckoutModalProps {
  open: boolean;
  total: number;
  payMethod: string;
  setPayMethod: (m: string) => void;
  tendered: number;
  setTendered: (n: number) => void;
  busy?: boolean;
  onClose: () => void;
  onComplete: (res: { ok: boolean; orderNumber?: string; total?: number; error?: string; customerId?: number }) => void;
  customerName?: string;
  setCustomerName: (name: string) => void;
  customerPhone?: string;
  setCustomerPhone: (phone: string) => void;
}

export default function CheckoutModal({
  open,
  total,
  payMethod,
  setPayMethod,
  tendered,
  setTendered,
  busy,
  onClose,
  onComplete,
  customerName,
  setCustomerName,
  customerPhone,
  setCustomerPhone,
}: CheckoutModalProps) {
  const [phoneError, setPhoneError] = useState('');

  function handlePhoneBlur() {
    if (!customerPhone || !customerPhone.trim()) {
      setPhoneError('');
      return;
    }
    if (!normalizeGhPhone(customerPhone.trim())) {
      setPhoneError('Invalid Ghana phone number. Use +233 24 123 4567.');
    } else {
      setPhoneError('');
    }
  }

  if (!open) return null;
  const change = Math.max(0, tendered - total);
  const quick = [total, Math.ceil(total), Math.ceil(total / 5) * 5, Math.ceil(total / 10) * 10];
  const short = payMethod === 'Cash' && tendered < total;
  const tenderedValid = payMethod !== 'Cash' || (Number.isFinite(tendered) && tendered >= 0 && tendered >= total);
  const formValid = tenderedValid && !phoneError;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative w-full max-w-md rounded-[28px] bg-white p-6 shadow-shell">
        <h3 className="text-[18px] font-bold text-ink">Checkout · {money(total)}</h3>
        <p className="mt-1 text-xs text-muted">Choose a payment method, then complete the sale.</p>

        <div className="mt-4 grid grid-cols-3 gap-2">
          {METHODS.map((m) => (
            <button
              key={m.id}
              onClick={() => setPayMethod(m.id)}
              className={cn(
                'flex h-12 items-center justify-center gap-1.5 rounded-2xl text-[13px] font-bold transition',
                payMethod === m.id ? 'bg-ink text-white' : 'bg-[#F3F4F6] text-[#4B5563] hover:bg-[#E9EBEF]',
              )}
            >
              <m.icon size={16} />
              {m.id}
            </button>
          ))}
        </div>

        {payMethod === 'Cash' && (
          <div className="mt-4">
            <label className="text-xs font-semibold text-muted">
              Tendered
              <input
                type="number"
                min={0}
                value={tendered}
                onChange={(e) => setTendered(Math.max(0, Number(e.target.value) || 0))}
                className="mt-1 h-11 w-full rounded-2xl bg-[#F3F4F6] px-4 text-[15px] font-bold text-ink outline-none focus:ring-2 focus:ring-brand-100"
              />
            </label>
            <div className="mt-2 flex gap-1.5">
              {quick.map((v, i) => (
                <button
                  key={i}
                  onClick={() => setTendered(Number(v.toFixed(2)))}
                  className="flex-1 rounded-full bg-[#F3F4F6] py-1.5 text-[11px] font-bold text-ink transition hover:bg-brand-50 hover:text-brand-600"
                >
                  {money(v)}
                </button>
              ))}
            </div>
            <p className="mt-2 text-right text-[13px] text-muted">
              Change due: <b className={short ? 'text-red-500' : 'text-green-600'}>{money(change)}</b>
            </p>
            {short && <p className="mt-1 text-right text-[12px] font-semibold text-red-500">Tendered is less than total.</p>}
          </div>
        )}

        {/* Customer details */}
        <div className="mt-4">
          <label className="text-xs font-semibold text-muted">
            Customer name
            <input
              value={customerName || ''}
              onChange={(e) => setCustomerName(e.target.value)}
              className="mt-1 block w-full rounded-2xl bg-[#F3F4F6] px-4 text-sm text-ink outline-none focus:ring-2 focus:ring-brand-100"
              placeholder="e.g. John Doe"
            />
          </label>
          <label className="mt-2 text-xs font-semibold text-muted">
            Customer phone
            <input
              value={customerPhone || ''}
              onChange={(e) => setCustomerPhone(e.target.value)}
              onBlur={handlePhoneBlur}
              className={`mt-1 block w-full rounded-2xl bg-[#F3F4F6] px-4 text-sm text-ink outline-none focus:ring-2 focus:ring-brand-100 ${phoneError ? 'focus:ring-red-500 border-red-500' : ''}`}
              placeholder="+233 24 123 4567"
            />
            {phoneError && (
              <p className="mt-1 text-[11px] text-red-500 font-semibold">{phoneError}</p>
            )}
          </label>
        </div>

        <div className="mt-5 flex gap-2">
          <button
            onClick={onClose}
            className="h-11 flex-1 rounded-full bg-[#F3F4F6] text-[13px] font-bold text-ink transition hover:bg-[#E9EBEF]"
          >
            Back
          </button>
          <button
            onClick={() => onComplete({ ok: true }) }
            disabled={busy || !formValid}
            className="h-11 flex-[2] rounded-full bg-gradient-to-br from-[#FF7A00] to-[#FF4D00] text-[13px] font-bold text-white shadow-glow transition hover:brightness-105 disabled:opacity-50"
          >
            {busy ? 'Processing…' : 'Complete sale'}
          </button>
        </div>
      </div>
    </div>
  );
}
