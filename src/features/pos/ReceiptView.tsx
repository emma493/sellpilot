import type { LastReceipt } from '../../lib/db';
import { money } from '../../lib/utils';

interface ReceiptViewProps {
  receipt: LastReceipt;
}

export default function ReceiptView({ receipt }: ReceiptViewProps) {
  return (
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
          <span>{l.quantity}x {l.productName}</span>
          <span className="font-bold">{money(l.subtotal)}</span>
        </div>
      ))}
      {receipt.lines.some((l) => l.imeis?.length) && (
        <div className="my-1 text-[10px] text-faint border-t border-[#F3F4F6] pt-2">
          {receipt.lines.flatMap((l, li) =>
            (l.imeis ?? []).map((imei, ii) => (
              <div key={`${li}-${ii}`} className="flex justify-between text-xs">
                <span className="ml-2">IMEI:</span>
                <span className="font-bold">{imei}</span>
              </div>
            )),
          )}
        </div>
      )}
      {receipt.payments && receipt.payments.length > 0 && (
        <div className="my-1 text-[10px] text-faint border-t border-[#F3F4F6] pt-2">
          {receipt.payments.map((p, i) => (
            <div key={i} className="flex justify-between text-xs">
              <span className="ml-2">{p.method}{p.network ? ` (${p.network})` : ''}</span>
              <span className="font-bold">{money(p.amount)}</span>
              {p.reference && (
                <div className="text-[9px] text-faint ml-4">Ref: {p.reference}</div>
              )}
            </div>
          ))}
        </div>
      )}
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
  );
}
