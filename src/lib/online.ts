import { money } from './utils';

export type Pack = { id: number; name: string; size: number; price: number };
export type Product = {
  id: number; name: string; brand: string; category: string; price: number; unit: string; scale: number;
  inStock: boolean; wholesalePrice: number | null; wholesaleMin: number | null; image: string | null; packs: Pack[];
};
export type Catalog = { products: Product[]; categories: string[]; momoNumber: string; shopPhone: string; shopAddress: string };
export type CartLine = { productId: number; packId?: number; quantity: number }; // base units, or number of packs

export function priceLine(p: Product, line: CartLine) {
  const pack = p.packs.find((k) => k.id === line.packId);
  const per = pack ? pack.size : p.scale;
  const base = pack ? line.quantity * pack.size : line.quantity;
  const bulk = !pack && p.wholesalePrice != null && !!p.wholesaleMin && base >= p.wholesaleMin;
  const price = pack ? pack.price : bulk ? p.wholesalePrice! : p.price;
  return { pack, bulk, price, unit: pack ? pack.name : p.unit, total: Math.round((price * base) / per) };
}

/** A price typed by a person. After the pesewas change (onboarding.md Part 7) use toPesewas here. */
export const fromInput = (v: string) => Math.round(Number(v) || 0);
/** A stored price shown in an input box. After the pesewas change: String(n / 100). */
export const toInput = (n: number) => String(n);
export const amount = (n: number) => money(Number(n));

export const STEPS = ['Pending', 'Processing', 'On the way', 'Delivered'];
export const PICKUP_STEPS = ['Pending', 'Processing', 'Ready for pickup', 'Delivered'];

export const STATUS_STYLE: Record<string, string> = {
  Pending: 'bg-amber-100 text-amber-800', Processing: 'bg-blue-100 text-blue-800', 'On the way': 'bg-violet-100 text-violet-800',
  'Ready for pickup': 'bg-violet-100 text-violet-800', Delivered: 'bg-green-100 text-green-800', Cancelled: 'bg-red-100 text-red-700',
};
export const payLabel = (method?: string | null, status?: string | null) =>
  !method ? 'Not paid' : status === 'Confirmed' ? `${method} · confirmed` : status === 'Held' ? 'Cash with staff' : `${method} · waiting for Manager`;

export const input = 'h-11 w-full rounded-2xl border border-gray-100 bg-gray-50 px-4 text-sm outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-100';
export const primary = 'h-11 rounded-full bg-brand-600 px-5 text-sm font-bold text-white transition active:scale-95 disabled:opacity-50';
export const secondary = 'h-11 rounded-full bg-gray-100 px-5 text-sm font-bold text-ink transition active:scale-95 disabled:opacity-50';
