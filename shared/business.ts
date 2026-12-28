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
