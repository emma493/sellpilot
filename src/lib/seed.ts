import { db, type Product } from './db';
import { genSalt, hashPassword } from './crypto';
import { fetchImageBlob, PHONE_IMAGE_URLS, RETIRED_IMAGE_URLS } from './images';
import { todayISO } from './utils';

interface SeedProduct extends Omit<Product, 'id' | 'imageBlob' | 'createdAt'> {}

// Prices in Ghana cedis (GH₵), researched from Jumia Ghana market levels.
// Upserted by name: existing rows are updated in place (ids/carts/orders kept).
const CATALOG: SeedProduct[] = [
  // ---- Apple ----
  { name: 'iPhone 17 Pro', brand: 'Apple', model: '17 Pro', specs: '8/256', color: 'Silver', price: 20100, originalPrice: 21000, category: 'Mobile', stock: 24, ramGb: 8, storageGb: 256, rating: 4.8, reviewCount: 412, imageUrl: PHONE_IMAGE_URLS['iPhone 17 Pro'], isPopular: true },
  { name: 'iPhone 17', brand: 'Apple', model: '17', specs: '8/256', color: 'Black', price: 11700, originalPrice: 12300, category: 'Mobile', stock: 29, ramGb: 8, storageGb: 256, rating: 4.7, reviewCount: 356, imageUrl: PHONE_IMAGE_URLS['iPhone 17'], isPopular: false },
  { name: 'iPhone Air', brand: 'Apple', model: 'Air', specs: '8/256', color: 'Blue', price: 13350, originalPrice: 13950, category: 'Mobile', stock: 16, ramGb: 8, storageGb: 256, rating: 4.6, reviewCount: 198, imageUrl: PHONE_IMAGE_URLS['iPhone Air'], isPopular: true },
  { name: 'Apple iPhone 13 128GB', brand: 'Apple', model: '13', specs: '4/128', color: 'Black', price: 4999, originalPrice: 5999, category: 'Mobile', stock: 14, ramGb: 4, storageGb: 128, rating: 4.5, reviewCount: 1204, imageUrl: PHONE_IMAGE_URLS['Apple iPhone 13 128GB'], isPopular: true },
  { name: 'Apple iPhone 11 64GB', brand: 'Apple', model: '11', specs: '4/64', color: 'White', price: 3600, originalPrice: 4200, category: 'Mobile', stock: 11, ramGb: 4, storageGb: 64, rating: 4.4, reviewCount: 2310, imageUrl: PHONE_IMAGE_URLS['Apple iPhone 11 64GB'], isPopular: false },
  { name: 'Apple iPhone XR 64GB', brand: 'Apple', model: 'XR', specs: '3/64', color: 'Black', price: 2600, originalPrice: 3100, category: 'Mobile', stock: 9, ramGb: 3, storageGb: 64, rating: 4.3, reviewCount: 1876, imageUrl: PHONE_IMAGE_URLS['Apple iPhone XR 64GB'], isPopular: false },
  // ---- Samsung ----
  { name: 'Samsung Galaxy S25 Ultra', brand: 'Samsung', model: 'S25 Ultra', specs: '12/512', color: 'Black', price: 18750, originalPrice: 20250, category: 'Mobile', stock: 18, ramGb: 12, storageGb: 512, rating: 4.8, reviewCount: 689, imageUrl: PHONE_IMAGE_URLS['Samsung Galaxy S25 Ultra'], isPopular: true },
  { name: 'Samsung Galaxy S25+', brand: 'Samsung', model: 'S25+', specs: '12/256', color: 'Blue', price: 14985, originalPrice: 15900, category: 'Mobile', stock: 19, ramGb: 12, storageGb: 256, rating: 4.7, reviewCount: 445, imageUrl: PHONE_IMAGE_URLS['Samsung Galaxy S25+'], isPopular: false },
  { name: 'Samsung Galaxy A05 64GB', brand: 'Samsung', model: 'A05', specs: '4/64', color: 'Black', price: 899, originalPrice: 1099, category: 'Mobile', stock: 42, ramGb: 4, storageGb: 64, rating: 4.4, reviewCount: 1932, imageUrl: PHONE_IMAGE_URLS['Samsung Galaxy A05 64GB'], isPopular: true },
  { name: 'Samsung Galaxy A05s 64GB', brand: 'Samsung', model: 'A05s', specs: '4/64', color: 'Black', price: 1099, originalPrice: 1299, category: 'Mobile', stock: 35, ramGb: 4, storageGb: 64, rating: 4.3, reviewCount: 1104, imageUrl: PHONE_IMAGE_URLS['Samsung Galaxy A05s 64GB'], isPopular: false },
  { name: 'Samsung Galaxy A15 128GB', brand: 'Samsung', model: 'A15', specs: '4/128', color: 'Blue', price: 1499, originalPrice: 1799, category: 'Mobile', stock: 38, ramGb: 4, storageGb: 128, rating: 4.5, reviewCount: 2210, imageUrl: PHONE_IMAGE_URLS['Samsung Galaxy A15 128GB'], isPopular: true },
  { name: 'Samsung Galaxy A15 256GB', brand: 'Samsung', model: 'A15', specs: '8/256', color: 'Blue Black', price: 1899, originalPrice: 2199, category: 'Mobile', stock: 26, ramGb: 8, storageGb: 256, rating: 4.5, reviewCount: 987, imageUrl: PHONE_IMAGE_URLS['Samsung Galaxy A15 256GB'], isPopular: false },
  { name: 'Samsung Galaxy A24 128GB', brand: 'Samsung', model: 'A24', specs: '4/128', color: 'Black', price: 1999, originalPrice: 2399, category: 'Mobile', stock: 21, ramGb: 4, storageGb: 128, rating: 4.4, reviewCount: 764, imageUrl: PHONE_IMAGE_URLS['Samsung Galaxy A24 128GB'], isPopular: false },
  { name: 'Samsung Galaxy A04e 32GB', brand: 'Samsung', model: 'A04e', specs: '3/32', color: 'Black', price: 750, originalPrice: 899, category: 'Mobile', stock: 30, ramGb: 3, storageGb: 32, rating: 4.1, reviewCount: 1430, imageUrl: PHONE_IMAGE_URLS['Samsung Galaxy A04e 32GB'], isPopular: false },
  // ---- Tecno ----
  { name: 'Tecno Spark 20 Pro 256GB', brand: 'Tecno', model: 'Spark 20 Pro', specs: '8/256', color: 'Sunset Blush', price: 1649, originalPrice: 1999, category: 'Mobile', stock: 44, ramGb: 8, storageGb: 256, rating: 4.5, reviewCount: 1750, imageUrl: PHONE_IMAGE_URLS['Tecno Spark 20 Pro 256GB'], isPopular: true },
  { name: 'Tecno Spark 20 128GB', brand: 'Tecno', model: 'Spark 20', specs: '4/128', color: 'Gravity Black', price: 1299, originalPrice: 1549, category: 'Mobile', stock: 39, ramGb: 4, storageGb: 128, rating: 4.4, reviewCount: 2010, imageUrl: PHONE_IMAGE_URLS['Tecno Spark 20 128GB'], isPopular: true },
  { name: 'Tecno Spark 20C 128GB', brand: 'Tecno', model: 'Spark 20C', specs: '4/128', color: 'Black', price: 1099, originalPrice: 1299, category: 'Mobile', stock: 47, ramGb: 4, storageGb: 128, rating: 4.3, reviewCount: 1680, imageUrl: PHONE_IMAGE_URLS['Tecno Spark 20C 128GB'], isPopular: false },
  { name: 'Tecno Pop 8 64GB', brand: 'Tecno', model: 'Pop 8', specs: '3/64', color: 'Endless Black', price: 850, originalPrice: 999, category: 'Mobile', stock: 55, ramGb: 3, storageGb: 64, rating: 4.2, reviewCount: 2340, imageUrl: PHONE_IMAGE_URLS['Tecno Pop 8 64GB'], isPopular: true },
  { name: 'Tecno Pop 7 64GB', brand: 'Tecno', model: 'Pop 7', specs: '2/64', color: 'Blue', price: 750, originalPrice: 899, category: 'Mobile', stock: 51, ramGb: 2, storageGb: 64, rating: 4.1, reviewCount: 1890, imageUrl: PHONE_IMAGE_URLS['Tecno Pop 7 64GB'], isPopular: false },
  { name: 'Tecno Camon 30 256GB', brand: 'Tecno', model: 'Camon 30', specs: '8/256', color: 'Basaltic Dark', price: 2499, originalPrice: 2899, category: 'Mobile', stock: 22, ramGb: 8, storageGb: 256, rating: 4.6, reviewCount: 640, imageUrl: PHONE_IMAGE_URLS['Tecno Camon 30 256GB'], isPopular: true },
  { name: 'Tecno Camon 50 Pro 256GB', brand: 'Tecno', model: 'Camon 50 Pro', specs: '8/256', color: 'Moon Shadow', price: 3299, originalPrice: 3799, category: 'Mobile', stock: 17, ramGb: 8, storageGb: 256, rating: 4.6, reviewCount: 210, imageUrl: PHONE_IMAGE_URLS['Tecno Camon 50 Pro 256GB'], isPopular: false },
  // ---- Infinix ----
  { name: 'Infinix Hot 40i 128GB', brand: 'Infinix', model: 'Hot 40i', specs: '4/128', color: 'Starlit Black', price: 1199, originalPrice: 1449, category: 'Mobile', stock: 46, ramGb: 4, storageGb: 128, rating: 4.4, reviewCount: 2140, imageUrl: PHONE_IMAGE_URLS['Infinix Hot 40i 128GB'], isPopular: true },
  { name: 'Infinix Hot 40 256GB', brand: 'Infinix', model: 'Hot 40', specs: '8/256', color: 'Racing Black', price: 1599, originalPrice: 1899, category: 'Mobile', stock: 33, ramGb: 8, storageGb: 256, rating: 4.5, reviewCount: 1290, imageUrl: PHONE_IMAGE_URLS['Infinix Hot 40 256GB'], isPopular: false },
  { name: 'Infinix Smart 7 HD 64GB', brand: 'Infinix', model: 'Smart 7 HD', specs: '2/64', color: 'Ink Black', price: 699, originalPrice: 849, category: 'Mobile', stock: 58, ramGb: 2, storageGb: 64, rating: 4.1, reviewCount: 2410, imageUrl: PHONE_IMAGE_URLS['Infinix Smart 7 HD 64GB'], isPopular: true },
  { name: 'Infinix Smart 20 64GB', brand: 'Infinix', model: 'Smart 20', specs: '4/64', color: 'Shadow Black', price: 799, originalPrice: 949, category: 'Mobile', stock: 49, ramGb: 4, storageGb: 64, rating: 4.2, reviewCount: 420, imageUrl: PHONE_IMAGE_URLS['Infinix Smart 20 64GB'], isPopular: false },
  { name: 'Infinix Smart 20 128GB', brand: 'Infinix', model: 'Smart 20', specs: '4/128', color: 'Cloud Blue', price: 949, originalPrice: 1099, category: 'Mobile', stock: 41, ramGb: 4, storageGb: 128, rating: 4.3, reviewCount: 380, imageUrl: PHONE_IMAGE_URLS['Infinix Smart 20 128GB'], isPopular: false },
  { name: 'Infinix Note 30 128GB', brand: 'Infinix', model: 'Note 30', specs: '8/128', color: 'Obsidian Black', price: 1799, originalPrice: 2099, category: 'Mobile', stock: 25, ramGb: 8, storageGb: 128, rating: 4.5, reviewCount: 890, imageUrl: PHONE_IMAGE_URLS['Infinix Note 30 128GB'], isPopular: true },
  { name: 'Infinix Hot 70 128GB', brand: 'Infinix', model: 'Hot 70', specs: '4/128', color: 'Silver', price: 1349, originalPrice: 1599, category: 'Mobile', stock: 29, ramGb: 4, storageGb: 128, rating: 4.3, reviewCount: 310, imageUrl: PHONE_IMAGE_URLS['Infinix Hot 70 128GB'], isPopular: false },
  // ---- Xiaomi ----
  { name: 'Xiaomi Redmi 13C 128GB', brand: 'Xiaomi', model: 'Redmi 13C', specs: '6/128', color: 'Black', price: 1099, originalPrice: 1299, category: 'Mobile', stock: 37, ramGb: 6, storageGb: 128, rating: 4.4, reviewCount: 1560, imageUrl: PHONE_IMAGE_URLS['Xiaomi Redmi 13C 128GB'], isPopular: true },
  { name: 'Xiaomi Redmi 15 128GB', brand: 'Xiaomi', model: 'Redmi 15', specs: '6/128', color: 'Purple', price: 1399, originalPrice: 1649, category: 'Mobile', stock: 31, ramGb: 6, storageGb: 128, rating: 4.4, reviewCount: 540, imageUrl: PHONE_IMAGE_URLS['Xiaomi Redmi 15 128GB'], isPopular: false },
  { name: 'Xiaomi Redmi 15C 256GB', brand: 'Xiaomi', model: 'Redmi 15C', specs: '8/256', color: 'Green', price: 1599, originalPrice: 1849, category: 'Mobile', stock: 28, ramGb: 8, storageGb: 256, rating: 4.5, reviewCount: 430, imageUrl: PHONE_IMAGE_URLS['Xiaomi Redmi 15C 256GB'], isPopular: false },
  { name: 'Xiaomi Redmi Note 10 Pro 256GB', brand: 'Xiaomi', model: 'Note 10 Pro', specs: '8/256', color: 'White', price: 2299, originalPrice: 2699, category: 'Mobile', stock: 15, ramGb: 8, storageGb: 256, rating: 4.6, reviewCount: 1980, imageUrl: PHONE_IMAGE_URLS['Xiaomi Redmi Note 10 Pro 256GB'], isPopular: true },
  { name: 'Xiaomi Redmi 14C 128GB', brand: 'Xiaomi', model: 'Redmi 14C', specs: '4/128', color: 'Black', price: 999, originalPrice: 1199, category: 'Mobile', stock: 36, ramGb: 4, storageGb: 128, rating: 4.2, reviewCount: 720, imageUrl: PHONE_IMAGE_URLS['Xiaomi Redmi 14C 128GB'], isPopular: false },
  // ---- itel ----
  { name: 'itel A70 128GB', brand: 'Itel', model: 'A70', specs: '3/128', color: 'Black', price: 899, originalPrice: 1049, category: 'Mobile', stock: 43, ramGb: 3, storageGb: 128, rating: 4.1, reviewCount: 960, imageUrl: PHONE_IMAGE_URLS['itel A70 128GB'], isPopular: false },
  { name: 'itel P55 128GB', brand: 'Itel', model: 'P55', specs: '4/128', color: 'Blue', price: 999, originalPrice: 1149, category: 'Mobile', stock: 39, ramGb: 4, storageGb: 128, rating: 4.2, reviewCount: 610, imageUrl: PHONE_IMAGE_URLS['itel P55 128GB'], isPopular: false },
  { name: 'itel S24 128GB', brand: 'Itel', model: 'S24', specs: '4/128', color: 'Green', price: 1099, originalPrice: 1299, category: 'Mobile', stock: 34, ramGb: 4, storageGb: 128, rating: 4.2, reviewCount: 380, imageUrl: PHONE_IMAGE_URLS['itel S24 128GB'], isPopular: false },
  // ---- Nokia ----
  { name: 'Nokia 105 Dual SIM', brand: 'Nokia', model: '105', specs: '0/0', color: 'Black', price: 177, originalPrice: 220, category: 'Mobile', stock: 60, ramGb: 0, storageGb: 0, rating: 4.0, reviewCount: 1320, imageUrl: PHONE_IMAGE_URLS['Nokia 105 Dual SIM'], isPopular: false },
  { name: 'Nokia 225 4G', brand: 'Nokia', model: '225', specs: '0/0', color: 'Blue', price: 450, originalPrice: 550, category: 'Mobile', stock: 0, ramGb: 0, storageGb: 0, rating: 3.9, reviewCount: 410, imageUrl: PHONE_IMAGE_URLS['Nokia 225 4G'], isPopular: false },
  { name: 'Nokia G21 128GB', brand: 'Nokia', model: 'G21', specs: '4/128', color: 'Nordic Blue', price: 1499, originalPrice: 1799, category: 'Mobile', stock: 18, ramGb: 4, storageGb: 128, rating: 4.2, reviewCount: 350, imageUrl: PHONE_IMAGE_URLS['Nokia G21 128GB'], isPopular: false },
  // ---- Huawei ----
  { name: 'Huawei Y9 Prime 2019', brand: 'Huawei', model: 'Y9 Prime', specs: '4/128', color: 'Black', price: 1299, originalPrice: 1599, category: 'Mobile', stock: 0, ramGb: 4, storageGb: 128, rating: 4.3, reviewCount: 1740, imageUrl: PHONE_IMAGE_URLS['Huawei Y9 Prime 2019'], isPopular: false },
  { name: 'Huawei Nova Y72 128GB', brand: 'Huawei', model: 'Nova Y72', specs: '8/128', color: 'Green', price: 1899, originalPrice: 2199, category: 'Mobile', stock: 16, ramGb: 8, storageGb: 128, rating: 4.4, reviewCount: 290, imageUrl: PHONE_IMAGE_URLS['Huawei Nova Y72 128GB'], isPopular: false },
  // ---- Oppo / Vivo / Realme ----
  { name: 'Oppo A18 128GB', brand: 'Oppo', model: 'A18', specs: '4/128', color: 'Black', price: 1299, originalPrice: 1499, category: 'Mobile', stock: 24, ramGb: 4, storageGb: 128, rating: 4.3, reviewCount: 540, imageUrl: PHONE_IMAGE_URLS['Oppo A18 128GB'], isPopular: false },
  { name: 'Oppo A60 128GB', brand: 'Oppo', model: 'A60', specs: '8/128', color: 'Purple', price: 1799, originalPrice: 2099, category: 'Mobile', stock: 19, ramGb: 8, storageGb: 128, rating: 4.4, reviewCount: 260, imageUrl: PHONE_IMAGE_URLS['Oppo A60 128GB'], isPopular: false },
  { name: 'vivo X300 5G', brand: 'vivo', model: 'X300', specs: '12/256', color: 'Blue', price: 11700, originalPrice: 12375, category: 'Mobile', stock: 31, ramGb: 12, storageGb: 256, rating: 4.6, reviewCount: 187, imageUrl: PHONE_IMAGE_URLS['vivo X300 5G'], isPopular: true },
  { name: 'vivo Y28 128GB', brand: 'vivo', model: 'Y28', specs: '6/128', color: 'Orange', price: 1499, originalPrice: 1749, category: 'Mobile', stock: 27, ramGb: 6, storageGb: 128, rating: 4.3, reviewCount: 320, imageUrl: PHONE_IMAGE_URLS['vivo Y28 128GB'], isPopular: false },
  { name: 'realme GT 7 Pro', brand: 'realme', model: 'GT 7 Pro', specs: '12/256', color: 'Orange', price: 7500, originalPrice: 8100, category: 'Mobile', stock: 34, ramGb: 12, storageGb: 256, rating: 4.6, reviewCount: 145, imageUrl: PHONE_IMAGE_URLS['realme GT 7 Pro'], isPopular: true },
  { name: 'realme C75 128GB', brand: 'realme', model: 'C75', specs: '8/128', color: 'Gold', price: 1399, originalPrice: 1649, category: 'Mobile', stock: 30, ramGb: 8, storageGb: 128, rating: 4.3, reviewCount: 280, imageUrl: PHONE_IMAGE_URLS['realme C75 128GB'], isPopular: false },
  // ---- OnePlus / Google / Motorola / iQOO ----
  { name: 'OnePlus 13', brand: 'OnePlus', model: '13', specs: '12/256', color: 'Black', price: 11250, originalPrice: 12000, category: 'Mobile', stock: 21, ramGb: 12, storageGb: 256, rating: 4.7, reviewCount: 230, imageUrl: PHONE_IMAGE_URLS['OnePlus 13'], isPopular: false },
  { name: 'Google Pixel 10', brand: 'Google', model: 'Pixel 10', specs: '8/256', color: 'Black', price: 13455, originalPrice: 14400, category: 'Mobile', stock: 22, ramGb: 8, storageGb: 256, rating: 4.6, reviewCount: 310, imageUrl: PHONE_IMAGE_URLS['Google Pixel 10'], isPopular: false },
  { name: 'Google Pixel 9a 128GB', brand: 'Google', model: '9a', specs: '8/128', color: 'White', price: 7499, originalPrice: 8299, category: 'Mobile', stock: 13, ramGb: 8, storageGb: 128, rating: 4.5, reviewCount: 190, imageUrl: PHONE_IMAGE_URLS['Google Pixel 9a 128GB'], isPopular: false },
  { name: 'Motorola Moto G85 128GB', brand: 'Motorola', model: 'Moto G85', specs: '8/128', color: 'Grey', price: 2199, originalPrice: 2599, category: 'Mobile', stock: 17, ramGb: 8, storageGb: 128, rating: 4.3, reviewCount: 150, imageUrl: PHONE_IMAGE_URLS['Motorola Moto G85 128GB'], isPopular: false },
  { name: 'iQOO 15', brand: 'iQOO', model: '15', specs: '16/512', color: 'Silver', price: 10800, originalPrice: 11400, category: 'Mobile', stock: 27, ramGb: 16, storageGb: 512, rating: 4.6, reviewCount: 98, imageUrl: PHONE_IMAGE_URLS['iQOO 15'], isPopular: true },
];

