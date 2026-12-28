import { Hono } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { hmac, now, same, sha256, startSession, withDb, type App } from './auth';
import { checkout } from './checkout';
import { completeSetup, verifyCode } from './setup';
import { shop } from './shop';
import { online } from './online';
import { UNITS, type UnitId } from '../shared/business';
import { requireRole } from './auth';

const app = new Hono<App>().basePath('/api');

app.use('*', async (c, next) => {
  const origin = c.req.header('Origin');
  if (c.req.method !== 'GET' && origin && origin !== new URL(c.req.url).origin) return c.json({ error: 'Bad origin' }, 403);
  await next();
  c.header('Cache-Control', c.res.headers.get('Cache-Control') ?? 'no-store');
});
app.use('*', withDb);

app.route('/shop', shop);     // website customers
app.route('/online', online); // staff

/* ---------- setup ---------- */

app.get('/setup', async (c) => {
  const r = await c.get('db').execute('SELECT EXISTS(SELECT 1 FROM users) AS done');
  return c.json({ needsSetup: !Number(r.rows[0].done) });
});

app.post('/setup/verify-code', verifyCode);
app.post('/setup', completeSetup);

/* ---------- auth ---------- */

app.get('/auth/me', requireRole('Manager', 'Worker', 'Delivery'), async (c) => {
  const user = c.get('user');
  const r = await c.get('db').execute({ sql: 'SELECT id, full_name, role, email FROM users WHERE id = ?', args: [user.id] });
  const row = r.rows[0];
  return c.json({ id: Number(row.id), fullName: String(row.full_name), role: user.role, email: String(row.email) });
});

app.post('/auth/logout', async (c) => {
  const cookie = getCookie(c, 'sp');
  if (cookie) {
    await c.get('db').execute({ sql: 'DELETE FROM sessions WHERE token_hash = ?', args: [await sha256(cookie)] });
  }
  setCookie(c, 'sp', '', { path: '/', maxAge: 0 });
  return c.json({ ok: true });
});

app.post('/auth/salt', async (c) => {
  const email = (await c.req.json<{ email: string }>()).email.trim().toLowerCase();
  const r = await c.get('db').execute({ sql: 'SELECT salt FROM users WHERE email = ?', args: [email] });
  const salt = r.rows[0] ? String(r.rows[0].salt) : (await hmac(c.env.PEPPER, `salt:${email}`)).slice(0, 32);
  return c.json({ salt });
});

app.post('/auth/login', async (c) => {
  const b = await c.req.json<{ email: string; clientHash: string }>();
  const email = b.email.trim().toLowerCase();
  const db = c.get('db');
  const key = `${email}|${c.req.header('CF-Connecting-IP') ?? ''}`;
  const since = new Date(Date.now() - 15 * 60_000).toISOString();
  const tries = await db.execute({ sql: 'SELECT COUNT(*) n FROM login_attempts WHERE key = ? AND at > ?', args: [key, since] });
  if (Number(tries.rows[0].n) >= 5) return c.json({ error: 'Too many attempts. Wait 15 minutes.' }, 429);
  const u = (await db.execute({ sql: 'SELECT id, password_hash, is_active, must_change_password FROM users WHERE email = ?', args: [email] })).rows[0];
  const hash = await hmac(c.env.PEPPER, b.clientHash);
  if (!u || !Number(u.is_active) || !same(hash, String(u.password_hash))) {
    await db.execute({ sql: 'INSERT INTO login_attempts VALUES (?,?)', args: [key, now()] });
    return c.json({ error: 'Wrong email or password' }, 401);
  }
  if (Number(u.must_change_password)) {
    await startSession(c, Number(u.id));
    return c.json({ ok: true, mustChangePassword: true });
  }
  await db.batch([
    { sql: 'DELETE FROM login_attempts WHERE key = ?', args: [key] },
    { sql: 'UPDATE users SET last_login = ? WHERE id = ?', args: [now(), u.id] },
  ], 'write');
  await startSession(c, Number(u.id));
  return c.json({ ok: true });
});

app.post('/auth/password', requireRole('Manager', 'Worker', 'Delivery'), async (c) => {
  const user = c.get('user');
  const b = await c.req.json<{ salt: string; clientHash: string }>();
  await c.get('db').execute({
    sql: 'UPDATE users SET salt = ?, password_hash = ?, must_change_password = 0 WHERE id = ?',
    args: [b.salt, await hmac(c.env.PEPPER, b.clientHash), user.id],
  });
  return c.json({ ok: true });
});

/* ---------- public ---------- */

app.get('/public', async (c) => {
  const [rows, users] = await c.get('db').batch([
    "SELECT key, value FROM settings WHERE key IN ('shopName','logo','brandColor','businessTypes','units','features')",
    'SELECT EXISTS(SELECT 1 FROM users) AS done',
  ], 'read');
  const s = new Map(rows.rows.map((row) => [String(row.key), String(row.value)]));
  const json = (k: string, fallback: unknown) => { try { return JSON.parse(s.get(k) ?? ''); } catch { return fallback; } };
  return c.json({
    needsSetup: !Number(users.rows[0].done),
    shopName: s.get('shopName') ?? '', logo: s.get('logo') ?? '', brandColor: s.get('brandColor') || '#2563EB',
    businessTypes: json('businessTypes', []), units: json('units', ['piece']), features: json('features', {}),
  });
});

