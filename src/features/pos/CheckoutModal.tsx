import { useState } from 'react';
import { Banknote, CreditCard, ArrowLeftRight, Phone, X } from 'lucide-react';
import { cn, money, normalizeGhPhone } from '../../lib/utils';
import type { Payment } from '../../lib/db';

const METHODS: Array<{ id: Payment['method']; icon: any; label: string }> = [
  { id: 'Cash', icon: Banknote, label: 'Cash' },
  { id: 'MoMo', icon: Phone, label: 'MoMo' },
  { id: 'Card', icon: CreditCard, label: 'Card' },
  { id: 'Transfer', icon: ArrowLeftRight, label: 'Transfer' },
  { id: 'Credit note', icon: CreditCard, label: 'Credit note' },
];

const NETWORKS: Array<{ id: Payment['network']; label: string }> = [
  { id: 'MTN', label: 'MTN' },
  { id: 'Telecel', label: 'Telecel' },
  { id: 'AirtelTigo', label: 'AirtelTigo' },
];

interface CheckoutModalProps {
  open: boolean;
  total: number;
  busy?: boolean;
  onClose: () => void;
  onComplete: (res: {
    ok: boolean;
    orderNumber?: string;
    total?: number;
    error?: string;
    customerId?: number;
    change?: number;
    payments: Payment[];
  }) => void;
  customerName?: string;
  setCustomerName: (name: string) => void;
  customerPhone?: string;
  setCustomerPhone: (phone: string) => void;
}

