# Onboarding and "one system for every shop"

Instructions for your AI coder (Opencode or similar). Do the parts **in order**. Do not redesign code that is given in full.

## What you get

- `/signup`: a 9-step onboarding that creates the first Manager, open only while there are no users
- `/login`: the default page for everyone else
- The business type (grocery, building materials, phones, clothing, wholesale, general) sets the starting categories, units and tools. The Manager can change them before finishing.
- The shop's own name, logo and colour across the system
- Server support for kg/metres, cartons, wholesale prices, credit, delivery, expiry and warranty

| Part | What | State |
|---|---|---|
| 1 to 4 | Database, new files, changes to your code, names | Builds, and was tested |
| 5 | Deploy | Instructions |
| 6 | Product form, till and receipt for the new features | **Snippets to wire in. Not yet run in your screens.** |
| 7 | Pesewas (GH₵2.50) | Instructions, not run |

**Do not give the system to a shop until Parts 6 and 7 are done.** Onboarding offers tools whose screens are finished only in Part 6.

Tested means: the project builds; the server was run against a local SQLite database (setup, a bulk and carton sale on credit with delivery, debt payment, refund); and the onboarding was clicked through in a browser. It was not tested on Cloudflare or Turso.

## Bugs in the current project, fixed by Part 3

1. The app goes blank after sign-in (`CartProvider` is missing).
2. Sign-in check `/api/auth/me` does not read the session.
3. Adding a product returns an error.
4. Editing part of a product fails.
5. Saving settings, editing and deleting fail (wrong request method).
6. Customer records can be read without signing in.
7. "Reset password" on a Worker changes the Manager's own password.
8. Logout does not delete the session.

## Part 1: database

Run **once**. Use a new, empty database to see the onboarding, because it is hidden as soon as any user exists.

```bash
turso db create shop
turso db shell shop < migrations/0001_init.sql
turso db shell shop < migrations/0002_business.sql
```

### `migrations/0002_business.sql`

```sql
-- Run ONCE, after 0001_init.sql. Quantities are stored in "base units":
-- pieces for counted goods, grams/ml/mm for measured goods (qty_scale = 1000).
ALTER TABLE products ADD COLUMN unit TEXT NOT NULL DEFAULT 'piece';
ALTER TABLE products ADD COLUMN qty_scale INTEGER NOT NULL DEFAULT 1;
ALTER TABLE products ADD COLUMN wholesale_price INTEGER;
ALTER TABLE products ADD COLUMN wholesale_min_qty INTEGER;
ALTER TABLE products ADD COLUMN expiry_date TEXT;
ALTER TABLE products ADD COLUMN warranty_months INTEGER;

CREATE TABLE product_packs (
  id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  name TEXT NOT NULL, size INTEGER NOT NULL CHECK (size > 0), price INTEGER NOT NULL CHECK (price >= 0));

ALTER TABLE order_items ADD COLUMN unit_name TEXT NOT NULL DEFAULT 'piece';
ALTER TABLE order_items ADD COLUMN qty_scale INTEGER NOT NULL DEFAULT 1;

ALTER TABLE orders ADD COLUMN balance_due INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN delivery_address TEXT;
ALTER TABLE orders ADD COLUMN delivery_fee INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN delivery_status TEXT;

CREATE TABLE debt_payments (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), amount INTEGER NOT NULL CHECK (amount > 0),
  method TEXT NOT NULL, reference TEXT, user_id INTEGER NOT NULL, created_at TEXT NOT NULL);

INSERT OR IGNORE INTO settings (key, value) VALUES
  ('businessTypes','[]'), ('units','["piece"]'), ('region',''), ('town','');
```

## Part 2: new files

Create each file exactly as shown.

### `shared/business.ts`

```ts
// One source of truth, used by BOTH the browser and the Worker.
export type Feature =
  | 'barcode' | 'expiry' | 'packs' | 'wholesale' | 'credit'
  | 'delivery' | 'imei' | 'warranty' | 'holds' | 'customers';

export type BusinessId = 'grocery' | 'building' | 'electronics' | 'fashion' | 'wholesale' | 'general';

export const FEATURE_INFO: Record<Feature, { label: string; hint: string }> = {
  barcode:   { label: 'Barcode scanning', hint: 'Scan items at the till' },
  expiry:    { label: 'Expiry dates', hint: 'Warn before goods go bad' },
  packs:     { label: 'Cartons and packs', hint: 'Sell a carton or single pieces' },
  wholesale: { label: 'Wholesale prices', hint: 'Cheaper from a set quantity' },
  credit:    { label: 'Credit sales', hint: 'Track who owes you' },
  delivery:  { label: 'Delivery', hint: 'Address, fee and delivery status' },
  imei:      { label: 'Serial / IMEI numbers', hint: 'Track each single item' },
  warranty:  { label: 'Warranty', hint: 'Warranty period per product' },
  holds:     { label: 'Held carts', hint: 'Park a sale and serve the next person' },
  customers: { label: 'Customer list', hint: 'Save names and phone numbers' },
};

export const UNITS = {
  piece:  { label: 'Piece', scale: 1 },
  pack:   { label: 'Pack', scale: 1 },
  box:    { label: 'Box', scale: 1 },
  bag:    { label: 'Bag', scale: 1 },
  bottle: { label: 'Bottle', scale: 1 },
  sheet:  { label: 'Sheet', scale: 1 },
  pair:   { label: 'Pair', scale: 1 },
  trip:   { label: 'Trip', scale: 1 },
  kg:     { label: 'Kilogram (kg)', scale: 1000 },
  litre:  { label: 'Litre', scale: 1000 },
  metre:  { label: 'Metre', scale: 1000 },
  yard:   { label: 'Yard', scale: 1000 },
} as const;
export type UnitId = keyof typeof UNITS;

export type Preset = {
  label: string; blurb: string;
  categories: string[]; units: UnitId[]; features: Feature[];
};

export const PRESETS: Record<BusinessId, Preset> = {
  grocery: {
    label: 'Grocery / Provisions', blurb: 'Food, drinks, household goods',
    categories: ['Drinks', 'Rice & Grains', 'Canned Food', 'Dairy', 'Toiletries', 'Household'],
    units: ['piece', 'pack', 'bottle', 'bag', 'kg', 'litre'],
    features: ['barcode', 'expiry', 'packs', 'wholesale', 'holds', 'customers'],
  },
  building: {
    label: 'Building materials', blurb: 'Cement, iron rods, roofing, tools',
    categories: ['Cement', 'Iron Rods', 'Roofing', 'Plumbing', 'Electricals', 'Paint', 'Sand & Stones'],
    units: ['bag', 'piece', 'sheet', 'metre', 'trip', 'kg'],
    features: ['wholesale', 'credit', 'delivery', 'holds', 'customers'],
  },
  electronics: {
    label: 'Phones & Electronics', blurb: 'Phones, appliances, accessories',
    categories: ['Phones', 'Accessories', 'TVs', 'Appliances', 'Computers'],
    units: ['piece', 'box', 'pack'],
    features: ['barcode', 'imei', 'warranty', 'holds', 'customers'],
  },
  fashion: {
    label: 'Clothing & Beauty', blurb: 'Clothes, shoes, cosmetics',
    categories: ['Men', 'Women', 'Children', 'Shoes', 'Bags', 'Cosmetics'],
    units: ['piece', 'pair', 'pack', 'yard'],
    features: ['barcode', 'holds', 'customers'],
  },
  wholesale: {
    label: 'Wholesale / Distributor', blurb: 'Bulk supply to other shops',
    categories: ['Drinks', 'Food', 'Toiletries', 'General Goods'],
    units: ['box', 'pack', 'bag', 'piece'],
    features: ['barcode', 'expiry', 'packs', 'wholesale', 'credit', 'delivery', 'customers'],
  },
  general: {
    label: 'General / Other', blurb: 'Start simple and add as you go',
    categories: ['General'],
    units: ['piece', 'pack', 'box'],
    features: ['holds', 'customers'],
  },
};

export function mergePresets(ids: BusinessId[]) {
  const uniq = <T,>(a: T[]) => [...new Set(a)];
  const list = ids.map((id) => PRESETS[id]);
  return {
    categories: uniq(list.flatMap((p) => p.categories)),
    units: uniq(list.flatMap((p) => p.units)),
    features: uniq(list.flatMap((p) => p.features)),
  };
}

export const GH_REGIONS = ['Ahafo', 'Ashanti', 'Bono', 'Bono East', 'Central', 'Eastern', 'Greater Accra',
  'North East', 'Northern', 'Oti', 'Savannah', 'Upper East', 'Upper West', 'Volta', 'Western', 'Western North'];

/** 024 123 4567 or +233241234567 -> +233241234567, otherwise null. */
export function ghPhone(raw: string): string | null {
  const m = /^(?:\+233|233|0)(\d{9})$/.exec(raw.replace(/[\s()-]/g, ''));
  return m ? `+233${m[1]}` : null;
}
```

### `worker/setup.ts`