/* ---------- settings ---------- */

app.get('/settings', requireRole('Manager', 'Worker'), async (c) => {
  const r = await c.get('db').execute('SELECT key, value FROM settings');
  const s = new Map(r.rows.map((row) => [String(row.key), String(row.value)]));
  return c.json(Object.fromEntries(s));
});

app.put('/settings', requireRole('Manager'), async (c) => {
  const b = await c.req.json<{ key: string; value: string }>();
  await c.get('db').execute({
    sql: 'INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    args: [b.key, b.value],
  });
  return c.json({ ok: true });
});

/* ---------- users ---------- */

app.get('/users', requireRole('Manager'), async (c) => {
  const r = await c.get('db').execute('SELECT id, email, full_name, role, is_active, must_change_password, created_at, last_login FROM users ORDER BY created_at');
  return c.json(r.rows.map((row: any) => ({ id: Number(row.id), email: String(row.email), fullName: String(row.full_name), role: row.role, isActive: Number(row.is_active) === 1, mustChangePassword: Number(row.must_change_password) === 1, createdAt: String(row.created_at), lastLogin: row.last_login ? String(row.last_login) : null })));
});

app.post('/users', requireRole('Manager'), async (c) => {
  const b = await c.req.json<{ fullName: string; email: string; role: 'Manager' | 'Worker'; salt: string; clientHash: string }>();
  if (b.role !== 'Manager' && b.role !== 'Worker') return c.json({ error: 'Unknown role' }, 400);
  const r = await c.get('db').execute({
    sql: 'INSERT INTO users (email, full_name, role, salt, password_hash, created_at) VALUES (?,?,?,?,?,?) RETURNING id',
    args: [b.email.trim().toLowerCase(), b.fullName.trim(), b.role, b.salt, await hmac(c.env.PEPPER, b.clientHash), now()],
  });
  return c.json({ id: Number(r.rows[0].id) });
});

app.patch('/users/:id', requireRole('Manager'), async (c) => {
  const id = Number(c.req.param('id'));
  const b = await c.req.json<{ fullName?: string; email?: string; role?: 'Manager' | 'Worker'; isActive?: boolean }>();
  const sets: string[] = [];
  const args: (string | number)[] = [];
  if (b.fullName !== undefined) { sets.push('full_name = ?'); args.push(b.fullName.trim()); }
  if (b.email !== undefined) { sets.push('email = ?'); args.push(b.email.trim().toLowerCase()); }
  if (b.role !== undefined) { sets.push('role = ?'); args.push(b.role); }
  if (b.isActive !== undefined) { sets.push('is_active = ?'); args.push(b.isActive ? 1 : 0); }
  if (sets.length === 0) return c.json({ error: 'Nothing to update' }, 400);
  args.push(id);
  await c.get('db').execute({ sql: `UPDATE users SET ${sets.join(', ')} WHERE id = ?`, args });
  return c.json({ ok: true });
});

app.delete('/users/:id', requireRole('Manager'), async (c) => {
  const id = Number(c.req.param('id'));
  const r = await c.get('db').execute({ sql: 'SELECT COUNT(*) n FROM orders WHERE worker_id = ?', args: [id] });
  if (Number(r.rows[0].n) > 0) return c.json({ error: 'Cannot delete a user with order history' }, 409);
  const r2 = await c.get('db').execute({ sql: 'SELECT COUNT(*) n FROM users WHERE role = ? AND is_active = 1', args: ['Manager'] });
  const u = (await c.get('db').execute({ sql: 'SELECT role FROM users WHERE id = ?', args: [id] })).rows[0];
  if (Number(r2.rows[0].n) <= 1 && u && String(u.role) === 'Manager') return c.json({ error: 'Last active Manager cannot be removed' }, 409);
  await c.get('db').execute({ sql: 'DELETE FROM sessions WHERE user_id = ?', args: [id] });
  await c.get('db').execute({ sql: 'DELETE FROM users WHERE id = ?', args: [id] });
  return c.json({ ok: true });
});

app.post('/orders', requireRole('Manager', 'Worker'), checkout);

/* ---------- approvals ---------- */

