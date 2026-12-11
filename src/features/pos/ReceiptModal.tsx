import { Printer } from 'lucide-react';
import type { LastReceipt } from '../../lib/db';
import { money } from '../../lib/utils';

interface ReceiptModalProps {
  receipt: LastReceipt | null;
  onClose: () => void;
}

export default function ReceiptModal({ receipt, onClose }: ReceiptModalProps) {
  if (!receipt) return null;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative w-full max-w-md rounded-[28px] bg-white p-6 shadow-shell">
        <div id="thermal-receipt" className="mx-auto max-w-[300px] rounded-2xl bg-white p-4 text-center text-ink">
          <p className="font-extrabold tracking-tight">
            Sell<span className="text-brand-600">Pilot</span>
          </p>
          <p className="text-xs text-muted">Thank you for shopping with us</p>
          <p className="my-2 text-xs text-faint">--------------------------------</p>
          <p className="text-left text-xs text-muted">
            {receipt.orderNumber}
            <br />
            {new Date(receipt.ts).toLocaleString()} · {receipt.cashier} · {receipt.pay}
          </p>
          <p className="my-2 text-xs text-faint">--------------------------------</p>
          {receipt.lines.map((l, i) => (
            <div key={i} className="flex justify-between text-xs">
              <span>
                {l.quantity}x {l.productName}
              </span>
              <span className="font-bold">{money(l.subtotal)}</span>
            </div>
          ))}
          <p className="my-2 text-xs text-faint">--------------------------------</p>
          <div className="text-xs">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span>{money(receipt.sub)}</span>
            </div>
            <div className="flex justify-between">
              <span>Discount</span>
              <span>-{money(receipt.disc)}</span>
            </div>
            <div className="flex justify-between">
              <span>Tax</span>
              <span>{money(receipt.tax)}</span>
            </div>
            <div className="mt-1 flex justify-between text-sm font-extrabold">
              <span>TOTAL</span>
              <span>{money(receipt.total)}</span>
            </div>
            <div className="flex justify-between">
              <span>Tendered</span>
              <span>{money(receipt.tendered)}</span>
            </div>
            <div className="flex justify-between">
              <span>Change</span>
              <span>{money(receipt.change)}</span>
            </div>
          </div>
          <p className="mt-2 text-xs text-muted">No refunds without receipt.</p>
        </div>
        <div className="mt-4 flex gap-2">
          <button
            onClick={onClose}
            className="h-11 flex-1 rounded-full bg-[#F3F4F6] text-[13px] font-bold text-ink transition hover:bg-[#E9EBEF]"
          >
            New sale
          </button>
          <button
            onClick={() => window.print()}
            className="flex h-11 flex-[2] items-center justify-center gap-1.5 rounded-full bg-ink text-[13px] font-bold text-white transition hover:brightness-125"
          >
            <Printer size={15} /> Print 80mm
          </button>
        </div>
      </div>
    </div>
  );
}
