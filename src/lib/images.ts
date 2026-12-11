/**
 * Phone image layer: fetch CDN renders once, cache binary Blob in IndexedDB.
 * Offline-first: every product renders from an object URL created from its
 * stored Blob; when the network fetch fails we generate a branded SVG
 * placeholder so the UI never breaks, then retry the upgrade when online.
 *
 * All URLs below are royalty-free Unsplash CDN photos, each verified to
 * return HTTP 200 at seed time. Only photos that clearly depict a mobile
 * phone are kept here — lifestyle/desk shots were removed (see Image Audit
 * page). Every brand tab uses unique photos; smaller-brand models reuse a
 * phone photo from another brand (never duplicated inside the same brand
 * tab). Keypad phones carry no photo and render the branded placeholder.
 */

const U = (id: string) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=600&q=80`;

const PHOTOS = {
  apple17Pro: U('1592750475338-74b7b21085ab'),
  iphone17: U('1510557880182-3d4d3cba35a5'),
  iphoneAir: U('1616348436168-de43ad0db179'),
  iphone13: U('1571380401583-72ca84994796'),
  iphone11: U('1591337676887-a217a6970a8a'),
  iphoneXR: U('1556656793-08538906a9f8'),
  s25Ultra: U('1610945415295-d9bbf067e59c'),
  s25Plus: U('1610945265064-0e34e5519bbf'),
  a05: U('1610945264803-c22b62d2a7b3'),
  a05s: U('1600080972464-8e5f35f63d08'),
  a24: U('1523206489230-c012c64b2b48'),
  spark20Pro: U('1511707171634-5f897ff02aa9'),
  spark20: U('1512941937669-90a1b58e7e9c'),
  camon50Pro: U('1565958011703-44f9829ba187'),
  hot40i: U('1598327105666-5b89351aff97'),
  hot40: U('1601784551446-20c9e07cdbdb'),
  smart7: U('1605236453806-6ff36851218e'),
  smart20a: U('1611791484670-ce19b801d192'),
  hot70: U('1606813907291-d86efa9b94db'),
  redmi13c: U('1603921326210-6edd2d60ca68'),
  redmi15: U('1585060544812-6b45742d762f'),
  redmi15c: U('1580910051074-3eb694886505'),
  oneplus13: U('1565849904461-04a58ad377e0'),
};

export const PHONE_IMAGE_URLS: Record<string, string> = {
  // Apple (unique)
  'iPhone 17 Pro': PHOTOS.apple17Pro,
  'iPhone 17': PHOTOS.iphone17,
  'iPhone Air': PHOTOS.iphoneAir,
  'Apple iPhone 13 128GB': PHOTOS.iphone13,
  'Apple iPhone 11 64GB': PHOTOS.iphone11,
  'Apple iPhone XR 64GB': PHOTOS.iphoneXR,
  // Samsung (unique within tab)
  'Samsung Galaxy S25 Ultra': PHOTOS.s25Ultra,
  'Samsung Galaxy S25+': PHOTOS.s25Plus,
  'Samsung Galaxy A05 64GB': PHOTOS.a05,
  'Samsung Galaxy A05s 64GB': PHOTOS.a05s,
  'Samsung Galaxy A15 128GB': PHOTOS.hot40,
  'Samsung Galaxy A15 256GB': PHOTOS.smart7,
  'Samsung Galaxy A24 128GB': PHOTOS.a24,
  'Samsung Galaxy A04e 32GB': PHOTOS.hot70,
  // Tecno (unique within tab)
  'Tecno Spark 20 Pro 256GB': PHOTOS.spark20Pro,
  'Tecno Spark 20 128GB': PHOTOS.spark20,
  'Tecno Spark 20C 128GB': PHOTOS.smart20a,
  'Tecno Pop 8 64GB': PHOTOS.hot40i,
  'Tecno Pop 7 64GB': PHOTOS.redmi15,
  'Tecno Camon 30 256GB': PHOTOS.redmi13c,
  'Tecno Camon 50 Pro 256GB': PHOTOS.camon50Pro,
  // Infinix (unique within tab)
  'Infinix Hot 40i 128GB': PHOTOS.hot40i,
  'Infinix Hot 40 256GB': PHOTOS.hot40,
  'Infinix Smart 7 HD 64GB': PHOTOS.smart7,
  'Infinix Smart 20 64GB': PHOTOS.smart20a,
  'Infinix Smart 20 128GB': PHOTOS.hot70,
  'Infinix Note 30 128GB': PHOTOS.redmi15,
  'Infinix Hot 70 128GB': PHOTOS.redmi15c,
  // Xiaomi (unique within tab)
  'Xiaomi Redmi 13C 128GB': PHOTOS.redmi13c,
  'Xiaomi Redmi 15 128GB': PHOTOS.redmi15,
  'Xiaomi Redmi 15C 256GB': PHOTOS.redmi15c,
  'Xiaomi Redmi Note 10 Pro 256GB': PHOTOS.hot40,
  'Xiaomi Redmi 14C 128GB': PHOTOS.smart20a,
  // OnePlus (unique)
  'OnePlus 13': PHOTOS.oneplus13,
  // Smaller brands: phone-photo reuse across tabs (never duplicated within a brand tab)
  'itel A70 128GB': PHOTOS.spark20,
  'itel P55 128GB': PHOTOS.smart7,
  'itel S24 128GB': PHOTOS.redmi13c,
  // NOTE: 'Nokia 105 Dual SIM' and 'Nokia 225 4G' intentionally have no photo (keypads → placeholder)
  'Nokia G21 128GB': PHOTOS.a05s,
  'Huawei Y9 Prime 2019': PHOTOS.hot40i,
  'Huawei Nova Y72 128GB': PHOTOS.hot70,
  'Oppo A18 128GB': PHOTOS.redmi15,
  'Oppo A60 128GB': PHOTOS.hot40,
  'vivo X300 5G': PHOTOS.hot40,
  'vivo Y28 128GB': PHOTOS.smart7,
  'realme GT 7 Pro': PHOTOS.hot40i,
  'realme C75 128GB': PHOTOS.redmi15c,
  'Google Pixel 10': PHOTOS.redmi13c,
  'Google Pixel 9a 128GB': PHOTOS.redmi15c,
  'Motorola Moto G85 128GB': PHOTOS.smart20a,
  'iQOO 15': PHOTOS.spark20Pro,
};

/**
 * Photo IDs retired after the image audit (non-phone / mismatched shots).
 * Seed treats these as stale catalog photos — not manager overrides —
 * so existing databases migrate to the corrected images.
 */
const RETIRED_IDS = [
  '1580913428023-02c695666b61',
  '1526304640581-d334cdbbf45e',
  '1533228100845-08145b01de14',
  '1541877944-ac82a091518a',
  '1531482615713-2afd69097998',
  '1541807084-5c52b6b3adef',
  '1512499617640-c74ae3a79d37',
  '1555774698-0b77e0d5fac6',
  '1592286927505-1def25115558',
  '1607936854279-55e8a4c64888',
  '1596558450268-9c27524ba856',
  '1574944985070-8f3ebc6b79d2',
];

export const RETIRED_IMAGE_URLS: string[] = RETIRED_IDS.map((id) => U(id));

const ACCENTS = ['#FF7A00', '#7C3AED', '#0EA5E9', '#10B981', '#F43F5E', '#6366F1'];

function accentFor(name: string): string {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return ACCENTS[h % ACCENTS.length];
}

/** Branded SVG placeholder: phone silhouette + model label on cardbg tone. */
export function placeholderSVG(name: string, specs: string): string {
  const accent = accentFor(name);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600">
<rect width="600" height="600" rx="48" fill="#F4F5F7"/>
<rect x="215" y="90" width="170" height="380" rx="42" fill="#111827"/>
<rect x="227" y="104" width="146" height="352" rx="32" fill="${accent}" opacity="0.92"/>
<rect x="227" y="104" width="146" height="352" rx="32" fill="url(#g)" opacity="0.55"/>
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
<stop offset="0" stop-color="#fff" stop-opacity=".7"/>
<stop offset="1" stop-color="#000" stop-opacity=".25"/>
</linearGradient></defs>
<circle cx="300" cy="126" r="7" fill="#111827"/>
<rect x="252" y="300" width="96" height="12" rx="6" fill="#fff" opacity=".85"/>
<text x="300" y="510" text-anchor="middle" font-family="Inter,Arial" font-size="30" font-weight="700" fill="#111827">${escapeXml(name)}</text>
<text x="300" y="540" text-anchor="middle" font-family="Inter,Arial" font-size="20" fill="#6B7280">${escapeXml(specs)}</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export async function fetchImageBlob(url: string, timeoutMs = 8000): Promise<Blob | null> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(url, { signal: ctrl.signal, mode: 'cors' });
    clearTimeout(t);
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith('image/')) return null;
    return blob;
  } catch {
    return null;
  }
}

const objectUrlCache = new Map<number, string>();

/** Object URL for a stored Blob (cached per product id). Falls back to remote URL, then SVG. */
export function productImageSrc(product: { id?: number; imageBlob?: Blob; imageUrl?: string; name: string; specs: string }): string {
  if (product.imageBlob && product.id != null) {
    const cached = objectUrlCache.get(product.id);
    if (cached) return cached;
    const url = URL.createObjectURL(product.imageBlob);
    objectUrlCache.set(product.id, url);
    return url;
  }
  if (product.imageUrl) return product.imageUrl;
  return placeholderSVG(product.name, product.specs);
}

/** Drop cached object URLs so a changed photo renders immediately. */
export function evictImageCache(id?: number): void {
  if (id == null) {
    for (const url of objectUrlCache.values()) URL.revokeObjectURL(url);
    objectUrlCache.clear();
  } else {
    const url = objectUrlCache.get(id);
    if (url) URL.revokeObjectURL(url);
    objectUrlCache.delete(id);
  }
}