export async function ensureSeeded(): Promise<void> {
  // 1. Manager account (secure salted hash, seeded once)
  const managerCount = await db.users.where('email').equals('manager@example.com').count();
  if (managerCount === 0) {
    const salt = genSalt();
    const passwordHash = await hashPassword('admin123', salt);
    await db.users.add({
      email: 'manager@example.com',
      passwordHash,
      salt,
      role: 'Manager',
      fullName: 'Store Manager',
      avatar: '',
      isActive: true,
      createdAt: todayISO(),
    });
  }

  // 2. Product catalog — seed only on first install.
  const catalogSeeded = await db.settings.where('key').equals('catalogSeeded').first();
  if (!catalogSeeded) {
    await ensureCatalog();
    await db.settings.add({ key: 'catalogSeeded', value: '1' });
  } else {
    // Already seeded: only fill missing image blobs, never touch price/name/specs/category.
    await upgradeMissingBlobs();
  }

  // 3. Default promo + tax settings
  const promo = await db.settings.where('key').equals('promoPct').first();
  if (!promo) {
    await db.settings.add({ key: 'promoPct', value: '12' });
  }
  const tax = await db.settings.where('key').equals('defaultTaxPct').first();
  if (!tax) {
    await db.settings.add({ key: 'defaultTaxPct', value: '0' });
  }
  // 4. Default discount limits
  const maxDiscWorker = await db.settings.where('key').equals('maxDiscountPct.Worker').first();
  if (!maxDiscWorker) {
    await db.settings.add({ key: 'maxDiscountPct.Worker', value: '5' });
  }
  const maxDiscManager = await db.settings.where('key').equals('maxDiscountPct.Manager').first();
  if (!maxDiscManager) {
    await db.settings.add({ key: 'maxDiscountPct.Manager', value: '90' });
  }
}