app.post('/approvals', requireRole('Manager', 'Worker'), async (c) => {
  const user = c.get('user');
  const b = await c.req.json<{ email: string; password: string; maxPct: number }>();
  const db = c.get('db');
  const key = `${b.email}|${c.req.header('CF-Connecting-IP') ?? ''}`;
  const since = new Date(Date.now() - 15 * 60_000).toISOString();
  const tries = await db.execute({ sql: 'SELECT COUNT(*) n FROM login_attempts WHERE key = ? AND at > ?', args: [key, since] });
  if (Number(tries.rows[0].n) >= 5) return c.json({ error: 'Too many attempts. Wait 15 minutes.' }, 429);
  const u = (await db.execute({ sql: 'SELECT id, password_hash, is_active FROM users WHERE email = ? AND role = ?', args: [b.email.trim().toLowerCase(), 'Manager'] })).rows[0];
  const hash = await hmac(c.env.PEPPER, b.password);
  if (!u || !Number(u.is_active) || !same(hash, String(u.password_hash))) {
    await db.execute({ sql: 'INSERT INTO login_attempts VALUES (?,?)', args: [key, now()] });
    return c.json({ error: 'Wrong manager credentials' }, 401);
  }
  const token = crypto.getRandomValues(new Uint8Array(32));
  const tokenHex = [...token].map((x) => x.toString(16).padStart(2, '0')).join('');
  await db.execute({
    sql: 'INSERT INTO approvals (token_hash, manager_id, worker_id, max_pct, expires_at) VALUES (?,?,?,?,?)',
    args: [await hmac(c.env.PEPPER, tokenHex), Number(u.id), user.id, Math.min(90, Math.max(0, Number(b.maxPct) || 0)), new Date(Date.now() + 5 * 60_000).toISOString()],
  });
  await db.execute({ sql: 'DELETE FROM login_attempts WHERE key = ?', args: [key] });
  return c.json({ token: tokenHex, expiresIn: 5 * 60 });
});

/* ---------- products ---------- */

app.get('/products', requireRole('Manager', 'Worker'), async (c) => {
  const user = c.get('user');
  const db = c.get('db');
  const r = await db.execute(`SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.is_archived = 0 ORDER BY p.name`);
  const rows = r.rows as any[];
  const isWorker = user.role === 'Worker';
  return c.json(rows.map((p) => ({
    id: Number(p.id), name: String(p.name), brand: String(p.brand), model: String(p.model), specs: String(p.specs),
    color: String(p.color), categoryId: p.category_id ? Number(p.category_id) : null, categoryName: p.category_name ? String(p.category_name) : null,
    price: Number(p.price), originalPrice: Number(p.original_price), ...(!isWorker ? { costPrice: p.cost_price != null ? Number(p.cost_price) : null } : {}),
    stock: Number(p.stock), lowStockThreshold: Number(p.low_stock_threshold), ramGb: p.ram_gb ? Number(p.ram_gb) : null,
    storageGb: p.storage_gb ? Number(p.storage_gb) : null, barcode: p.barcode ? String(p.barcode) : null,
    tracksImei: Number(p.tracks_imei) === 1, isPopular: Number(p.is_popular) === 1, isArchived: Number(p.is_archived) === 1,
    imageFlag: Number(p.image_flag) === 1, createdAt: String(p.created_at), updatedAt: String(p.updated_at),
    unit: String(p.unit), qtyScale: Number(p.qty_scale), expiryDate: p.expiry_date ? String(p.expiry_date) : null,
    wholesalePrice: p.wholesale_price != null ? Number(p.wholesale_price) : null,
    wholesaleMinQty: p.wholesale_min_qty != null ? Number(p.wholesale_min_qty) : null,
    warrantyMonths: p.warranty_months != null ? Number(p.warranty_months) : null,
  })));
});

app.post('/products', requireRole('Manager'), async (c) => {
  const b = await c.req.json<{ name: string; brand?: string; model?: string; specs?: string; color?: string; categoryId?: number; price: number; originalPrice?: number; costPrice?: number; stock?: number; lowStockThreshold?: number; ramGb?: number; storageGb?: number; barcode?: string; tracksImei?: boolean; isPopular?: boolean }>();
  const db = c.get('db');
  const at = now();
  const r = await db.execute({
    sql: `INSERT INTO products (name, brand, model, specs, color, category_id, price, original_price, cost_price, stock, low_stock_threshold, ram_gb, storage_gb, barcode, tracks_imei, is_popular, is_archived, image_flag, created_at, updated_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,0,?,?) RETURNING id`,
    args: [b.name.trim(), b.brand ?? '', b.model ?? '', b.specs ?? '', b.color ?? '', b.categoryId ?? null, b.price, b.originalPrice ?? b.price, b.costPrice ?? null, b.stock ?? 0, b.lowStockThreshold ?? 3, b.ramGb ?? null, b.storageGb ?? null, b.barcode ?? null, b.tracksImei ? 1 : 0, b.isPopular ? 1 : 0, at, at],
  });
  return c.json({ id: Number(r.rows[0].id) });
});