```ts
import type { Context } from 'hono';
import { hmac, now, same, startSession, type App } from './auth';
import { PRESETS, UNITS, FEATURE_INFO, ghPhone, type BusinessId } from '../shared/business';

type SetupBody = {
  token: string;
  account: { fullName: string; email: string; salt: string; clientHash: string };
  business: { types: BusinessId[]; shopName: string; shopPhone: string; region: string; town: string; logo: string; brandColor: string };
  categories: string[]; units: string[]; features: string[];
  sales: { paymentMethods: string[]; momoNetworks: string[]; taxPct: number; lowStock: number; workerDiscount: number; managerDiscount: number };
  receipt: { header: string; footer: string; orderPrefix: string };
};

/** Max 5 wrong setup codes per IP in 15 minutes. */
async function checkCode(c: Context<App>, token: string): Promise<Response | null> {
  const db = c.get('db');
  const key = `setup|${c.req.header('CF-Connecting-IP') ?? ''}`;
  const since = new Date(Date.now() - 15 * 60_000).toISOString();
  const tries = await db.execute({ sql: 'SELECT COUNT(*) n FROM login_attempts WHERE key = ? AND at > ?', args: [key, since] });
  if (Number(tries.rows[0].n) >= 5) return c.json({ error: 'Too many wrong codes. Wait 15 minutes.' }, 429);
  if (!c.env.SETUP_TOKEN || !same(token ?? '', c.env.SETUP_TOKEN)) {
    await db.execute({ sql: 'INSERT INTO login_attempts VALUES (?,?)', args: [key, now()] });
    return c.json({ error: 'Wrong setup code' }, 403);
  }
  return null;
}

const hasUsers = async (c: Context<App>) =>
  Number((await c.get('db').execute('SELECT EXISTS(SELECT 1 FROM users) AS done')).rows[0].done) === 1;

export async function verifyCode(c: Context<App>) {
  if (await hasUsers(c)) return c.json({ error: 'Already set up' }, 409);
  const { token } = await c.req.json<{ token: string }>();
  return (await checkCode(c, token)) ?? c.json({ ok: true });
}

export async function completeSetup(c: Context<App>) {
  const b = await c.req.json<SetupBody>();
  const bad = await checkCode(c, b.token);
  if (bad) return bad;

  // Never trust the browser: validate everything again.
  const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
  const list = (v: unknown, max = 40) => [...new Set((Array.isArray(v) ? v : []).map((x) => text(x, 40)).filter(Boolean))].slice(0, max);
  const num = (v: unknown, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number(v) || 0));

  const email = text(b.account?.email, 120).toLowerCase();
  const fullName = text(b.account?.fullName, 80);
  const shopName = text(b.business?.shopName, 80);
  const phone = ghPhone(b.business?.shopPhone ?? '');
  const types = list(b.business?.types).filter((t) => t in PRESETS);
  if (!fullName || !/^\S+@\S+\.\S+$/.test(email)) return c.json({ error: 'Check your name and email' }, 400);
  if (!/^[0-9a-f]{32}$/.test(b.account.salt ?? '') || !/^[0-9a-f]{64}$/.test(b.account.clientHash ?? '')) return c.json({ error: 'Bad password data' }, 400);
  if (!shopName || !phone || !types.length) return c.json({ error: 'Business name, Ghana phone and business type are required' }, 400);

  const logo = String(b.business.logo ?? '');
  if (logo && (!/^data:image\/(png|jpeg|webp);base64,/.test(logo) || logo.length > 150_000)) return c.json({ error: 'Logo is too large' }, 400);
  const color = /^#[0-9a-fA-F]{6}$/.test(b.business.brandColor) ? b.business.brandColor : '#2563EB';

  const units = list(b.units).filter((u) => u in UNITS);
  const picked = new Set(list(b.features).filter((f) => f in FEATURE_INFO));
  const features = Object.fromEntries(Object.keys(FEATURE_INFO).map((f) => [f, picked.has(f)]));
  const methods = list(b.sales?.paymentMethods).filter((m) => ['Cash', 'MoMo', 'Card', 'Transfer'].includes(m));
  const categories = list(b.categories);

  const settings: Record<string, string> = {
    businessTypes: JSON.stringify(types),
    shopName, shopPhone: phone, brandColor: color, logo, currency: 'GHS',
    region: text(b.business.region, 40), town: text(b.business.town, 60),
    shopAddress: [text(b.business.town, 60), text(b.business.region, 40)].filter(Boolean).join(', '),
    units: JSON.stringify(units.length ? units : ['piece']),
    features: JSON.stringify(features),
    paymentMethods: JSON.stringify(methods.length ? methods : ['Cash']),
    momoNetworks: JSON.stringify(list(b.sales?.momoNetworks)),
    defaultTaxPct: String(num(b.sales?.taxPct, 0, 50)),
    defaultLowStock: String(num(b.sales?.lowStock, 0, 10_000)),
    'maxDiscountPct.Worker': String(num(b.sales?.workerDiscount, 0, 90)),
    'maxDiscountPct.Manager': String(num(b.sales?.managerDiscount, 0, 90)),
    receiptHeader: text(b.receipt?.header, 120),
    receiptFooter: text(b.receipt?.footer, 160),
    orderPrefix: text(b.receipt?.orderPrefix, 8) || 'INV-',
  };

  const passwordHash = await hmac(c.env.PEPPER, b.account.clientHash);
  // One transaction: the whole setup is saved, or none of it.
  const tx = await c.get('db').transaction('write');
  let userId: number;
  try {
    const r = await tx.execute({
      sql: `INSERT INTO users (email, full_name, role, salt, password_hash, created_at)
            SELECT ?, ?, 'Manager', ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM users) RETURNING id`,
      args: [email, fullName, b.account.salt, passwordHash, now()],
    });
    if (!r.rows[0]) return c.json({ error: 'Already set up' }, 409);
    userId = Number(r.rows[0].id);
    for (const [key, value] of Object.entries(settings)) {
      await tx.execute({ sql: 'INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', args: [key, value] });
    }
    for (const [i, name] of categories.entries()) {
      await tx.execute({ sql: 'INSERT OR IGNORE INTO categories (name, sort) VALUES (?,?)', args: [name, i] });
    }
    await tx.commit();
  } finally {
    tx.close();
  }
  await startSession(c, userId);
  return c.json({ ok: true });
}
```

### `src/store/ConfigContext.tsx`

```tsx
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { getJSON } from '../lib/api';
import { applyBrand } from '../lib/theme';
import type { BusinessId, Feature, UnitId } from '../../shared/business';

export type ShopConfig = {
  needsSetup: boolean; shopName: string; logo: string; brandColor: string;
  businessTypes: BusinessId[]; units: UnitId[]; features: Partial<Record<Feature, boolean>>;
};

type Value = ShopConfig & { has: (f: Feature) => boolean; reload: () => Promise<void> };
const ConfigContext = createContext<Value | null>(null);

export function ConfigProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<ShopConfig | null>(null);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    try {
      const c = (await getJSON('/api/public')) as ShopConfig;
      applyBrand(c.brandColor);
      document.title = c.shopName || 'Set up your business';
      setConfig(c);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reach the server');
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  if (error) return <div className="grid h-screen place-items-center bg-canvas font-semibold text-red-500">{error}</div>;
  if (!config) return <div className="grid h-screen place-items-center bg-canvas text-sm text-muted">Loading…</div>;
  const has = (f: Feature) => config.features[f] === true;
  return <ConfigContext.Provider value={{ ...config, has, reload }}>{children}</ConfigContext.Provider>;
}

export function useConfig() {
  const v = useContext(ConfigContext);
  if (!v) throw new Error('useConfig must be used inside ConfigProvider');
  return v;
}
```

### `src/lib/theme.ts`

```ts
/** Turn one hex colour into the whole brand palette (Tailwind reads these variables). */
export function applyBrand(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const mix = (to: number, t: number) => rgb.map((v) => Math.round(v + (to - v) * t)).join(' ');
  const shades: Record<string, string> = {
    50: mix(255, 0.93), 100: mix(255, 0.85), 200: mix(255, 0.65),
    500: mix(255, 0.1), 600: mix(0, 0), 700: mix(0, 0.18),
  };
  for (const [k, v] of Object.entries(shades)) document.documentElement.style.setProperty(`--brand-${k}`, v);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', hex);
}
```

### `src/lib/qty.ts`

```ts
import { UNITS, type UnitId } from '../../shared/business';

export const scaleOf = (unit: string) => UNITS[unit as UnitId]?.scale ?? 1;
/** What the person types (2.5 kg) -> what is stored (2500). */
export const toBase = (typed: string | number, unit: string) => Math.round((Number(typed) || 0) * scaleOf(unit));
/** 2500, 'kg' -> "2.5 kg" */
export const showQty = (base: number, unit: string, scale = scaleOf(unit)) =>
  `${(base / scale).toLocaleString('en-GH', { maximumFractionDigits: 3 })} ${unit}`;
```

### `src/components/Brand.tsx`

```tsx
import { Store } from 'lucide-react';
import { useConfig } from '../store/ConfigContext';

/** The shop's own logo and name. Use it wherever "SellPilot" appeared. */
export function Brand({ light = false }: { light?: boolean }) {
  const { shopName, logo } = useConfig();
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-xl bg-brand-50 text-brand-600">
        {logo ? <img src={logo} alt="" className="h-full w-full object-contain" /> : <Store size={18} />}
      </span>
      <span className={`max-w-[180px] truncate text-lg font-extrabold ${light ? 'text-white' : 'text-ink'}`}>{shopName}</span>
    </span>
  );
}
```

### `src/features/onboarding/Onboarding.tsx`

```tsx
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
```

### `src/features/shop/ProductExtras.tsx`

```tsx
import { Plus, Trash2 } from 'lucide-react';
import { UNITS, type UnitId } from '../../../shared/business';
import { useConfig } from '../../store/ConfigContext';
import { scaleOf, toBase } from '../../lib/qty';

export type Extras = {
  unit: UnitId; wholesalePrice: string; wholesaleMin: string; expiryDate: string; warrantyMonths: string;
  packs: { name: string; size: string; price: string }[];
};
export const emptyExtras = (unit: UnitId = 'piece'): Extras =>
  ({ unit, wholesalePrice: '', wholesaleMin: '', expiryDate: '', warrantyMonths: '', packs: [] });

/** The body for PUT /api/products/:id/extras. Only switched-on features are sent. */
export const extrasBody = (e: Extras) => ({
  unit: e.unit,
  wholesalePrice: e.wholesalePrice ? Number(e.wholesalePrice) : null,
  wholesaleMinQty: e.wholesaleMin ? toBase(e.wholesaleMin, e.unit) : null,
  expiryDate: e.expiryDate || null,
  warrantyMonths: e.warrantyMonths ? Number(e.warrantyMonths) : null,
  packs: e.packs.filter((p) => p.name && Number(p.size) > 0).map((p) => ({ name: p.name, size: toBase(p.size, e.unit), price: Number(p.price) || 0 })),
});

const input = 'mt-1 h-10 w-full rounded-2xl bg-gray-50 px-4 text-[13px] outline-none focus:ring-2 focus:ring-brand-100';
const label = 'block text-xs font-semibold text-ink';

export function ProductExtras({ value, onChange }: { value: Extras; onChange: (v: Extras) => void }) {
  const { units, has } = useConfig();
  const set = <K extends keyof Extras>(k: K, v: Extras[K]) => onChange({ ...value, [k]: v });
  const pack = (i: number, k: 'name' | 'size' | 'price', v: string) => set('packs', value.packs.map((p, j) => (j === i ? { ...p, [k]: v } : p)));

  return (
    <div className="space-y-4">
      <label className={label}>Sold by
        <select className={input} value={value.unit} onChange={(e) => set('unit', e.target.value as UnitId)}>
          {units.map((u) => <option key={u} value={u}>{UNITS[u].label}</option>)}
        </select>
        {scaleOf(value.unit) > 1 && <span className="mt-1 block font-normal text-muted">Decimals allowed, e.g. 2.5</span>}
      </label>
      {has('wholesale') && (
        <div className="grid grid-cols-2 gap-3">
          <label className={label}>Wholesale price<input type="number" min="0" className={input} value={value.wholesalePrice} onChange={(e) => set('wholesalePrice', e.target.value)} /></label>
          <label className={label}>From quantity<input type="number" min="0" className={input} value={value.wholesaleMin} onChange={(e) => set('wholesaleMin', e.target.value)} /></label>
        </div>
      )}
      {has('expiry') && <label className={label}>Expiry date<input type="date" className={input} value={value.expiryDate} onChange={(e) => set('expiryDate', e.target.value)} /></label>}
      {has('warranty') && <label className={label}>Warranty (months)<input type="number" min="0" className={input} value={value.warrantyMonths} onChange={(e) => set('warrantyMonths', e.target.value)} /></label>}
      {has('packs') && (
        <div>
          <p className={label}>Cartons / packs</p>
          {value.packs.map((p, i) => (
            <div key={i} className="mt-2 flex gap-2">
              <input aria-label="Pack name" placeholder="Carton" className={input} value={p.name} onChange={(e) => pack(i, 'name', e.target.value)} />
              <input aria-label="Quantity inside" placeholder="24" type="number" className={input} value={p.size} onChange={(e) => pack(i, 'size', e.target.value)} />
              <input aria-label="Pack price" placeholder="Price" type="number" className={input} value={p.price} onChange={(e) => pack(i, 'price', e.target.value)} />
              <button type="button" aria-label="Remove pack" onClick={() => set('packs', value.packs.filter((_, j) => j !== i))} className="mt-1 text-red-600"><Trash2 size={16} /></button>
            </div>
          ))}
          <button type="button" onClick={() => set('packs', [...value.packs, { name: '', size: '', price: '' }])} className="mt-2 flex items-center gap-1 text-xs font-bold text-brand-600"><Plus size={14} /> Add pack</button>
        </div>
      )}
    </div>
  );
}
```

