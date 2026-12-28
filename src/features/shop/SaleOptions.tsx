import { useConfig } from '../../store/ConfigContext';

export type SaleExtras = { credit: boolean; deliver: boolean; address: string; fee: string };
export const noSaleExtras: SaleExtras = { credit: false, deliver: false, address: '', fee: '' };

/** Spread the result into the POST /api/orders body. */
export const saleBody = (s: SaleExtras) => ({
  credit: s.credit,
  delivery: s.deliver ? { address: s.address, fee: Number(s.fee) || 0 } : undefined,
});

/** Put inside the checkout window. Renders nothing if neither feature is on. */
export function SaleOptions({ value, onChange }: { value: SaleExtras; onChange: (v: SaleExtras) => void }) {
  const { has } = useConfig();
  const input = 'h-10 w-full rounded-2xl bg-gray-50 px-4 text-[13px] outline-none focus:ring-2 focus:ring-brand-100';
  return (
    <div className="space-y-2 text-sm font-semibold text-ink">
      {has('credit') && (
        <label className="flex items-center gap-2"><input type="checkbox" checked={value.credit} onChange={(e) => onChange({ ...value, credit: e.target.checked })} /> Sell on credit (pay the rest later)</label>
      )}
      {has('delivery') && (
        <>
          <label className="flex items-center gap-2"><input type="checkbox" checked={value.deliver} onChange={(e) => onChange({ ...value, deliver: e.target.checked })} /> Deliver to customer</label>
          {value.deliver && (
            <div className="flex gap-2">
              <input aria-label="Delivery address" placeholder="Address or landmark" className={input} value={value.address} onChange={(e) => onChange({ ...value, address: e.target.value })} />
              <input aria-label="Delivery fee" placeholder="Fee" type="number" min="0" className={`${input} !w-28`} value={value.fee} onChange={(e) => onChange({ ...value, fee: e.target.value })} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