app.patch('/products/:id', requireRole('Manager'), async (c) => {
  const id = Number(c.req.param('id'));
  const b = await c.req.json<{ name?: string; brand?: string; model?: string; specs?: string; color?: string; categoryId?: number; price?: number; originalPrice?: number; costPrice?: number; stock?: number; lowStockThreshold?: number; ramGb?: number; storageGb?: number; barcode?: string; tracksImei?: boolean; isPopular?: boolean; isArchived?: boolean; imageFlag?: boolean }>();
  const sets: string[] = [];
  const args: (string | number | null)[] = [];
  const setIf = (col: string, val: unknown) => { if (val !== undefined) { sets.push(`${col} = ?`); args.push(val); } };
  setIf('name', b.name?.trim());
  setIf('brand', b.brand);
  setIf('model', b.model);
  setIf('specs', b.specs);
  setIf('color', b.color);
  setIf('category_id', b.categoryId);
  setIf('price', b.price);
  setIf('original_price', b.originalPrice);
  setIf('cost_price', b.costPrice);
  setIf('stock', b.stock);
  setIf('low_stock_threshold', b.lowStockThreshold);
  setIf('ram_gb', b.ramGb);
  setIf('storage_gb', b.storageGb);
  setIf('barcode', b.barcode);
  const flag = (v?: boolean) => (v === undefined ? undefined : v ? 1 : 0);
  setIf('tracks_imei', flag(b.tracksImei));
  setIf('is_popular', flag(b.isPopular));
  setIf('is_archived', flag(b.isArchived));
  setIf('image_flag', flag(b.imageFlag));
  setIf('updated_at', now());
  if (sets.length === 0) return c.json({ error: 'Nothing to update' }, 400);
  args.push(id);
  await c.get('db').execute({ sql: `UPDATE products SET ${sets.join(', ')} WHERE id = ?`, args });
  return c.json({ ok: true });
});

app.delete('/products/:id', requireRole('Manager'), async (c) => {
  const id = Number(c.req.param('id'));
  const db = c.get('db');
  const used = await db.execute({ sql: 'SELECT COUNT(*) n FROM order_items WHERE product_id = ?', args: [id] });
  const moved = await db.execute({ sql: 'SELECT COUNT(*) n FROM stock_movements WHERE product_id = ?', args: [id] });
  if (Number(used.rows[0].n) > 0 || Number(moved.rows[0].n) > 0) {
    await db.execute({ sql: 'UPDATE products SET is_archived = 1, updated_at = ? WHERE id = ?', args: [now(), id] });
    return c.json({ archived: true });
  }
  await db.execute({ sql: 'DELETE FROM product_images WHERE product_id = ?', args: [id] });
  await db.execute({ sql: 'DELETE FROM products WHERE id = ?', args: [id] });
  return c.json({ ok: true });
});

app.put('/products/:id/image', requireRole('Manager'), async (c) => {
  const id = Number(c.req.param('id'));
  const body = await c.req.parseBody();
  const file = body.file as File | undefined;
  if (!file) return c.json({ error: 'No file' }, 400);
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowed.includes(file.type)) return c.json({ error: 'JPEG, PNG or WebP only' }, 400);
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength > 200 * 1024) return c.json({ error: 'Image must be under 200 KB' }, 400);
  await c.get('db').execute({
    sql: 'INSERT INTO product_images (product_id, mime, data, updated_at) VALUES (?,?,?,?) ON CONFLICT(product_id) DO UPDATE SET mime = excluded.mime, data = excluded.data, updated_at = excluded.updated_at',
    args: [id, file.type, new Uint8Array(bytes), now()],
  });
  await c.get('db').execute({ sql: 'UPDATE products SET image_flag = 0, updated_at = ? WHERE id = ?', args: [now(), id] });
  return c.json({ ok: true });
});

app.get('/images/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const r = await c.get('db').execute({ sql: 'SELECT mime, data FROM product_images WHERE product_id = ?', args: [id] });
  if (!r.rows[0]) return c.json({ error: 'No image' }, 404);
  const row = r.rows[0] as any;
  return c.body(new Uint8Array(row.data as ArrayBuffer), 200, { 'Content-Type': String(row.mime) });
});

app.get('/products/:id/movements', requireRole('Manager', 'Worker'), async (c) => {
  const id = Number(c.req.param('id'));
  const r = await c.get('db').execute({ sql: 'SELECT * FROM stock_movements WHERE product_id = ? ORDER BY created_at DESC', args: [id] });
  return c.json(r.rows);
});

app.get('/serials', requireRole('Manager', 'Worker'), async (c) => {
  const productId = c.req.query('productId');
  const status = c.req.query('status') ?? 'in_stock';
  if (!productId) return c.json({ error: 'productId required' }, 400);
  const r = await c.get('db').execute({ sql: 'SELECT imei FROM serials WHERE product_id = ? AND status = ?', args: [Number(productId), status] });
  return c.json(r.rows.map((row: any) => String(row.imei)));
});

/* Unit, wholesale, expiry and warranty: saved separately so the old product code stays as it is. */
app.put('/products/:id/extras', requireRole('Manager'), async (c) => {
  const id = Number(c.req.param('id'));
  const b = await c.req.json<{ unit: string; wholesalePrice?: number | null; wholesaleMinQty?: number | null; expiryDate?: string | null; warrantyMonths?: number | null; packs?: { name: string; size: number; price: number }[] }>();
  if (!(b.unit in UNITS)) return c.json({ error: 'Unknown unit' }, 400);
  const scale = UNITS[b.unit as UnitId].scale;
  const db = c.get('db');
  const old = (await db.execute({ sql: 'SELECT stock, qty_scale FROM products WHERE id = ?', args: [id] })).rows[0];
  if (!old) return c.json({ error: 'Product not found' }, 404);
  // Changing piece <-> kg would silently change what the stock number means.
  if (Number(old.stock) > 0 && Number(old.qty_scale) !== scale) return c.json({ error: 'Set stock to 0 before changing how this is measured' }, 409);
  await db.batch([
    { sql: 'UPDATE products SET unit = ?, qty_scale = ?, wholesale_price = ?, wholesale_min_qty = ?, expiry_date = ?, warranty_months = ?, updated_at = ? WHERE id = ?',
      args: [b.unit, scale, b.wholesalePrice ?? null, b.wholesaleMinQty ?? null, b.expiryDate || null, b.warrantyMonths ?? null, now(), id] },
    ...(b.packs ? [{ sql: 'DELETE FROM product_packs WHERE product_id = ?', args: [id] },
      ...b.packs.map((k) => ({ sql: 'INSERT INTO product_packs (product_id, name, size, price) VALUES (?,?,?,?)', args: [id, k.name.trim(), k.size, k.price] }))] : []),
  ], 'write');
  return c.json({ ok: true });
});

