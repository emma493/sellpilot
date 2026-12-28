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
