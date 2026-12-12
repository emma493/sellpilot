import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { SellPilotDB, Serial } from './db';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const ghs0 = new Intl.NumberFormat('en-GH', {
  style: 'currency',
  currency: 'GHS',
  maximumFractionDigits: 0,
});

export function money(n: number): string {
  return ghs0.format(Math.round(n));
}

export function todayISO(): string {
  return new Date().toISOString();
}

export function nextOrderNumber(count: number): string {
  return `SP-${String(9400 + count + 1).padStart(4, '0')}`;
}

export function initials(name: string): string {
  return name
    .split(' ')
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

/** Normalise a Ghanaian phone to canonical +233XXXXXXXXX form.
 *  Returns null when the input is not a valid GH number.
 *  '024 123 4567' → '+233241234567'
 *  '+233241234567' → '+233241234567'
 *  '233241234567' → '+233241234567'
 *  '0241234567'   → '+233241234567'
 *  '123'          → null
 */
export function normalizeGhPhone(raw: string): string | null {
  const d = raw.replace(/[\s()-]/g, '');
  const m = /^(?:\+233|233|0)(\d{9})$/.exec(d);
  return m ? `+233${m[1]}` : null;
}

/** Validate an IMEI using the Luhn algorithm. Must be exactly 15 digits. */
export function isValidImei(v: string): boolean {
  if (!/^\d{15}$/.test(v)) return false;
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    let d = Number(v[i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

export interface ScanResult {
  type: 'imei' | 'barcode' | 'search' | 'none';
  productId?: number;
  imei?: string;
}

/** Resolve a scanner/keyboard scan code.
 *
 *  - 15 digits passing isValidImei + found as in_stock serial → type 'imei'
 *  - 8-14 digits matching Product.barcode → type 'barcode'
 *  - anything else → type 'search' (treat as normal search text)
 *  - empty / no match → type 'none'
 */
export async function resolveScan(
  raw: string,
  dbInstance: SellPilotDB,
): Promise<ScanResult> {
  const code = raw.trim();
  if (!code) return { type: 'none' };

  // 15 digits → possible IMEI
  if (code.length === 15 && isValidImei(code)) {
    const serial = await dbInstance.serials
      .where('imei')
      .equals(code)
      .filter((s: Serial) => s.status === 'in_stock')
      .first();
    if (serial) {
      return { type: 'imei', productId: serial.productId, imei: code };
    }
    return { type: 'none' };
  }

  // 8-14 digits → barcode lookup
  if (code.length >= 8 && code.length <= 14 && /^\d+$/.test(code)) {
    const product = await dbInstance.products.where('barcode').equals(code).first();
    if (product) {
      return { type: 'barcode', productId: product.id! };
    }
    return { type: 'none' };
  }

  return { type: 'search' };
}