app.get('/packs', requireRole('Manager', 'Worker'), async (c) => {
  const r = await c.get('db').execute('SELECT id, product_id AS productId, name, size, price FROM product_packs');
  return c.json(r.rows);
});

/* ---------- credit and delivery ---------- */

app.get('/debts', requireRole('Manager'), async (c) => {
  const r = await c.get('db').execute('SELECT id, order_number, customer_name, customer_phone, total, balance_due, created_at FROM orders WHERE balance_due > 0 ORDER BY created_at');
  return c.json(r.rows);
});

app.post('/orders/:id/pay-debt', requireRole('Manager'), async (c) => {
  const id = Number(c.req.param('id'));
  const b = await c.req.json<{ amount: number; method: string; reference?: string }>();
  if (!Number.isInteger(b.amount) || b.amount <= 0) return c.json({ error: 'Invalid amount' }, 400);
  const tx = await c.get('db').transaction('write');
  try {
    const r = await tx.execute({ sql: 'UPDATE orders SET balance_due = balance_due - ? WHERE id = ? AND balance_due >= ? RETURNING balance_due', args: [b.amount, id, b.amount] });
    if (!r.rows[0]) return c.json({ error: 'That is more than is owed' }, 409);
    await tx.execute({ sql: 'INSERT INTO debt_payments (order_id, amount, method, reference, user_id, created_at) VALUES (?,?,?,?,?,?)', args: [id, b.amount, b.method, b.reference ?? null, c.get('user').id, now()] });
    await tx.commit();
    return c.json({ balanceDue: Number(r.rows[0].balance_due) });
  } finally {
    tx.close();
  }
});

app.patch('/orders/:id/delivery', requireRole('Manager', 'Worker'), async (c) => {
  const { status } = await c.req.json<{ status: string }>();
  if (!['Pending', 'On the way', 'Delivered'].includes(status)) return c.json({ error: 'Unknown status' }, 400);
  await c.get('db').execute({ sql: 'UPDATE orders SET delivery_status = ? WHERE id = ? AND delivery_address IS NOT NULL', args: [status, Number(c.req.param('id'))] });
  return c.json({ ok: true });
});

app.post('/products/:id/stock', requireRole('Manager'), async (c) => {
  const id = Number(c.req.param('id'));
  const b = await c.req.json<{ type: 'restock' | 'correction' | 'damaged'; delta: number; note?: string; imeis?: string[] }>();
  const db = c.get('db');
  const at = now();
  const tx = await db.transaction('write');
  try {
    const p = (await tx.execute({ sql: 'SELECT stock, tracks_imei FROM products WHERE id = ?', args: [id] })).rows[0];
    if (!p) throw new Error('Product not found');
    const currentStock = Number(p.stock);
    const tracksImei = Number(p.tracks_imei) === 1;
    let newStock = currentStock + b.delta;
    if (newStock < 0) throw new Error('Stock cannot go below zero');
    const serialChecks: { index: number; expected: number }[] = [];
    const writes: any[] = [];
    if (tracksImei && b.imeis && b.delta > 0) {
      const imeis = [...new Set(b.imeis)];
      if (imeis.length !== b.delta) throw new Error('One IMEI per unit');
      serialChecks.push({ index: writes.length, expected: imeis.length });
      writes.push({ sql: `INSERT INTO serials (imei, product_id, status, added_at) VALUES ${imeis.map(() => '(?,?,?,?)').join(',')}`, args: imeis.flatMap((imei) => [imei, id, 'in_stock', at]) });
    }
    writes.push({ sql: 'UPDATE products SET stock = ?, updated_at = ? WHERE id = ?', args: [newStock, at, id] });
    writes.push({ sql: `INSERT INTO stock_movements (product_id, type, delta, note, order_id, user_id, user_name, created_at) VALUES (?,?,?,?,NULL,?,?,?)`, args: [id, b.type, b.delta, b.note ?? null, c.get('user').id, c.get('user').fullName, at] });
    const results = await tx.batch(writes);
    if (serialChecks.some((x) => results[x.index].rowsAffected !== x.expected)) throw new Error('Duplicate IMEI');
    await tx.commit();
    return c.json({ ok: true, stock: newStock });
  } catch (e: any) {
    return c.json({ error: e.message }, 409);
  } finally {
    tx.close();
  }
});

