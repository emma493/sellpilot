import { useMemo, useState } from 'react';
import type { Product } from '../../lib/db';

export type SortKey = 'popular' | 'price-asc' | 'price-desc' | 'newest' | 'discount';

export const SORT_OPTIONS: Array<{ value: SortKey; label: string }> = [
  { value: 'popular', label: 'Popularity' },
  { value: 'price-asc', label: 'Price: Low to High' },
  { value: 'price-desc', label: 'Price: High to Low' },
  { value: 'newest', label: 'Newest Arrivals' },
  { value: 'discount', label: 'Biggest Discount' },
];

export interface PriceBucket {
  label: string;
  min: number | null;
  max: number | null;
}

export const PRICE_BUCKETS: PriceBucket[] = [
  { label: 'Under GH₵1,000', min: null, max: 1000 },
  { label: 'GH₵1,000 – GH₵2,000', min: 1000, max: 2000 },
  { label: 'GH₵2,000 – GH₵5,000', min: 2000, max: 5000 },
  { label: 'Above GH₵5,000', min: 5000, max: null },
];

export interface FilterChip {
  key: string;
  label: string;
  clear: () => void;
}

function toggle<T>(arr: T[], v: T): T[] {
  return arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v];
}

export function discountPct(p: Product): number {
  if (!p.originalPrice || p.originalPrice <= p.price) return 0;
  return Math.round(((p.originalPrice - p.price) / p.originalPrice) * 100);
}

export function matchesQuery(p: Product, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  const hay = `${p.name} ${p.brand} ${p.model} ${p.specs} ${p.color} ${p.ramGb ?? ''}GB ${p.storageGb ?? ''}GB`.toLowerCase();
  return needle.split(/\s+/).every((tok) => hay.includes(tok));
}

/** Shared catalog filter state (Jumia-style): brand tabs + search + advanced filters + sort. */
export function useProductFilters(products: Product[] | undefined) {
  // Archived products are hidden from the catalog; filter in JS (booleans are not indexed).
  const list = (products ?? []).filter((p) => !p.isArchived);
  const [brand, setBrand] = useState('All');
  const [query, setQuery] = useState('');
  const [minPrice, setMinPrice] = useState<number | null>(null);
  const [maxPrice, setMaxPrice] = useState<number | null>(null);
  const [rams, setRams] = useState<number[]>([]);
  const [storages, setStorages] = useState<number[]>([]);
  const [colors, setColors] = useState<string[]>([]);
  const [inStockOnly, setInStockOnly] = useState(false);
  const [onSaleOnly, setOnSaleOnly] = useState(false);
  const [minRating, setMinRating] = useState(0);
  const [sort, setSort] = useState<SortKey>('popular');

  const brands = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of list) counts.set(p.brand, (counts.get(p.brand) ?? 0) + 1);
    return [...counts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [list]);

  const ramOptions = useMemo(
    () => [...new Set(list.map((p) => p.ramGb ?? 0).filter((r) => r > 0))].sort((a, b) => a - b),
    [list],
  );
  const storageOptions = useMemo(
    () => [...new Set(list.map((p) => p.storageGb ?? 0).filter((s) => s > 0))].sort((a, b) => a - b),
    [list],
  );
  const colorOptions = useMemo(
    () => [...new Set(list.map((p) => p.color).filter(Boolean))].sort(),
    [list],
  );
  const priceBounds = useMemo(() => {
    if (list.length === 0) return { lo: 0, hi: 0 };
    let lo = Infinity;
    let hi = 0;
    for (const p of list) {
      if (p.price < lo) lo = p.price;
      if (p.price > hi) hi = p.price;
    }
    return { lo, hi };
  }, [list]);

  const filtered = useMemo(() => {
    const out = list.filter((p) => {
      if (brand !== 'All' && p.brand !== brand) return false;
      if (!matchesQuery(p, query)) return false;
      if (minPrice != null && p.price < minPrice) return false;
      if (maxPrice != null && p.price > maxPrice) return false;
      if (rams.length > 0 && !rams.includes(p.ramGb ?? 0)) return false;
      if (storages.length > 0 && !storages.includes(p.storageGb ?? 0)) return false;
      if (colors.length > 0 && !colors.includes(p.color)) return false;
      if (inStockOnly && (p.stock ?? 0) <= 0) return false;
      if (onSaleOnly && discountPct(p) <= 0) return false;
      if (minRating > 0 && (p.rating ?? 0) < minRating) return false;
      return true;
    });
    const by: Record<SortKey, (a: Product, b: Product) => number> = {
      popular: (a, b) => Number(b.isPopular) - Number(a.isPopular) || (b.reviewCount ?? 0) - (a.reviewCount ?? 0),
      'price-asc': (a, b) => a.price - b.price,
      'price-desc': (a, b) => b.price - a.price,
      newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
      discount: (a, b) => discountPct(b) - discountPct(a),
    };
    return [...out].sort(by[sort]);
  }, [list, brand, query, minPrice, maxPrice, rams, storages, colors, inStockOnly, onSaleOnly, minRating, sort]);

  const clearAdvanced = () => {
    setMinPrice(null);
    setMaxPrice(null);
    setRams([]);
    setStorages([]);
    setColors([]);
    setInStockOnly(false);
    setOnSaleOnly(false);
    setMinRating(0);
  };
  const clearAll = () => {
    setBrand('All');
    setQuery('');
    clearAdvanced();
    setSort('popular');
  };

  const chips: FilterChip[] = [];
  if (minPrice != null || maxPrice != null) {
    chips.push({
      key: 'price',
      label: `${minPrice ?? 'Min'} – ${maxPrice ?? 'Max'}`,
      clear: () => { setMinPrice(null); setMaxPrice(null); },
    });
  }
  rams.forEach((r) => chips.push({ key: `ram-${r}`, label: `${r}GB RAM`, clear: () => setRams((v) => v.filter((x) => x !== r)) }));
  storages.forEach((s) => chips.push({ key: `st-${s}`, label: `${s}GB`, clear: () => setStorages((v) => v.filter((x) => x !== s)) }));
  colors.forEach((c) => chips.push({ key: `c-${c}`, label: c, clear: () => setColors((v) => v.filter((x) => x !== c)) }));
  if (inStockOnly) chips.push({ key: 'stock', label: 'In stock', clear: () => setInStockOnly(false) });
  if (onSaleOnly) chips.push({ key: 'sale', label: 'On sale', clear: () => setOnSaleOnly(false) });
  if (minRating > 0) chips.push({ key: 'rating', label: `${minRating}★ & up`, clear: () => setMinRating(0) });

  const activeFilterCount =
    chips.length + (brand !== 'All' ? 1 : 0) + (query.trim() ? 1 : 0);

  return {
    // state
    brand, setBrand, query, setQuery,
    minPrice, setMinPrice, maxPrice, setMaxPrice,
    rams, storages, colors,
    toggleRam: (r: number) => setRams((v) => toggle(v, r)),
    toggleStorage: (s: number) => setStorages((v) => toggle(v, s)),
    toggleColor: (c: string) => setColors((v) => toggle(v, c)),
    inStockOnly, setInStockOnly, onSaleOnly, setOnSaleOnly,
    minRating, setMinRating, sort, setSort,
    applyBucket: (b: PriceBucket) => { setMinPrice(b.min); setMaxPrice(b.max); },
    // derived
    brands, ramOptions, storageOptions, colorOptions, priceBounds,
    filtered, chips, activeFilterCount, clearAdvanced, clearAll,
  };
}

export type ProductFilterState = ReturnType<typeof useProductFilters>;