async function ensureCatalog(): Promise<void> {
  const now = todayISO();
  // Fetch CDN images in parallel (each capped at ~8s); failures fall back to SVG at render.
  const blobs = await Promise.all(
    CATALOG.map((p) => (p.imageUrl ? fetchImageBlob(p.imageUrl) : Promise.resolve(null))),
  );
  for (let i = 0; i < CATALOG.length; i++) {
    const p = CATALOG[i];
    const blob = blobs[i] ?? undefined;
    const existing = await db.products.where('name').equals(p.name).first();
    if (existing?.id != null) {
      // Never overwrite price, name, specs, category, or stock — only image-related fields.
      const imageOnly = {
        isPopular: p.isPopular,
        ramGb: p.ramGb,
        storageGb: p.storageGb,
        rating: p.rating,
        reviewCount: p.reviewCount,
      };
      if (!p.imageUrl) {
        // Catalog says no photo (e.g. keypads): strip any wrong photo.
        await db.products.update(existing.id, imageOnly);
        await db.products
          .where('id')
          .equals(existing.id)
          .modify((x: Product) => {
            delete x.imageUrl;
            delete x.imageBlob;
          });
      } else if (
        !existing.imageUrl ||
        existing.imageUrl === p.imageUrl ||
        RETIRED_IMAGE_URLS.includes(existing.imageUrl)
      ) {
        // Untouched by manager (or holding a retired audit photo): apply catalog photo.
        // Retired URLs always refetch so the corrected image replaces the bad blob.
        const fresh = RETIRED_IMAGE_URLS.includes(existing.imageUrl ?? '') ? blob : (existing.imageBlob ?? blob);
        await db.products.update(existing.id, { ...imageOnly, imageUrl: p.imageUrl, imageBlob: fresh });
      } else {
        // Manager customized this photo in the Image Audit page: keep their URL,
        // only fill in a missing blob.
        await db.products.update(existing.id, imageOnly);
        if (!existing.imageBlob && blob) {
          await db.products.update(existing.id, { imageBlob: blob });
        }
      }
    } else {
      await db.products.add({ ...p, imageBlob: blob, createdAt: now });
    }
  }
  // Background upgrade: fill in any missing blobs when online (fire-and-forget).
  void upgradeMissingBlobs();
}

async function upgradeMissingBlobs(): Promise<void> {
  try {
    const missing = await db.products.filter((p) => !p.imageBlob && !!p.imageUrl).toArray();
    for (const p of missing) {
      const blob = await fetchImageBlob(p.imageUrl!);
      if (blob && p.id != null) {
        await db.products.update(p.id, { imageBlob: blob });
      }
    }
  } catch {
    // offline — placeholders keep rendering
  }
}