/* ---------- categories ---------- */

app.get('/categories', async (c) => {
  const r = await c.get('db').execute('SELECT * FROM categories ORDER BY sort, name');
  return c.json(r.rows);
});

app.post('/categories', requireRole('Manager'), async (c) => {
  const b = await c.req.json<{ name: string; sort?: number; tracksImeiDefault?: boolean }>();
  await c.get('db').execute({ sql: 'INSERT INTO categories (name, sort, tracks_imei_default) VALUES (?,?,?)', args: [b.name.trim(), b.sort ?? 0, b.tracksImeiDefault ? 1 : 0] });
  return c.json({ ok: true });
});

app.patch('/categories/:id', requireRole('Manager'), async (c) => {
  const id = Number(c.req.param('id'));
  const b = await c.req.json<{ name?: string; sort?: number; tracksImeiDefault?: boolean }>();
  const sets: string[] = [];
  const args: (string | number)[] = [];
  if (b.name !== undefined) { sets.push('name = ?'); args.push(b.name.trim()); }
  if (b.sort !== undefined) { sets.push('sort = ?'); args.push(b.sort); }
  if (b.tracksImeiDefault !== undefined) { sets.push('tracks_imei_default = ?'); args.push(b.tracksImeiDefault ? 1 : 0); }
  if (sets.length === 0) return c.json({ error: 'Nothing to update' }, 400);
  args.push(id);
  await c.get('db').execute({ sql: `UPDATE categories SET ${sets.join(', ')} WHERE id = ?`, args });
  return c.json({ ok: true });
});

app.delete('/categories/:id', requireRole('Manager'), async (c) => {
  const id = Number(c.req.param('id'));
  const used = await c.get('db').execute({ sql: 'SELECT COUNT(*) n FROM products WHERE category_id = ?', args: [id] });
  if (Number(used.rows[0].n) > 0) return c.json({ error: 'Move products to another category first' }, 409);
  await c.get('db').execute({ sql: 'DELETE FROM categories WHERE id = ?', args: [id] });
  return c.json({ ok: true });
});

/* ---------- customers ---------- */

app.get('/customers', async (c) => {
  const user = c.get('user');
  const r = await c.get('db').execute('SELECT * FROM customers ORDER BY total_spend DESC, name');
  return c.json(r.rows);
});

app.post('/customers', async (c) => {
  const user = c.get('user');
  const perms = await c.get('db').execute("SELECT value FROM settings WHERE key = 'workerPermissions'");
  let canAdd = true;
  if (perms.rows[0]) {
    try { canAdd = JSON.parse(String(perms.rows[0].value)).addCustomer !== false; } catch { /* keep default */ }
  }
  if (user.role === 'Worker' && !canAdd) return c.json({ error: 'Not allowed to add customers' }, 403);
  const b = await c.req.json<{ name: string; phone: string; email?: string }>();
  const at = now();
  await c.get('db').execute({ sql: 'INSERT INTO customers (name, phone, email, created_at) VALUES (?,?,?,?)', args: [b.name.trim(), b.phone.trim(), b.email ?? null, at] });
  return c.json({ ok: true });
});

app.patch('/customers/:id', requireRole('Manager'), async (c) => {
  const id = Number(c.req.param('id'));
  const b = await c.req.json<{ name?: string; phone?: string; email?: string }>();
  const sets: string[] = [];
  const args: (string | number | null)[] = [];
  if (b.name !== undefined) { sets.push('name = ?'); args.push(b.name.trim()); }
  if (b.phone !== undefined) { sets.push('phone = ?'); args.push(b.phone.trim()); }
  if (b.email !== undefined) { sets.push('email = ?'); args.push(b.email ?? null); }
  if (sets.length === 0) return c.json({ error: 'Nothing to update' }, 400);
  args.push(id);
  await c.get('db').execute({ sql: `UPDATE customers SET ${sets.join(', ')} WHERE id = ?`, args });
  return c.json({ ok: true });
});

app.delete('/customers/:id', requireRole('Manager'), async (c) => {
  const id = Number(c.req.param('id'));
  const used = await c.get('db').execute({ sql: 'SELECT COUNT(*) n FROM orders WHERE customer_id = ?', args: [id] });
  if (Number(used.rows[0].n) > 0) return c.json({ error: 'Customer has order history' }, 409);
  await c.get('db').execute({ sql: 'DELETE FROM customers WHERE id = ?', args: [id] });
  return c.json({ ok: true });
});

/* A Manager resets a Worker's password (never their own, never another Manager's). */
app.post('/users/:id/password', requireRole('Manager'), async (c) => {
  const b = await c.req.json<{ salt: string; clientHash: string }>();
  const id = Number(c.req.param('id'));
  const r = await c.get('db').execute({ sql: "UPDATE users SET salt = ?, password_hash = ? WHERE id = ? AND role = 'Worker' RETURNING id", args: [b.salt, await hmac(c.env.PEPPER, b.clientHash), id] });
  if (!r.rows[0]) return c.json({ error: 'Not allowed' }, 403);
  await c.get('db').execute({ sql: 'DELETE FROM sessions WHERE user_id = ?', args: [id] });
  return c.json({ ok: true });
});

