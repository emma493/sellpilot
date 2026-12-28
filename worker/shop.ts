import { Hono, type Context, type Next } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { hmac, now, same, sha256, type App } from './auth';
import { ghPhone } from '../shared/business';

type Shopper = { id: number; fullName: string; phone: string };
type ShopApp = { Bindings: App['Bindings']; Variables: App['Variables'] & { shopper: Shopper } };
export const shop = new Hono<ShopApp>();

const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const marks = (n: number) => Array(n).fill('?').join(',');
const randomHex = () => [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, '0')).join('');

/* ---------- public catalogue (never send cost price or exact stock) ---------- */

shop.get('/catalog', async (c) => {
  const [products, packs, cats, settings] = await c.get('db').batch([
    `SELECT p.id, p.name, p.brand, p.price, p.unit, p.qty_scale, p.stock, p.wholesale_price, p.wholesale_min_qty, p.updated_at, c.name AS category,
            EXISTS(SELECT 1 FROM product_images i WHERE i.product_id = p.id) AS has_image
     FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.is_archived = 0 ORDER BY p.name`,
    'SELECT id, product_id, name, size, price FROM product_packs',
    'SELECT name FROM categories ORDER BY sort, name',
    "SELECT key, value FROM settings WHERE key IN ('momoNumber','shopPhone','shopAddress')",
  ], 'read');
  const s = new Map(settings.rows.map((r) => [String(r.key), String(r.value)]));
  return c.json({
    momoNumber: s.get('momoNumber') ?? '', shopPhone: s.get('shopPhone') ?? '', shopAddress: s.get('shopAddress') ?? '',
    categories: cats.rows.map((r) => String(r.name)),
    products: products.rows.map((p) => ({
      id: Number(p.id), name: String(p.name), brand: String(p.brand), category: String(p.category ?? ''),
      price: Number(p.price), unit: String(p.unit), scale: Number(p.qty_scale), inStock: Number(p.stock) > 0,
      wholesalePrice: p.wholesale_price == null ? null : Number(p.wholesale_price),
      wholesaleMin: p.wholesale_min_qty == null ? null : Number(p.wholesale_min_qty),
      image: Number(p.has_image) ? `/api/images/${p.id}?v=${encodeURIComponent(String(p.updated_at))}` : null,
      packs: packs.rows.filter((k) => Number(k.product_id) === Number(p.id))
        .map((k) => ({ id: Number(k.id), name: String(k.name), size: Number(k.size), price: Number(k.price) })),
    })),
  });
});

/* ---------- accounts: phone + password ---------- */

async function startShopperSession(c: Context<ShopApp>, id: number) {
  const token = randomHex();
  await c.get('db').execute({ sql: 'INSERT INTO shopper_sessions VALUES (?,?,?)', args: [await sha256(token), id, new Date(Date.now() + 30 * 86_400_000).toISOString()] });
  setCookie(c, 'shop', token, { httpOnly: true, secure: true, sameSite: 'Lax', path: '/api/shop', maxAge: 30 * 86400 });
}

async function tooMany(c: Context<ShopApp>, key: string, max: number) {
  const since = new Date(Date.now() - 15 * 60_000).toISOString();
  const r = await c.get('db').execute({ sql: 'SELECT COUNT(*) n FROM login_attempts WHERE key = ? AND at > ?', args: [key, since] });
  return Number(r.rows[0].n) >= max;
}
const attempt = (c: Context<ShopApp>, key: string) => c.get('db').execute({ sql: 'INSERT INTO login_attempts VALUES (?,?)', args: [key, now()] });

shop.post('/signup', async (c) => {
  const b = await c.req.json<{ fullName: string; phone: string; salt: string; clientHash: string }>();
  const ip = `signup|${c.req.header('CF-Connecting-IP') ?? ''}`;
  if (await tooMany(c, ip, 5)) return c.json({ error: 'Too many sign-ups. Try again later.' }, 429);
  const name = text(b.fullName, 80);
  const phone = ghPhone(String(b.phone ?? ''));
  if (!name || !phone) return c.json({ error: 'Enter your name and a Ghana phone number' }, 400);
  if (!/^[0-9a-f]{32}$/.test(b.salt ?? '') || !/^[0-9a-f]{64}$/.test(b.clientHash ?? '')) return c.json({ error: 'Bad password data' }, 400);
  const r = await c.get('db').execute({
    sql: 'INSERT INTO shoppers (full_name, phone, salt, password_hash, created_at) VALUES (?,?,?,?,?) ON CONFLICT(phone) DO NOTHING RETURNING id',
    args: [name, phone, b.salt, await hmac(c.env.PEPPER, b.clientHash), now()],
  });
  if (!r.rows[0]) return c.json({ error: 'That number already has an account. Sign in instead.' }, 409);
  await attempt(c, ip);
  await startShopperSession(c, Number(r.rows[0].id));
  return c.json({ ok: true });
});