### `src/features/shop/SaleOptions.tsx`

```tsx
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
```

### `src/features/shop/Debts.tsx`

```tsx
import { Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { useMutation, useQuery } from '../../lib/useQuery';
import { money } from '../../lib/utils';

type Debt = { id: number; order_number: string; customer_name: string; customer_phone: string; total: number; balance_due: number };

export default function Debts() {
  const { data, refetch } = useQuery<Debt[]>('/api/debts');
  const { run, busy, error } = useMutation();

  async function pay(d: Debt) {
    const amount = Math.round(Number(window.prompt(`How much is ${d.customer_name} paying?`, String(d.balance_due))));
    if (!amount) return;
    if (await run(`/api/orders/${d.id}/pay-debt`, { amount, method: 'Cash' })) { toast.success('Payment saved'); refetch(); }
  }

  return (
    <div className="space-y-3">
      <h1 className="text-[22px] font-bold text-ink">Who owes us</h1>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {data?.length === 0 && <p className="rounded-2xl bg-white p-8 text-center text-muted">Nobody owes anything.</p>}
      {data?.map((d) => (
        <div key={d.id} className="flex flex-wrap items-center gap-3 rounded-2xl bg-white p-4 shadow-soft">
          <Wallet className="text-brand-600" />
          <div className="min-w-0 flex-1">
            <p className="font-bold text-ink">{d.customer_name}</p>
            <p className="text-xs text-muted">{d.customer_phone} · {d.order_number}</p>
          </div>
          <p className="font-extrabold text-ink">{money(d.balance_due)}</p>
          <button disabled={busy} onClick={() => void pay(d)} className="h-9 rounded-full bg-ink px-4 text-xs font-bold text-white">Record payment</button>
        </div>
      ))}
    </div>
  );
}
```

## Part 3: changes to existing files

First swap the fixed orange for the shop's colour. Run this once from the project folder:

```bash
grep -rlE "#FF7A00" src | xargs sed -i 's/from-\[#FF7A00\] to-\[#FF4D00\]/from-brand-500 to-brand-700/g'
```

Then save the block below as `changes.diff` in the project folder and run `git apply changes.diff` (run `git init` first if the folder is not a repository). If it does not apply because your code has changed since, make the same edits by hand.

````diff
--- a/worker/index.ts
+++ b/worker/index.ts
@@ -1,7 +1,9 @@
 import { Hono } from 'hono';
 import { getCookie, setCookie } from 'hono/cookie';
-import { hmac, now, same, startSession, withDb, type App } from './auth';
+import { hmac, now, same, sha256, startSession, withDb, type App } from './auth';
 import { checkout } from './checkout';
+import { completeSetup, verifyCode } from './setup';
+import { UNITS, type UnitId } from '../shared/business';
 import { requireRole } from './auth';
 
 const app = new Hono<App>().basePath('/api');
@@ -20,23 +22,12 @@
   const r = await c.get('db').execute('SELECT EXISTS(SELECT 1 FROM users) AS done');
   return c.json({ needsSetup: !Number(r.rows[0].done) });
 });
-
-app.post('/setup', async (c) => {
-  const b = await c.req.json<{ token: string; fullName: string; email: string; salt: string; clientHash: string }>();
-  if (!c.env.SETUP_TOKEN || !same(b.token ?? '', c.env.SETUP_TOKEN)) return c.json({ error: 'Wrong setup code' }, 403);
-  const r = await c.get('db').execute({
-    sql: `INSERT INTO users (email, full_name, role, salt, password_hash, created_at)
-          SELECT ?, ?, 'Manager', ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM users) RETURNING id`,
-    args: [b.email.trim().toLowerCase(), b.fullName.trim(), b.salt, await hmac(c.env.PEPPER, b.clientHash), now()],
-  });
-  if (!r.rows[0]) return c.json({ error: 'Already set up' }, 409);
-  await startSession(c, Number(r.rows[0].id));
-  return c.json({ ok: true });
-});
+app.post('/setup/verify-code', verifyCode);
+app.post('/setup', completeSetup);
 
 /* ---------- auth ---------- */
 