/* ---------- orders ---------- */

app.get('/orders', requireRole('Manager', 'Worker'), async (c) => {
  const user = c.get('user');
  const sql = user.role === 'Worker'
    ? 'SELECT * FROM orders WHERE worker_id = ? ORDER BY created_at DESC'
    : 'SELECT * FROM orders ORDER BY created_at DESC';
  const args = user.role === 'Worker' ? [user.id] : [];
  const r = await c.get('db').execute({ sql, args });
  return c.json(r.rows);
});

app.post('/orders/:id/refund', requireRole('Manager', 'Worker'), async (c) => {
  const orderId = Number(c.req.param('id'));
  const user = c.get('user');
  const b = await c.req.json<{ items: { orderItemId: number; quantity: number; reason: string }[]; restock: boolean }>();
  const db = c.get('db');
  const perms = await db.execute("SELECT value FROM settings WHERE key = 'workerPermissions'");
  let canRefund = false;
  if (perms.rows[0]) {
    try { canRefund = JSON.parse(String(perms.rows[0].value)).refund === true; } catch { /* keep default */ }
  }
  if (user.role === 'Worker' && !canRefund) return c.json({ error: 'Refunds are Manager-only' }, 403);
  const at = now();
  const tx = await db.transaction('write');
  try {
    const order = (await tx.execute({ sql: 'SELECT * FROM orders WHERE id = ?', args: [orderId] })).rows[0];
    if (!order) throw new Error('Order not found');
    let totalRefund = 0;
    for (const it of b.items) {
      const oi = (await tx.execute({ sql: 'SELECT * FROM order_items WHERE id = ? AND order_id = ?', args: [it.orderItemId, orderId] })).rows[0];
      if (!oi) throw new Error('Order item not found');
      const refundable = Number(oi.quantity) - Number(oi.refunded_qty);
      if (it.quantity < 1 || it.quantity > refundable) throw new Error('Invalid refund quantity');
      const lineTotal = Number(oi.line_total);
      const refundValue = Math.round((lineTotal * it.quantity) / Number(oi.quantity));
      totalRefund += refundValue;
      await tx.execute({ sql: 'UPDATE order_items SET refunded_qty = refunded_qty + ? WHERE id = ?', args: [it.quantity, it.orderItemId] });
      if (b.restock) {
        await tx.execute({ sql: 'UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?', args: [it.quantity, at, Number(oi.product_id)] });
        await tx.execute({ sql: `INSERT INTO stock_movements (product_id, type, delta, note, order_id, user_id, user_name, created_at) VALUES (?,'refund',?,NULL,?,?,?,?)`, args: [Number(oi.product_id), it.quantity, orderId, user.id, user.fullName, at] });
      } else {
        await tx.execute({ sql: `INSERT INTO stock_movements (product_id, type, delta, note, order_id, user_id, user_name, created_at) VALUES (?,'refund',0,NULL,?,?,?,?)`, args: [Number(oi.product_id), orderId, user.id, user.fullName, at] });
      }
    }
    const r = await tx.execute({ sql: 'INSERT INTO refunds (order_id, request_id, by_id, by_name, reason, amount, restock, created_at) VALUES (?,?,?,?,?,?,?,?) RETURNING id', args: [orderId, crypto.randomUUID(), user.id, user.fullName, b.items.map((i) => i.reason).join('; '), totalRefund, b.restock ? 1 : 0, at] });
    const refundId = Number(r.rows[0].id);
    for (const it of b.items) {
      const oi = (await tx.execute({ sql: 'SELECT * FROM order_items WHERE id = ?', args: [it.orderItemId] })).rows[0];
      const lineTotal = Number(oi.line_total);
      const refundValue = Math.round((lineTotal * it.quantity) / Number(oi.quantity));
      await tx.execute({ sql: 'INSERT INTO refund_items (refund_id, order_item_id, quantity, amount) VALUES (?,?,?,?)', args: [refundId, it.orderItemId, it.quantity, refundValue] });
    }
    // On a credit sale, a refund first cancels what the customer still owes.
    const offDebt = Math.min(Number(order.balance_due), totalRefund);
    if (offDebt > 0) await tx.execute({ sql: 'UPDATE orders SET balance_due = balance_due - ? WHERE id = ?', args: [offDebt, orderId] });
    const totalSpent = Number(order.total);
    const newStatus = totalRefund >= totalSpent ? 'Refunded' : 'Partially refunded';
    await tx.execute({ sql: 'UPDATE orders SET status = ? WHERE id = ?', args: [newStatus, orderId] });
    await tx.commit();
    return c.json({ ok: true, refundId, totalRefund, cashBack: totalRefund - offDebt, status: newStatus });
  } catch (e: any) {
    return c.json({ error: e.message }, 409);
  } finally {
    tx.close();
  }
});

/* ---------- holds ---------- */

app.get('/holds', requireRole('Manager', 'Worker'), async (c) => {
  const user = c.get('user');
  const sql = user.role === 'Worker' ? 'SELECT * FROM held_carts WHERE worker_id = ? ORDER BY held_at DESC' : 'SELECT * FROM held_carts ORDER BY held_at DESC';
  const args = user.role === 'Worker' ? [user.id] : [];
  const r = await c.get('db').execute({ sql, args });
  return c.json(r.rows);
});

