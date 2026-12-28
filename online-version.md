# Online version: customer website, order processing, delivery and payments

Instructions for opencode. Do the parts **in order** and copy the code exactly. This builds on `onboarding.md`.

## Before you start

1. `onboarding.md` Parts 1 to 4 must be applied and `npm run build` must pass.
2. Parts 6 and 7 of `onboarding.md` should also be done. Without Part 6 the product form cannot set bags, packs or wholesale prices, so the website sells plain pieces only.
3. Commit your work first, so you can go back.

## How it works

### Addresses

| Address | Who | Sign in with |
|---|---|---|
| `/` | Customers: Shop, Orders, Profile | Phone number and password (only needed to order) |
| `/login` | Managers, Workers, Delivery people | Email and password |

### Order status

| Status | Who moves it | Rule |
|---|---|---|
| Pending | Customer places the order | A Worker takes it. Customer may cancel. |
| Processing | Worker, after the phone call | Sets quantities and delivery price. Stock is held. |
| On the way / Ready for pickup | Worker | A MoMo paid on the call must be confirmed first |
| Delivered | Customer taps **Confirm received** | If he cannot, only the Worker in charge confirms, with a reason |
| Cancelled | Worker or Manager, with a reason | Stock goes back |

### Money

`Not paid` → `Cash with staff` or `Waiting for Manager` → `Confirmed`

- Full payment only. The amount is worked out by the server; nobody types it.
- MoMo goes to the **shop's number**. At the door, the goods stay on the truck until the Manager confirms.
- Cash: the collector taps **Hand over**, then the Manager taps **Received**.
- Only the Manager confirms money and records refunds.

### Choices made for you

- Online orders are stored separately from till sales, so **Dashboard and Analytics do not include them yet**. Online totals are on **Payments to confirm**.
- Website accounts are separate from the in-shop customer list, because phone numbers are not verified.
- A customer can have at most 3 Pending orders (a brake on fake orders).
- No SMS. The Manager resets forgotten passwords on the **Staff** page.

## What was tested

The code builds, and was run in a browser against a local SQLite database with four separate people (customer, two Workers, Delivery person, Manager). Order, processing, MoMo at the door, cash hand-over, confirmation and refund passed, as did the refusals (wrong worker, confirm before payment, double tap, over-refund).

**Not tested:** Cloudflare, Turso, a real phone, pickup orders, "Could not deliver", "Not received", customer password change and reset.

## Part 1: database

Run once, after `0002_business.sql`.

```bash
turso db shell shop < migrations/0003_online.sql
```

### `migrations/0003_online.sql`

```sql
-- Run ONCE, after 0002_business.sql.
-- A delivery person is a staff account with is_delivery = 1 (avoids rebuilding the users table).
ALTER TABLE users ADD COLUMN is_delivery INTEGER NOT NULL DEFAULT 0;

-- Website customers. Kept apart from the in-shop customers table on purpose:
-- phone numbers are not verified, so a new account must not see anyone's shop history.
CREATE TABLE shoppers (
  id INTEGER PRIMARY KEY, full_name TEXT NOT NULL, phone TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL, password_hash TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE TABLE shopper_sessions (token_hash TEXT PRIMARY KEY, shopper_id INTEGER NOT NULL REFERENCES shoppers(id), expires_at TEXT NOT NULL);
CREATE TABLE shopper_addresses (
  id INTEGER PRIMARY KEY, shopper_id INTEGER NOT NULL REFERENCES shoppers(id),
  label TEXT NOT NULL, region TEXT NOT NULL, town TEXT NOT NULL, landmark TEXT NOT NULL, gps TEXT NOT NULL DEFAULT '');

CREATE TABLE web_orders (
  id INTEGER PRIMARY KEY, number TEXT UNIQUE, request_id TEXT NOT NULL UNIQUE,
  shopper_id INTEGER NOT NULL REFERENCES shoppers(id), name TEXT NOT NULL, phone TEXT NOT NULL,
  fulfilment TEXT NOT NULL CHECK (fulfilment IN ('delivery','pickup')),
  address TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', pay_choice TEXT NOT NULL,
  items_total INTEGER NOT NULL, delivery_fee INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','Processing','On the way','Ready for pickup','Delivered','Cancelled')),
  worker_id INTEGER REFERENCES users(id), delivery_id INTEGER REFERENCES users(id),
  cancel_reason TEXT, confirmed_by TEXT, delivered_at TEXT, created_at TEXT NOT NULL);
CREATE INDEX ix_web_orders_status ON web_orders(status, created_at);

CREATE TABLE web_order_items (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES web_orders(id), product_id INTEGER NOT NULL,
  name TEXT NOT NULL, unit_name TEXT NOT NULL, quantity INTEGER NOT NULL CHECK (quantity > 0), qty_scale INTEGER NOT NULL,
  unit_price INTEGER NOT NULL, line_total INTEGER NOT NULL);

-- One payment per order: always the full amount.
-- Held = cash with the collector. Waiting = Manager must check. Confirmed = Manager has it.
CREATE TABLE web_payments (
  order_id INTEGER PRIMARY KEY REFERENCES web_orders(id), method TEXT NOT NULL CHECK (method IN ('MoMo','Cash')),
  amount INTEGER NOT NULL, reference TEXT NOT NULL DEFAULT '', status TEXT NOT NULL CHECK (status IN ('Held','Waiting','Confirmed')),
  collected_by INTEGER NOT NULL, collected_by_name TEXT NOT NULL, created_at TEXT NOT NULL, confirmed_at TEXT);

CREATE TABLE web_refunds (id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES web_orders(id), amount INTEGER NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL, by_name TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE web_events (id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES web_orders(id), text TEXT NOT NULL, by_name TEXT NOT NULL, created_at TEXT NOT NULL);

INSERT OR IGNORE INTO settings (key, value) VALUES ('momoNumber','');
```

## Part 2: new files

### Server

### `worker/shop.ts`