-app.get('/auth/me', async (c) => {
+app.get('/auth/me', requireRole('Manager', 'Worker'), async (c) => {
   const user = c.get('user');
   const r = await c.get('db').execute({ sql: 'SELECT id, full_name, role, email FROM users WHERE id = ?', args: [user.id] });
   const row = r.rows[0];
@@ -46,7 +37,7 @@
 app.post('/auth/logout', async (c) => {
   const cookie = getCookie(c, 'sp');
   if (cookie) {
-    await c.get('db').execute({ sql: 'DELETE FROM sessions WHERE token_hash = ?', args: [await hmac(c.env.PEPPER, cookie)] });
+    await c.get('db').execute({ sql: 'DELETE FROM sessions WHERE token_hash = ?', args: [await sha256(cookie)] });
   }
   setCookie(c, 'sp', '', { path: '/', maxAge: 0 });
   return c.json({ ok: true });
@@ -98,9 +89,17 @@
 /* ---------- public ---------- */
 
 app.get('/public', async (c) => {
-  const r = await c.get('db').execute("SELECT key, value FROM settings WHERE key IN ('shopName','logo','brandColor','currency')");
-  const s = new Map(r.rows.map((row) => [String(row.key), String(row.value)]));
-  return c.json({ shopName: s.get('shopName') ?? '', logo: s.get('logo') ?? '', brandColor: s.get('brandColor') ?? '#FF4D00', currency: s.get('currency') ?? 'GHS' });
+  const [rows, users] = await c.get('db').batch([
+    "SELECT key, value FROM settings WHERE key IN ('shopName','logo','brandColor','businessTypes','units','features')",
+    'SELECT EXISTS(SELECT 1 FROM users) AS done',
+  ], 'read');
+  const s = new Map(rows.rows.map((row) => [String(row.key), String(row.value)]));
+  const json = (k: string, fallback: unknown) => { try { return JSON.parse(s.get(k) ?? ''); } catch { return fallback; } };
+  return c.json({
+    needsSetup: !Number(users.rows[0].done),
+    shopName: s.get('shopName') ?? '', logo: s.get('logo') ?? '', brandColor: s.get('brandColor') || '#2563EB',
+    businessTypes: json('businessTypes', []), units: json('units', ['piece']), features: json('features', {}),
+  });
 });
 
 /* ---------- settings ---------- */
@@ -129,6 +128,7 @@
 
 app.post('/users', requireRole('Manager'), async (c) => {
   const b = await c.req.json<{ fullName: string; email: string; role: 'Manager' | 'Worker'; salt: string; clientHash: string }>();
+  if (b.role !== 'Manager' && b.role !== 'Worker') return c.json({ error: 'Unknown role' }, 400);
   const r = await c.get('db').execute({
     sql: 'INSERT INTO users (email, full_name, role, salt, password_hash, created_at) VALUES (?,?,?,?,?,?) RETURNING id',
     args: [b.email.trim().toLowerCase(), b.fullName.trim(), b.role, b.salt, await hmac(c.env.PEPPER, b.clientHash), now()],
@@ -207,6 +207,10 @@
     storageGb: p.storage_gb ? Number(p.storage_gb) : null, barcode: p.barcode ? String(p.barcode) : null,
     tracksImei: Number(p.tracks_imei) === 1, isPopular: Number(p.is_popular) === 1, isArchived: Number(p.is_archived) === 1,
     imageFlag: Number(p.image_flag) === 1, createdAt: String(p.created_at), updatedAt: String(p.updated_at),
+    unit: String(p.unit), qtyScale: Number(p.qty_scale), expiryDate: p.expiry_date ? String(p.expiry_date) : null,
+    wholesalePrice: p.wholesale_price != null ? Number(p.wholesale_price) : null,
+    wholesaleMinQty: p.wholesale_min_qty != null ? Number(p.wholesale_min_qty) : null,
+    warrantyMonths: p.warranty_months != null ? Number(p.warranty_months) : null,
   })));
 });
 
@@ -216,7 +220,7 @@
   const at = now();
   const r = await db.execute({
     sql: `INSERT INTO products (name, brand, model, specs, color, category_id, price, original_price, cost_price, stock, low_stock_threshold, ram_gb, storage_gb, barcode, tracks_imei, is_popular, is_archived, image_flag, created_at, updated_at)
-          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,0,?,?)`,
+          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,0,?,?) RETURNING id`,
     args: [b.name.trim(), b.brand ?? '', b.model ?? '', b.specs ?? '', b.color ?? '', b.categoryId ?? null, b.price, b.originalPrice ?? b.price, b.costPrice ?? null, b.stock ?? 0, b.lowStockThreshold ?? 3, b.ramGb ?? null, b.storageGb ?? null, b.barcode ?? null, b.tracksImei ? 1 : 0, b.isPopular ? 1 : 0, at, at],
   });
   return c.json({ id: Number(r.rows[0].id) });
@@ -233,19 +237,20 @@
   setIf('model', b.model);
   setIf('specs', b.specs);
   setIf('color', b.color);
-  setIf('category_id', b.categoryId !== undefined ? b.categoryId : null);
+  setIf('category_id', b.categoryId);
   setIf('price', b.price);
   setIf('original_price', b.originalPrice);
-  setIf('cost_price', b.costPrice !== undefined ? b.costPrice : null);
+  setIf('cost_price', b.costPrice);
   setIf('stock', b.stock);
   setIf('low_stock_threshold', b.lowStockThreshold);
-  setIf('ram_gb', b.ramGb !== undefined ? b.ramGb : null);
-  setIf('storage_gb', b.storageGb !== undefined ? b.storageGb : null);
-  setIf('barcode', b.barcode !== undefined ? b.barcode : null);
-  setIf('tracks_imei', b.tracksImei !== undefined ? (b.tracksImei ? 1 : 0) : null);
-  setIf('is_popular', b.isPopular !== undefined ? (b.isPopular ? 1 : 0) : null);
-  setIf('is_archived', b.isArchived !== undefined ? (b.isArchived ? 1 : 0) : null);
-  setIf('image_flag', b.imageFlag !== undefined ? (b.imageFlag ? 1 : 0) : null);
+  setIf('ram_gb', b.ramGb);
+  setIf('storage_gb', b.storageGb);
+  setIf('barcode', b.barcode);
+  const flag = (v?: boolean) => (v === undefined ? undefined : v ? 1 : 0);
+  setIf('tracks_imei', flag(b.tracksImei));
+  setIf('is_popular', flag(b.isPopular));
+  setIf('is_archived', flag(b.isArchived));
+  setIf('image_flag', flag(b.imageFlag));
   setIf('updated_at', now());
   if (sets.length === 0) return c.json({ error: 'Nothing to update' }, 400);
   args.push(id);
@@ -340,6 +345,61 @@
   }
 });
 
+/* Unit, wholesale, expiry and warranty: saved separately so the old product code stays as it is. */
+app.put('/products/:id/extras', requireRole('Manager'), async (c) => {
+  const id = Number(c.req.param('id'));
+  const b = await c.req.json<{ unit: string; wholesalePrice?: number | null; wholesaleMinQty?: number | null; expiryDate?: string | null; warrantyMonths?: number | null; packs?: { name: string; size: number; price: number }[] }>();
+  if (!(b.unit in UNITS)) return c.json({ error: 'Unknown unit' }, 400);
+  const scale = UNITS[b.unit as UnitId].scale;
+  const db = c.get('db');
+  const old = (await db.execute({ sql: 'SELECT stock, qty_scale FROM products WHERE id = ?', args: [id] })).rows[0];
+  if (!old) return c.json({ error: 'Product not found' }, 404);
+  // Changing piece <-> kg would silently change what the stock number means.
+  if (Number(old.stock) > 0 && Number(old.qty_scale) !== scale) return c.json({ error: 'Set stock to 0 before changing how this is measured' }, 409);
+  await db.batch([
+    { sql: 'UPDATE products SET unit = ?, qty_scale = ?, wholesale_price = ?, wholesale_min_qty = ?, expiry_date = ?, warranty_months = ?, updated_at = ? WHERE id = ?',
+      args: [b.unit, scale, b.wholesalePrice ?? null, b.wholesaleMinQty ?? null, b.expiryDate || null, b.warrantyMonths ?? null, now(), id] },
+    ...(b.packs ? [{ sql: 'DELETE FROM product_packs WHERE product_id = ?', args: [id] },
+      ...b.packs.map((k) => ({ sql: 'INSERT INTO product_packs (product_id, name, size, price) VALUES (?,?,?,?)', args: [id, k.name.trim(), k.size, k.price] }))] : []),
+  ], 'write');
+  return c.json({ ok: true });
+});
+
+app.get('/packs', requireRole('Manager', 'Worker'), async (c) => {
+  const r = await c.get('db').execute('SELECT id, product_id AS productId, name, size, price FROM product_packs');
+  return c.json(r.rows);
+});
+
+/* ---------- credit and delivery ---------- */
+
+app.get('/debts', requireRole('Manager'), async (c) => {
+  const r = await c.get('db').execute('SELECT id, order_number, customer_name, customer_phone, total, balance_due, created_at FROM orders WHERE balance_due > 0 ORDER BY created_at');
+  return c.json(r.rows);
+});
+
+app.post('/orders/:id/pay-debt', requireRole('Manager'), async (c) => {
+  const id = Number(c.req.param('id'));
+  const b = await c.req.json<{ amount: number; method: string; reference?: string }>();
+  if (!Number.isInteger(b.amount) || b.amount <= 0) return c.json({ error: 'Invalid amount' }, 400);
+  const tx = await c.get('db').transaction('write');
+  try {
+    const r = await tx.execute({ sql: 'UPDATE orders SET balance_due = balance_due - ? WHERE id = ? AND balance_due >= ? RETURNING balance_due', args: [b.amount, id, b.amount] });
+    if (!r.rows[0]) return c.json({ error: 'That is more than is owed' }, 409);
+    await tx.execute({ sql: 'INSERT INTO debt_payments (order_id, amount, method, reference, user_id, created_at) VALUES (?,?,?,?,?,?)', args: [id, b.amount, b.method, b.reference ?? null, c.get('user').id, now()] });
+    await tx.commit();
+    return c.json({ balanceDue: Number(r.rows[0].balance_due) });
+  } finally {
+    tx.close();
+  }
+});
+
+app.patch('/orders/:id/delivery', requireRole('Manager', 'Worker'), async (c) => {
+  const { status } = await c.req.json<{ status: string }>();
+  if (!['Pending', 'On the way', 'Delivered'].includes(status)) return c.json({ error: 'Unknown status' }, 400);
+  await c.get('db').execute({ sql: 'UPDATE orders SET delivery_status = ? WHERE id = ? AND delivery_address IS NOT NULL', args: [status, Number(c.req.param('id'))] });
+  return c.json({ ok: true });
+});
+
 /* ---------- categories ---------- */
 
 app.get('/categories', async (c) => {
@@ -377,13 +437,13 @@
 
 /* ---------- customers ---------- */
 
-app.get('/customers', async (c) => {
+app.get('/customers', requireRole('Manager', 'Worker'), async (c) => {
   const user = c.get('user');
   const r = await c.get('db').execute('SELECT * FROM customers ORDER BY total_spend DESC, name');
   return c.json(r.rows);
 });
 
-app.post('/customers', async (c) => {
+app.post('/customers', requireRole('Manager', 'Worker'), async (c) => {
   const user = c.get('user');
   const perms = await c.get('db').execute("SELECT value FROM settings WHERE key = 'workerPermissions'");
   let canAdd = true;
@@ -419,6 +479,16 @@
   return c.json({ ok: true });
 });
 
+/* A Manager resets a Worker's password (never their own, never another Manager's). */
+app.post('/users/:id/password', requireRole('Manager'), async (c) => {
+  const b = await c.req.json<{ salt: string; clientHash: string }>();
+  const id = Number(c.req.param('id'));
+  const r = await c.get('db').execute({ sql: "UPDATE users SET salt = ?, password_hash = ? WHERE id = ? AND role = 'Worker' RETURNING id", args: [b.salt, await hmac(c.env.PEPPER, b.clientHash), id] });
+  if (!r.rows[0]) return c.json({ error: 'Not allowed' }, 403);
+  await c.get('db').execute({ sql: 'DELETE FROM sessions WHERE user_id = ?', args: [id] });
+  return c.json({ ok: true });
+});
+
 /* ---------- orders ---------- */
 
 app.get('/orders', requireRole('Manager', 'Worker'), async (c) => {
@@ -472,11 +542,14 @@
       const refundValue = Math.round((lineTotal * it.quantity) / Number(oi.quantity));
       await tx.execute({ sql: 'INSERT INTO refund_items (refund_id, order_item_id, quantity, amount) VALUES (?,?,?,?)', args: [refundId, it.orderItemId, it.quantity, refundValue] });
     }
+    // On a credit sale, a refund first cancels what the customer still owes.
+    const offDebt = Math.min(Number(order.balance_due), totalRefund);
+    if (offDebt > 0) await tx.execute({ sql: 'UPDATE orders SET balance_due = balance_due - ? WHERE id = ?', args: [offDebt, orderId] });
     const totalSpent = Number(order.total);
     const newStatus = totalRefund >= totalSpent ? 'Refunded' : 'Partially refunded';
     await tx.execute({ sql: 'UPDATE orders SET status = ? WHERE id = ?', args: [newStatus, orderId] });
     await tx.commit();
-    return c.json({ ok: true, refundId, totalRefund, status: newStatus });
+    return c.json({ ok: true, refundId, totalRefund, cashBack: totalRefund - offDebt, status: newStatus });
   } catch (e: any) {
     return c.json({ error: e.message }, 409);
   } finally {
@@ -547,7 +620,7 @@
 
 app.get('/backup', requireRole('Manager'), async (c) => {
   const db = c.get('db');
-  const tables = ['users', 'products', 'categories', 'customers', 'orders', 'order_items', 'payments', 'refunds', 'refund_items', 'serials', 'stock_movements', 'held_carts', 'audit_logs', 'settings', 'counters'];
+  const tables = ['users', 'products', 'categories', 'customers', 'orders', 'order_items', 'payments', 'refunds', 'refund_items', 'serials', 'stock_movements', 'held_carts', 'audit_logs', 'settings', 'counters', 'product_packs', 'debt_payments'];
   const dump: Record<string, any[]> = {};
   for (const t of tables) {
     const r = await db.execute({ sql: `SELECT * FROM ${t}` });
@@ -564,7 +637,7 @@
   const tx = await db.transaction('write');
   try {
     // Never restore users from a file.
-    const allowed: string[] = ['products', 'categories', 'customers', 'orders', 'order_items', 'payments', 'refunds', 'refund_items', 'serials', 'stock_movements', 'held_carts', 'audit_logs', 'settings', 'counters'];
+    const allowed: string[] = ['products', 'categories', 'customers', 'orders', 'order_items', 'payments', 'refunds', 'refund_items', 'serials', 'stock_movements', 'held_carts', 'audit_logs', 'settings', 'counters', 'product_packs', 'debt_payments'];
     for (const t of allowed) {
       if (body[t]) {
         await tx.execute({ sql: `DELETE FROM ${t}` });
--- a/worker/checkout.ts
+++ b/worker/checkout.ts
@@ -4,7 +4,9 @@
 
 type Body = {
   requestId: string; saleDiscountPct: number; approval?: string;
-  lines: { productId: number; quantity: number; discountPct?: number; imeis?: string[] }[];
+  // quantity = base units (grams for kg goods), or the number of packs when packId is set
+  lines: { productId: number; packId?: number; quantity: number; discountPct?: number; imeis?: string[] }[];
+  credit?: boolean; delivery?: { address: string; fee: number };
   payments: { method: string; amount: number; network?: string; reference?: string }[]; // pesewas
   customer?: { name?: string; phone?: string }; // phone already normalised to +233
 };
@@ -17,7 +19,7 @@
   const user = c.get('user');
   if (!b.requestId || !b.lines?.length) return c.json({ error: 'Cart is empty' }, 400);
   if (b.lines.some((l) => !Number.isInteger(l.quantity) || l.quantity < 1)) return c.json({ error: 'Invalid quantity' }, 400);
-  if (new Set(b.lines.map((l) => l.productId)).size !== b.lines.length) return c.json({ error: 'Duplicate line' }, 400);
+  if (new Set(b.lines.map((l) => `${l.productId}:${l.packId ?? 0}`)).size !== b.lines.length) return c.json({ error: 'Duplicate line' }, 400);
   if (b.payments.some((p) => !Number.isInteger(p.amount) || p.amount <= 0)) return c.json({ error: 'Invalid payment' }, 400);
   if (b.payments.some((p) => p.method === 'MoMo' && !p.reference?.trim())) return c.json({ error: 'MoMo reference required' }, 400);
 
@@ -26,12 +28,18 @@
     const dup = await tx.execute({ sql: 'SELECT order_number FROM orders WHERE request_id = ?', args: [b.requestId] });
     if (dup.rows[0]) return c.json({ orderNumber: dup.rows[0].order_number, repeated: true });
 
-    const [settings, products] = await tx.batch([
+    const ids = [...new Set(b.lines.map((l) => l.productId))];
+    const [settings, products, packs] = await tx.batch([
       'SELECT key, value FROM settings',
-      { sql: `SELECT * FROM products WHERE is_archived = 0 AND id IN (${marks(b.lines.length)})`, args: b.lines.map((l) => l.productId) },
+      { sql: `SELECT * FROM products WHERE is_archived = 0 AND id IN (${marks(ids.length)})`, args: ids },
+      { sql: `SELECT * FROM product_packs WHERE product_id IN (${marks(ids.length)})`, args: ids },
     ]);
     const s = new Map(settings.rows.map((r) => [String(r.key), String(r.value)]));
     const byId = new Map(products.rows.map((p) => [Number(p.id), p]));
+    const packById = new Map(packs.rows.map((p) => [Number(p.id), p]));
+    let features: Record<string, boolean> = {};
+    try { features = JSON.parse(s.get('features') ?? '{}'); } catch { /* none */ }
+    const used = new Map<number, number>(); // base units taken per product
 
     // Highest discount this sale may use: the role limit, or a manager's approval.
     let limit = pct(s.get(`maxDiscountPct.${user.role}`));
@@ -47,28 +55,49 @@
     const items = b.lines.map((l) => {
       const p = byId.get(l.productId);
       if (!p) throw new Reject('A product is no longer available');
-      if (Number(p.stock) < l.quantity) throw new Reject(`Not enough stock: ${p.name}`);
+      const scale = Number(p.qty_scale);
+      const pack = l.packId ? packById.get(l.packId) : undefined;
+      if (l.packId && (!features.packs || !pack || Number(pack.product_id) !== l.productId)) throw new Reject(`That pack is not available: ${p.name}`);
+
+      const base = pack ? l.quantity * Number(pack.size) : l.quantity; // stock units taken
+      const per = pack ? Number(pack.size) : scale;                     // base units in ONE priced unit
+      used.set(l.productId, (used.get(l.productId) ?? 0) + base);
+      if (used.get(l.productId)! > Number(p.stock)) throw new Reject(`Not enough stock: ${p.name}`);
+
+      const isSerial = !!features.imei && !!Number(p.tracks_imei);
       const imeis = [...new Set(l.imeis ?? [])];
-      if (Number(p.tracks_imei) && imeis.length !== l.quantity) throw new Reject(`Select ${l.quantity} IMEI for ${p.name}`);
+      if (isSerial && (pack || imeis.length !== l.quantity)) throw new Reject(`Select ${l.quantity} serial numbers for ${p.name}`);
+
+      const bulk = !pack && features.wholesale && p.wholesale_price != null && Number(p.wholesale_min_qty) > 0 && base >= Number(p.wholesale_min_qty);
+      const unitPrice = Number(pack ? pack.price : bulk ? p.wholesale_price : p.price);
+      const unitCost = p.cost_price == null ? null : Math.round((Number(p.cost_price) * per) / scale);
       const d = pct(l.discountPct);
       if (d > limit) throw new Reject(`Discount above ${limit}% needs a manager`);
-      const total = Math.round(Number(p.price) * l.quantity * (1 - d / 100));
+      const total = Math.round(((unitPrice * base) / per) * (1 - d / 100));
       subtotal += total;
-      return { ...l, d, imeis: Number(p.tracks_imei) ? imeis : [], p, total };
+      return { ...l, d, base, per, unitPrice, unitCost, unitName: String(pack ? pack.name : p.unit), imeis: isSerial ? imeis : [], p, total };
     });
 
     const manual = pct(b.saleDiscountPct);
     if (manual > limit) throw new Reject(`Discount above ${limit}% needs a manager`);
     const discount = Math.round((subtotal * Math.max(manual, pct(s.get('promoPct')))) / 100);
     const tax = Math.round(((subtotal - discount) * Math.max(0, Number(s.get('defaultTaxPct')) || 0)) / 100);
-    const total = subtotal - discount + tax;
+    const fee = features.delivery && b.delivery ? Math.max(0, Math.round(Number(b.delivery.fee) || 0)) : 0;
+    const address = features.delivery && b.delivery ? String(b.delivery.address ?? '').trim().slice(0, 200) : '';
+    const total = subtotal - discount + tax + fee;
     if (total <= 0) throw new Reject('Total must be above zero');
 
     const tendered = b.payments.reduce((n, p) => n + p.amount, 0);
     const nonCash = b.payments.filter((p) => p.method !== 'Cash').reduce((n, p) => n + p.amount, 0);
-    if (tendered < total) throw new Reject('Payments do not cover the total');
+    const onCredit = !!b.credit && !!features.credit && tendered < total;
+    if (onCredit && (!b.customer?.phone || !b.customer?.name?.trim())) throw new Reject('A credit sale needs the customer’s name and phone');
+    if (tendered < total && !onCredit) throw new Reject('Payments do not cover the total');
+    let allowed: string[] = ['Cash'];
+    try { allowed = JSON.parse(s.get('paymentMethods') ?? '["Cash"]'); } catch { /* Cash only */ }
+    if (b.payments.some((p) => !allowed.includes(p.method))) throw new Reject('Payment method not allowed');
     if (nonCash > total) throw new Reject('Only cash may exceed the total');
-    const change = tendered - total;
+    const change = Math.max(0, tendered - total);
+    const balanceDue = Math.max(0, total - tendered);
 
     const at = now();
     const seq = await tx.execute("UPDATE counters SET value = value + 1 WHERE name = 'order' RETURNING value");
@@ -88,8 +117,10 @@
 
     const order = await tx.execute({
       sql: `INSERT INTO orders (order_number, request_id, worker_id, worker_name, customer_id, customer_name, customer_phone,
-            subtotal, discount, tax, total, tendered, change_due, created_at) VALUES (${marks(14)}) RETURNING id`,
-      args: [orderNumber, b.requestId, user.id, user.fullName, customerId, name, phone, subtotal, discount, tax, total, tendered, change, at],
+            subtotal, discount, tax, total, tendered, change_due, created_at, balance_due, delivery_address, delivery_fee, delivery_status)
+            VALUES (${marks(18)}) RETURNING id`,
+      args: [orderNumber, b.requestId, user.id, user.fullName, customerId, name, phone, subtotal, discount, tax, total, tendered, change, at,
+        balanceDue, address || null, fee, address ? 'Pending' : null],
     });
     const orderId = Number(order.rows[0].id);
 
@@ -97,13 +128,13 @@
     const serialChecks: { index: number; expected: number }[] = [];
     for (const it of items) {
       writes.push(
-        { sql: `INSERT INTO order_items (order_id, product_id, product_name, specs, color, quantity, unit_price, unit_cost, discount_pct, line_total)
-                VALUES (${marks(10)})`,
-          args: [orderId, it.productId, it.p.name, it.p.specs, it.p.color, it.quantity, it.p.price, it.p.cost_price, it.d, it.total] },
+        { sql: `INSERT INTO order_items (order_id, product_id, product_name, specs, color, quantity, unit_price, unit_cost, discount_pct, line_total, unit_name, qty_scale)
+                VALUES (${marks(12)})`,
+          args: [orderId, it.productId, it.p.name, it.p.specs, it.p.color, it.base, it.unitPrice, it.unitCost, it.d, it.total, it.unitName, it.per] },
         // CHECK (stock >= 0) makes overselling fail the whole sale.
-        { sql: 'UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ?', args: [it.quantity, at, it.productId] },
+        { sql: 'UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ?', args: [it.base, at, it.productId] },
         { sql: `INSERT INTO stock_movements (product_id, type, delta, order_id, user_id, user_name, created_at) VALUES (?,'sale',?,?,?,?,?)`,
-          args: [it.productId, -it.quantity, orderId, user.id, user.fullName, at] },
+          args: [it.productId, -it.base, orderId, user.id, user.fullName, at] },
       );
       if (it.imeis.length) {
         serialChecks.push({ index: writes.length, expected: it.imeis.length });
@@ -131,7 +162,7 @@
     const results = await tx.batch(writes);
     if (serialChecks.some((x) => results[x.index].rowsAffected !== x.expected)) throw new Reject('An IMEI was already sold');
     await tx.commit();
-    return c.json({ orderId, orderNumber, subtotal, discount, tax, total, tendered, change });
+    return c.json({ orderId, orderNumber, subtotal, discount, tax, total, tendered, change, balanceDue });
   } catch (e) {
     if (e instanceof Reject) return c.json({ error: e.message }, 409);
     throw e;
--- a/src/App.tsx
+++ b/src/App.tsx
@@ -1,5 +1,5 @@
-import { useEffect, useState } from 'react';
-import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
+import { useEffect } from 'react';
+import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
 import { toast } from 'sonner';
 import { Protected, Shell } from './components/Layout';
 import Login from './features/auth/Login';
@@ -13,7 +13,10 @@
 import ImageAudit from './features/images/ImageAudit';
 import { AuthProvider, useAuth } from './store/AuthContext';
 import { isManagement } from './lib/permissions';
-import { getJSON } from './lib/api';
+import { ConfigProvider, useConfig } from './store/ConfigContext';
+import { CartProvider } from './store/CartContext';
+import Debts from './features/shop/Debts';
+import Onboarding from './features/onboarding/Onboarding';
 
 function HomeRedirect() {
   const { user } = useAuth();
@@ -21,106 +24,48 @@
   return <Navigate to={isManagement(user?.role) ? '/dashboard' : '/products'} replace />;
 }
 
-function Setup() {
-  const [code, setCode] = useState('');
-  const [shopName, setShopName] = useState('');
-  const [fullName, setFullName] = useState('');
-  const [email, setEmail] = useState('');
-  const [password, setPassword] = useState('');
-  const [error, setError] = useState<string | null>(null);
-  const [busy, setBusy] = useState(false);
-
-  async function submit(e: React.FormEvent) {
-    e.preventDefault();
-    setError(null);
-    if (!code || !shopName || !fullName || !email || !password) {
-      setError('All fields are required');
-      return;
-    }
-    if (password.length < 10) {
-      setError('Password must be at least 10 characters');
-      return;
-    }
-    setBusy(true);
-    try {
-      const salt = crypto.getRandomValues(new Uint8Array(16));
-      const saltHex = [...salt].map((b) => b.toString(16).padStart(2, '0')).join('');
-      const enc = new TextEncoder();
-      const toHex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
-      const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
-      const clientHash = toHex(await crypto.subtle.deriveBits(
-        { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(saltHex), iterations: 600_000 }, key, 256));
-      await fetch('/api/setup', {
-        method: 'POST',
-        headers: { 'Content-Type': 'application/json' },
-        body: JSON.stringify({ token: code, fullName: fullName.trim(), email: email.trim().toLowerCase(), salt: saltHex, clientHash }),
-      });
-      window.location.reload();
-    } catch (e: any) {
-      setBusy(false);
-      setError(e?.message ?? 'Setup failed');
-    }
+function AppRoutes() {
+  const { needsSetup, reload } = useConfig();
+  const { refresh } = useAuth();
+  const navigate = useNavigate();
+
+  // Stay on the celebration screen until the Manager presses "Enter my system".
+  async function finish() {
+    await refresh();
+    await reload();
+    navigate('/', { replace: true });
   }
 
   return (
-    <div className="grid min-h-full place-items-center bg-canvas p-6">
-      <div className="grid w-full max-w-md overflow-hidden rounded-[28px] bg-white shadow-shell">
-        <div className="p-8">
-          <h2 className="text-[22px] font-bold tracking-tight text-ink">Set up your shop</h2>
-          <p className="mt-1 text-[13px] text-muted">Create the first Manager account.</p>
-          {error && <p className="mt-3 rounded-2xl bg-red-50 px-4 py-2.5 text-[13px] font-medium text-red-500">{error}</p>}
-          <form onSubmit={submit} className="mt-6 space-y-4">
-            <div>
-              <label className="mt-6 block text-[13px] font-semibold text-ink">Setup code</label>
-              <input value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" className="mt-1.5 h-11 w-full rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none transition focus:bg-white focus:ring-2 focus:ring-brand-100" />
-            </div>
-            <div>
-              <label className="block text-[13px] font-semibold text-ink">Shop name</label>
-              <input value={shopName} onChange={(e) => setShopName(e.target.value)} className="mt-1.5 h-11 w-full rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none transition focus:bg-white focus:ring-2 focus:ring-brand-100" />
-            </div>
-            <div>
-              <label className="block text-[13px] font-semibold text-ink">Your name</label>
-              <input value={fullName} onChange={(e) => setFullName(e.target.value)} className="mt-1.5 h-11 w-full rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none transition focus:bg-white focus:ring-2 focus:ring-brand-100" />
-            </div>
-            <div>
-              <label className="block text-[13px] font-semibold text-ink">Email</label>
-              <input value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className="mt-1.5 h-11 w-full rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none transition focus:bg-white focus:ring-2 focus:ring-brand-100" />
-            </div>
-            <div>
-              <label className="block text-[13px] font-semibold text-ink">Password (10+ characters)</label>
-              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" className="mt-1.5 h-11 w-full rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none transition focus:bg-white focus:ring-2 focus:ring-brand-100" />
-            </div>
-            <button type="submit" disabled={busy} className="mt-6 h-[54px] rounded-full bg-gradient-to-br from-brand-500 to-brand-700 text-[15px] font-bold text-white shadow-glow transition disabled:opacity-60">
-              {busy ? 'Setting up…' : 'Create Manager account'}
-            </button>
-          </form>
-        </div>
-      </div>
-    </div>
+    <Routes>
+      <Route path="/signup" element={needsSetup ? <Onboarding onDone={finish} /> : <Navigate to="/" replace />} />
+      <Route path="/login" element={needsSetup ? <Navigate to="/signup" replace /> : <Login />} />
+      <Route element={needsSetup ? <Navigate to="/signup" replace /> : <Protected />}>
+            <Route element={<CartProvider><Shell /></CartProvider>}>
+              <Route path="/" element={<HomeRedirect />} />
+              <Route path="/products" element={<Products />} />
+              <Route path="/cart" element={<CartPOS />} />
+              <Route path="/orders" element={<Orders />} />
+              <Route element={<Protected roles={['Manager']} />}>
+                <Route path="/dashboard" element={<Dashboard />} />
+                <Route path="/customers" element={<Customers />} />
+                <Route path="/debts" element={<Debts />} />
+                <Route path="/analytics" element={<Analytics />} />
+                <Route path="/settings" element={<Settings />} />
+                <Route path="/image-audit" element={<ImageAudit />} />
+              </Route>
+            </Route>
+            <Route path="*" element={<Navigate to="/" replace />} />
+          </Route>
+    </Routes>
   );
 }
 
 export default function App() {
-  const [needsSetup, setNeedsSetup] = useState<boolean | null>(null);
-  const [err, setErr] = useState<string | null>(null);
-
-  useEffect(() => {
-    let cancelled = false;
-    (async () => {
-      try {
-        const r = await getJSON('/api/setup') as { needsSetup: boolean };
-        if (!cancelled) setNeedsSetup(r.needsSetup);
-      } catch (e: any) {
-        if (!cancelled) setErr(String(e?.message ?? 'Setup check failed'));
-      }
-    })();
-    return () => { cancelled = true; };
-  }, []);
-
   useEffect(() => {
     if ('serviceWorker' in navigator) {
       navigator.serviceWorker
-        .register('sw.js')
+        .register('/sw.js')
         .then((reg) => {
           reg.onupdatefound = () => {
             const installingWorker = reg.installing;
@@ -150,33 +95,13 @@
     }
   }, []);
 
-  if (err) return <div className="grid h-screen place-items-center bg-canvas text-sm font-semibold text-red-500">{err}</div>;
-  if (needsSetup === null) return <div className="grid h-screen place-items-center bg-canvas text-sm text-muted">Loading…</div>;
-  if (needsSetup) return <Setup />;
-
   return (
-    <AuthProvider>
-      <HashRouter>
-        <Routes>
-          <Route path="/login" element={<Login />} />
-          <Route element={<Protected />}>
-            <Route element={<Shell />}>
-              <Route path="/" element={<HomeRedirect />} />
-              <Route path="/products" element={<Products />} />
-              <Route path="/cart" element={<CartPOS />} />
-              <Route path="/orders" element={<Orders />} />
-              <Route element={<Protected roles={['Manager']} />}>
-                <Route path="/dashboard" element={<Dashboard />} />
-                <Route path="/customers" element={<Customers />} />
-                <Route path="/analytics" element={<Analytics />} />
-                <Route path="/settings" element={<Settings />} />
-                <Route path="/image-audit" element={<ImageAudit />} />
-              </Route>
-            </Route>
-            <Route path="*" element={<Navigate to="/" replace />} />
-          </Route>
-        </Routes>
-      </HashRouter>
+    <ConfigProvider>
+      <AuthProvider>
+        <BrowserRouter>
+          <AppRoutes />
+        </BrowserRouter>
       </AuthProvider>
-    );
+    </ConfigProvider>
+  );
 }
--- a/src/lib/api.ts
+++ b/src/lib/api.ts
@@ -6,7 +6,8 @@
     ...init,
     headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
   });
-  if (res.status === 401) {
+  // /api/auth/* returning 401 just means "not signed in": no redirect, or we loop.
+  if (res.status === 401 && !String(input).startsWith('/api/auth/')) {
     // Session expired — go to login.
     window.location.href = '/login';
   }
@@ -21,6 +22,11 @@
   return res;
 }
 
+export async function sendJSON(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', input: string, body?: unknown) {
+  const res = await request(input, { method, body: body === undefined ? undefined : JSON.stringify(body) });
+  return res.json();
+}
+
 export async function getJSON(input: string) {
   const res = await request(input);
   return res.json();
--- a/src/lib/useQuery.ts
+++ b/src/lib/useQuery.ts
@@ -1,5 +1,5 @@
 import { useCallback, useEffect, useState } from 'react';
-import { getJSON, postJSON } from '../lib/api';
+import { getJSON, sendJSON } from '../lib/api';
 
 export function useQuery<T = unknown>(path: string, deps: unknown[] = [], refetchMs = 0) {
   const [data, setData] = useState<T | null>(null);
@@ -37,11 +37,11 @@
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState<string | null>(null);
 
-  const run = useCallback(async (path: string, body?: unknown) => {
+  const run = useCallback(async (path: string, body?: unknown, method: 'POST' | 'PUT' | 'PATCH' | 'DELETE' = 'POST') => {
     setBusy(true);
     setError(null);
     try {
-      const res = await postJSON(path, body);
+      const res = await sendJSON(method, path, body);
       setBusy(false);
       return res;
     } catch (e: any) {
--- a/src/components/Layout.tsx
+++ b/src/components/Layout.tsx
@@ -12,8 +12,11 @@
   ShoppingBag,
   ShoppingCart,
   Users,
+  Wallet,
 } from 'lucide-react';
 import { useQuery } from '../lib/useQuery';
+import { Brand } from './Brand';
+import { useConfig } from '../store/ConfigContext';
 import { useAuth, type SessionUser } from '../store/AuthContext';
 import { cn } from '../lib/utils';
 import { initials } from '../lib/utils';
@@ -37,8 +40,9 @@
       { to: '/cart', label: 'Till', icon: ShoppingCart },
       { to: '/orders', label: 'Purchases', icon: CreditCard },
       { to: '/customers', label: 'Customers', icon: Users },
+      { to: '/debts', label: 'Debts', icon: Wallet },
       { to: '/analytics', label: 'Analytics', icon: PieChart },
-      { to: '/image-audit', label: 'Image Audit', icon: ImageIcon },
+      { to: '/image-audit', label: 'Photos', icon: ImageIcon },
       { to: '/settings', label: 'Settings', icon: SettingsIcon },
     ];
   }
@@ -52,7 +56,8 @@
 function TopBar() {
   const { user, logout } = useAuth();
   const navigate = useNavigate();
-  const items = navFor(user);
+  const { has } = useConfig();
+  const items = navFor(user).filter((i) => (i.to !== '/customers' || has('customers')) && (i.to !== '/debts' || has('credit')));
   const { cartCount } = useCart();
   const { data: products } = useQuery<Product[]>('/api/products', [], 30000);
   const list = products ?? [];
@@ -65,12 +70,7 @@
   return (
     <header className="flex h-[72px] shrink-0 items-center justify-between gap-4 border-b border-[#F3F4F6] bg-white px-6">
       <button onClick={() => navigate(isManagement(user?.role) ? '/dashboard' : '/products')} className="flex items-center gap-2">
-        <span className="grid h-7 w-7 place-items-center rounded-full bg-gradient-to-br from-brand-500 to-brand-700 text-[13px] font-black text-white">
-          S
-        </span>
-        <span className="text-[20px] font-extrabold tracking-tight text-ink">
-          Sell<span className="text-brand-600">Pilot</span>
-        </span>
+        <Brand />
       </button>
 
       <nav className="hidden items-center gap-1 lg:flex">
@@ -195,7 +195,8 @@
 
 function MobileNav() {
   const { user } = useAuth();
-  const items = navFor(user);
+  const { has } = useConfig();
+  const items = navFor(user).filter((i) => (i.to !== '/customers' || has('customers')) && (i.to !== '/debts' || has('credit')));
   return (
     <nav className="flex gap-1 overflow-x-auto border-b border-[#F3F4F6] bg-white px-4 py-2 lg:hidden no-scrollbar">
       {items.map((item) => (
--- a/src/features/auth/Login.tsx
+++ b/src/features/auth/Login.tsx
@@ -1,10 +1,11 @@
 import { useState } from 'react';
-import { useNavigate } from 'react-router-dom';
-import { Lock, Smartphone, User } from 'lucide-react';
+import { Navigate, useNavigate } from 'react-router-dom';
+import { Lock, CheckCircle2, User } from 'lucide-react';
+import { Brand } from '../../components/Brand';
 import { useAuth } from '../../store/AuthContext';
 
 export default function Login() {
-  const { login } = useAuth();
+  const { user, login } = useAuth();
   const navigate = useNavigate();
   const [email, setEmail] = useState('');
   const [password, setPassword] = useState('');
@@ -21,6 +22,8 @@
     else setError(res.error ?? 'Sign in failed.');
   }
 
+  if (user) return <Navigate to="/" replace />; // already signed in
+
   return (
     <div className="grid min-h-full place-items-center bg-canvas p-6">
       <div className="grid w-full max-w-3xl overflow-hidden rounded-[28px] bg-white shadow-shell md:grid-cols-2">
@@ -29,17 +32,16 @@
           <div className="absolute -right-16 -top-16 h-64 w-64 rounded-full bg-brand-600/30 blur-3xl" />
           <div className="absolute -bottom-20 -left-10 h-64 w-64 rounded-full bg-brand-600/20 blur-3xl" />
           <div className="relative flex items-center gap-2">
-            <span className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-brand-500 to-brand-700 text-sm font-black">S</span>
-            <span className="text-xl font-extrabold">SellPilot</span>
+            <Brand light />
           </div>
           <div className="relative">
             <h1 className="text-[28px] font-bold leading-tight tracking-tight">Welcome back.</h1>
-            <p className="mt-2 text-sm text-white/70">POS, inventory and worker tracking in one workspace.</p>
+            <p className="mt-2 text-sm text-white/70">Sales, stock and staff in one place.</p>
             <ul className="mt-6 space-y-3 text-sm">
-              {['Instant checkout with promos', 'Real-time stock updates', 'Per-worker sales audit trail'].map((t) => (
+              {['Instant checkout with promos', 'Stock that updates as you sell', 'See what each worker sold'].map((t) => (
                 <li key={t} className="flex items-center gap-2.5 text-white/85">
                   <span className="grid h-7 w-7 place-items-center rounded-full bg-white/10">
-                    <Smartphone size={14} className="text-brand-200" />
+                    <CheckCircle2 size={14} className="text-brand-200" />
                   </span>
                   {t}
                 </li>
--- a/src/features/settings/Settings.tsx
+++ b/src/features/settings/Settings.tsx
@@ -44,6 +44,7 @@
   const [fullName, setFullName] = useState('');
   const [email, setEmail] = useState('');
   const [password, setPassword] = useState('');
+  const [newRole, setNewRole] = useState<'Worker' | 'Manager'>('Worker');
   const [promo, setPromo] = useState('12');
   const [maxDiscWorker, setMaxDiscWorker] = useState('0');
   const [maxDiscManager, setMaxDiscManager] = useState('90');
@@ -140,7 +141,7 @@
     }
     const salt = newSalt();
     const hashed = await clientHash(password, salt);
-    const res = await createUserRun('/api/users', { fullName: fullName.trim(), email: emailLower, role: 'Worker', salt, clientHash: hashed });
+    const res = await createUserRun('/api/users', { fullName: fullName.trim(), email: emailLower, role: newRole, salt, clientHash: hashed });
     if (res) {
       setFullName(''); setEmail(''); setPassword('');
       toast.success(`Account ${emailLower} created`);
@@ -154,7 +155,7 @@
       toast.error('You are not allowed to change this account');
       return;
     }
-    const res = await updateUserRun(`/api/users/${id}`, { isActive: !current });
+    const res = await updateUserRun(`/api/users/${id}`, { isActive: !current }, 'PATCH');
     if (res) {
       if (user?.id === id) void window.location.reload();
       void refetchWorkers();
@@ -171,7 +172,7 @@
     if (!next) return;
     const salt = newSalt();
     const hashed = await clientHash(next, salt);
-    const res = await updateUserRun(`/api/auth/password`, { salt, clientHash: hashed });
+    const res = await updateUserRun(`/api/users/${id}/password`, { salt, clientHash: hashed });
     if (res) toast.success('Password reset');
   }
 
@@ -194,7 +195,7 @@
       name: cat.name,
       sort: cat.sort,
       tracksImeiDefault: cat.tracks_imei_default === 1,
-    });
+    }, 'PATCH');
     if (res) {
       setEditingCatId(null);
       toast.success('Category saved');
@@ -203,14 +204,14 @@
 
   async function deleteCategory(id: number) {
     if (!window.confirm('Delete this category? Move its products to another category first.')) return;
-    const res = await deleteCategoryRun(`/api/categories/${id}`);
+    const res = await deleteCategoryRun(`/api/categories/${id}`, undefined, 'DELETE');
     if (res) toast.success('Category deleted');
   }
 
   /* ---------- Settings save ---------- */
 
   async function saveSetting(key: string, value: string) {
-    const res = await saveSettingRun('/api/settings', { key, value });
+    const res = await saveSettingRun('/api/settings', { key, value }, 'PUT');
     if (res) toast.success('Saved');
   }
 
@@ -284,6 +285,12 @@
       {tab === 'Workers' && (
         <>
           <form onSubmit={createWorker} className="mt-4 grid gap-2 rounded-[20px] bg-white p-4 shadow-soft md:grid-cols-4">
+            <label className="text-xs font-semibold text-ink md:col-span-4">Account type
+              <select value={newRole} onChange={(e) => setNewRole(e.target.value as 'Worker' | 'Manager')} className="ml-2 h-9 rounded-full bg-[#F9FAFB] px-3">
+                <option>Worker</option>
+                <option>Manager</option>
+              </select>
+            </label>
             <div className="md:col-span-1">
               <label className="text-xs font-semibold text-ink">Full name</label>
               <input value={fullName} onChange={(e) => setFullName(e.target.value)} className="mt-1 h-10 w-full rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100" />
--- a/src/features/products/Products.tsx
+++ b/src/features/products/Products.tsx
@@ -279,7 +279,7 @@
           lowStockThreshold: values.lowStockThreshold,
           tracksImei: values.tracksImei,
           isArchived: values.isArchived,
-        });
+        }, 'PATCH');
         if (res) {
           toast.success('Product updated');
         }
@@ -315,7 +315,7 @@
 
   async function handleArchive(product: Product) {
     if (product.id == null) return;
-    const res = await deleteProductRun(`/api/products/${product.id}`);
+    const res = await deleteProductRun(`/api/products/${product.id}`, undefined, 'DELETE');
     if (res && (res as any).archived) {
       toast.success('Product archived (has order history)');
     } else if (res) {
--- a/src/features/customers/Customers.tsx
+++ b/src/features/customers/Customers.tsx
@@ -82,7 +82,7 @@
 
   async function deleteCustomer(id: number) {
     if (!window.confirm('Delete this customer? Orders will keep their name.')) return;
-    const res = await deleteCustomerRun(`/api/customers/${id}`);
+    const res = await deleteCustomerRun(`/api/customers/${id}`, undefined, 'DELETE');
     if (res) {
       toast.success('Customer deleted');
       void refetchCustomers();
--- a/src/features/images/ImageAudit.tsx
+++ b/src/features/images/ImageAudit.tsx
@@ -58,7 +58,7 @@
     setSaving(true);
     try {
       if (url == null) {
-        await updateProductRun(`/api/products/${p.id}`, { imageFlag: p.imageFlag });
+        await updateProductRun(`/api/products/${p.id}`, { imageFlag: p.imageFlag }, 'PATCH');
         toast.success(`${p.name}: photo removed (placeholder will show)`);
       } else {
         toast.error('Image uploads are handled by the server — use the Settings shop screen.');
@@ -80,7 +80,7 @@
 
   async function toggleFlag(p: ImageProduct) {
     if (p.id == null) return;
-    const res = await updateProductRun(`/api/products/${p.id}`, { imageFlag: !p.imageFlag });
+    const res = await updateProductRun(`/api/products/${p.id}`, { imageFlag: !p.imageFlag }, 'PATCH');
     if (res) {
       if (!p.imageFlag) toast.info(`${p.name} flagged for image fix`);
       void refetchProducts();
--- a/tailwind.config.js
+++ b/tailwind.config.js
@@ -7,24 +7,31 @@
         sans: ['Inter', 'Plus Jakarta Sans', 'ui-sans-serif', 'system-ui', 'sans-serif'],
       },
       colors: {
-        brand: {
-          50: '#FFF4EE',
-          100: '#FFE6D5',
-          200: '#FFC9A8',
-          500: '#FF7A00',
-          600: '#FF5C00',
-          700: '#EA4A00',
-        },
+        brand: Object.fromEntries(
+          [50, 100, 200, 500, 600, 700].map((n) => [n, `rgb(var(--brand-${n}) / <alpha-value>)`]),
+        ),
         canvas: '#E8EBEE',
         cardbg: '#F4F5F7',
         ink: '#111827',
         muted: '#6B7280',
         faint: '#9CA3AF',
       },
+      keyframes: {
+        rise: { from: { opacity: '0', transform: 'translateY(14px)' }, to: { opacity: '1', transform: 'none' } },
+        pop: { '0%': { transform: 'scale(.6)', opacity: '0' }, '70%': { transform: 'scale(1.08)' }, '100%': { transform: 'scale(1)', opacity: '1' } },
+        float: { '0%,100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-12px)' } },
+        fall: { from: { transform: 'translateY(-10vh) rotate(0)' }, to: { transform: 'translateY(110vh) rotate(720deg)' } },
+      },
+      animation: {
+        rise: 'rise .45s ease-out both',
+        pop: 'pop .4s ease-out both',
+        float: 'float 5s ease-in-out infinite',
+        fall: 'fall 2.6s linear both',
+      },
       boxShadow: {
         shell: '0 20px 50px rgba(0, 0, 0, 0.05)',
         soft: '0 8px 30px rgb(0,0,0,0.04)',
-        glow: '0 10px 30px rgba(255, 92, 0, 0.35)',
+        glow: '0 10px 30px rgb(var(--brand-600) / 0.35)',
       },
     },
   },
--- a/src/index.css
+++ b/src/index.css
@@ -4,6 +4,16 @@
 @tailwind components;
 @tailwind utilities;
 
+/* Default palette until the shop's colour loads. */
+:root {
+  --brand-50: 239 246 255; --brand-100: 219 234 254; --brand-200: 191 219 254;
+  --brand-500: 59 130 246; --brand-600: 37 99 235; --brand-700: 29 78 216;
+}
+
+@media (prefers-reduced-motion: reduce) {
+  *, *::before, *::after { animation-duration: .01ms !important; animation-iteration-count: 1 !important; transition: none !important; }
+}
+
 html, body, #root {
   height: 100%;
 }
````

Check: `npm run build` must finish without errors.

## Part 4: remove the old name

- `index.html`: set `<title>Shop System</title>` (the shop's name replaces it once loaded) and `theme-color` to `#2563EB`.
- `public/manifest.webmanifest`: set `name` and `short_name` to `Shop System`, `theme_color` to `#2563EB`.
- `public/sw.js`: change `sellpilot-v3` to `shop-v4` so browsers drop the old copy.
- `wrangler.jsonc`: `name` sets your web address. Change it before the first deploy if you like.
- Replace the icons in `public/` with neutral ones.
- Search for leftovers: `grep -rniE "sellpilot|phone brand|iphone" src index.html public`. Leave `SellPilotDB` in `db.ts`, it is only an internal name.

## Part 5: deploy

```bash
npx wrangler secret put TURSO_DATABASE_URL
npx wrangler secret put TURSO_AUTH_TOKEN
npx wrangler secret put PEPPER        # long random text, never change it
npx wrangler secret put SETUP_TOKEN   # the setup code you give the Manager
npm run build && npx wrangler deploy
```

Open the site. It goes to `/signup`.

## Part 6: make the screens follow the onboarding

Use `const { has, units, businessTypes } = useConfig();`. Show something only when its feature is on. These are **snippets**: adapt the variable names to each file.

### 6.1 Add and edit product (`ProductForm.tsx`, `Products.tsx`)

```tsx
// ProductForm: state and render
const [extras, setExtras] = useState<Extras>(() => ({
  ...emptyExtras((product as any)?.unit ?? units[0]),
  // when editing, also fill wholesalePrice, wholesaleMin (stored ÷ scale), expiryDate, warrantyMonths
}));
<ProductExtras value={extras} onChange={setExtras} />

// Products.handleSave: after create (id = res.id) or update (id = editingProduct.id)
await sendJSON('PUT', `/api/products/${id}/extras`, extrasBody(extras));
```

Rules:

- `stock` and `lowStockThreshold` are stored in base units. Send `toBase(value, extras.unit)` and show `value / scaleOf(unit)`.
- A measured product (kg, metre) needs this order: create with stock 0, save extras, then add stock.
- **When editing a product with packs, load them from `GET /api/packs` into `extras.packs` first.** Saving an empty list deletes them.
- Fill the category list from `GET /api/categories`. Remove the hard-coded `'Mobile'` default.
- Show Brand always. Show Model, RAM/Storage specs and Colour only if `businessTypes.includes('electronics')` (Colour also for `fashion`).
- Show the serial-number switch only if `has('imei')`. Call it "Serial number" and apply the 15-digit IMEI check only to phones.

### 6.2 Category tabs instead of phone brands (`useProductFilters.ts`)

Group by `categoryName` where the code groups by `brand`, and remove the RAM and storage filters unless the shop sells electronics. The existing `BrandTabs` component can stay; change its `aria-label` to "Categories". Replace the fixed price bands (`GH₵1,000` and up) with a min and max box.

### 6.3 Till (`CartContext.tsx`, `WorkerPOS.tsx`, `CartPanel.tsx`)

A carton and single pieces of one product are two cart lines, so match lines by product **and** pack:

```tsx
// CartLine (in db.ts): add  packId?: number
const same = (a: CartLine, productId: number, packId?: number) => a.productId === productId && a.packId === packId;
// use same() in addLine, setLineQuantity and removeLine, and pass packId from the buttons
```

Quantity box that accepts 2.5 kg and stores base units:

```tsx
<input type="number" min="0" step={scaleOf(product.unit) > 1 ? 0.001 : 1}
  defaultValue={line.quantity / (line.packId ? 1 : scaleOf(product.unit))}
  onBlur={(e) => {
    const q = line.packId ? Math.floor(Number(e.target.value)) : toBase(e.target.value, product.unit);
    if (q > 0) setLineQuantity(line.productId, q, line.packId);
  }} />
```

When a measured product is first added, add `scaleOf(unit)` (1 kg), not `1` (1 gram).

Line total on screen must match the server:

```ts
function lineTotal(p: any, line: CartLine, pack: { size: number; price: number } | undefined, wholesaleOn: boolean) {
  const base = pack ? line.quantity * pack.size : line.quantity;
  const per = pack ? pack.size : p.qtyScale;
  const bulk = !pack && wholesaleOn && p.wholesalePrice != null && p.wholesaleMinQty > 0 && base >= p.wholesaleMinQty;
  const price = pack ? pack.price : bulk ? p.wholesalePrice : p.price;
  return Math.round(((price * base) / per) * (1 - (line.discountPct ?? 0) / 100));
}
```

Also:

- Send `packId` with each line in the `POST /api/orders` body.
- Put `<SaleOptions value={sale} onChange={setSale} />` in `CheckoutModal`, add `...saleBody(sale)` to the order body, and add the delivery fee to the total shown.
- When `sale.credit` is ticked, allow payment below the total (even nothing) and require customer name and phone.
- Show only the payment methods saved in settings; the server rejects others.
- The cart count in the header should count lines, not add up grams.

### 6.4 Receipt and orders

- Print quantity with `showQty(quantity, unit_name, qty_scale)`.
- Print "Balance owed" when `balanceDue > 0`, and the delivery address and fee.
- Show the shop name, logo, header and footer from settings.
- After a refund, hand back `cashBack`, not `totalRefund`: on credit sales the debt is reduced first.
- Delivery status in the order view (check that your orders list returns the delivery columns):

```tsx
{order.delivery_address && (
  <select defaultValue={order.delivery_status}
    onChange={(e) => void sendJSON('PATCH', `/api/orders/${order.id}/delivery`, { status: e.target.value })}>
    <option>Pending</option><option>On the way</option><option>Delivered</option>
  </select>
)}
```

### 6.5 Expiry, warranty, reports

```tsx
const soon = has('expiry') && p.expiryDate && Date.parse(p.expiryDate) - Date.now() < 30 * 86_400_000;
{soon && <span className="rounded-full bg-amber-100 px-2 text-[10px] font-bold text-amber-800">Expires {p.expiryDate}</span>}
```

This keeps one expiry date per product. Tracking each delivery batch separately would be a later job.

In Analytics and the Dashboard, cost is `unit_cost * quantity / qty_scale`, and quantities must be divided by `qty_scale`.

## Part 7: pesewas

Today `money()` treats a stored `10` as GH₵10, so GH₵2.50 cannot be charged properly. Store pesewas (`250`) instead. **Do this before entering real data.** Change the code and database together.

```ts
// src/lib/utils.ts
const ghs = new Intl.NumberFormat('en-GH', { style: 'currency', currency: 'GHS' });
export const money = (pesewas: number) => ghs.format(pesewas / 100);
export const toPesewas = (typed: string | number) => Math.round((Number(typed) || 0) * 100);
```

- Use `toPesewas()` on every price a person types: product prices, wholesale and pack prices, delivery fee, payments, debt payments.
- Show inputs as `value / 100`.
- Find hand-made money text: `grep -rnE "GH₵|₵|toLocaleString" src`.

Then run once, as `migrations/0003_pesewas.sql`:

```sql
UPDATE products SET price = price*100, original_price = original_price*100, cost_price = cost_price*100, wholesale_price = wholesale_price*100;
UPDATE product_packs SET price = price*100;
UPDATE orders SET subtotal=subtotal*100, discount=discount*100, tax=tax*100, total=total*100, tendered=tendered*100, change_due=change_due*100, balance_due=balance_due*100, delivery_fee=delivery_fee*100;
UPDATE order_items SET unit_price=unit_price*100, unit_cost=unit_cost*100, line_total=line_total*100;
UPDATE payments SET amount=amount*100;
UPDATE refunds SET amount=amount*100;
UPDATE refund_items SET amount=amount*100;
UPDATE customers SET total_spend=total_spend*100;
UPDATE debt_payments SET amount=amount*100;
UPDATE audit_logs SET amount=amount*100;
```

## Final checklist

- [ ] A new database opens `/signup`; after finishing, `/signup` no longer opens
- [ ] A wrong setup code is refused
- [ ] Choosing Building materials shows its categories, units and tools
- [ ] Manager adds a Worker and a second Manager in Settings
- [ ] Sell 2.5 kg, one carton, and 60 bags at wholesale price
- [ ] Credit sale appears under Debts and can be paid off
- [ ] A switched-off tool appears nowhere
- [ ] GH₵2.50 shows and adds up correctly
- [ ] The onboarding works on a phone