app.post('/holds', requireRole('Manager', 'Worker'), async (c) => {
  const user = c.get('user');
  const b = await c.req.json<{ label?: string; data: string }>();
  await c.get('db').execute({ sql: 'INSERT INTO held_carts (worker_id, label, data, held_at) VALUES (?,?,?,?)', args: [user.id, b.label ?? null, b.data, now()] });
  return c.json({ ok: true });
});

app.patch('/holds/:id', requireRole('Manager', 'Worker'), async (c) => {
  const id = Number(c.req.param('id'));
  const user = c.get('user');
  const b = await c.req.json<{ label?: string; data?: string }>();
  const sets: string[] = [];
  const args: (string | number | null)[] = [];
  if (b.label !== undefined) { sets.push('label = ?'); args.push(b.label); }
  if (b.data !== undefined) { sets.push('data = ?'); args.push(b.data); }
  if (sets.length === 0) return c.json({ error: 'Nothing to update' }, 400);
  const cond = user.role === 'Worker' ? ' AND worker_id = ?' : '';
  if (user.role === 'Worker') args.push(user.id);
  args.push(id);
  await c.get('db').execute({ sql: `UPDATE held_carts SET ${sets.join(', ')} WHERE id = ?${cond}`, args });
  return c.json({ ok: true });
});

app.delete('/holds/:id', requireRole('Manager', 'Worker'), async (c) => {
  const id = Number(c.req.param('id'));
  const user = c.get('user');
  const cond = user.role === 'Worker' ? ' WHERE id = ? AND worker_id = ?' : ' WHERE id = ?';
  const args = user.role === 'Worker' ? [id, user.id] : [id];
  await c.get('db').execute({ sql: `DELETE FROM held_carts${cond}`, args });
  return c.json({ ok: true });
});

/* ---------- reports ---------- */

app.get('/reports/summary', requireRole('Manager'), async (c) => {
  const db = c.get('db');
  const sales = (await db.execute("SELECT COALESCE(SUM(total),0) AS total, COALESCE(SUM(discount),0) AS discount, COALESCE(SUM(tax),0) AS tax, COUNT(*) n FROM orders WHERE status <> 'Refunded'")).rows[0] as any;
  const refunds = (await db.execute("SELECT COALESCE(SUM(amount),0) AS total FROM refunds")).rows[0] as any;
  return c.json({ gross: Number(sales.total), discount: Number(sales.discount), tax: Number(sales.tax), net: Number(sales.total) - Number(sales.discount) + Number(sales.tax) - Number(refunds.total), orderCount: Number(sales.n), refundTotal: Number(refunds.total) });
});

app.get('/audit', requireRole('Manager'), async (c) => {
  const page = Math.max(1, Number(c.req.query('page') || '1'));
  const pageSize = Math.min(100, Math.max(1, Number(c.req.query('pageSize') || '50')));
  const offset = (page - 1) * pageSize;
  const r = await c.get('db').execute({ sql: 'SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ? OFFSET ?', args: [pageSize, offset] });
  return c.json(r.rows);
});

/* ---------- backup / restore ---------- */

app.get('/backup', requireRole('Manager'), async (c) => {
  const db = c.get('db');
  const tables = ['users', 'products', 'categories', 'customers', 'orders', 'order_items', 'payments', 'refunds', 'refund_items', 'serials', 'stock_movements', 'held_carts', 'audit_logs', 'settings', 'counters', 'product_packs', 'debt_payments', 'shoppers', 'shopper_addresses', 'web_orders', 'web_order_items', 'web_payments', 'web_refunds', 'web_events'];
  const dump: Record<string, any[]> = {};
  for (const t of tables) {
    const r = await db.execute({ sql: `SELECT * FROM ${t}` });
    dump[t] = r.rows;
  }
  // Never export password hashes.
  dump.users = dump.users.map((u: any) => { const { password_hash: _1, salt: _2, ...rest } = u; return rest; });
  return c.json(dump);
});

app.post('/restore', requireRole('Manager'), async (c) => {
  const body = await c.req.json<Record<string, any[]>>();
  const db = c.get('db');
  const tx = await db.transaction('write');
  try {
    // Never restore users from a file.
    const allowed: string[] = ['products', 'categories', 'customers', 'orders', 'order_items', 'payments', 'refunds', 'refund_items', 'serials', 'stock_movements', 'held_carts', 'audit_logs', 'settings', 'counters', 'product_packs', 'debt_payments'];
    for (const t of allowed) {
      if (body[t]) {
        await tx.execute({ sql: `DELETE FROM ${t}` });
        for (const row of body[t]) {
          const cols = Object.keys(row);
          const vals = Object.values(row);
          await tx.execute({ sql: `INSERT INTO ${t} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, args: vals });
        }
      }
    }
    await tx.commit();
    return c.json({ ok: true });
  } catch (e: any) {
    return c.json({ error: e.message }, 409);
  } finally {
    tx.close();
  }
});

export default app;
