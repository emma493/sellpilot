import { useEffect, useState, type ReactNode } from 'react';
import {
  ArrowLeft, ArrowRight, BadgeCheck, Barcode, Boxes, BrickWall, CalendarClock, Check, CreditCard,
  Eye, EyeOff, Hash, ImagePlus, KeyRound, Loader2, Package, PartyPopper, PauseCircle, Pencil, Plus,
  Receipt, Rocket, Shirt, ShoppingBasket, Smartphone, Sparkles, Store, Tags, Truck, UserRound, Users,
  Wallet, Warehouse, X, type LucideIcon,
} from 'lucide-react';
import {
  FEATURE_INFO, GH_REGIONS, PRESETS, UNITS, ghPhone, mergePresets,
  type BusinessId, type Feature, type UnitId,
} from '../../../shared/business';
import { clientHash, newSalt } from '../../lib/password';
import { applyBrand } from '../../lib/theme';
import { postJSON } from '../../lib/api';
import { cn } from '../../lib/utils';

const BUSINESS_ICON: Record<BusinessId, LucideIcon> = {
  grocery: ShoppingBasket, building: BrickWall, electronics: Smartphone,
  fashion: Shirt, wholesale: Warehouse, general: Store,
};
const FEATURE_ICON: Record<Feature, LucideIcon> = {
  barcode: Barcode, expiry: CalendarClock, packs: Boxes, wholesale: Tags, credit: Wallet,
  delivery: Truck, imei: Hash, warranty: BadgeCheck, holds: PauseCircle, customers: Users,
};
const COLORS = ['#2563EB', '#059669', '#EA580C', '#DC2626', '#7C3AED', '#DB2777', '#0D9488', '#111827'];

const STEPS = [
  { key: 'welcome', title: 'Welcome', sub: 'Let’s set up your business. It takes a few minutes.', icon: Sparkles },
  { key: 'account', title: 'Your account', sub: 'You will be the first Manager.', icon: UserRound },
  { key: 'type', title: 'What do you sell?', sub: 'Pick one or more. We set up the system to match.', icon: Store },
  { key: 'business', title: 'Your business', sub: 'This shows on screens and receipts.', icon: ImagePlus },
  { key: 'catalog', title: 'Categories and units', sub: 'Change anything we suggested.', icon: Package },
  { key: 'features', title: 'Tools you need', sub: 'Switch on only what you will use.', icon: Boxes },
  { key: 'money', title: 'Payments and rules', sub: 'All amounts are in Ghana cedis (GH₵).', icon: CreditCard },
  { key: 'receipt', title: 'Your receipt', sub: 'See it change as you type.', icon: Receipt },
  { key: 'review', title: 'Ready to launch', sub: 'Check it, then finish.', icon: Rocket },
] as const;

const initial = {
  fullName: '', email: '',
  types: [] as BusinessId[],
  shopName: '', shopPhone: '', region: '', town: '', logo: '', brandColor: COLORS[0],
  categories: [] as string[], units: [] as UnitId[], features: [] as Feature[],
  paymentMethods: ['Cash', 'MoMo'], momoNetworks: ['MTN', 'Telecel', 'AirtelTigo'],
  taxPct: 0, lowStock: 5, workerDiscount: 0, managerDiscount: 50,
  header: '', footer: 'Thank you for buying from us!', orderPrefix: 'INV-',
};
type Data = typeof initial;
const DRAFT = 'onboarding-draft';

function loadDraft(): { data: Data; step: number } {
  try {
    const d = JSON.parse(sessionStorage.getItem(DRAFT) ?? '');
    // Password and setup code are never saved, so start again at the account step.
    return { data: { ...initial, ...d.data }, step: Math.min(d.step, 1) };
  } catch {
    return { data: initial, step: 0 };
  }
}

