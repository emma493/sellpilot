import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Banknote, CheckCircle2, MapPin, PhoneCall, Store, Trash2, Truck } from 'lucide-react';
import { useStore } from './StoreLayout';
import { Stepper } from './Shop';
import { AddressForm, type Me } from './Account';
import { useQuery } from '../../lib/useQuery';
import { postJSON } from '../../lib/api';
import { amount, input, priceLine, primary, secondary } from '../../lib/online';
import { cn } from '../../lib/utils';

const TITLES = ['Your order', 'Delivery or pick up', 'Payment', 'Review'];

export default function Checkout() {
  const { catalog, lines, total, setQty, clear } = useStore();
  const { data: me, error: meError, refetch } = useQuery<Me>('/api/shop/me');
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [fulfilment, setFulfilment] = useState<'delivery' | 'pickup'>('delivery');
  const [addressId, setAddressId] = useState(0);
  const [payChoice, setPayChoice] = useState<'on_delivery' | 'momo_call'>('on_delivery');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [placed, setPlaced] = useState('');
  const [requestId] = useState(() => crypto.randomUUID()); // a double tap cannot order twice

  if (placed) {
    return (
      <div className="animate-pop rounded-3xl bg-white p-10 text-center shadow-soft">
        <CheckCircle2 size={56} className="mx-auto text-green-600" />
        <h1 className="mt-3 text-xl font-extrabold text-ink">Order {placed} sent</h1>
        <p className="mt-1 text-sm text-muted">We will call you to confirm it{fulfilment === 'delivery' ? ' and agree the delivery price' : ''}.</p>
        <Link to="/my-orders" className={cn(primary, 'mt-5 inline-flex items-center')}>Track my order</Link>
      </div>
    );
  }
  if (!catalog) return null;
  if (!lines.length) return <div className="py-20 text-center"><p className="text-sm text-muted">Your order is empty.</p><Link to="/" className={cn(primary, 'mt-4 inline-flex items-center')}>Go shopping</Link></div>;

  const chosen = me?.addresses.find((a) => a.id === addressId) ?? me?.addresses[0];

  async function next() {
    setError('');
    if (step === 0 && meError) return navigate('/account?next=/checkout'); // browse freely, sign in to order
    if (step === 1 && fulfilment === 'delivery' && !chosen) return setError('Add a delivery location first.');
    if (step < 3) return setStep(step + 1);
    setBusy(true);
    try {
      const r = await postJSON('/api/shop/orders', { requestId, fulfilment, addressId: chosen?.id, payChoice, note, lines });
      clear();
      setPlaced(r.number);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send your order');
    } finally {
      setBusy(false);
    }
  }

  const invoice = (editable: boolean) => (
    <div className="overflow-hidden rounded-3xl bg-white shadow-soft">
      <div className="flex justify-between border-b border-dashed border-gray-200 p-4 text-xs font-bold uppercase text-muted"><span>Item</span><span>Amount</span></div>
      {lines.map((l) => {
        const p = catalog.products.find((x) => x.id === l.productId)!;
        const i = priceLine(p, l);
        const scale = l.packId ? 1 : p.scale;
        return (
          <div key={`${l.productId}:${l.packId ?? 0}`} className="border-b border-gray-50 p-4">
            <div className="flex justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-ink">{p.name}</p>
                <p className="text-xs text-muted">{l.quantity / scale} {i.unit} × {amount(i.price)}{i.bulk && <span className="font-bold text-green-600"> wholesale</span>}</p>
              </div>
              <p className="text-sm font-extrabold text-ink">{amount(i.total)}</p>
            </div>
            {editable && (
              <div className="mt-2 flex items-center justify-between">
                <Stepper value={l.quantity} scale={scale} onChange={(q) => setQty(l.productId, l.packId, q)} />
                <button aria-label={`Remove ${p.name}`} onClick={() => setQty(l.productId, l.packId, 0)} className="text-red-600"><Trash2 size={17} /></button>
              </div>
            )}
          </div>
        );
      })}
      <div className="space-y-1 bg-gray-50 p-4 text-sm">
        <p className="flex justify-between"><span>Items</span><span>{amount(total)}</span></p>
        {fulfilment === 'delivery' && <p className="flex justify-between text-muted"><span>Delivery</span><span>Agreed on the phone</span></p>}
        <p className="flex justify-between text-lg font-extrabold text-ink"><span>Total{fulfilment === 'delivery' ? ' so far' : ''}</span><span>{amount(total)}</span></p>
      </div>
    </div>
  );

  const option = (on: boolean, onClick: () => void, Icon: typeof Truck, title: string, hint: string) => (
    <button type="button" aria-pressed={on} onClick={onClick} className={cn('flex w-full items-center gap-3 rounded-2xl border-2 bg-white p-4 text-left', on ? 'border-brand-600' : 'border-transparent')}>
      <Icon className={on ? 'text-brand-600' : 'text-muted'} />
      <span><span className="block text-sm font-bold text-ink">{title}</span><span className="block text-xs text-muted">{hint}</span></span>
    </button>
  );

  return (
    <div className="mx-auto max-w-lg space-y-3">
      <div className="flex gap-1.5">{TITLES.map((t, i) => <span key={t} className={cn('h-1.5 flex-1 rounded-full', i <= step ? 'bg-brand-600' : 'bg-white')} />)}</div>
      <h1 className="text-xl font-extrabold text-ink">{TITLES[step]}</h1>

      {step === 0 && invoice(true)}
      {step === 1 && (
        <>
          {option(fulfilment === 'delivery', () => setFulfilment('delivery'), Truck, 'Deliver to me', 'We agree the price on the phone')}
          {option(fulfilment === 'pickup', () => setFulfilment('pickup'), Store, 'I will pick it up', catalog.shopAddress || 'At the shop')}
          {fulfilment === 'delivery' && me && (
            <>
              {me.addresses.map((a) => <div key={a.id}>{option(chosen?.id === a.id, () => setAddressId(a.id), MapPin, a.label, `${a.landmark}, ${a.town}`)}</div>)}
              <AddressForm onSaved={refetch} open={!me.addresses.length} />
            </>
          )}
        </>
      )}
      {step === 2 && (
        <>
          {option(payChoice === 'on_delivery', () => setPayChoice('on_delivery'), Banknote, fulfilment === 'delivery' ? 'Pay on delivery' : 'Pay at the shop', 'Cash or MoMo')}
          {option(payChoice === 'momo_call', () => setPayChoice('momo_call'), PhoneCall, 'Pay by MoMo when you call', catalog.momoNumber ? `Only send money to ${catalog.momoNumber}` : 'We will give you the number on the call')}
          <p className="text-xs text-muted">Full payment only. Do not send money to any other number.</p>
          <label className="block text-xs font-bold text-ink">Note to the shop (optional)<input className={cn(input, 'mt-1 bg-white')} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        </>
      )}
      {step === 3 && (
        <>
          {invoice(false)}
          <div className="rounded-2xl bg-white p-4 text-sm">
            <p><b>{me?.fullName}</b> · {me?.phone}</p>
            <p className="text-muted">{fulfilment === 'delivery' ? `Deliver to ${chosen?.landmark}, ${chosen?.town}` : 'Pick up at the shop'}</p>
            <p className="text-muted">{payChoice === 'momo_call' ? 'MoMo on the phone call' : 'Pay when you receive'}</p>
          </div>
        </>
      )}

      {error && <p role="alert" className="rounded-2xl bg-red-50 px-4 py-2.5 text-[13px] font-medium text-red-600">{error}</p>}
      <div className="flex gap-2">
        {step > 0 && <button className={secondary} aria-label="Back" onClick={() => { setError(''); setStep(step - 1); }}><ArrowLeft size={16} /></button>}
        <button className={cn(primary, 'flex-1')} disabled={busy} onClick={() => void next()}>{step === 3 ? (busy ? 'Sending…' : 'Place order') : step === 0 ? 'Checkout' : 'Next'}</button>
      </div>
    </div>
  );
}