shop.post('/salt', async (c) => {
  const phone = ghPhone(String((await c.req.json<{ phone: string }>()).phone ?? '')) ?? 'invalid';
  const r = await c.get('db').execute({ sql: 'SELECT salt FROM shoppers WHERE phone = ?', args: [phone] });
  return c.json({ salt: r.rows[0] ? String(r.rows[0].salt) : (await hmac(c.env.PEPPER, `shop:${phone}`)).slice(0, 32) });
});

shop.post('/login', async (c) => {
  const b = await c.req.json<{ phone: string; clientHash: string }>();
  const phone = ghPhone(String(b.phone ?? '')) ?? 'invalid';
  const key = `shop|${phone}|${c.req.header('CF-Connecting-IP') ?? ''}`;
  if (await tooMany(c, key, 5)) return c.json({ error: 'Too many attempts. Wait 15 minutes.' }, 429);
  const u = (await c.get('db').execute({ sql: 'SELECT id, password_hash, is_active FROM shoppers WHERE phone = ?', args: [phone] })).rows[0];
  if (!u || !Number(u.is_active) || !same(await hmac(c.env.PEPPER, b.clientHash), String(u.password_hash))) {
    await attempt(c, key);
    return c.json({ error: 'Wrong phone number or password' }, 401);
  }
  await startShopperSession(c, Number(u.id));
  return c.json({ ok: true });
});

const signedIn = async (c: Context<ShopApp>, next: Next) => {
  const token = getCookie(c, 'shop');
  const row = token ? (await c.get('db').execute({
    sql: `SELECT u.id, u.full_name, u.phone FROM shopper_sessions s JOIN shoppers u ON u.id = s.shopper_id
          WHERE s.token_hash = ? AND s.expires_at > ? AND u.is_active = 1`,
    args: [await sha256(token), now()],
  })).rows[0] : undefined;
  if (!row) return c.json({ error: 'Sign in required' }, 401);
  c.set('shopper', { id: Number(row.id), fullName: String(row.full_name), phone: String(row.phone) });
  await next();
};

shop.post('/logout', signedIn, async (c) => {
  await c.get('db').execute({ sql: 'DELETE FROM shopper_sessions WHERE token_hash = ?', args: [await sha256(getCookie(c, 'shop')!)] });
  setCookie(c, 'shop', '', { path: '/api/shop', maxAge: 0 });
  return c.json({ ok: true });
});

/* ---------- profile ---------- */

shop.get('/me', signedIn, async (c) => {
  const a = await c.get('db').execute({ sql: 'SELECT id, label, region, town, landmark, gps FROM shopper_addresses WHERE shopper_id = ? ORDER BY id', args: [c.get('shopper').id] });
  return c.json({ ...c.get('shopper'), addresses: a.rows });
});

shop.put('/me', signedIn, async (c) => {
  const name = text((await c.req.json<{ fullName: string }>()).fullName, 80);
  if (!name) return c.json({ error: 'Enter your name' }, 400);
  await c.get('db').execute({ sql: 'UPDATE shoppers SET full_name = ? WHERE id = ?', args: [name, c.get('shopper').id] });
  return c.json({ ok: true });
});

shop.post('/password', signedIn, async (c) => {
  const b = await c.req.json<{ oldHash: string; salt: string; clientHash: string }>();
  const id = c.get('shopper').id;
  const key = `shoppw|${id}`;
  if (await tooMany(c, key, 5)) return c.json({ error: 'Too many attempts. Wait 15 minutes.' }, 429);
  const u = (await c.get('db').execute({ sql: 'SELECT password_hash FROM shoppers WHERE id = ?', args: [id] })).rows[0];
  if (!same(await hmac(c.env.PEPPER, b.oldHash), String(u.password_hash))) {
    await attempt(c, key);
    return c.json({ error: 'Your current password is wrong' }, 400);
  }
  await c.get('db').execute({ sql: 'UPDATE shoppers SET salt = ?, password_hash = ? WHERE id = ?', args: [b.salt, await hmac(c.env.PEPPER, b.clientHash), id] });
  return c.json({ ok: true });
});