export default function CheckoutModal({
  open,
  total,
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

  // Payments state: list of { method, amount, network?, reference?, payerPhone? }
  const [payments, setPayments] = useState<Payment[]>([
    { method: 'Cash', amount: total },
  ]);
  const [paymentErrors, setPaymentErrors] = useState<Record<number, string>>({});

  const paidTotal = payments.reduce((s, p) => s + p.amount, 0);
  const remaining = Math.max(0, total - paidTotal);
  const cashTotal = payments
    .filter((p) => p.method === 'Cash')
    .reduce((s, p) => s + p.amount, 0);
  const change = Math.max(0, cashTotal - remaining);

  function validatePayments(): string | null {
    const newErrors: Record<number, string> = {};
    let hasError = false;

    for (let i = 0; i < payments.length; i++) {
      const p = payments[i];
      if (!p.amount || p.amount <= 0) {
        newErrors[i] = `${p.method} amount must be greater than zero.`;
        hasError = true;
      }
      if (p.method === 'MoMo' && (!p.reference || !p.reference.trim())) {
        newErrors[i] = 'MoMo reference is required.';
        hasError = true;
      }
      // Non-cash can't exceed remaining
      if (p.method !== 'Cash') {
        const nonCashBefore = payments
          .slice(0, i)
          .filter((pp) => pp.method !== 'Cash')
          .reduce((s, pp) => s + pp.amount, 0);
        const remainingBefore = total - nonCashBefore;
        if (p.amount > remainingBefore) {
          newErrors[i] = `${p.method} exceeds remaining balance.`;
          hasError = true;
        }
      }
    }

    const paidTotal = payments.reduce((s, p) => s + p.amount, 0);
    if (paidTotal < total) {
      hasError = true;
    }

    setPaymentErrors(newErrors);
    return hasError ? null : 'ok';
  }

  function addPayment() {
    if (remaining <= 0) return;
    setPayments((prev) => [...prev, { method: 'Cash', amount: remaining }]);
  }

  function updateMethod(idx: number, method: Payment['method']) {
    setPayments((prev) => {
      const next = [...prev];
      next[idx] = { ...next[idx], method, amount: 0, network: undefined, reference: undefined };
      return next;
    });
  }

  function updateAmount(idx: number, amount: number) {
    setPayments((prev) => {
      const next = [...prev];
      next[idx] = { ...next[idx], amount: Math.max(0, amount) };
      return next;
    });
  }

  function updateNetwork(idx: number, network: Payment['network']) {
    setPayments((prev) => {
      const next = [...prev];
      next[idx] = { ...next[idx], network };
      return next;
    });
  }

  function updateReference(idx: number, reference: string) {
    setPayments((prev) => {
      const next = [...prev];
      next[idx] = { ...next[idx], reference };
      return next;
    });
  }

  function removePayment(idx: number) {
    if (payments.length <= 1) return;
    setPayments((prev) => prev.filter((_, i) => i !== idx));
  }

  if (!open) return null;

  const formValid = paidTotal >= total && Object.keys(paymentErrors).length === 0;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative w-full max-w-md rounded-[28px] bg-white p-6 shadow-shell">
        <h3 className="text-[18px] font-bold text-ink">Checkout · {money(total)}</h3>
        <p className="mt-1 text-xs text-muted">Choose payment methods and amounts.</p>

        {/* Payments list */}
        <div className="mt-4 space-y-3">
          {payments.map((p, idx) => {
            const isMom = p.method === 'MoMo';
            const err = paymentErrors[idx];
            return (
              <div key={idx} className="border border-[#F3F4F6] rounded-2xl p-3 bg-[#F9FAFB]">
                <div className="flex items-center gap-2 mb-2">
                  <select
                    value={p.method}
                    onChange={(e) => updateMethod(idx, e.target.value as Payment['method'])}
                    className="w-24 h-9 rounded-xl bg-white px-2 text-[12px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
                  >
                    {METHODS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={() => removePayment(idx)}
                    className="h-6 w-6 rounded-full bg-red-50 text-red-600 flex items-center justify-center hover:bg-red-100"
                  >
                    <X size={12} />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 mb-1">
                  <label className="text-[11px] font-semibold text-muted">Amount</label>
                  <label className="text-[11px] font-semibold text-muted">
                    {err ? 'Error' : p.method === 'MoMo' ? 'Reference' : ''}
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    value={p.amount}
                    onChange={(e) => updateAmount(idx, Number(e.target.value) || 0)}
                    className={`h-10 rounded-xl bg-white px-3 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100 ${err ? 'focus:ring-red-500 border-red-500' : ''}`}
                    placeholder="0.00"
                  />
                  {isMom ? (
                    <div className="flex flex-col gap-1">
                      <select
                        value={p.network || ''}
                        onChange={(e) => updateNetwork(idx, e.target.value as Payment['network'])}
                        className="h-10 rounded-xl bg-white px-3 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
                      >
                        <option value="">Network</option>
                        {NETWORKS.map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={p.reference || ''}
                        onChange={(e) => updateReference(idx, e.target.value)}
                        className="h-10 rounded-xl bg-white px-3 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
                        placeholder="MoMo reference"
                      />
                    </div>
                  ) : (
                    <div className="flex h-10 items-center text-[11px] text-muted">
                      —
                    </div>
                  )}
                </div>
                {err && (
                  <p className="mt-1 text-[11px] text-red-500 font-semibold">{err}</p>
                )}
              </div>
            );
          })}
          <button
            onClick={addPayment}
            disabled={remaining <= 0}
            className="w-full h-9 rounded-xl bg-[#F3F4F6] text-[11px] font-bold text-ink transition hover:bg-brand-50 hover:text-white disabled:opacity-50"
          >
            {remaining > 0 ? `Add payment (remaining: ${money(remaining)})` : 'Fully paid'}
          </button>
        </div>

        {/* Remaining / Change chip */}
        <div className="mt-3 flex justify-between items-center">
          <span className="text-[13px] font-semibold text-ink">Remaining</span>
          <span className={cn('text-[15px] font-extrabold', remaining === 0 ? 'text-brand-600' : 'text-ink')}>
            {money(remaining)}
          </span>
        </div>
        {change > 0 && (
          <div className="mt-1 flex justify-between items-center">
            <span className="text-[12px] font-semibold text-muted">Change due</span>
            <span className="text-[13px] font-bold text-green-600">{money(change)}</span>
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
            onClick={() => {
              const res = validatePayments();
              if (res !== 'ok') return;
              onComplete({
                ok: true,
                change,
                payments: [...payments],
              });
            }}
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