```ts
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
                   p.method AS pay_method, p.status AS pay_status, d.full_name AS delivery_name
            FROM web_orders o LEFT JOIN web_payments p ON p.order_id = o.id LEFT JOIN users d ON d.id = o.delivery_id
            WHERE o.shopper_id = ? ORDER BY o.id DESC LIMIT 50`, args: [me] },
    { sql: 'SELECT i.* FROM web_order_items i JOIN web_orders o ON o.id = i.order_id WHERE o.shopper_id = ?', args: [me] },
  ], 'read');
  return c.json(orders.rows.map((o) => ({
    ...o,
    // The Confirm button: goods are out, and the money is sorted (cash taken, or MoMo checked by the Manager).
    canConfirm: (o.status === 'On the way' || o.status === 'Ready for pickup') && (o.pay_method === 'Cash' || o.pay_status === 'Confirmed'),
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
```

### `worker/online.ts`

```ts
import { Hono } from 'hono';
import { hmac, now, requireRole, type App, type User } from './auth';
import { ghPhone } from '../shared/business';

export const online = new Hono<App>();
const staff = requireRole('Manager', 'Worker');
const anyStaff = requireRole('Manager', 'Worker', 'Delivery');
const manager = requireRole('Manager');

class Stop extends Error {}
type Tx = Awaited<ReturnType<App['Variables']['db']['transaction']>>;
type Row = Record<string, unknown>;

const log = (tx: Tx, orderId: number, text: string, by: string) =>
  tx.execute({ sql: 'INSERT INTO web_events (order_id, text, by_name, created_at) VALUES (?,?,?,?)', args: [orderId, text, by, now()] });

/** Run one change on one order inside a transaction. */
async function withOrder(db: App['Variables']['db'], id: number, fn: (tx: Tx, order: Row) => Promise<void>) {
  const tx = await db.transaction('write');
  try {
    const o = (await tx.execute({ sql: 'SELECT * FROM web_orders WHERE id = ?', args: [id] })).rows[0] as Row | undefined;
    if (!o) throw new Stop('Order not found');
    await fn(tx, o);
    await tx.commit();
  } finally {
    tx.close();
  }
}

online.onError((e, c) => {
  if (e instanceof Stop) return c.json({ error: e.message }, 409);
  console.error(e);
  return c.json({ error: 'Something went wrong' }, 500);
});

/** A Worker may only touch an order in their care. A Manager may touch any. */
function mine(o: Row, user: User) {
  if (user.role === 'Manager') return;
  if (Number(o.worker_id) !== user.id) throw new Stop('Another worker is handling this order');
}

/** Take stock out (sign = -1) or put it back (sign = 1). */
async function moveStock(tx: Tx, orderId: number, sign: 1 | -1, user: User) {
  const items = await tx.execute({ sql: 'SELECT product_id, name, quantity FROM web_order_items WHERE order_id = ?', args: [orderId] });
  for (const i of items.rows) {
    const delta = sign * Number(i.quantity);
    const r = await tx.execute({ sql: 'UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ? AND stock + ? >= 0 RETURNING id', args: [delta, now(), i.product_id, delta] });
    if (!r.rows[0]) throw new Stop(`Not enough stock: ${i.name}`);
    await tx.execute({
      sql: 'INSERT INTO stock_movements (product_id, type, delta, note, order_id, user_id, user_name, created_at) VALUES (?,?,?,?,NULL,?,?,?)',
      args: [i.product_id, sign < 0 ? 'online sale' : 'online return', delta, `WEB-${String(orderId).padStart(4, '0')}`, user.id, user.fullName, now()],
    });
  }
}

/* ---------- lists ---------- */

online.get('/orders', anyStaff, async (c) => {
  const user = c.get('user');
  // Delivery people see only their own open deliveries, plus those whose cash they still hold.
  const where = user.role === 'Delivery'
    ? `WHERE o.delivery_id = ? AND (o.status = 'On the way' OR p.status IN ('Held','Waiting') OR o.status = 'Processing')`
    : '';
  const args = user.role === 'Delivery' ? [user.id] : [];
  const db = c.get('db');
  const [orders, items, events] = await db.batch([
    { sql: `SELECT o.*, p.method AS pay_method, p.status AS pay_status, p.reference AS pay_reference, p.amount AS paid,
                   p.collected_by, p.collected_by_name, w.full_name AS worker_name, d.full_name AS delivery_name,
                   (SELECT COALESCE(SUM(amount),0) FROM web_refunds r WHERE r.order_id = o.id) AS refunded
            FROM web_orders o LEFT JOIN web_payments p ON p.order_id = o.id
            LEFT JOIN users w ON w.id = o.worker_id LEFT JOIN users d ON d.id = o.delivery_id
            ${where} ORDER BY o.id DESC LIMIT 200`, args },
    'SELECT * FROM web_order_items WHERE order_id IN (SELECT id FROM web_orders ORDER BY id DESC LIMIT 500)',
    'SELECT * FROM web_events WHERE order_id IN (SELECT id FROM web_orders ORDER BY id DESC LIMIT 500) ORDER BY id',
  ], 'read');
  return c.json(orders.rows.map((o) => ({
    ...o,
    total: Number(o.items_total) + Number(o.delivery_fee),
    items: items.rows.filter((i) => Number(i.order_id) === Number(o.id)),
    events: events.rows.filter((e) => Number(e.order_id) === Number(o.id)),
  })));
});

online.get('/delivery-people', staff, async (c) => {
  const r = await c.get('db').execute('SELECT id, full_name AS fullName FROM users WHERE is_delivery = 1 AND is_active = 1 ORDER BY full_name');
  return c.json(r.rows);
});

/* ---------- worker actions ---------- */

online.post('/orders/:id/take', staff, async (c) => {
  const u = c.get('user');
  await withOrder(c.get('db'), Number(c.req.param('id')), async (tx, o) => {
    if (o.status !== 'Pending') throw new Stop('This order is no longer pending');
    if (o.worker_id && Number(o.worker_id) !== u.id && u.role !== 'Manager') throw new Stop('Another worker already took it');
    await tx.execute({ sql: 'UPDATE web_orders SET worker_id = ? WHERE id = ?', args: [u.id, o.id as number] });
    await log(tx, Number(o.id), 'Taken', u.fullName);
  });
  return c.json({ ok: true });
});

/** After the phone call: set quantities and delivery price, move to Processing, hold the stock. */
online.post('/orders/:id/process', staff, async (c) => {
  const b = await c.req.json<{ deliveryFee: number; deliveryId?: number; quantities?: Record<string, number> }>();
  const u = c.get('user');
  await withOrder(c.get('db'), Number(c.req.param('id')), async (tx, o) => {
    mine(o, u);
    if (o.status !== 'Pending') throw new Stop('This order is no longer pending');
    const id = Number(o.id);
    const items = (await tx.execute({ sql: 'SELECT * FROM web_order_items WHERE order_id = ?', args: [id] })).rows;
    let total = 0;
    let kept = 0;
    for (const i of items) {
      const q = b.quantities?.[String(i.id)] ?? Number(i.quantity); // base units; 0 removes the line
      if (!Number.isInteger(q) || q < 0) throw new Stop('Invalid quantity');
      if (q === 0) { await tx.execute({ sql: 'DELETE FROM web_order_items WHERE id = ?', args: [i.id] }); continue; }
      const line = Math.round((Number(i.unit_price) * q) / Number(i.qty_scale));
      await tx.execute({ sql: 'UPDATE web_order_items SET quantity = ?, line_total = ? WHERE id = ?', args: [q, line, i.id] });
      total += line;
      kept++;
    }
    if (!kept) throw new Stop('No items left. Cancel the order instead.');
    const delivery = o.fulfilment === 'delivery';
    const fee = delivery ? Number(b.deliveryFee) : 0;
    if (!Number.isInteger(fee) || fee < 0) throw new Stop('Enter the delivery price');
    await moveStock(tx, id, -1, u);
    await tx.execute({
      sql: "UPDATE web_orders SET status = 'Processing', items_total = ?, delivery_fee = ?, delivery_id = ? WHERE id = ?",
      args: [total, fee, delivery ? (b.deliveryId ?? null) : null, id],
    });
    await log(tx, id, delivery ? `Processing, delivery price ${fee}` : 'Processing', u.fullName);
  });
  return c.json({ ok: true });
});

/** Customer paid by MoMo during the call. The Manager still has to confirm. */
online.post('/orders/:id/momo-paid', staff, async (c) => {
  const ref = String((await c.req.json<{ reference: string }>()).reference ?? '').trim().slice(0, 40);
  const u = c.get('user');
  if (!ref) return c.json({ error: 'Enter the MoMo transaction ID' }, 400);
  await withOrder(c.get('db'), Number(c.req.param('id')), async (tx, o) => {
    mine(o, u);
    if (o.status !== 'Processing') throw new Stop('Move the order to Processing first');
    await pay(tx, o, 'MoMo', ref, u);
  });
  return c.json({ ok: true });
});

/** Always the full amount, worked out here. There is no part payment. */
async function pay(tx: Tx, o: Row, method: 'MoMo' | 'Cash', reference: string, u: User) {
  const r = await tx.execute({
    sql: `INSERT INTO web_payments (order_id, method, amount, reference, status, collected_by, collected_by_name, created_at)
          VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(order_id) DO NOTHING RETURNING order_id`,
    args: [o.id as number, method, Number(o.items_total) + Number(o.delivery_fee), reference, method === 'Cash' ? 'Held' : 'Waiting', u.id, u.fullName, now()],
  });
  if (!r.rows[0]) throw new Stop('Payment is already recorded');
  await log(tx, Number(o.id), method === 'Cash' ? 'Cash received' : `MoMo recorded (${reference})`, u.fullName);
}

/** Goods leave the shop (delivery) or are ready at the counter (pickup). */
online.post('/orders/:id/dispatch', staff, async (c) => {
  const b = await c.req.json<{ deliveryId?: number }>();
  const u = c.get('user');
  await withOrder(c.get('db'), Number(c.req.param('id')), async (tx, o) => {
    mine(o, u);
    if (o.status !== 'Processing') throw new Stop('The order must be Processing');
    const p = (await tx.execute({ sql: 'SELECT status FROM web_payments WHERE order_id = ?', args: [o.id as number] })).rows[0];
    if (p && p.status !== 'Confirmed') throw new Stop('Wait for the Manager to confirm the MoMo');
    if (o.fulfilment === 'pickup') {
      await tx.execute({ sql: "UPDATE web_orders SET status = 'Ready for pickup' WHERE id = ?", args: [o.id as number] });
      await log(tx, Number(o.id), 'Ready for pickup', u.fullName);
      return;
    }
    const d = (await tx.execute({ sql: 'SELECT id, full_name FROM users WHERE id = ? AND is_delivery = 1 AND is_active = 1', args: [b.deliveryId ?? Number(o.delivery_id ?? 0)] })).rows[0];
    if (!d) throw new Stop('Choose a delivery person');
    await tx.execute({ sql: "UPDATE web_orders SET status = 'On the way', delivery_id = ? WHERE id = ?", args: [d.id, o.id as number] });
    await log(tx, Number(o.id), `On the way with ${d.full_name}`, u.fullName);
  });
  return c.json({ ok: true });
});

/** Money at the door (delivery person) or at the counter (worker, pickup). */
online.post('/orders/:id/collect', anyStaff, async (c) => {
  const b = await c.req.json<{ method: 'MoMo' | 'Cash'; reference?: string }>();
  const u = c.get('user');
  const ref = String(b.reference ?? '').trim().slice(0, 40);
  if (!['MoMo', 'Cash'].includes(b.method) || (b.method === 'MoMo' && !ref)) return c.json({ error: 'Enter the MoMo transaction ID' }, 400);
  await withOrder(c.get('db'), Number(c.req.param('id')), async (tx, o) => {
    if (u.role === 'Delivery') {
      if (Number(o.delivery_id) !== u.id || o.status !== 'On the way') throw new Stop('Not your delivery');
    } else {
      mine(o, u);
      if (o.status !== 'Ready for pickup') throw new Stop('The delivery person collects this payment');
    }
    await pay(tx, o, b.method, ref, u);
  });
  return c.json({ ok: true });
});

online.post('/orders/:id/failed', anyStaff, async (c) => {
  const reason = String((await c.req.json<{ reason: string }>()).reason ?? '').trim().slice(0, 200);
  const u = c.get('user');
  if (!reason) return c.json({ error: 'Say why' }, 400);
  await withOrder(c.get('db'), Number(c.req.param('id')), async (tx, o) => {
    if (u.role === 'Delivery') { if (Number(o.delivery_id) !== u.id) throw new Stop('Not your delivery'); } else mine(o, u);
    if (o.status !== 'On the way') throw new Stop('The order is not on the way');
    const cash = (await tx.execute({ sql: "SELECT 1 FROM web_payments WHERE order_id = ? AND method = 'Cash'", args: [o.id as number] })).rows[0];
    if (cash) throw new Stop('Cash was already taken. Ask the Manager to cancel and refund.');
    await tx.execute({ sql: "UPDATE web_orders SET status = 'Processing' WHERE id = ?", args: [o.id as number] });
    await log(tx, Number(o.id), `Could not deliver: ${reason}`, u.fullName);
  });
  return c.json({ ok: true });
});

/** Only when the customer cannot tap Confirm, and only the worker in charge (not even the Manager). */
online.post('/orders/:id/confirm', staff, async (c) => {
  const reason = String((await c.req.json<{ reason: string }>()).reason ?? '').trim().slice(0, 200);
  const u = c.get('user');
  if (!reason) return c.json({ error: 'Say why the customer could not confirm' }, 400);
  await withOrder(c.get('db'), Number(c.req.param('id')), async (tx, o) => {
    if (Number(o.worker_id) !== u.id) throw new Stop('Only the worker in charge of this order can confirm it');
    if (o.status !== 'On the way' && o.status !== 'Ready for pickup') throw new Stop('The order is not out yet');
    const p = (await tx.execute({ sql: 'SELECT method, status FROM web_payments WHERE order_id = ?', args: [o.id as number] })).rows[0];
    if (!p || (p.method !== 'Cash' && p.status !== 'Confirmed')) throw new Stop('Payment is not complete');
    await tx.execute({ sql: "UPDATE web_orders SET status = 'Delivered', confirmed_by = ?, delivered_at = ? WHERE id = ?", args: [u.fullName, now(), o.id as number] });
    await log(tx, Number(o.id), `Confirmed for customer: ${reason}`, u.fullName);
  });
  return c.json({ ok: true });
});

online.post('/orders/:id/cancel', staff, async (c) => {
  const reason = String((await c.req.json<{ reason: string }>()).reason ?? '').trim().slice(0, 200);
  const u = c.get('user');
  if (!reason) return c.json({ error: 'Give a reason' }, 400);
  await withOrder(c.get('db'), Number(c.req.param('id')), async (tx, o) => {
    if (o.worker_id) mine(o, u);
    if (o.status === 'Delivered' || o.status === 'Cancelled') throw new Stop(`The order is already ${o.status}`);
    // Stock was held from Processing onwards. Cancel only after the goods are back.
    if (o.status !== 'Pending') await moveStock(tx, Number(o.id), 1, u);
    await tx.execute({ sql: "UPDATE web_orders SET status = 'Cancelled', cancel_reason = ? WHERE id = ?", args: [reason, o.id as number] });
    await log(tx, Number(o.id), `Cancelled: ${reason}`, u.fullName);
  });
  return c.json({ ok: true });
});

/* ---------- money ---------- */

/** The collector says "I have given the Manager the cash". */
online.post('/handover', anyStaff, async (c) => {
  const ids = (await c.req.json<{ orderIds: number[] }>()).orderIds?.filter(Number.isInteger) ?? [];
  for (const id of ids) {
    await c.get('db').execute({ sql: "UPDATE web_payments SET status = 'Waiting' WHERE order_id = ? AND collected_by = ? AND status = 'Held'", args: [id, c.get('user').id] });
  }
  return c.json({ ok: true });
});

online.post('/payments/:orderId/confirm', manager, async (c) => {
  const u = c.get('user');
  await withOrder(c.get('db'), Number(c.req.param('orderId')), async (tx, o) => {
    const r = await tx.execute({ sql: "UPDATE web_payments SET status = 'Confirmed', confirmed_at = ? WHERE order_id = ? AND status <> 'Confirmed' RETURNING order_id", args: [now(), o.id as number] });
    if (!r.rows[0]) throw new Stop('Nothing to confirm');
    await log(tx, Number(o.id), 'Money confirmed', u.fullName);
  });
  return c.json({ ok: true });
});

/** Not received: cash goes back to the collector; a MoMo record is removed so it can be entered again. */
online.post('/payments/:orderId/reject', manager, async (c) => {
  const u = c.get('user');
  await withOrder(c.get('db'), Number(c.req.param('orderId')), async (tx, o) => {
    const p = (await tx.execute({ sql: "SELECT method FROM web_payments WHERE order_id = ? AND status = 'Waiting'", args: [o.id as number] })).rows[0];
    if (!p) throw new Stop('Nothing is waiting');
    await tx.execute({ sql: p.method === 'Cash' ? "UPDATE web_payments SET status = 'Held' WHERE order_id = ?" : 'DELETE FROM web_payments WHERE order_id = ?', args: [o.id as number] });
    await log(tx, Number(o.id), `${p.method} not received`, u.fullName);
  });
  return c.json({ ok: true });
});

online.post('/orders/:id/refund', manager, async (c) => {
  const b = await c.req.json<{ amount: number; reason: string; restock?: boolean }>();
  const u = c.get('user');
  const reason = String(b.reason ?? '').trim().slice(0, 200);
  if (!Number.isInteger(b.amount) || b.amount <= 0 || !reason) return c.json({ error: 'Enter an amount and a reason' }, 400);
  await withOrder(c.get('db'), Number(c.req.param('id')), async (tx, o) => {
    if (o.status !== 'Delivered' && o.status !== 'Cancelled') throw new Stop('Cancel the order before refunding');
    const id = o.id as number;
    const r = (await tx.execute({
      sql: `SELECT p.amount - COALESCE((SELECT SUM(amount) FROM web_refunds WHERE order_id = p.order_id), 0) AS remaining
            FROM web_payments p WHERE p.order_id = ? AND p.status = 'Confirmed'`, args: [id],
    })).rows[0];
    if (!r) throw new Stop('Confirm the money before refunding it');
    if (b.amount > Number(r.remaining)) throw new Stop('That is more than was paid');
    // Restock is for delivered goods that came back (a cancelled order was restocked already).
    if (b.restock && o.status === 'Delivered') {
      const before = await tx.execute({ sql: "SELECT 1 FROM web_events WHERE order_id = ? AND text = 'Goods returned to stock'", args: [id] });
      if (!before.rows[0]) { await moveStock(tx, id, 1, u); await log(tx, id, 'Goods returned to stock', u.fullName); }
    }
    await tx.execute({ sql: 'INSERT INTO web_refunds (order_id, amount, reason, by_name, created_at) VALUES (?,?,?,?,?)', args: [id, b.amount, reason, u.fullName, now()] });
    await log(tx, id, `Refunded: ${reason}`, u.fullName);
  });
  return c.json({ ok: true });
});

online.get('/summary', manager, async (c) => {
  const today = now().slice(0, 10); // Ghana is UTC, so this is the local day
  const [totals, holding] = await c.get('db').batch([
    { sql: `SELECT
        (SELECT COALESCE(SUM(amount),0) FROM web_payments WHERE status = 'Waiting') AS waiting,
        (SELECT COALESCE(SUM(amount),0) FROM web_payments WHERE status = 'Confirmed' AND confirmed_at >= ?) AS receivedToday,
        (SELECT COALESCE(SUM(o.items_total),0) FROM web_orders o JOIN web_payments p ON p.order_id = o.id WHERE p.status = 'Confirmed') AS products,
        (SELECT COALESCE(SUM(o.delivery_fee),0) FROM web_orders o JOIN web_payments p ON p.order_id = o.id WHERE p.status = 'Confirmed') AS delivery,
        (SELECT COALESCE(SUM(amount),0) FROM web_refunds) AS refunded`, args: [today] },
    "SELECT collected_by_name AS name, SUM(amount) AS amount FROM web_payments WHERE status = 'Held' GROUP BY collected_by",
  ], 'read');
  return c.json({ ...totals.rows[0], holding: holding.rows });
});

/* ---------- people ---------- */

online.get('/staff', manager, async (c) => {
  const r = await c.get('db').execute("SELECT id, full_name AS fullName, email, is_active AS active, CASE WHEN is_delivery = 1 THEN 'Delivery' ELSE role END AS role FROM users ORDER BY role, full_name");
  return c.json(r.rows);
});

online.post('/staff', manager, async (c) => {
  const b = await c.req.json<{ fullName: string; email: string; role: User['role']; salt: string; clientHash: string }>();
  if (!['Manager', 'Worker', 'Delivery'].includes(b.role) || !b.fullName?.trim() || !/^\S+@\S+\.\S+$/.test(b.email ?? '')) return c.json({ error: 'Check the name, email and role' }, 400);
  const r = await c.get('db').execute({
    sql: 'INSERT INTO users (email, full_name, role, is_delivery, salt, password_hash, created_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(email) DO NOTHING RETURNING id',
    args: [b.email.trim().toLowerCase(), b.fullName.trim(), b.role === 'Manager' ? 'Manager' : 'Worker', b.role === 'Delivery' ? 1 : 0, b.salt, await hmac(c.env.PEPPER, b.clientHash), now()],
  });
  if (!r.rows[0]) return c.json({ error: 'That email is already used' }, 409);
  return c.json({ ok: true });
});

/** No SMS yet, so the Manager resets a website customer's forgotten password. */
online.post('/reset-shopper', manager, async (c) => {
  const b = await c.req.json<{ phone: string; salt: string; clientHash: string }>();
  const r = await c.get('db').execute({ sql: 'UPDATE shoppers SET salt = ?, password_hash = ? WHERE phone = ? RETURNING id', args: [b.salt, await hmac(c.env.PEPPER, b.clientHash), ghPhone(b.phone ?? '') ?? ''] });
  if (!r.rows[0]) return c.json({ error: 'No website account for that number' }, 404);
  await c.get('db').execute({ sql: 'DELETE FROM shopper_sessions WHERE shopper_id = ?', args: [r.rows[0].id] });
  return c.json({ ok: true });
});
```

### Shared by the screens

### `src/lib/online.ts`

```ts
import { money } from './utils';

export type Pack = { id: number; name: string; size: number; price: number };
export type Product = {
  id: number; name: string; brand: string; category: string; price: number; unit: string; scale: number;
  inStock: boolean; wholesalePrice: number | null; wholesaleMin: number | null; image: string | null; packs: Pack[];
};
export type Catalog = { products: Product[]; categories: string[]; momoNumber: string; shopPhone: string; shopAddress: string };
export type CartLine = { productId: number; packId?: number; quantity: number }; // base units, or number of packs

export function priceLine(p: Product, line: CartLine) {
  const pack = p.packs.find((k) => k.id === line.packId);
  const per = pack ? pack.size : p.scale;
  const base = pack ? line.quantity * pack.size : line.quantity;
  const bulk = !pack && p.wholesalePrice != null && !!p.wholesaleMin && base >= p.wholesaleMin;
  const price = pack ? pack.price : bulk ? p.wholesalePrice! : p.price;
  return { pack, bulk, price, unit: pack ? pack.name : p.unit, total: Math.round((price * base) / per) };
}

/** A price typed by a person. After the pesewas change (onboarding.md Part 7) use toPesewas here. */
export const fromInput = (v: string) => Math.round(Number(v) || 0);
/** A stored price shown in an input box. After the pesewas change: String(n / 100). */
export const toInput = (n: number) => String(n);
export const amount = (n: number) => money(Number(n));

export const STEPS = ['Pending', 'Processing', 'On the way', 'Delivered'];
export const PICKUP_STEPS = ['Pending', 'Processing', 'Ready for pickup', 'Delivered'];

export const STATUS_STYLE: Record<string, string> = {
  Pending: 'bg-amber-100 text-amber-800', Processing: 'bg-blue-100 text-blue-800', 'On the way': 'bg-violet-100 text-violet-800',
  'Ready for pickup': 'bg-violet-100 text-violet-800', Delivered: 'bg-green-100 text-green-800', Cancelled: 'bg-red-100 text-red-700',
};
export const payLabel = (method?: string | null, status?: string | null) =>
  !method ? 'Not paid' : status === 'Confirmed' ? `${method} · confirmed` : status === 'Held' ? 'Cash with staff' : `${method} · waiting for Manager`;

export const input = 'h-11 w-full rounded-2xl border border-gray-100 bg-gray-50 px-4 text-sm outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-100';
export const primary = 'h-11 rounded-full bg-brand-600 px-5 text-sm font-bold text-white transition active:scale-95 disabled:opacity-50';
export const secondary = 'h-11 rounded-full bg-gray-100 px-5 text-sm font-bold text-ink transition active:scale-95 disabled:opacity-50';
```

### `src/components/SideMenu.tsx`

```tsx
import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  BadgeCheck, CreditCard, Image as ImageIcon, LayoutGrid, Menu, Package, PanelLeftClose, PanelLeftOpen, PieChart,
  RotateCcw, Settings, ShoppingCart, Truck, UserCog, Users, Wallet, X, type LucideIcon,
} from 'lucide-react';
import { Brand } from './Brand';
import { useConfig } from '../store/ConfigContext';
import { useQuery } from '../lib/useQuery';
import { cn } from '../lib/utils';

type Item = { to: string; label: string; icon: LucideIcon; badge?: number; show?: boolean };

/** Manager layout: menu on the left (slides in on phones). */
export function ManagerShell({ topBar, children }: { topBar: ReactNode; children: ReactNode }) {
  const { has } = useConfig();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [small, setSmall] = useState(false);
  const { data: orders } = useQuery<{ status: string; pay_status: string | null }[]>('/api/online/orders', [], 20000);
  useEffect(() => setOpen(false), [pathname]);

  const groups: [string, Item[]][] = [
    ['Overview', [{ to: '/dashboard', label: 'Dashboard', icon: LayoutGrid }, { to: '/analytics', label: 'Analytics', icon: PieChart }]],
    ['Sales', [{ to: '/cart', label: 'Till', icon: ShoppingCart }, { to: '/orders', label: 'In-shop sales', icon: CreditCard },
      { to: '/online-orders', label: 'Online orders', icon: Truck, badge: orders?.filter((o) => o.status === 'Pending').length }]],
    ['Money', [{ to: '/payments', label: 'Payments to confirm', icon: BadgeCheck, badge: orders?.filter((o) => o.pay_status === 'Waiting').length },
      { to: '/refunds', label: 'Refunds', icon: RotateCcw }, { to: '/debts', label: 'Debts', icon: Wallet, show: has('credit') }]],
    ['Stock', [{ to: '/products', label: 'Products', icon: Package }, { to: '/image-audit', label: 'Photos', icon: ImageIcon }]],
    ['People', [{ to: '/customers', label: 'Customers', icon: Users, show: has('customers') }, { to: '/team', label: 'Staff', icon: UserCog }]],
    ['Shop', [{ to: '/settings', label: 'Settings', icon: Settings }]],
  ];
  const waiting = groups.flatMap(([, i]) => i).reduce((n, i) => n + (i.badge ?? 0), 0);

  return (
    <div className="flex h-full overflow-hidden">
      {open && <button aria-label="Close menu" className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={() => setOpen(false)} />}
      <aside className={cn('fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-gray-100 bg-white transition-transform lg:static lg:translate-x-0',
        open ? 'translate-x-0' : '-translate-x-full', small && 'lg:w-[72px]')}>
        <div className="flex h-[72px] shrink-0 items-center justify-between px-4">
          <span className={cn('min-w-0', small && 'lg:hidden')}><Brand /></span>
          <button aria-label="Close menu" className="lg:hidden" onClick={() => setOpen(false)}><X size={20} /></button>
          <button aria-label={small ? 'Widen menu' : 'Shrink menu'} className="hidden text-muted lg:block" onClick={() => setSmall(!small)}>{small ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}</button>
        </div>
        <nav className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 pb-4">
          {groups.map(([name, items]) => (
            <div key={name}>
              <p className={cn('px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-muted', small && 'lg:hidden')}>{name}</p>
              {items.filter((i) => i.show !== false).map((i) => (
                <NavLink key={i.to} to={i.to} title={i.label}
                  className={({ isActive }) => cn('relative flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-semibold', isActive ? 'bg-brand-50 text-brand-600' : 'text-[#374151] hover:bg-gray-50')}>
                  <i.icon size={18} className="shrink-0" />
                  <span className={cn(small && 'lg:hidden')}>{i.label}</span>
                  {!!i.badge && <span className={cn('ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white', small && 'lg:absolute lg:right-0 lg:top-0')}>{i.badge}</span>}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center border-b border-gray-100 bg-white">
          <button aria-label="Open menu" className="relative ml-3 grid h-10 w-10 place-items-center lg:hidden" onClick={() => setOpen(true)}>
            <Menu size={22} />{waiting > 0 && <span className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-red-600" />}
          </button>
          <div className="min-w-0 flex-1">{topBar}</div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 md:p-6">{children}</div>
      </div>
    </div>
  );
}
```

### Customer website

### `src/features/store/StoreLayout.tsx`

```tsx
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { ClipboardList, ShoppingBag, Store, UserRound } from 'lucide-react';
import { Brand } from '../../components/Brand';
import { useQuery } from '../../lib/useQuery';
import { amount, priceLine, type CartLine, type Catalog } from '../../lib/online';
import { cn } from '../../lib/utils';

type StoreValue = {
  catalog: Catalog | null; lines: CartLine[]; total: number;
  setQty: (productId: number, packId: number | undefined, quantity: number) => void; clear: () => void;
};
const StoreContext = createContext<StoreValue | null>(null);
export const useStore = () => useContext(StoreContext)!;

const KEY = 'web-cart';
function load(): CartLine[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; }
}

function StoreProvider({ children }: { children: ReactNode }) {
  const { data: catalog } = useQuery<Catalog>('/api/shop/catalog');
  const [saved, setSaved] = useState<CartLine[]>(load);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* private mode */ } }, [saved]);

  // Forget lines whose product or pack has gone.
  const lines = saved.filter((l) => catalog?.products.some((p) => p.id === l.productId && p.inStock && (!l.packId || p.packs.some((k) => k.id === l.packId))));
  const total = lines.reduce((n, l) => n + priceLine(catalog!.products.find((p) => p.id === l.productId)!, l).total, 0);

  function setQty(productId: number, packId: number | undefined, quantity: number) {
    setSaved((all) => {
      const same = (l: CartLine) => l.productId === productId && l.packId === packId;
      if (quantity <= 0) return all.filter((l) => !same(l));
      return all.some(same) ? all.map((l) => (same(l) ? { ...l, quantity } : l)) : [...all, { productId, packId, quantity }];
    });
  }
  return <StoreContext.Provider value={{ catalog, lines, total, setQty, clear: () => setSaved([]) }}>{children}</StoreContext.Provider>;
}

const TABS = [
  { to: '/', label: 'Shop', icon: Store },
  { to: '/my-orders', label: 'Orders', icon: ClipboardList },
  { to: '/profile', label: 'Profile', icon: UserRound },
];

function Frame() {
  const { lines, total } = useStore();
  const { pathname } = useLocation();
  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-gray-100 bg-white px-4 md:px-8">
        <Link to="/"><Brand /></Link>
        <nav className="hidden gap-1 md:flex">
          {TABS.map((t) => (
            <NavLink key={t.to} to={t.to} end className={({ isActive }) => cn('rounded-full px-4 py-2 text-sm font-bold', isActive ? 'bg-brand-50 text-brand-600' : 'text-muted')}>{t.label}</NavLink>
          ))}
        </nav>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl p-4 pb-24"><Outlet /></div>
      </main>

      {lines.length > 0 && pathname === '/' && (
        <Link to="/checkout" className="mx-3 mb-2 flex animate-rise items-center gap-3 rounded-full bg-ink px-5 py-3.5 text-sm font-bold text-white shadow-shell md:mx-auto md:w-96">
          <ShoppingBag size={18} /> {lines.length} {lines.length === 1 ? 'item' : 'items'} · {amount(total)}
          <span className="ml-auto">View order →</span>
        </Link>
      )}

      <nav className="grid shrink-0 grid-cols-3 border-t border-gray-100 bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
        {TABS.map((t) => (
          <NavLink key={t.to} to={t.to} end className={({ isActive }) => cn('flex flex-col items-center gap-1 py-2.5 text-[11px] font-bold', isActive ? 'text-brand-600' : 'text-muted')}>
            <t.icon size={21} /> {t.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

export default function StoreLayout() {
  return <StoreProvider><Frame /></StoreProvider>;
}
```

### `src/features/store/Shop.tsx`

```tsx
import { useState } from 'react';
import { Minus, Package, Plus, Search } from 'lucide-react';
import { useStore } from './StoreLayout';
import { amount, input, priceLine, type Product } from '../../lib/online';
import { cn } from '../../lib/utils';

/** − 2 + for counted goods; a typed number for kg, litres and metres. Values are base units (or packs). */
export function Stepper({ value, scale, onChange }: { value: number; scale: number; onChange: (v: number) => void }) {
  const btn = 'grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gray-100 text-ink active:scale-90';
  return (
    <div className="flex items-center gap-1">
      <button type="button" aria-label="Less" className={btn} onClick={() => onChange(value - scale)}><Minus size={15} /></button>
      <input key={value} aria-label="Quantity" type="number" inputMode="decimal" min="0" step={scale > 1 ? 0.001 : 1} defaultValue={value / scale}
        onBlur={(e) => onChange(Math.round((Number(e.target.value) || 0) * scale))}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
        className="h-9 w-14 rounded-xl bg-gray-50 text-center text-sm font-bold outline-none" />
      <button type="button" aria-label="More" className={btn} onClick={() => onChange(value + scale)}><Plus size={15} /></button>
    </div>
  );
}

function Card({ p }: { p: Product }) {
  const { lines, setQty } = useStore();
  const [packId, setPackId] = useState<number | undefined>();
  const line = lines.find((l) => l.productId === p.id && l.packId === packId);
  const info = priceLine(p, line ?? { productId: p.id, packId, quantity: packId ? 1 : p.scale });
  const step = packId ? 1 : p.scale;

  return (
    <article className="flex flex-col rounded-2xl bg-white p-3 shadow-soft">
      <div className="grid aspect-square place-items-center overflow-hidden rounded-xl bg-gray-50">
        {p.image ? <img src={p.image} alt="" loading="lazy" className="h-full w-full object-cover" /> : <Package size={36} className="text-gray-300" />}
      </div>
      <h3 className="mt-2 text-sm font-bold text-ink">{p.name}</h3>
      <p className="text-base font-extrabold text-brand-600">{amount(info.price)} <span className="text-xs font-medium text-muted">/ {info.unit}</span></p>
      {p.wholesalePrice != null && p.wholesaleMin && !packId && (
        <p className={cn('text-[11px] font-semibold', info.bulk ? 'text-green-600' : 'text-muted')}>
          {amount(p.wholesalePrice)} each from {p.wholesaleMin / p.scale} {p.unit}{info.bulk ? ' ✓' : ''}
        </p>
      )}
      {p.packs.length > 0 && (
        <select aria-label="Buy as" className="mt-1 h-8 rounded-lg bg-gray-50 px-2 text-xs font-semibold" value={packId ?? ''} onChange={(e) => setPackId(Number(e.target.value) || undefined)}>
          <option value="">Single {p.unit}</option>
          {p.packs.map((k) => <option key={k.id} value={k.id}>{k.name} ({k.size / p.scale} {p.unit})</option>)}
        </select>
      )}
      <div className="mt-auto pt-3">
        {!p.inStock ? <p className="py-2 text-center text-xs font-bold text-red-600">Out of stock</p>
          : line ? <div className="flex justify-center"><Stepper value={line.quantity} scale={step} onChange={(q) => setQty(p.id, packId, q)} /></div>
          : <button onClick={() => setQty(p.id, packId, step)} className="flex h-9 w-full items-center justify-center gap-1 rounded-full bg-brand-600 text-xs font-bold text-white active:scale-95"><Plus size={14} /> Add</button>}
      </div>
    </article>
  );
}

export default function Shop() {
  const { catalog } = useStore();
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  if (!catalog) return <p className="py-20 text-center text-sm text-muted">Loading…</p>;
  const list = catalog.products.filter((p) => (!category || p.category === category) && `${p.name} ${p.brand}`.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <div className="space-y-3">
      <label className="relative block">
        <Search size={17} className="absolute left-4 top-3 text-muted" />
        <input aria-label="Search products" placeholder="Search products" value={q} onChange={(e) => setQ(e.target.value)} className={cn(input, 'bg-white pl-11')} />
      </label>
      <div className="no-scrollbar flex gap-2 overflow-x-auto">
        {['', ...catalog.categories].map((c) => (
          <button key={c || 'all'} onClick={() => setCategory(c)} className={cn('h-9 shrink-0 rounded-full px-4 text-[13px] font-bold', category === c ? 'bg-ink text-white' : 'bg-white text-ink')}>{c || 'All'}</button>
        ))}
      </div>
      {list.length === 0 && <p className="py-16 text-center text-sm text-muted">Nothing found.</p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{list.map((p) => <Card key={p.id} p={p} />)}</div>
    </div>
  );
}
```

### `src/features/store/Checkout.tsx`

```tsx
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Banknote, CheckCircle2, MapPin, PhoneCall, Store, Trash2, Truck } from 'lucide-react';
import { useStore } from './StoreLayout';
import { Stepper } from './Shop';
import { AddressForm, type Me } from './Account';
import { useQuery } from '../../lib/useQuery';
import { postJSON } from '../../lib/api';
import { amount, input, priceLine, primary, secondary } from '../../lib/online';
import { cn } from '../../lib/utils';

const TITLES = ['Your order', 'Delivery or pick up', 'Payment', 'Review'];

export default function Checkout() {
  const { catalog, lines, total, setQty, clear } = useStore();
  const { data: me, error: meError, refetch } = useQuery<Me>('/api/shop/me');
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [fulfilment, setFulfilment] = useState<'delivery' | 'pickup'>('delivery');
  const [addressId, setAddressId] = useState(0);
  const [payChoice, setPayChoice] = useState<'on_delivery' | 'momo_call'>('on_delivery');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [placed, setPlaced] = useState('');
  const [requestId] = useState(() => crypto.randomUUID()); // a double tap cannot order twice

  if (placed) {
    return (
      <div className="animate-pop rounded-3xl bg-white p-10 text-center shadow-soft">
        <CheckCircle2 size={56} className="mx-auto text-green-600" />
        <h1 className="mt-3 text-xl font-extrabold text-ink">Order {placed} sent</h1>
        <p className="mt-1 text-sm text-muted">We will call you to confirm it{fulfilment === 'delivery' ? ' and agree the delivery price' : ''}.</p>
        <Link to="/my-orders" className={cn(primary, 'mt-5 inline-flex items-center')}>Track my order</Link>
      </div>
    );
  }
  if (!catalog) return null;
  if (!lines.length) return <div className="py-20 text-center"><p className="text-sm text-muted">Your order is empty.</p><Link to="/" className={cn(primary, 'mt-4 inline-flex items-center')}>Go shopping</Link></div>;

  const chosen = me?.addresses.find((a) => a.id === addressId) ?? me?.addresses[0];

  async function next() {
    setError('');
    if (step === 0 && meError) return navigate('/account?next=/checkout'); // browse freely, sign in to order
    if (step === 1 && fulfilment === 'delivery' && !chosen) return setError('Add a delivery location first.');
    if (step < 3) return setStep(step + 1);
    setBusy(true);
    try {
      const r = await postJSON('/api/shop/orders', { requestId, fulfilment, addressId: chosen?.id, payChoice, note, lines });
      clear();
      setPlaced(r.number);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send your order');
    } finally {
      setBusy(false);
    }
  }

  const invoice = (editable: boolean) => (
    <div className="overflow-hidden rounded-3xl bg-white shadow-soft">
      <div className="flex justify-between border-b border-dashed border-gray-200 p-4 text-xs font-bold uppercase text-muted"><span>Item</span><span>Amount</span></div>
      {lines.map((l) => {
        const p = catalog.products.find((x) => x.id === l.productId)!;
        const i = priceLine(p, l);
        const scale = l.packId ? 1 : p.scale;
        return (
          <div key={`${l.productId}:${l.packId ?? 0}`} className="border-b border-gray-50 p-4">
            <div className="flex justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-ink">{p.name}</p>
                <p className="text-xs text-muted">{l.quantity / scale} {i.unit} × {amount(i.price)}{i.bulk && <span className="font-bold text-green-600"> wholesale</span>}</p>
              </div>
              <p className="text-sm font-extrabold text-ink">{amount(i.total)}</p>
            </div>
            {editable && (
              <div className="mt-2 flex items-center justify-between">
                <Stepper value={l.quantity} scale={scale} onChange={(q) => setQty(l.productId, l.packId, q)} />
                <button aria-label={`Remove ${p.name}`} onClick={() => setQty(l.productId, l.packId, 0)} className="text-red-600"><Trash2 size={17} /></button>
              </div>
            )}
          </div>
        );
      })}
      <div className="space-y-1 bg-gray-50 p-4 text-sm">
        <p className="flex justify-between"><span>Items</span><span>{amount(total)}</span></p>
        {fulfilment === 'delivery' && <p className="flex justify-between text-muted"><span>Delivery</span><span>Agreed on the phone</span></p>}
        <p className="flex justify-between text-lg font-extrabold text-ink"><span>Total{fulfilment === 'delivery' ? ' so far' : ''}</span><span>{amount(total)}</span></p>
      </div>
    </div>
  );

  const option = (on: boolean, onClick: () => void, Icon: typeof Truck, title: string, hint: string) => (
    <button type="button" aria-pressed={on} onClick={onClick} className={cn('flex w-full items-center gap-3 rounded-2xl border-2 bg-white p-4 text-left', on ? 'border-brand-600' : 'border-transparent')}>
      <Icon className={on ? 'text-brand-600' : 'text-muted'} />
      <span><span className="block text-sm font-bold text-ink">{title}</span><span className="block text-xs text-muted">{hint}</span></span>
    </button>
  );

  return (
    <div className="mx-auto max-w-lg space-y-3">
      <div className="flex gap-1.5">{TITLES.map((t, i) => <span key={t} className={cn('h-1.5 flex-1 rounded-full', i <= step ? 'bg-brand-600' : 'bg-white')} />)}</div>
      <h1 className="text-xl font-extrabold text-ink">{TITLES[step]}</h1>

      {step === 0 && invoice(true)}
      {step === 1 && (
        <>
          {option(fulfilment === 'delivery', () => setFulfilment('delivery'), Truck, 'Deliver to me', 'We agree the price on the phone')}
          {option(fulfilment === 'pickup', () => setFulfilment('pickup'), Store, 'I will pick it up', catalog.shopAddress || 'At the shop')}
          {fulfilment === 'delivery' && me && (
            <>
              {me.addresses.map((a) => <div key={a.id}>{option(chosen?.id === a.id, () => setAddressId(a.id), MapPin, a.label, `${a.landmark}, ${a.town}`)}</div>)}
              <AddressForm onSaved={refetch} open={!me.addresses.length} />
            </>
          )}
        </>
      )}
      {step === 2 && (
        <>
          {option(payChoice === 'on_delivery', () => setPayChoice('on_delivery'), Banknote, fulfilment === 'delivery' ? 'Pay on delivery' : 'Pay at the shop', 'Cash or MoMo')}
          {option(payChoice === 'momo_call', () => setPayChoice('momo_call'), PhoneCall, 'Pay by MoMo when you call', catalog.momoNumber ? `Only send money to ${catalog.momoNumber}` : 'We will give you the number on the call')}
          <p className="text-xs text-muted">Full payment only. Do not send money to any other number.</p>
          <label className="block text-xs font-bold text-ink">Note to the shop (optional)<input className={cn(input, 'mt-1 bg-white')} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        </>
      )}
      {step === 3 && (
        <>
          {invoice(false)}
          <div className="rounded-2xl bg-white p-4 text-sm">
            <p><b>{me?.fullName}</b> · {me?.phone}</p>
            <p className="text-muted">{fulfilment === 'delivery' ? `Deliver to ${chosen?.landmark}, ${chosen?.town}` : 'Pick up at the shop'}</p>
            <p className="text-muted">{payChoice === 'momo_call' ? 'MoMo on the phone call' : 'Pay when you receive'}</p>
          </div>
        </>
      )}

      {error && <p role="alert" className="rounded-2xl bg-red-50 px-4 py-2.5 text-[13px] font-medium text-red-600">{error}</p>}
      <div className="flex gap-2">
        {step > 0 && <button className={secondary} aria-label="Back" onClick={() => { setError(''); setStep(step - 1); }}><ArrowLeft size={16} /></button>}
        <button className={cn(primary, 'flex-1')} disabled={busy} onClick={() => void next()}>{step === 3 ? (busy ? 'Sending…' : 'Place order') : step === 0 ? 'Checkout' : 'Next'}</button>
      </div>
    </div>
  );
}
```

### `src/features/store/Account.tsx`

```tsx
import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { LogOut, MapPin, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { GH_REGIONS, ghPhone } from '../../../shared/business';
import { useQuery } from '../../lib/useQuery';
import { postJSON, sendJSON } from '../../lib/api';
import { clientHash, newSalt } from '../../lib/password';
import { input, primary, secondary } from '../../lib/online';
import { cn } from '../../lib/utils';

export type Address = { id: number; label: string; region: string; town: string; landmark: string; gps: string };
export type Me = { id: number; fullName: string; phone: string; addresses: Address[] };

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
const card = 'space-y-3 rounded-3xl bg-white p-4 shadow-soft';

/** /account: sign in or sign up with phone and password. */
export function Account() {
  const [signup, setSignup] = useState(false);
  const [f, setF] = useState({ fullName: '', phone: '', password: '', confirm: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!ghPhone(f.phone)) return setError('Enter a Ghana number, e.g. 024 123 4567.');
    if (signup && !f.fullName.trim()) return setError('Enter your full name.');
    if (signup && f.password.length < 8) return setError('Password needs at least 8 characters.');
    if (signup && f.password !== f.confirm) return setError('The two passwords do not match.');
    setBusy(true);
    try {
      if (signup) {
        const salt = newSalt();
        await postJSON('/api/shop/signup', { fullName: f.fullName, phone: f.phone, salt, clientHash: await clientHash(f.password, salt) });
      } else {
        const { salt } = await postJSON('/api/shop/salt', { phone: f.phone });
        await postJSON('/api/shop/login', { phone: f.phone, clientHash: await clientHash(f.password, salt) });
      }
      const next = params.get('next') ?? '';
      navigate(/^\/[a-z-]*$/.test(next) ? next : '/profile', { replace: true }); // only our own pages
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className={cn(card, 'mx-auto max-w-sm')}>
      <h1 className="text-xl font-extrabold text-ink">{signup ? 'Create your account' : 'Sign in'}</h1>
      {signup && <input aria-label="Full name" placeholder="Full name" autoComplete="name" className={input} value={f.fullName} onChange={set('fullName')} />}
      <input aria-label="Phone number" placeholder="Phone number" type="tel" autoComplete="tel" className={input} value={f.phone} onChange={set('phone')} />
      <input aria-label="Password" placeholder="Password" type="password" autoComplete={signup ? 'new-password' : 'current-password'} className={input} value={f.password} onChange={set('password')} />
      {signup && <input aria-label="Confirm password" placeholder="Confirm password" type="password" autoComplete="new-password" className={input} value={f.confirm} onChange={set('confirm')} />}
      {error && <p role="alert" className="text-[13px] font-medium text-red-600">{error}</p>}
      <button disabled={busy} className={cn(primary, 'w-full')}>{busy ? 'Please wait…' : signup ? 'Sign up' : 'Sign in'}</button>
      <button type="button" className="w-full text-sm font-bold text-brand-600" onClick={() => { setSignup(!signup); setError(''); }}>
        {signup ? 'I already have an account' : 'New here? Create an account'}
      </button>
      {!signup && <p className="text-center text-xs text-muted">Forgot your password? Call the shop.</p>}
    </form>
  );
}

export function AddressForm({ onSaved, open = false }: { onSaved: () => void; open?: boolean }) {
  const [show, setShow] = useState(open);
  const [f, setF] = useState({ label: 'Home', region: '', town: '', landmark: '', gps: '' });
  const [error, setError] = useState('');
  if (!show) return <button type="button" onClick={() => setShow(true)} className={cn(secondary, 'flex w-full items-center justify-center gap-1')}><Plus size={15} /> Add a location</button>;

  async function save(e: FormEvent) {
    e.preventDefault();
    try {
      await postJSON('/api/shop/addresses', f);
      setShow(false);
      setF({ label: 'Home', region: '', town: '', landmark: '', gps: '' });
      setError('');
      onSaved();
    } catch (err) {
      setError(message(err));
    }
  }
  const field = (k: 'label' | 'town' | 'landmark' | 'gps', placeholder: string) => (
    <input aria-label={placeholder} placeholder={placeholder} className={input} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
  );
  return (
    <form onSubmit={save} className={card}>
      {field('label', 'Name, e.g. Home, Shop, Site')}
      <select aria-label="Region" className={input} value={f.region} onChange={(e) => setF({ ...f, region: e.target.value })}>
        <option value="">Region</option>
        {GH_REGIONS.map((r) => <option key={r}>{r}</option>)}
      </select>
      {field('town', 'Town or area')}
      {field('landmark', 'Street or landmark')}
      {field('gps', 'GhanaPost GPS (optional)')}
      {error && <p className="text-[13px] text-red-600">{error}</p>}
      <button className={cn(primary, 'w-full')}>Save location</button>
    </form>
  );
}

export function Profile() {
  const { data: me, error, refetch } = useQuery<Me>('/api/shop/me');
  const [pw, setPw] = useState({ old: '', next: '', confirm: '' });
  const navigate = useNavigate();
  if (error) return <Account />;
  if (!me) return null;

  async function run(action: () => Promise<unknown>, done: string) {
    try { await action(); toast.success(done); refetch(); } catch (e) { toast.error(message(e)); }
  }

  function changePassword(e: FormEvent) {
    e.preventDefault();
    if (pw.next.length < 8 || pw.next !== pw.confirm) return void toast.error('New password: 8+ characters, typed the same twice.');
    void run(async () => {
      const { salt: oldSalt } = await postJSON('/api/shop/salt', { phone: me!.phone });
      const salt = newSalt();
      await postJSON('/api/shop/password', { oldHash: await clientHash(pw.old, oldSalt), salt, clientHash: await clientHash(pw.next, salt) });
      setPw({ old: '', next: '', confirm: '' });
    }, 'Password changed');
  }

  return (
    <div className="mx-auto max-w-lg space-y-3">
      <form className={card} onSubmit={(e) => { e.preventDefault(); const fullName = new FormData(e.currentTarget).get('name'); void run(() => sendJSON('PUT', '/api/shop/me', { fullName }), 'Saved'); }}>
        <p className="text-xs font-bold text-muted">{me.phone}</p>
        <input name="name" aria-label="Full name" className={input} defaultValue={me.fullName} />
        <button className={secondary}>Save name</button>
      </form>

      <h2 className="pt-2 text-sm font-extrabold text-ink">Saved locations</h2>
      {me.addresses.map((a) => (
        <div key={a.id} className="flex items-center gap-3 rounded-2xl bg-white p-4">
          <MapPin className="text-brand-600" />
          <div className="min-w-0 flex-1"><p className="text-sm font-bold">{a.label}</p><p className="text-xs text-muted">{[a.landmark, a.town, a.region, a.gps].filter(Boolean).join(', ')}</p></div>
          <button aria-label={`Delete ${a.label}`} className="text-red-600" onClick={() => void run(() => sendJSON('DELETE', `/api/shop/addresses/${a.id}`), 'Removed')}><Trash2 size={16} /></button>
        </div>
      ))}
      <AddressForm onSaved={refetch} />

      <form className={card} onSubmit={changePassword}>
        <h2 className="text-sm font-extrabold text-ink">Change password</h2>
        {(['old', 'next', 'confirm'] as const).map((k) => (
          <input key={k} type="password" aria-label={{ old: 'Current password', next: 'New password', confirm: 'Confirm new password' }[k]}
            placeholder={{ old: 'Current password', next: 'New password', confirm: 'Confirm new password' }[k]} className={input} value={pw[k]} onChange={(e) => setPw({ ...pw, [k]: e.target.value })} />
        ))}
        <button className={secondary}>Change password</button>
      </form>

      <button className="flex w-full items-center justify-center gap-2 py-3 text-sm font-bold text-red-600" onClick={() => void run(async () => { await postJSON('/api/shop/logout', {}); navigate('/'); }, 'Signed out')}>
        <LogOut size={16} /> Sign out
      </button>
    </div>
  );
}
```

### `src/features/store/MyOrders.tsx`

```tsx
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { toast } from 'sonner';
import { useStore } from './StoreLayout';
import { useQuery, useMutation } from '../../lib/useQuery';
import { PICKUP_STEPS, STATUS_STYLE, STEPS, amount, primary } from '../../lib/online';
import { cn } from '../../lib/utils';

type Order = {
  id: number; number: string; status: string; fulfilment: string; items_total: number; delivery_fee: number; cancel_reason: string | null;
  created_at: string; pay_method: string | null; pay_status: string | null; delivery_name: string | null; canConfirm: boolean;
  items: { id: number; product_id: number; name: string; unit_name: string; quantity: number; qty_scale: number; line_total: number }[];
};

export default function MyOrders() {
  const { data, error, refetch } = useQuery<Order[]>('/api/shop/orders', [], 15000);
  const { run, busy, error: actionError } = useMutation();
  const { catalog, setQty } = useStore();

  if (error) return <div className="py-20 text-center"><p className="text-sm text-muted">Sign in to see your orders.</p><Link to="/account?next=/my-orders" className={cn(primary, 'mt-4 inline-flex items-center')}>Sign in</Link></div>;
  if (!data) return null;
  if (!data.length) return <p className="py-20 text-center text-sm text-muted">No orders yet.</p>;

  async function act(id: number, what: 'confirm' | 'cancel', question: string) {
    if (!window.confirm(question)) return;
    if (await run(`/api/shop/orders/${id}/${what}`, {})) toast.success(what === 'confirm' ? 'Thank you!' : 'Order cancelled');
    refetch();
  }

  function again(o: Order) {
    // Adds what is still sold, at today's prices.
    for (const i of o.items) {
      const p = catalog?.products.find((x) => x.id === i.product_id && x.inStock);
      if (!p) continue;
      const pack = p.packs.find((k) => k.name === i.unit_name && k.size === i.qty_scale);
      setQty(p.id, pack?.id, pack ? i.quantity / pack.size : i.quantity);
    }
    toast.success('Added to your order');
  }

  return (
    <div className="mx-auto max-w-lg space-y-3">
      {actionError && <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-600">{actionError}</p>}
      {data.map((o) => {
        const steps = o.fulfilment === 'pickup' ? PICKUP_STEPS : STEPS;
        const at = steps.indexOf(o.status);
        const open = o.status !== 'Delivered' && o.status !== 'Cancelled';
        return (
          <article key={o.id} className="rounded-3xl bg-white p-4 shadow-soft">
            <div className="flex items-center justify-between">
              <div><p className="font-extrabold text-ink">{o.number}</p><p className="text-xs text-muted">{new Date(o.created_at).toLocaleString('en-GH')}</p></div>
              <span className={cn('rounded-full px-3 py-1 text-xs font-bold', STATUS_STYLE[o.status])}>{o.status}</span>
            </div>
            {open && (
              <ol className="mt-4 flex">
                {steps.map((s, i) => (
                  <li key={s} className="relative flex-1 text-center">
                    {i > 0 && <span className={cn('absolute right-1/2 top-3 h-0.5 w-full', i <= at ? 'bg-brand-600' : 'bg-gray-100')} />}
                    <span className={cn('relative z-10 mx-auto grid h-6 w-6 place-items-center rounded-full text-[10px] font-bold', i <= at ? 'bg-brand-600 text-white' : 'bg-gray-100 text-muted')}>{i <= at ? <Check size={13} /> : i + 1}</span>
                    <span className="mt-1 block text-[10px] font-semibold text-muted">{s}</span>
                  </li>
                ))}
              </ol>
            )}
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer font-bold text-brand-600">{o.items.length} {o.items.length === 1 ? 'item' : 'items'} · {amount(o.items_total + o.delivery_fee)}</summary>
              <ul className="mt-2 space-y-1">
                {o.items.map((i) => <li key={i.id} className="flex justify-between gap-2"><span>{i.quantity / i.qty_scale} {i.unit_name} · {i.name}</span><span>{amount(i.line_total)}</span></li>)}
                {o.fulfilment === 'delivery' && <li className="flex justify-between text-muted"><span>Delivery</span><span>{o.status === 'Pending' ? 'Not agreed yet' : amount(o.delivery_fee)}</span></li>}
              </ul>
            </details>
            <p className="mt-2 text-xs text-muted">
              {o.pay_method ? (o.pay_status === 'Confirmed' ? 'Payment confirmed' : o.pay_method === 'Cash' ? 'Cash received' : 'Checking your MoMo payment') : 'Not paid yet'}
              {o.delivery_name && o.status === 'On the way' && ` · ${o.delivery_name} is bringing your order`}
              {o.cancel_reason && ` · ${o.cancel_reason}`}
            </p>
            {o.canConfirm && <button disabled={busy} className={cn(primary, 'mt-3 w-full animate-pop')} onClick={() => void act(o.id, 'confirm', 'Have you received everything?')}>Confirm received</button>}
            {o.status === 'Pending' && <button disabled={busy} className="mt-3 w-full text-sm font-bold text-red-600" onClick={() => void act(o.id, 'cancel', 'Cancel this order?')}>Cancel order</button>}
            {!open && <button className="mt-3 w-full text-sm font-bold text-brand-600" onClick={() => again(o)}>Order again</button>}
          </article>
        );
      })}
    </div>
  );
}
```

### Staff screens

### `src/features/online/OrderCard.tsx`

```tsx
import type { ReactNode } from 'react';
import { MapPin, Phone } from 'lucide-react';
import { STATUS_STYLE, amount, payLabel } from '../../lib/online';
import { cn } from '../../lib/utils';

export type StaffOrder = {
  id: number; number: string; name: string; phone: string; status: string; fulfilment: 'delivery' | 'pickup'; address: string; note: string;
  pay_choice: string; items_total: number; delivery_fee: number; total: number; worker_id: number | null; delivery_id: number | null;
  worker_name: string | null; delivery_name: string | null; pay_method: string | null; pay_status: string | null; pay_reference: string | null;
  collected_by: number | null; collected_by_name: string | null; refunded: number; cancel_reason: string | null; confirmed_by: string | null; created_at: string;
  items: { id: number; name: string; unit_name: string; quantity: number; qty_scale: number; unit_price: number; line_total: number }[];
  events: { id: number; text: string; by_name: string; created_at: string }[];
};

export function OrderCard({ o, children, history = false }: { o: StaffOrder; children?: ReactNode; history?: boolean }) {
  return (
    <article className="rounded-3xl bg-white p-4 shadow-soft">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-extrabold text-ink">{o.number}</p>
        <span className={cn('rounded-full px-3 py-1 text-xs font-bold', STATUS_STYLE[o.status])}>{o.status}</span>
        <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-bold text-ink">{payLabel(o.pay_method, o.pay_status)}</span>
        <span className="ml-auto text-xs text-muted">{new Date(o.created_at).toLocaleString('en-GH')}</span>
      </div>
      <div className="mt-2 flex items-center gap-2 text-sm">
        <b className="text-ink">{o.name}</b>
        <a href={`tel:${o.phone}`} className="flex items-center gap-1 rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand-600"><Phone size={12} /> {o.phone}</a>
      </div>
      <p className="mt-1 flex items-start gap-1 text-xs text-muted"><MapPin size={13} className="shrink-0" /> {o.fulfilment === 'pickup' ? 'Pick up at the shop' : o.address}</p>
      {o.note && <p className="mt-1 text-xs italic text-muted">“{o.note}”</p>}
      <table className="mt-3 w-full text-sm">
        <tbody>
          {o.items.map((i) => (
            <tr key={i.id} className="border-t border-gray-50">
              <td className="py-1">{i.name}</td>
              <td className="py-1 text-xs text-muted">{i.quantity / i.qty_scale} {i.unit_name} × {amount(i.unit_price)}</td>
              <td className="py-1 text-right">{amount(i.line_total)}</td>
            </tr>
          ))}
          {o.fulfilment === 'delivery' && <tr className="border-t border-gray-50"><td className="py-1" colSpan={2}>Delivery</td><td className="py-1 text-right">{o.status === 'Pending' ? '—' : amount(o.delivery_fee)}</td></tr>}
          <tr className="border-t border-gray-200 font-extrabold"><td className="py-1" colSpan={2}>Total</td><td className="py-1 text-right">{amount(o.total)}</td></tr>
        </tbody>
      </table>
      <p className="mt-2 text-xs text-muted">
        {[o.worker_name && `Worker: ${o.worker_name}`, o.delivery_name && `Delivery: ${o.delivery_name}`, o.pay_reference && `MoMo ID: ${o.pay_reference}`,
          o.confirmed_by && `Confirmed by: ${o.confirmed_by}`, o.cancel_reason && `Cancelled: ${o.cancel_reason}`, o.refunded > 0 && `Refunded ${amount(o.refunded)}`].filter(Boolean).join(' · ')}
      </p>
      {history && (
        <details className="mt-1 text-xs text-muted">
          <summary className="cursor-pointer font-bold">History</summary>
          {o.events.map((e) => <p key={e.id}>{new Date(e.created_at).toLocaleString('en-GH')} — {e.text} ({e.by_name})</p>)}
        </details>
      )}
      {children && <div className="mt-3 flex flex-wrap items-center gap-2">{children}</div>}
    </article>
  );
}
```

### `src/features/online/OnlineOrders.tsx`

```tsx
import { useState } from 'react';
import { toast } from 'sonner';
import { OrderCard, type StaffOrder } from './OrderCard';
import { useQuery, useMutation } from '../../lib/useQuery';
import { useAuth } from '../../store/AuthContext';
import { fromInput, input, primary, secondary } from '../../lib/online';
import { cn } from '../../lib/utils';

const TABS = ['Pending', 'Processing', 'On the way', 'Ready for pickup', 'Delivered', 'Cancelled'];
type Person = { id: number; fullName: string };

/** Worker processes orders here; the Manager sees everything. Refreshes every 15 seconds. */
export default function OnlineOrders() {
  const { user } = useAuth();
  const { data, error, refetch } = useQuery<StaffOrder[]>('/api/online/orders', [], 15000);
  const { data: people } = useQuery<Person[]>('/api/online/delivery-people');
  const [tab, setTab] = useState('Pending');
  const { run, error: actionError, busy } = useMutation();

  async function act(o: StaffOrder, what: string, body: unknown = {}) {
    if (await run(`/api/online/orders/${o.id}/${what}`, body)) toast.success('Saved');
    refetch();
  }
  const ask = (q: string) => window.prompt(q)?.trim();

  return (
    <div className="mx-auto max-w-3xl space-y-3">
      <h1 className="text-[22px] font-bold text-ink">Online orders</h1>
      <div className="no-scrollbar flex gap-2 overflow-x-auto">
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={cn('h-9 shrink-0 rounded-full px-4 text-[13px] font-bold', tab === t ? 'bg-ink text-white' : 'bg-white text-ink')}>
            {t} ({data?.filter((o) => o.status === t).length ?? 0})
          </button>
        ))}
      </div>
      {(error || actionError) && <p role="alert" className="rounded-2xl bg-red-50 p-3 text-sm text-red-600">{actionError || error}</p>}
      {data?.filter((o) => o.status === tab).map((o) => {
        const inCare = o.worker_id === user?.id;
        const canAct = inCare || user?.role === 'Manager';
        const out = o.status === 'On the way' || o.status === 'Ready for pickup';
        const paid = o.pay_method === 'Cash' || o.pay_status === 'Confirmed';
        return (
          <OrderCard key={o.id} o={o} history>
            {o.status === 'Pending' && !o.worker_id && <button disabled={busy} className={primary} onClick={() => void act(o, 'take')}>Take order</button>}
            {o.status === 'Pending' && !!o.worker_id && canAct && <ProcessForm o={o} people={people ?? []} busy={busy} onSubmit={(b) => act(o, 'process', b)} />}
            {o.status === 'Processing' && canAct && (
              <>
                {!o.pay_method && <button className={secondary} onClick={() => { const reference = ask('MoMo transaction ID:'); if (reference) void act(o, 'momo-paid', { reference }); }}>Paid by MoMo</button>}
                <Dispatch o={o} people={people ?? []} busy={busy || o.pay_status === 'Waiting'} onSubmit={(deliveryId) => act(o, 'dispatch', { deliveryId })} />
              </>
            )}
            {o.status === 'Ready for pickup' && canAct && !o.pay_method && (
              <>
                <button className={secondary} onClick={() => void act(o, 'collect', { method: 'Cash' })}>Took cash</button>
                <button className={secondary} onClick={() => { const reference = ask('MoMo transaction ID:'); if (reference) void act(o, 'collect', { method: 'MoMo', reference }); }}>Paid by MoMo</button>
              </>
            )}
            {out && inCare && paid && <button className={secondary} onClick={() => { const reason = ask('Why can the customer not confirm?'); if (reason) void act(o, 'confirm', { reason }); }}>Confirm for customer</button>}
            {o.status === 'On the way' && canAct && !o.pay_method && <button className={secondary} onClick={() => { const reason = ask('Why was it not delivered?'); if (reason) void act(o, 'failed', { reason }); }}>Could not deliver</button>}
            {o.status !== 'Delivered' && o.status !== 'Cancelled' && (canAct || !o.worker_id) && (
              <button className="ml-auto text-sm font-bold text-red-600" onClick={() => { const reason = ask(o.status === 'Pending' ? 'Reason for cancelling:' : 'Only cancel when the goods are back in the shop. Reason:'); if (reason) void act(o, 'cancel', { reason }); }}>Cancel order</button>
            )}
          </OrderCard>
        );
      })}
    </div>
  );
}

/** After the call: final quantities and the delivery price. */
function ProcessForm({ o, people, busy, onSubmit }: { o: StaffOrder; people: Person[]; busy: boolean; onSubmit: (b: unknown) => void }) {
  const [qty, setQty] = useState<Record<number, string>>(() => Object.fromEntries(o.items.map((i) => [i.id, String(i.quantity / i.qty_scale)])));
  const [fee, setFee] = useState('');
  const [deliveryId, setDeliveryId] = useState('');
  const delivery = o.fulfilment === 'delivery';
  return (
    <form className="w-full space-y-2 rounded-2xl bg-gray-50 p-3" onSubmit={(e) => {
      e.preventDefault();
      // Packs are whole numbers: multiply by the pack size. Measured goods: by 1000.
      const quantities = Object.fromEntries(o.items.map((i) => [i.id, Math.round(Number(qty[i.id]) * i.qty_scale)]));
      onSubmit({ quantities, deliveryFee: delivery ? fromInput(fee) : 0, deliveryId: Number(deliveryId) || undefined });
    }}>
      <p className="text-xs font-bold text-ink">After the call (set 0 to remove an item)</p>
      {o.items.map((i) => (
        <label key={i.id} className="flex items-center gap-2 text-xs">
          <span className="flex-1">{i.name} ({i.unit_name})</span>
          <input type="number" min="0" step="any" required className={cn(input, '!h-9 !w-24 bg-white')} value={qty[i.id]} onChange={(e) => setQty({ ...qty, [i.id]: e.target.value })} />
        </label>
      ))}
      {delivery && (
        <div className="flex gap-2">
          <input aria-label="Delivery price" placeholder="Delivery price" type="number" min="0" required className={cn(input, 'bg-white')} value={fee} onChange={(e) => setFee(e.target.value)} />
          <select aria-label="Delivery person" className={cn(input, 'bg-white')} value={deliveryId} onChange={(e) => setDeliveryId(e.target.value)}>
            <option value="">Delivery person (later)</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}
          </select>
        </div>
      )}
      <button disabled={busy} className={primary}>Start processing</button>
    </form>
  );
}

function Dispatch({ o, people, busy, onSubmit }: { o: StaffOrder; people: Person[]; busy: boolean; onSubmit: (id?: number) => void }) {
  const [id, setId] = useState(String(o.delivery_id ?? ''));
  if (o.fulfilment === 'pickup') return <button disabled={busy} className={primary} onClick={() => onSubmit()}>Ready for pickup</button>;
  return (
    <>
      <select aria-label="Delivery person" className={cn(input, '!w-48')} value={id} onChange={(e) => setId(e.target.value)}>
        <option value="">Delivery person</option>
        {people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}
      </select>
      <button disabled={busy || !id} className={primary} onClick={() => onSubmit(Number(id))}>On the way</button>
      {o.pay_status === 'Waiting' && <p className="w-full text-xs font-bold text-amber-700">Waiting for the Manager to confirm the MoMo</p>}
    </>
  );
}
```

### `src/features/online/Deliveries.tsx`

```tsx
import { toast } from 'sonner';
import { OrderCard, type StaffOrder } from './OrderCard';
import { useQuery, useMutation } from '../../lib/useQuery';
import { useAuth } from '../../store/AuthContext';
import { amount, primary, secondary } from '../../lib/online';

/** The delivery person's whole app. Refreshes every 10 seconds so "Payment confirmed" shows quickly. */
export default function Deliveries() {
  const { user } = useAuth();
  const { data, error, refetch } = useQuery<StaffOrder[]>('/api/online/orders', [], 10000);
  const { run, busy, error: actionError } = useMutation();
  const holding = data?.filter((o) => o.collected_by === user?.id && o.pay_status === 'Held') ?? [];
  const cash = holding.reduce((n, o) => n + o.total, 0);

  async function act(path: string, body: unknown) {
    if (await run(path, body)) toast.success('Saved');
    refetch();
  }

  return (
    <div className="mx-auto max-w-lg space-y-3">
      <h1 className="text-[22px] font-bold text-ink">My deliveries</h1>
      {(error || actionError) && <p role="alert" className="rounded-2xl bg-red-50 p-3 text-sm text-red-600">{actionError || error}</p>}
      {cash > 0 && (
        <div className="rounded-3xl bg-ink p-4 text-white">
          <p className="text-xs opacity-70">Cash to hand in</p>
          <p className="text-2xl font-extrabold">{amount(cash)}</p>
          <button disabled={busy} className={`${primary} mt-2`} onClick={() => window.confirm(`Have you given ${amount(cash)} to the Manager?`) && void act('/api/online/handover', { orderIds: holding.map((o) => o.id) })}>Hand over</button>
        </div>
      )}
      {data?.length === 0 && <p className="py-16 text-center text-sm text-muted">No deliveries for you.</p>}
      {data?.map((o) => (
        <OrderCard key={o.id} o={o}>
          {o.status === 'On the way' && !o.pay_method && (
            <>
              <p className="w-full text-sm font-bold text-ink">Collect {amount(o.total)}</p>
              <button disabled={busy} className={primary} onClick={() => window.confirm(`Did you receive ${amount(o.total)} in cash?`) && void act(`/api/online/orders/${o.id}/collect`, { method: 'Cash' })}>Got the cash</button>
              <button disabled={busy} className={secondary} onClick={() => { const reference = window.prompt('MoMo transaction ID (sent to the Manager’s number):')?.trim(); if (reference) void act(`/api/online/orders/${o.id}/collect`, { method: 'MoMo', reference }); }}>Paid by MoMo</button>
              <button className="ml-auto text-sm font-bold text-red-600" onClick={() => { const reason = window.prompt('Why could you not deliver?')?.trim(); if (reason) void act(`/api/online/orders/${o.id}/failed`, { reason }); }}>Could not deliver</button>
            </>
          )}
          {o.status === 'On the way' && o.pay_method === 'MoMo' && o.pay_status !== 'Confirmed' && <p className="w-full rounded-2xl bg-amber-100 p-3 text-center text-sm font-extrabold text-amber-800">Do NOT offload yet. Waiting for the Manager.</p>}
          {o.status === 'On the way' && (o.pay_method === 'Cash' || o.pay_status === 'Confirmed') && <p className="w-full rounded-2xl bg-green-100 p-3 text-center text-sm font-extrabold text-green-800">Offload, then ask the customer to tap Confirm before you leave.</p>}
        </OrderCard>
      ))}
    </div>
  );
}
```

### `src/features/online/Payments.tsx`

```tsx
import { toast } from 'sonner';
import { OrderCard, type StaffOrder } from './OrderCard';
import { useQuery, useMutation } from '../../lib/useQuery';
import { amount, fromInput, toInput, input, primary, secondary } from '../../lib/online';

type Summary = { waiting: number; receivedToday: number; products: number; delivery: number; refunded: number; holding: { name: string; amount: number }[] };

/** Manager only. view = what is waiting for him, or refunds. */
export default function Payments({ view }: { view: 'confirm' | 'refunds' }) {
  const { data, refetch } = useQuery<StaffOrder[]>('/api/online/orders', [view], 10000);
  const { data: sum, refetch: resum } = useQuery<Summary>('/api/online/summary', [view], 10000);
  const { data: settings, refetch: reset } = useQuery<Record<string, string>>('/api/settings');
  const { run, busy, error } = useMutation();

  async function act(path: string, body: unknown = {}, method: 'POST' | 'PUT' = 'POST') {
    if (await run(path, body, method)) toast.success('Saved');
    refetch(); resum(); reset();
  }
  const list = data?.filter((o) => view === 'confirm'
    ? o.pay_status === 'Waiting'
    : (o.status === 'Delivered' || o.status === 'Cancelled') && o.pay_status === 'Confirmed') ?? [];

  function refund(o: StaffOrder) {
    const value = fromInput(window.prompt('Amount to refund:', toInput(o.total - o.refunded)) ?? '');
    if (!value) return;
    const reason = window.prompt('Reason:')?.trim();
    if (!reason) return;
    const restock = o.status === 'Delivered' && window.confirm('Did the goods come back to the shop? OK = add them back to stock.');
    void act(`/api/online/orders/${o.id}/refund`, { amount: value, reason, restock });
  }

  const stat = (label: string, value = 0) => <div className="rounded-2xl bg-white p-3 shadow-soft"><p className="text-[11px] font-bold uppercase text-muted">{label}</p><p className="text-lg font-extrabold text-ink">{amount(value)}</p></div>;

  return (
    <div className="mx-auto max-w-3xl space-y-3">
      <h1 className="text-[22px] font-bold text-ink">{view === 'confirm' ? 'Payments to confirm' : 'Refunds'}</h1>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        {stat('Waiting', sum?.waiting)}{stat('Received today', sum?.receivedToday)}{stat('Product sales', sum?.products)}{stat('Delivery fees', sum?.delivery)}{stat('Refunded', sum?.refunded)}
      </div>
      {view === 'confirm' && !!sum?.holding.length && <p className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">Still holding cash: {sum.holding.map((h) => `${h.name} ${amount(h.amount)}`).join(' · ')}</p>}
      {view === 'confirm' && settings && (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void act('/api/settings', { key: 'momoNumber', value: String(new FormData(e.currentTarget).get('momo') ?? '') }, 'PUT'); }}>
          <input name="momo" aria-label="Shop MoMo number" placeholder="MoMo number customers should pay" defaultValue={settings.momoNumber} className={`${input} bg-white`} />
          <button className={secondary}>Save</button>
        </form>
      )}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {list.length === 0 && <p className="rounded-2xl bg-white p-8 text-center text-sm text-muted">Nothing here.</p>}
      {list.map((o) => (
        <OrderCard key={o.id} o={o} history>
          {view === 'confirm' ? (
            <>
              <p className="w-full text-sm font-bold text-ink">{o.pay_method} {amount(o.total)} from {o.collected_by_name}</p>
              <button disabled={busy} className={primary} onClick={() => window.confirm(`Do you have ${amount(o.total)}?`) && void act(`/api/online/payments/${o.id}/confirm`)}>Received</button>
              <button disabled={busy} className={secondary} onClick={() => window.confirm('Mark as NOT received?') && void act(`/api/online/payments/${o.id}/reject`)}>Not received</button>
            </>
          ) : o.refunded < o.total ? <button disabled={busy} className={secondary} onClick={() => refund(o)}>Refund</button> : null}
        </OrderCard>
      ))}
    </div>
  );
}
```

### `src/features/online/Staff.tsx`

```tsx
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { useQuery, useMutation } from '../../lib/useQuery';
import { clientHash, newSalt } from '../../lib/password';
import { input, primary, secondary } from '../../lib/online';

type Member = { id: number; fullName: string; email: string; role: string; active: number };
const card = 'space-y-2 rounded-3xl bg-white p-4 shadow-soft';

export default function Staff() {
  const { data, refetch } = useQuery<Member[]>('/api/online/staff');
  const { run, busy, error } = useMutation();
  const [f, setF] = useState({ fullName: '', email: '', password: '', role: 'Worker' });
  const [reset, setReset] = useState({ phone: '', password: '' });

  async function add(e: FormEvent) {
    e.preventDefault();
    if (f.password.length < 10) return void toast.error('Password needs at least 10 characters.');
    const salt = newSalt();
    if (await run('/api/online/staff', { fullName: f.fullName, email: f.email, role: f.role, salt, clientHash: await clientHash(f.password, salt) })) {
      toast.success('Account created');
      setF({ fullName: '', email: '', password: '', role: 'Worker' });
      refetch();
    }
  }
  async function resetCustomer(e: FormEvent) {
    e.preventDefault();
    if (reset.password.length < 8) return void toast.error('Password needs at least 8 characters.');
    const salt = newSalt();
    if (await run('/api/online/reset-shopper', { phone: reset.phone, salt, clientHash: await clientHash(reset.password, salt) })) {
      toast.success('Tell the customer the new password');
      setReset({ phone: '', password: '' });
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-3">
      <h1 className="text-[22px] font-bold text-ink">Staff</h1>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <form onSubmit={add} className={card}>
        <select aria-label="Role" className={input} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
          <option>Worker</option><option>Delivery</option><option>Manager</option>
        </select>
        <input aria-label="Full name" placeholder="Full name" required className={input} value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} />
        <input aria-label="Email" placeholder="Email" type="email" required className={input} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <input aria-label="Password" placeholder="Password (10+ characters)" type="password" autoComplete="new-password" required className={input} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        <button disabled={busy} className={primary}>Add account</button>
      </form>
      {data?.map((m) => (
        <div key={m.id} className="flex items-center gap-3 rounded-2xl bg-white p-3">
          <div className="min-w-0 flex-1"><p className="text-sm font-bold text-ink">{m.fullName}</p><p className="truncate text-xs text-muted">{m.email}</p></div>
          <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-bold">{m.role}{m.active ? '' : ' (off)'}</span>
          {m.role !== 'Manager' && (
            <button className="text-xs font-bold text-brand-600" onClick={async () => { await run(`/api/users/${m.id}`, { isActive: !m.active }, 'PATCH'); refetch(); }}>{m.active ? 'Turn off' : 'Turn on'}</button>
          )}
        </div>
      ))}
      <form onSubmit={resetCustomer} className={card}>
        <h2 className="text-sm font-extrabold text-ink">Reset a website customer’s password</h2>
        <p className="text-xs text-muted">Only after you are sure it is really them, for example by calling that number yourself.</p>
        <input aria-label="Customer phone" placeholder="Customer phone" className={input} value={reset.phone} onChange={(e) => setReset({ ...reset, phone: e.target.value })} />
        <input aria-label="New password" placeholder="New password" className={input} value={reset.password} onChange={(e) => setReset({ ...reset, password: e.target.value })} />
        <button disabled={busy} className={secondary}>Reset password</button>
      </form>
    </div>
  );
}
```

## Part 3: changes to existing files

First, in `src/lib/db.ts`, change the role type to include delivery:

```ts
export type Role = 'Manager' | 'Worker' | 'Delivery';
```

Save the block below as `online.diff` and run `git apply online.diff`. If it fails because Parts 6 or 7 changed the same lines, make these edits by hand. Do not overwrite whole files.

````diff
--- a/worker/auth.ts
+++ b/worker/auth.ts
@@ -3,7 +3,7 @@
 import { createClient, type Client } from '@libsql/client/web';
 
 export type Env = { TURSO_DATABASE_URL: string; TURSO_AUTH_TOKEN: string; PEPPER: string; SETUP_TOKEN: string };
-export type User = { id: number; fullName: string; role: 'Manager' | 'Worker' };
+export type User = { id: number; fullName: string; role: 'Manager' | 'Worker' | 'Delivery' };
 export type App = { Bindings: Env; Variables: { db: Client; user: User } };
 
 const enc = new TextEncoder();
@@ -39,7 +39,7 @@
   const token = getCookie(c, 'sp');
   if (!token) return c.json({ error: 'Sign in required' }, 401);
   const r = await c.get('db').execute({
-    sql: `SELECT u.id, u.full_name, u.role FROM sessions s JOIN users u ON u.id = s.user_id
+    sql: `SELECT u.id, u.full_name, CASE WHEN u.is_delivery = 1 THEN 'Delivery' ELSE u.role END AS role FROM sessions s JOIN users u ON u.id = s.user_id
           WHERE s.token_hash = ? AND s.expires_at > ? AND u.is_active = 1`,
     args: [await sha256(token), now()],
   });
--- a/worker/index.ts
+++ b/worker/index.ts
@@ -3,6 +3,8 @@
 import { hmac, now, same, sha256, startSession, withDb, type App } from './auth';
 import { checkout } from './checkout';
 import { completeSetup, verifyCode } from './setup';
+import { shop } from './shop';
+import { online } from './online';
 import { UNITS, type UnitId } from '../shared/business';
 import { requireRole } from './auth';
 
@@ -16,6 +18,9 @@
 });
 app.use('*', withDb);
 
+app.route('/shop', shop);     // website customers
+app.route('/online', online); // staff
+
 /* ---------- setup ---------- */
 
 app.get('/setup', async (c) => {
@@ -27,11 +32,11 @@
 
 /* ---------- auth ---------- */
 
-app.get('/auth/me', requireRole('Manager', 'Worker'), async (c) => {
+app.get('/auth/me', requireRole('Manager', 'Worker', 'Delivery'), async (c) => {
   const user = c.get('user');
   const r = await c.get('db').execute({ sql: 'SELECT id, full_name, role, email FROM users WHERE id = ?', args: [user.id] });
   const row = r.rows[0];
-  return c.json({ id: Number(row.id), fullName: String(row.full_name), role: row.role as 'Manager' | 'Worker', email: String(row.email) });
+  return c.json({ id: Number(row.id), fullName: String(row.full_name), role: user.role, email: String(row.email) });
 });
 
 app.post('/auth/logout', async (c) => {
@@ -76,7 +81,7 @@
   return c.json({ ok: true });
 });
 
-app.post('/auth/password', requireRole('Manager', 'Worker'), async (c) => {
+app.post('/auth/password', requireRole('Manager', 'Worker', 'Delivery'), async (c) => {
   const user = c.get('user');
   const b = await c.req.json<{ salt: string; clientHash: string }>();
   await c.get('db').execute({
@@ -620,7 +625,7 @@
 
 app.get('/backup', requireRole('Manager'), async (c) => {
   const db = c.get('db');
-  const tables = ['users', 'products', 'categories', 'customers', 'orders', 'order_items', 'payments', 'refunds', 'refund_items', 'serials', 'stock_movements', 'held_carts', 'audit_logs', 'settings', 'counters', 'product_packs', 'debt_payments'];
+  const tables = ['users', 'products', 'categories', 'customers', 'orders', 'order_items', 'payments', 'refunds', 'refund_items', 'serials', 'stock_movements', 'held_carts', 'audit_logs', 'settings', 'counters', 'product_packs', 'debt_payments', 'shoppers', 'shopper_addresses', 'web_orders', 'web_order_items', 'web_payments', 'web_refunds', 'web_events'];
   const dump: Record<string, any[]> = {};
   for (const t of tables) {
     const r = await db.execute({ sql: `SELECT * FROM ${t}` });
--- a/src/lib/api.ts
+++ b/src/lib/api.ts
@@ -7,7 +7,7 @@
     headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
   });
   // /api/auth/* returning 401 just means "not signed in": no redirect, or we loop.
-  if (res.status === 401 && !String(input).startsWith('/api/auth/')) {
+  if (res.status === 401 && !/^\/api\/(auth|shop)\//.test(String(input))) {
     // Session expired — go to login.
     window.location.href = '/login';
   }
--- a/src/store/AuthContext.tsx
+++ b/src/store/AuthContext.tsx
@@ -2,7 +2,7 @@
 import { clientHash } from '../lib/password';
 import { getJSON, postJSON } from '../lib/api';
 
-export type SessionUser = { id: number; fullName: string; role: 'Manager' | 'Worker'; email: string };
+export type SessionUser = { id: number; fullName: string; role: 'Manager' | 'Worker' | 'Delivery'; email: string };
 
 interface AuthState {
   user: SessionUser | null;
--- a/src/features/auth/Login.tsx
+++ b/src/features/auth/Login.tsx
@@ -18,11 +18,11 @@
     setError(null);
     const res = await login(email, password);
     setBusy(false);
-    if (res.ok) navigate('/', { replace: true });
+    if (res.ok) navigate('/staff', { replace: true });
     else setError(res.error ?? 'Sign in failed.');
   }
 
-  if (user) return <Navigate to="/" replace />; // already signed in
+  if (user) return <Navigate to="/staff" replace />; // already signed in
 
   return (
     <div className="grid min-h-full place-items-center bg-canvas p-6">
--- a/src/components/Layout.tsx
+++ b/src/components/Layout.tsx
@@ -13,9 +13,11 @@
   ShoppingCart,
   Users,
   Wallet,
+  Truck,
 } from 'lucide-react';
 import { useQuery } from '../lib/useQuery';
 import { Brand } from './Brand';
+import { ManagerShell } from './SideMenu';
 import { useConfig } from '../store/ConfigContext';
 import { useAuth, type SessionUser } from '../store/AuthContext';
 import { cn } from '../lib/utils';
@@ -46,14 +48,16 @@
       { to: '/settings', label: 'Settings', icon: SettingsIcon },
     ];
   }
+  if (user?.role === 'Delivery') return [{ to: '/deliveries', label: 'My deliveries', icon: Truck }];
   return [
+    { to: '/online-orders', label: 'Online orders', icon: Truck },
     { to: '/products', label: 'Products', icon: Package },
     { to: '/orders', label: 'My Orders', icon: ShoppingBag },
     { to: '/cart', label: 'Cart', icon: ShoppingCart },
   ];
 }
 
-function TopBar() {
+function TopBar({ side = false }: { side?: boolean }) {
   const { user, logout } = useAuth();
   const navigate = useNavigate();
   const { has } = useConfig();
@@ -69,11 +73,13 @@
 
   return (
     <header className="flex h-[72px] shrink-0 items-center justify-between gap-4 border-b border-[#F3F4F6] bg-white px-6">
-      <button onClick={() => navigate(isManagement(user?.role) ? '/dashboard' : '/products')} className="flex items-center gap-2">
-        <Brand />
-      </button>
+      {side ? <span /> : (
+        <button onClick={() => navigate('/staff')} className="flex items-center gap-2">
+          <Brand />
+        </button>
+      )}
 
-      <nav className="hidden items-center gap-1 lg:flex">
+      <nav className={cn("hidden items-center gap-1", !side && "lg:flex")}>
         {items.map((item) => (
           <NavLink
             key={item.to}
@@ -181,6 +187,8 @@
 }
 
 export function Shell() {
+  const { user } = useAuth();
+  if (isManagement(user?.role)) return <ManagerShell topBar={<TopBar side />}><Outlet /></ManagerShell>;
   return (
     <div className="flex h-full flex-col overflow-hidden">
       <TopBar />
@@ -223,7 +231,7 @@
   if (loading) return <div className="grid h-full place-items-center text-sm text-muted">Loading…</div>;
   if (!user) return <Navigate to="/login" replace />;
   if (roles && !roles.includes(user.role)) {
-    return <Navigate to={isManagement(user.role) ? '/dashboard' : '/products'} replace />;
+    return <Navigate to="/staff" replace />;
   }
   return <>{children ?? <Outlet />}</>;
 }
--- a/src/components/Brand.tsx
+++ b/src/components/Brand.tsx
@@ -9,7 +9,7 @@
       <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-xl bg-brand-50 text-brand-600">
         {logo ? <img src={logo} alt="" className="h-full w-full object-contain" /> : <Store size={18} />}
       </span>
-      <span className={`max-w-[180px] truncate text-lg font-extrabold ${light ? 'text-white' : 'text-ink'}`}>{shopName}</span>
+      <span className={`max-w-[240px] truncate text-lg font-extrabold ${light ? 'text-white' : 'text-ink'}`}>{shopName}</span>
     </span>
   );
 }
--- a/src/App.tsx
+++ b/src/App.tsx
@@ -16,12 +16,21 @@
 import { ConfigProvider, useConfig } from './store/ConfigContext';
 import { CartProvider } from './store/CartContext';
 import Debts from './features/shop/Debts';
+import StoreLayout from './features/store/StoreLayout';
+import Shop from './features/store/Shop';
+import Checkout from './features/store/Checkout';
+import { Account, Profile } from './features/store/Account';
+import MyOrders from './features/store/MyOrders';
+import OnlineOrders from './features/online/OnlineOrders';
+import Deliveries from './features/online/Deliveries';
+import Payments from './features/online/Payments';
+import Staff from './features/online/Staff';
 import Onboarding from './features/onboarding/Onboarding';
 
 function HomeRedirect() {
   const { user } = useAuth();
-  // Manager gets dashboard; Worker goes to products
-  return <Navigate to={isManagement(user?.role) ? '/dashboard' : '/products'} replace />;
+  const to = isManagement(user?.role) ? '/dashboard' : user?.role === 'Delivery' ? '/deliveries' : '/online-orders';
+  return <Navigate to={to} replace />;
 }
 
 function AppRoutes() {
@@ -33,30 +42,51 @@
   async function finish() {
     await refresh();
     await reload();
-    navigate('/', { replace: true });
+    navigate('/staff', { replace: true });
   }
+  const setupFirst = <Navigate to="/signup" replace />;
 
   return (
     <Routes>
-      <Route path="/signup" element={needsSetup ? <Onboarding onDone={finish} /> : <Navigate to="/" replace />} />
-      <Route path="/login" element={needsSetup ? <Navigate to="/signup" replace /> : <Login />} />
-      <Route element={needsSetup ? <Navigate to="/signup" replace /> : <Protected />}>
-            <Route element={<CartProvider><Shell /></CartProvider>}>
-              <Route path="/" element={<HomeRedirect />} />
-              <Route path="/products" element={<Products />} />
-              <Route path="/cart" element={<CartPOS />} />
-              <Route path="/orders" element={<Orders />} />
-              <Route element={<Protected roles={['Manager']} />}>
-                <Route path="/dashboard" element={<Dashboard />} />
-                <Route path="/customers" element={<Customers />} />
-                <Route path="/debts" element={<Debts />} />
-                <Route path="/analytics" element={<Analytics />} />
-                <Route path="/settings" element={<Settings />} />
-                <Route path="/image-audit" element={<ImageAudit />} />
-              </Route>
-            </Route>
-            <Route path="*" element={<Navigate to="/" replace />} />
+      <Route path="/signup" element={needsSetup ? <Onboarding onDone={finish} /> : <Navigate to="/staff" replace />} />
+      <Route path="/login" element={needsSetup ? setupFirst : <Login />} />
+
+      {/* Customer website: no staff sign-in */}
+      <Route element={needsSetup ? setupFirst : <StoreLayout />}>
+        <Route path="/" element={<Shop />} />
+        <Route path="/checkout" element={<Checkout />} />
+        <Route path="/account" element={<Account />} />
+        <Route path="/my-orders" element={<MyOrders />} />
+        <Route path="/profile" element={<Profile />} />
+      </Route>
+
+      {/* Staff */}
+      <Route element={needsSetup ? setupFirst : <Protected />}>
+        <Route element={<CartProvider><Shell /></CartProvider>}>
+          <Route path="/staff" element={<HomeRedirect />} />
+          <Route element={<Protected roles={['Manager', 'Worker']} />}>
+            <Route path="/online-orders" element={<OnlineOrders />} />
+            <Route path="/products" element={<Products />} />
+            <Route path="/cart" element={<CartPOS />} />
+            <Route path="/orders" element={<Orders />} />
+          </Route>
+          <Route element={<Protected roles={['Delivery']} />}>
+            <Route path="/deliveries" element={<Deliveries />} />
+          </Route>
+          <Route element={<Protected roles={['Manager']} />}>
+            <Route path="/dashboard" element={<Dashboard />} />
+            <Route path="/customers" element={<Customers />} />
+            <Route path="/debts" element={<Debts />} />
+            <Route path="/payments" element={<Payments view="confirm" />} />
+            <Route path="/refunds" element={<Payments view="refunds" />} />
+            <Route path="/team" element={<Staff />} />
+            <Route path="/analytics" element={<Analytics />} />
+            <Route path="/settings" element={<Settings />} />
+            <Route path="/image-audit" element={<ImageAudit />} />
           </Route>
+        </Route>
+      </Route>
+      <Route path="*" element={<Navigate to="/" replace />} />
     </Routes>
   );
 }
````

Then run `npm run build`.

## Part 4: if you have done the pesewas change

Change the two functions in `src/lib/online.ts`:

```ts
import { money, toPesewas } from './utils';
export const fromInput = (v: string) => toPesewas(v);
export const toInput = (n: number) => String(n / 100);
```

If you run `0003_pesewas.sql` **after** real online orders exist, add these lines to it:

```sql
UPDATE web_orders SET items_total = items_total*100, delivery_fee = delivery_fee*100;
UPDATE web_order_items SET unit_price = unit_price*100, line_total = line_total*100;
UPDATE web_payments SET amount = amount*100;
UPDATE web_refunds SET amount = amount*100;
```

## Part 5: first run

1. `npm run build && npx wrangler deploy`
2. In `public/sw.js`, raise the cache name (for example `shop-v5`) before deploying, so old copies are dropped.
3. Sign in at `/login` as Manager.
4. **Payments to confirm**: enter the shop's MoMo number.
5. **Staff**: add a Worker and a Delivery person.
6. **Products**: add products, with photos.
7. Open `/` on a phone and place a test order.

## Checklist

- [ ] Visitor can browse without an account and is asked to sign up at checkout
- [ ] Order shows for Workers; only the one who took it can process it
- [ ] Delivery price appears to the customer at Processing
- [ ] MoMo at the door: the Delivery screen says do not offload until the Manager confirms
- [ ] Confirm button appears only after payment
- [ ] Cash hand-over shows on the Manager's page
- [ ] Refund restores stock when the goods came back
- [ ] Pickup order and "Could not deliver" work
- [ ] Manager's side menu works on phone and computer

## Later

SMS codes and status messages, automatic MoMo payment, online sales in Analytics, and switching the website off for shops that do not want one.
