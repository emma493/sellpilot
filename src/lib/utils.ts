import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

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

/** Normalise a Ghanaian phone to canonical 0XXXXXXXXX form.
 *  '024 123 4567' → '0241234567'
 *  '+233241234567' → '0241234567'
 *  '+233 24 123 4567' → '0241234567'
 */
export function normalizeGhPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('233') && digits.length === 12) {
    return '0' + digits.slice(3);
  }
  return digits;
}