export default function Onboarding({ onDone }: { onDone: () => void }) {
  const [draft] = useState(loadDraft);
  const [data, setData] = useState<Data>(draft.data);
  const [step, setStep] = useState(draft.step);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const set = <K extends keyof Data>(k: K, v: Data[K]) => setData((d) => ({ ...d, [k]: v }));
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  useEffect(() => { applyBrand(data.brandColor); }, [data.brandColor]);
  useEffect(() => {
    try { sessionStorage.setItem(DRAFT, JSON.stringify({ data, step })); } catch { /* private mode */ }
  }, [data, step]);

  function pickType(id: BusinessId) {
    setData((d) => {
      const types = toggle(d.types, id);
      return { ...d, types, ...mergePresets(types) };
    });
  }

  function problem(): string {
    switch (STEPS[step].key) {
      case 'account':
        if (!code.trim()) return 'Enter the setup code.';
        if (!data.fullName.trim()) return 'Enter your full name.';
        if (!/^\S+@\S+\.\S+$/.test(data.email.trim())) return 'Enter a valid email.';
        if (password.length < 10) return 'Password needs at least 10 characters.';
        if (password !== confirm) return 'The two passwords do not match.';
        return '';
      case 'type': return data.types.length ? '' : 'Choose at least one.';
      case 'business':
        if (!data.shopName.trim()) return 'Enter your business name.';
        return ghPhone(data.shopPhone) ? '' : 'Enter a Ghana number, e.g. 024 123 4567.';
      case 'catalog':
        if (!data.categories.length) return 'Add at least one category.';
        return data.units.length ? '' : 'Choose at least one unit.';
      case 'money': return data.paymentMethods.length ? '' : 'Choose at least one payment method.';
      default: return '';
    }
  }

  async function next(e: React.FormEvent) {
    e.preventDefault();
    const p = problem();
    if (p) return setError(p);
    setError('');
    setBusy(true);
    try {
      if (STEPS[step].key === 'account') await postJSON('/api/setup/verify-code', { token: code.trim() });
      if (STEPS[step].key !== 'review') return setStep(step + 1);

      const salt = newSalt();
      await postJSON('/api/setup', {
        token: code.trim(),
        account: { fullName: data.fullName, email: data.email, salt, clientHash: await clientHash(password, salt) },
        business: {
          types: data.types, shopName: data.shopName, shopPhone: data.shopPhone,
          region: data.region, town: data.town, logo: data.logo, brandColor: data.brandColor,
        },
        categories: data.categories, units: data.units, features: data.features,
        sales: {
          paymentMethods: data.paymentMethods, momoNetworks: data.momoNetworks, taxPct: data.taxPct,
          lowStock: data.lowStock, workerDiscount: data.workerDiscount, managerDiscount: data.managerDiscount,
        },
        receipt: { header: data.header, footer: data.footer, orderPrefix: data.orderPrefix },
      });
      try { sessionStorage.removeItem(DRAFT); } catch { /* ignore */ }
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  // Code or password lost (page refresh)? Send the user back to type them again.
  useEffect(() => { if (step > 1 && !password && !done) setStep(1); }, [step, password, done]);

  if (done) return <Celebration name={data.shopName} onDone={onDone} />;
  const S = STEPS[step];
  const key = S.key;

  return (
    <div className="flex min-h-full items-stretch justify-center bg-canvas md:items-center md:p-6">
      <div className="grid w-full max-w-5xl overflow-hidden bg-white shadow-shell md:min-h-[640px] md:rounded-[32px] md:grid-cols-[360px_1fr]">
        <Side data={data} step={step} />

        <form onSubmit={next} noValidate className="flex min-w-0 flex-col p-6 md:p-10">
          <div className="flex gap-1.5" role="progressbar" aria-valuenow={step + 1} aria-valuemin={1} aria-valuemax={STEPS.length}>
            {STEPS.map((s, i) => (
              <span key={s.key} className={cn('h-1.5 flex-1 rounded-full transition-colors duration-500', i <= step ? 'bg-brand-600' : 'bg-gray-100')} />
            ))}
          </div>

          <div key={key} className="flex-1 animate-rise pt-8">
            <span className="grid h-12 w-12 animate-pop place-items-center rounded-2xl bg-brand-50 text-brand-600"><S.icon size={24} /></span>
            <p className="mt-4 text-xs font-semibold text-muted">Step {step + 1} of {STEPS.length}</p>
            <h1 className="text-2xl font-extrabold tracking-tight text-ink">{S.title}</h1>
            <p className="mt-1 text-sm text-muted">{S.sub}</p>

            <div className="mt-6 space-y-4">
              {key === 'welcome' && (
                <ul className="space-y-3">
                  {([[KeyRound, 'Have your setup code ready'], [Store, 'Tell us what you sell'], [Rocket, 'Start selling']] as const).map(([I, t], i) => (
                    <li key={t} className="flex animate-rise items-center gap-3 rounded-2xl bg-gray-50 p-4 text-sm font-semibold" style={{ animationDelay: `${150 + i * 120}ms` }}>
                      <I size={20} className="text-brand-600" /> {t}
                    </li>
                  ))}
                </ul>
              )}

              {key === 'account' && (
                <>
                  <Field label="Setup code" value={code} onChange={setCode} autoComplete="off" />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Full name" value={data.fullName} onChange={(v) => set('fullName', v)} autoComplete="name" />
                    <Field label="Email" type="email" value={data.email} onChange={(v) => set('email', v)} autoComplete="email" />
                    <Field label="Password (10+ characters)" type="password" value={password} onChange={setPassword} autoComplete="new-password" />
                    <Field label="Confirm password" type="password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
                  </div>
                </>
              )}

              {key === 'type' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {(Object.keys(PRESETS) as BusinessId[]).map((id, i) => (
                    <Choice key={id} on={data.types.includes(id)} onClick={() => pickType(id)} icon={BUSINESS_ICON[id]}
                      title={PRESETS[id].label} hint={PRESETS[id].blurb} delay={i * 60} />
                  ))}
                </div>
              )}

              {key === 'business' && (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Business name" value={data.shopName} onChange={(v) => set('shopName', v)} />
                    <Field label="Phone" type="tel" value={data.shopPhone} onChange={(v) => set('shopPhone', v)} placeholder="024 123 4567" />
                    <label className="block text-[13px] font-semibold text-ink">Region
                      <select value={data.region} onChange={(e) => set('region', e.target.value)} className={inputClass}>
                        <option value="">Choose…</option>
                        {GH_REGIONS.map((r) => <option key={r}>{r}</option>)}
                      </select>
                    </label>
                    <Field label="Town / area" value={data.town} onChange={(v) => set('town', v)} />
                  </div>
                  <LogoPicker value={data.logo} onChange={(v) => set('logo', v)} onError={setError} />
                  <div>
                    <p className="text-[13px] font-semibold text-ink">Brand colour</p>
                    <div className="mt-2 flex flex-wrap gap-3">
                      {COLORS.map((c) => (
                        <button key={c} type="button" aria-label={`Colour ${c}`} aria-pressed={data.brandColor === c} onClick={() => set('brandColor', c)}
                          className="grid h-10 w-10 place-items-center rounded-full text-white transition hover:scale-110" style={{ background: c }}>
                          {data.brandColor === c && <Check size={18} className="animate-pop" />}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {key === 'catalog' && (
                <>
                  <Chips items={data.categories} onChange={(v) => set('categories', v)} />
                  <p className="pt-2 text-[13px] font-semibold text-ink">How do you measure what you sell?</p>
                  <div className="flex flex-wrap gap-2">
                    {(Object.keys(UNITS) as UnitId[]).map((u) => (
                      <Pill key={u} on={data.units.includes(u)} onClick={() => set('units', toggle(data.units, u))}>{UNITS[u].label}</Pill>
                    ))}
                  </div>
                </>
              )}

              {key === 'features' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {(Object.keys(FEATURE_INFO) as Feature[]).map((f, i) => (
                    <Choice key={f} on={data.features.includes(f)} onClick={() => set('features', toggle(data.features, f))}
                      icon={FEATURE_ICON[f]} title={FEATURE_INFO[f].label} hint={FEATURE_INFO[f].hint} delay={i * 40} />
                  ))}
                </div>
              )}

              {key === 'money' && (
                <>
                  <p className="text-[13px] font-semibold text-ink">Payment methods</p>
                  <div className="flex flex-wrap gap-2">
                    {['Cash', 'MoMo', 'Card', 'Transfer'].map((m) => (
                      <Pill key={m} on={data.paymentMethods.includes(m)} onClick={() => set('paymentMethods', toggle(data.paymentMethods, m))}>{m}</Pill>
                    ))}
                  </div>
                  {data.paymentMethods.includes('MoMo') && (
                    <>
                      <p className="text-[13px] font-semibold text-ink">MoMo networks</p>
                      <div className="flex flex-wrap gap-2">
                        {['MTN', 'Telecel', 'AirtelTigo'].map((m) => (
                          <Pill key={m} on={data.momoNetworks.includes(m)} onClick={() => set('momoNetworks', toggle(data.momoNetworks, m))}>{m}</Pill>
                        ))}
                      </div>
                    </>
                  )}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Tax added to sales (%)" type="number" value={String(data.taxPct)} onChange={(v) => set('taxPct', Number(v))} />
                    <Field label="Warn me when stock is at" type="number" value={String(data.lowStock)} onChange={(v) => set('lowStock', Number(v))} />
                    <Field label="Worker’s highest discount (%)" type="number" value={String(data.workerDiscount)} onChange={(v) => set('workerDiscount', Number(v))} />
                    <Field label="Manager’s highest discount (%)" type="number" value={String(data.managerDiscount)} onChange={(v) => set('managerDiscount', Number(v))} />
                  </div>
                </>
              )}

              {key === 'receipt' && (
                <>
                  <Field label="Top line (optional)" value={data.header} onChange={(v) => set('header', v)} placeholder="Quality you can trust" />
                  <Field label="Bottom message" value={data.footer} onChange={(v) => set('footer', v)} />
                  <Field label="Receipt number prefix" value={data.orderPrefix} onChange={(v) => set('orderPrefix', v.toUpperCase().slice(0, 8))} />
                  <div className="md:hidden"><ReceiptPreview data={data} /></div>
                </>
              )}

              {key === 'review' && (
                <div className="space-y-2">
                  {([
                    ['Manager', `${data.fullName} · ${data.email}`, 1],
                    ['Business type', data.types.map((t) => PRESETS[t].label).join(', '), 2],
                    ['Business', [data.shopName, data.shopPhone, data.town, data.region].filter(Boolean).join(' · '), 3],
                    ['Categories', data.categories.join(', '), 4],
                    ['Units', data.units.map((u) => UNITS[u].label).join(', '), 4],
                    ['Tools', data.features.map((f) => FEATURE_INFO[f].label).join(', ') || 'None', 5],
                    ['Payments', data.paymentMethods.join(', '), 6],
                    ['Receipt', `${data.orderPrefix}00001 · ${data.footer}`, 7],
                  ] as const).map(([label, value, to]) => (
                    <div key={label} className="flex items-start gap-3 rounded-2xl bg-gray-50 p-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-bold uppercase text-muted">{label}</p>
                        <p className="break-words text-sm text-ink">{value}</p>
                      </div>
                      <button type="button" aria-label={`Edit ${label}`} onClick={() => { setError(''); setStep(to); }}
                        className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-brand-600 shadow-soft"><Pencil size={15} /></button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {error && <p role="alert" className="mt-4 animate-rise rounded-2xl bg-red-50 px-4 py-2.5 text-[13px] font-medium text-red-600">{error}</p>}

          <div className="mt-6 flex items-center justify-between gap-3">
            {step > 0 ? (
              <button type="button" onClick={() => { setError(''); setStep(step - 1); }} className="flex h-12 items-center gap-2 rounded-full bg-gray-100 px-5 text-sm font-bold text-ink">
                <ArrowLeft size={16} /> Back
              </button>
            ) : <span />}
            <button type="submit" disabled={busy} className="flex h-12 items-center gap-2 rounded-full bg-gradient-to-br from-brand-500 to-brand-700 px-7 text-sm font-bold text-white shadow-glow transition hover:scale-[1.03] active:scale-95 disabled:opacity-60">
              {busy && <Loader2 size={16} className="animate-spin" />}
              {key === 'welcome' ? 'Get started' : key === 'review' ? 'Launch my business' : 'Next'}
              {!busy && (key === 'review' ? <Rocket size={16} /> : <ArrowRight size={16} />)}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ---------- pieces ---------- */

const inputClass = 'mt-1.5 h-11 w-full rounded-2xl border border-gray-100 bg-gray-50 px-4 text-sm font-normal outline-none transition focus:border-brand-500 focus:bg-white focus:ring-4 focus:ring-brand-100';

function Field({ label, value, onChange, type = 'text', ...rest }: {
  label: string; value: string; onChange: (v: string) => void; type?: string; placeholder?: string; autoComplete?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <label className="relative block text-[13px] font-semibold text-ink">
      {label}
      <input {...rest} type={type === 'password' && show ? 'text' : type} min={type === 'number' ? 0 : undefined}
        value={value} onChange={(e) => onChange(e.target.value)} className={cn(inputClass, type === 'password' && 'pr-11')} />
      {type === 'password' && (
        <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute bottom-3 right-4 text-muted">
          {show ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      )}
    </label>
  );
}

function Choice({ on, onClick, icon: Icon, title, hint, delay }: {
  on: boolean; onClick: () => void; icon: LucideIcon; title: string; hint: string; delay: number;
}) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} style={{ animationDelay: `${delay}ms` }}
      className={cn('relative flex animate-rise items-center gap-3 rounded-2xl border-2 p-3 text-left transition hover:-translate-y-0.5 hover:shadow-soft',
        on ? 'border-brand-600 bg-brand-50' : 'border-gray-100 bg-white')}>
      <span className={cn('grid h-11 w-11 shrink-0 place-items-center rounded-xl transition', on ? 'bg-brand-600 text-white' : 'bg-gray-100 text-muted')}><Icon size={21} /></span>
      <span className="min-w-0 pr-5">
        <span className="block text-sm font-bold text-ink">{title}</span>
        <span className="block text-xs text-muted">{hint}</span>
      </span>
      {on && <Check size={16} className="absolute right-3 top-3 animate-pop text-brand-600" />}
    </button>
  );
}

function Pill({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={cn('h-9 rounded-full px-4 text-[13px] font-semibold transition active:scale-95', on ? 'bg-brand-600 text-white' : 'bg-gray-100 text-ink')}>
      {children}
    </button>
  );
}

function Chips({ items, onChange }: { items: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState('');
  const add = () => {
    const v = text.trim();
    if (v && !items.some((x) => x.toLowerCase() === v.toLowerCase())) onChange([...items, v]);
    setText('');
  };
  return (
    <div>
      <div className="flex gap-2">
        <input value={text} onChange={(e) => setText(e.target.value)} aria-label="New category" placeholder="Add a category"
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} className={cn(inputClass, 'mt-0')} />
        <button type="button" onClick={add} aria-label="Add category" className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-ink text-white"><Plus size={18} /></button>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {items.map((c) => (
          <span key={c} className="flex animate-pop items-center gap-1.5 rounded-full bg-brand-50 py-1.5 pl-3.5 pr-2 text-[13px] font-semibold text-brand-700">
            {c}
            <button type="button" aria-label={`Remove ${c}`} onClick={() => onChange(items.filter((x) => x !== c))}><X size={14} /></button>
          </span>
        ))}
      </div>
    </div>
  );
}

function LogoPicker({ value, onChange, onError }: { value: string; onChange: (v: string) => void; onError: (m: string) => void }) {
  function pick(file?: File) {
    if (!file) return;
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, 256 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      const out = canvas.toDataURL('image/webp', 0.85);
      if (out.length > 150_000) onError('That image is too detailed. Try a simpler logo.');
      else { onError(''); onChange(out); }
    };
    img.onerror = () => onError('That file is not an image.');
    img.src = url;
  }
  return (
    <div className="flex items-center gap-4">
      <label className="flex flex-1 cursor-pointer items-center gap-3 rounded-2xl border-2 border-dashed border-gray-200 p-4 text-sm font-semibold text-ink hover:border-brand-500">
        {value ? <img src={value} alt="Your logo" className="h-12 w-12 animate-pop rounded-xl object-contain" /> : <ImagePlus size={28} className="text-brand-600" />}
        {value ? 'Change logo' : 'Upload your logo (optional)'}
        <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
      </label>
      {value && <button type="button" onClick={() => onChange('')} className="text-xs font-bold text-red-600">Remove</button>}
    </div>
  );
}

/** Left panel: a live picture of the shop being built. */
function Side({ data, step }: { data: Data; step: number }) {
  const icons = data.types.length ? data.types.map((t) => BUSINESS_ICON[t]) : [ShoppingBasket, BrickWall, Smartphone, Shirt];
  return (
    <aside className="relative hidden flex-col justify-between gap-6 overflow-hidden bg-gradient-to-br from-brand-600 to-brand-700 p-8 text-white md:flex">
      <div className="absolute -right-20 -top-20 h-64 w-64 animate-float rounded-full bg-white/10" />
      <div className="absolute -bottom-24 -left-16 h-72 w-72 animate-float rounded-full bg-white/10" style={{ animationDelay: '-2.5s' }} />
      <div className="relative flex items-center gap-3">
        <span className="grid h-12 w-12 place-items-center overflow-hidden rounded-2xl bg-white text-brand-600">
          {data.logo ? <img src={data.logo} alt="" className="h-full w-full object-contain" /> : <Store size={24} />}
        </span>
        <span className="min-w-0 truncate text-lg font-extrabold">{data.shopName || 'Your business'}</span>
      </div>

      {step >= 7 ? (
        <div className="relative animate-rise"><ReceiptPreview data={data} /></div>
      ) : (
        <div className={cn('relative grid gap-4', icons.length > 1 ? 'grid-cols-2' : 'mx-auto w-44 grid-cols-1')}>
          {icons.slice(0, 4).map((I, i) => (
            <span key={i} className="grid aspect-square animate-float place-items-center rounded-3xl bg-white/15 backdrop-blur" style={{ animationDelay: `${-i * 1.1}s` }}>
              <I size={44} strokeWidth={1.5} />
            </span>
          ))}
        </div>
      )}

      <p className="relative text-sm font-medium text-white/80">
        {data.features.length ? `${data.features.length} tools ready · ${data.categories.length} categories` : 'One system for every shop in Ghana.'}
      </p>
    </aside>
  );
}

function ReceiptPreview({ data }: { data: Data }) {
  return (
    <div className="rounded-2xl bg-white p-5 text-center font-mono text-xs text-ink shadow-shell">
      {data.logo && <img src={data.logo} alt="" className="mx-auto mb-2 h-10 object-contain" />}
      <p className="text-sm font-bold">{data.shopName || 'Your business'}</p>
      <p>{[data.town, data.region].filter(Boolean).join(', ')}</p>
      <p>{data.shopPhone}</p>
      {data.header && <p className="mt-1">{data.header}</p>}
      <p className="my-2 border-t border-dashed border-gray-300 pt-2">{data.orderPrefix}00001</p>
      <p className="flex justify-between"><span>Sample item × 2</span><span>GH₵20.00</span></p>
      <p className="mt-1 flex justify-between font-bold"><span>TOTAL</span><span>GH₵{(20 * (1 + data.taxPct / 100)).toFixed(2)}</span></p>
      <p className="mt-3 border-t border-dashed border-gray-300 pt-2">{data.footer}</p>
    </div>
  );
}

function Celebration({ name, onDone }: { name: string; onDone: () => void }) {
  return (
    <div className="relative grid min-h-full place-items-center overflow-hidden bg-canvas p-6 text-center">
      {Array.from({ length: 40 }, (_, i) => (
        <span key={i} aria-hidden className="pointer-events-none absolute top-0 h-3 w-2 animate-fall rounded-sm"
          style={{ left: `${(i * 37) % 100}%`, background: COLORS[i % COLORS.length], animationDelay: `${(i % 10) * 0.12}s` }} />
      ))}
      <div className="animate-pop rounded-[32px] bg-white p-10 shadow-shell">
        <span className="mx-auto grid h-20 w-20 place-items-center rounded-full bg-brand-50 text-brand-600"><PartyPopper size={40} /></span>
        <h1 className="mt-5 text-2xl font-extrabold text-ink">{name} is ready!</h1>
        <p className="mt-2 max-w-sm text-sm text-muted">Next, add your products. Then add your workers in Settings.</p>
        <button onClick={onDone} className="mt-6 h-12 rounded-full bg-gradient-to-br from-brand-500 to-brand-700 px-8 text-sm font-bold text-white shadow-glow">Enter my system</button>
      </div>
    </div>
  );
}
