/** Generate icon-192.png and icon-512.png from the SellPilot brand.
 *  No external deps: uses Node's built-in zlib for PNG IDAT compression.
 *  Design: brand-orange (#FF4D00) rounded-square with a white phone handset.
 */
import { writeFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';

const BRAND = [0xFF, 0x4D, 0x00]; // #FF4D00
const WHITE = [0xFF, 0xFF, 0xFF];

function crc32(buf) {
  // Simple CRC32 (IEEE) implementation.
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = crc & 1 ? (0xEDB88320 ^ (crc >>> 1)) : crc >>> 1;
    }
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const crcInput = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function ihdr(width, height) {
  const buf = Buffer.alloc(13);
  buf.writeUInt32BE(width, 0);
  buf.writeUInt32BE(height, 4);
  buf[8] = 8; // bit depth
  buf[9] = 2; // color type: RGB
  buf[10] = 0; // compression
  buf[11] = 0; // filter
  buf[12] = 0; // interlace
  return chunk('IHDR', buf);
}

function iend() {
  return chunk('IEND', Buffer.alloc(0));
}

function idat(pixels, width, height) {
  // pixels: Uint8Array of RGBA (we use RGB only). Prepend filter byte 0 per scanline.
  const raw = Buffer.alloc(height * (1 + width * 3));
  let o = 0;
  for (let y = 0; y < height; y++) {
    raw[o++] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 3;
      raw[o++] = pixels[idx];
      raw[o++] = pixels[idx + 1];
      raw[o++] = pixels[idx + 2];
    }
  }
  return chunk('IDAT', deflateRawSync(raw));
}

function drawPhoneHandset(pixels, width, height, cx, cy, r) {
  // Draw a simple phone handset: rounded rectangle (body) + small circle (earpiece).
  const x0 = cx - r / 2;
  const x1 = cx + r / 2;
  const y0 = cy - r / 3;
  const y1 = cy + r / 3;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = x - cx;
      const dy = y - cy;
      // Handset body: rounded rect
      const inBody =
        x >= x0 && x <= x1 && y >= y0 && y <= y1 &&
        (Math.abs(dx) < r / 2 - 6 || Math.abs(dy) < r / 3 - 6);
      // Earpiece: small circle at top
      const inEarpiece = dx * dx + (dy - r / 3) * (dy - r / 3) < (r / 7) * (r / 7);
      if (inBody || inEarpiece) {
        const idx = (y * width + x) * 3;
        pixels[idx] = WHITE[0];
        pixels[idx + 1] = WHITE[1];
        pixels[idx + 2] = WHITE[2];
      }
    }
  }
}

function generate(size, path) {
  const n = size;
  const pixels = new Uint8Array(n * n * 3);
  // Background: brand orange
  for (let i = 0; i < pixels.length; i += 3) {
    pixels[i] = BRAND[0];
    pixels[i + 1] = BRAND[1];
    pixels[i + 2] = BRAND[2];
  }
  // Rounded square: draw a slightly darker rounded rect inset, then white handset
  const pad = n * 0.12;
  const cx = n / 2;
  const cy = n / 2;
  const r = n * 0.38;
  drawPhoneHandset(pixels, n, n, cx, cy, r);

  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const buf = Buffer.concat([
    sig,
    ihdr(n, n),
    idat(pixels, n, n),
    iend(),
  ]);
  writeFileSync(path, buf);
  console.log(`Wrote ${path} (${n}x${n})`);
}

generate(192, 'public/icon-192.png');
generate(512, 'public/icon-512.png');