shop.post('/addresses', signedIn, async (c) => {
  const b = await c.req.json<Record<string, string>>();
  const [label, region, town, landmark, gps] = [text(b.label, 30), text(b.region, 40), text(b.town, 60), text(b.landmark, 150), text(b.gps, 20)];
  if (!label || !town || !landmark) return c.json({ error: 'Give a name, town and landmark' }, 400);
  await c.get('db').execute({ sql: 'INSERT INTO shopper_addresses (shopper_id, label, region, town, landmark, gps) VALUES (?,?,?,?,?,?)', args: [c.get('shopper').id, label, region, town, landmark, gps] });
  return c.json({ ok: true });
});

shop.delete('/addresses/:id', signedIn, async (c) => {
  await c.get('db').execute({ sql: 'DELETE FROM shopper_addresses WHERE id = ? AND shopper_id = ?', args: [Number(c.req.param('id')), c.get('shopper').id] });
  return c.json({ ok: true });
});

/* ---------- orders ---------- */

shop.post('/orders', signedIn, async (c) => {
  const b = await c.req.json<{ requestId: string; fulfilment: 'delivery' | 'pickup'; addressId?: number; note?: string; payChoice: string; lines: { productId: number; packId?: number; quantity: number }[] }>();
  const me = c.get('shopper');
  const bad = (error: string, code: 400 | 409 | 429 = 400) => c.json({ error }, code);
  if (!b.requestId || !b.lines?.length || b.lines.length > 50) return bad('Your order is empty');
  if (!['delivery', 'pickup'].includes(b.fulfilment) || !['momo_call', 'on_delivery'].includes(b.payChoice)) return bad('Invalid order');
  if (b.lines.some((l) => !Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > 10_000_000)) return bad('Invalid quantity');
  if (new Set(b.lines.map((l) => `${l.productId}:${l.packId ?? 0}`)).size !== b.lines.length) return bad('Duplicate lines');

  const tx = await c.get('db').transaction('write');
  try {
    const again = await tx.execute({ sql: 'SELECT number FROM web_orders WHERE request_id = ? AND shopper_id = ?', args: [b.requestId, me.id] });
    if (again.rows[0]) return c.json({ number: String(again.rows[0].number) });
    // Without SMS codes this is the brake on fake orders.
    const open = await tx.execute({ sql: "SELECT COUNT(*) n FROM web_orders WHERE shopper_id = ? AND status = 'Pending'", args: [me.id] });
    if (Number(open.rows[0].n) >= 3) return bad('You already have 3 orders waiting. We will call you soon.', 429);

    let address = '';
    if (b.fulfilment === 'delivery') {
      const a = (await tx.execute({ sql: 'SELECT * FROM shopper_addresses WHERE id = ? AND shopper_id = ?', args: [b.addressId ?? 0, me.id] })).rows[0];
      if (!a) return bad('Choose where we should deliver');
      address = [a.landmark, a.town, a.region, a.gps].filter(Boolean).join(', ');
    }

    const ids = [...new Set(b.lines.map((l) => l.productId))];
    const products = await tx.execute({ sql: `SELECT * FROM products WHERE is_archived = 0 AND id IN (${marks(ids.length)})`, args: ids });
    const packs = await tx.execute({ sql: `SELECT * FROM product_packs WHERE product_id IN (${marks(ids.length)})`, args: ids });

    // Prices come from the database, never from the browser.
    const items = [];
    for (const l of b.lines) {
      const p = products.rows.find((r) => Number(r.id) === l.productId);
      if (!p || Number(p.stock) <= 0) return bad('An item is no longer available. Refresh and try again.', 409);
      const pack = l.packId ? packs.rows.find((r) => Number(r.id) === l.packId && Number(r.product_id) === l.productId) : undefined;
      if (l.packId && !pack) return bad('That pack is no longer available', 409);
      const per = pack ? Number(pack.size) : Number(p.qty_scale);
      const base = pack ? l.quantity * per : l.quantity;
      const bulk = !pack && p.wholesale_price != null && Number(p.wholesale_min_qty) > 0 && base >= Number(p.wholesale_min_qty);
      const price = Number(pack ? pack.price : bulk ? p.wholesale_price : p.price);
      items.push([l.productId, String(p.name), String(pack ? pack.name : p.unit), base, per, price, Math.round((price * base) / per)] as const);
    }
    const total = items.reduce((n, i) => n + i[6], 0);

    const r = await tx.execute({
      sql: `INSERT INTO web_orders (request_id, shopper_id, name, phone, fulfilment, address, note, pay_choice, items_total, created_at)
            VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING id`,
      args: [b.requestId, me.id, me.fullName, me.phone, b.fulfilment, address, text(b.note, 300), b.payChoice, total, now()],
    });
    const id = Number(r.rows[0].id);
    const number = `WEB-${String(id).padStart(4, '0')}`;
    await tx.batch([
      { sql: 'UPDATE web_orders SET number = ? WHERE id = ?', args: [number, id] },
      ...items.map((i) => ({ sql: 'INSERT INTO web_order_items (order_id, product_id, name, unit_name, quantity, qty_scale, unit_price, line_total) VALUES (?,?,?,?,?,?,?,?)', args: [id, ...i] })),
      { sql: 'INSERT INTO web_events (order_id, text, by_name, created_at) VALUES (?,?,?,?)', args: [id, 'Order placed', me.fullName, now()] },
    ]);
    await tx.commit();
    return c.json({ number });
  } finally {
    tx.close();
  }
});

