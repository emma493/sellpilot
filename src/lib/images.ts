/**
 * Branded SVG placeholder: phone silhouette + model label on cardbg tone.
 * Kept for products without an uploaded photo.
 */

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

const objectUrlCache = new Map<number, string>();

/** Object URL for a stored Blob (cached per product id). Falls back to SVG. */
export function productImageSrc(product: { id?: number; imageBlob?: Blob; imageUrl?: string; name: string; specs: string }): string {
  if (product.imageBlob && product.id != null) {
    const cached = objectUrlCache.get(product.id);
    if (cached) return cached;
    const url = URL.createObjectURL(product.imageBlob);
    objectUrlCache.set(product.id, url);
    return url;
  }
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
