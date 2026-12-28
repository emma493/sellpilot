import { UNITS, type UnitId } from '../../shared/business';

export const scaleOf = (unit: string) => UNITS[unit as UnitId]?.scale ?? 1;
/** What the person types (2.5 kg) -> what is stored (2500). */
export const toBase = (typed: string | number, unit: string) => Math.round((Number(typed) || 0) * scaleOf(unit));
/** 2500, 'kg' -> "2.5 kg" */
export const showQty = (base: number, unit: string, scale = scaleOf(unit)) =>
  `${(base / scale).toLocaleString('en-GH', { maximumFractionDigits: 3 })} ${unit}`;