shop.get('/orders', signedIn, async (c) => {
  const me = c.get('shopper').id;
  const [orders, items] = await c.get('db').batch([
    { sql: `SELECT o.id, o.number, o.status, o.fulfilment, o.address, o.items_total, o.delivery_fee, o.cancel_reason, o.created_at,
                   p.method AS pay_method, p.status AS pay_status, p.reference AS pay_reference, p.amount AS paid,
                   d.full_name AS delivery_name
            FROM web_orders o LEFT JOIN web_payments p ON p.order_id = o.id LEFT JOIN users d ON d.id = o.delivery_id
            WHERE o.shopper_id = ? ORDER BY o.id DESC LIMIT 50`, args: [me] },
    { sql: 'SELECT i.* FROM web_order_items i JOIN web_orders o ON o.id = i.order_id WHERE o.shopper_id = ?', args: [me] },
  ], 'read');
  return c.json(orders.rows.map((o) => ({
    ...o,
    items: items.rows.filter((i) => Number(i.order_id) === Number(o.id)),
  })));
});

shop.post('/orders/:id/cancel', signedIn, async (c) => {
  const id = Number(c.req.param('id'));
  const r = await c.get('db').execute({
    sql: "UPDATE web_orders SET status = 'Cancelled', cancel_reason = 'Cancelled by customer' WHERE id = ? AND shopper_id = ? AND status = 'Pending' RETURNING id",
    args: [id, c.get('shopper').id],
  });
  if (!r.rows[0]) return c.json({ error: 'The shop is already working on it. Please call them.' }, 409);
  await c.get('db').execute({ sql: 'INSERT INTO web_events (order_id, text, by_name, created_at) VALUES (?,?,?,?)', args: [id, 'Cancelled', c.get('shopper').fullName, now()] });
  return c.json({ ok: true });
});

shop.post('/orders/:id/confirm', signedIn, async (c) => {
  const id = Number(c.req.param('id'));
  const r = await c.get('db').execute({
    sql: `UPDATE web_orders SET status = 'Delivered', confirmed_by = 'Customer', delivered_at = ?
          WHERE id = ? AND shopper_id = ? AND status IN ('On the way','Ready for pickup')
            AND EXISTS (SELECT 1 FROM web_payments p WHERE p.order_id = web_orders.id AND (p.method = 'Cash' OR p.status = 'Confirmed'))
          RETURNING id`,
    args: [now(), id, c.get('shopper').id],
  });
  if (!r.rows[0]) return c.json({ error: 'This order cannot be confirmed yet' }, 409);
  await c.get('db').execute({ sql: 'INSERT INTO web_events (order_id, text, by_name, created_at) VALUES (?,?,?,?)', args: [id, 'Customer confirmed receipt', c.get('shopper').fullName, now()] });
  return c.json({ ok: true });
});
