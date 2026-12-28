# SellPilot: go-live migration (Cloudflare + Turso)

**For the coding agent (Opencode).** Work through the phases in order. Do not start a phase until the previous one passes its check. This file replaces `Admin.md`: there are only two roles, **Manager** and **Worker**, and no Admin.

## 0. Where the project stands

- React 19 + Vite, with **no server**. All data lives in each browser's IndexedDB (Dexie). Two devices never see the same stock or sales.
- **The source does not build** (section 9, issues 1–4). The `dist/` folder is an older build that still contains the demo account and demo products. **Never deploy that folder.**
- So going live means: repair the code, add an API on Cloudflare, move shared data to Turso, and remove every demo item.

## 1. Rules for going live

1. A fresh install has **no users, no products, no categories, no customers, no orders**.
2. No default email or password exists anywhere in the code.
3. The first Manager is created once, on a setup screen locked by a secret setup code.
4. The browser never receives the Turso token. Only the Worker talks to Turso.
5. The server decides prices, totals, stock, discounts and permissions. Never trust numbers sent by the browser.
6. Version 1 **needs internet to sell**. Remove the "100% offline" wording. Offline selling needs a sync design and is a later project.

## 2. Target setup

```
Browser (React) ──/api/*──> Cloudflare Worker (Hono) ──HTTPS──> Turso
        └── static files served by the same Worker
```

One Worker, one domain, no CORS. Product photos are resized to 600 px and stored in Turso, so R2 is not needed.

Plan limits to know (checked December 2026, check again before launch):

- Workers Free: 100,000 requests a day and 10 ms CPU per request. Static files are free.
- Workers allows at most 100,000 PBKDF2 iterations. That is why the heavy password hashing below runs in the browser.
- Turso Free archives a database after 10 days without activity. A shop in daily use will not hit this.
- Supabase announced on 2 October 2026 that it is acquiring Turso. Turso says service continues, but keep your own backups.

## Phase 1: make it build

1. `src/App.tsx`: replace the whole `<Routes>` block with this. Also remove the stray `</div>` after `</AuthProvider>`.

```tsx
<Routes>
  <Route path="/login" element={<Login />} />
  <Route element={<Protected />}>
    <Route element={<Shell />}>
      <Route path="/" element={<HomeRedirect />} />
      <Route path="/products" element={<Products />} />
      <Route path="/cart" element={<CartPOS />} />
      <Route path="/orders" element={<Orders />} />
      <Route element={<Protected roles={['Manager']} />}>
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/customers" element={<Customers />} />
        <Route path="/analytics" element={<Analytics />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/image-audit" element={<ImageAudit />} />
      </Route>
    </Route>
  </Route>
  <Route path="*" element={<Navigate to="/" replace />} />
</Routes>
```

2. `src/features/settings/Settings.tsx`: in the Audit Trail tab, close the missing `</div>` before `)}`. Add `const [logQuery, setLogQuery] = useState('');`. Replace the `db.StockMovement`, `db.Serial` and other `db.X` types with imported types (`HelpedCart` should be `HeldCart`).
3. Delete `src/lib/authService.ts`. Phase 4 replaces it.
4. Remove the unused imports and variables TypeScript reports.

**Check:** `npm run build` finishes with no errors.

## Phase 2: remove all demo data

| File | Action |
|---|---|
| `src/lib/seed.ts` | Delete. Remove `ensureSeeded()` and the "Loading offline database" screen from `App.tsx`. |
| `src/lib/images.ts` | Delete the Unsplash IDs, `PHONE_IMAGE_URLS` and `RETIRED_IMAGE_URLS`. Keep `placeholderSVG` and what it needs. |
| `Settings.tsx`, `CartPanel.tsx` | Remove `manager@example.com` and `Alex Carter` placeholders. |
| `Login.tsx` | Remove "Phones shop" and "100% offline" text. Show the shop name and logo from settings. |
| `dist/`, `build.log`, `build2.log`, `test.txt` | Delete. `test.txt` is an old copy of `Layout.tsx`. |

**Check:** `grep -rniE "admin123|manager@example|unsplash|CATALOG|ensureSeeded" src` returns nothing.

## Phase 3: create the database and Worker

Install: `npm i hono @libsql/client` and `npm i -D wrangler @cloudflare/workers-types`

Create `migrations/0001_init.sql`:

```sql
CREATE TABLE users (
  id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('Manager','Worker')),
  salt TEXT NOT NULL, password_hash TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1, must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, last_login TEXT);
CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires_at TEXT NOT NULL);
CREATE TABLE login_attempts (key TEXT NOT NULL, at TEXT NOT NULL);
CREATE INDEX ix_attempts ON login_attempts(key, at);
CREATE TABLE approvals (token_hash TEXT PRIMARY KEY, manager_id INTEGER NOT NULL, worker_id INTEGER NOT NULL, max_pct REAL NOT NULL, expires_at TEXT NOT NULL);

CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, sort INTEGER NOT NULL DEFAULT 0, tracks_imei_default INTEGER NOT NULL DEFAULT 0);

-- All money columns are whole pesewas (GH₵1 = 100).
CREATE TABLE products (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, brand TEXT NOT NULL DEFAULT '', model TEXT NOT NULL DEFAULT '',
  specs TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT '', category_id INTEGER REFERENCES categories(id),
  price INTEGER NOT NULL CHECK (price >= 0), original_price INTEGER NOT NULL DEFAULT 0, cost_price INTEGER,
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0), low_stock_threshold INTEGER NOT NULL DEFAULT 3,
  ram_gb INTEGER, storage_gb INTEGER, barcode TEXT UNIQUE,
  tracks_imei INTEGER NOT NULL DEFAULT 0, is_popular INTEGER NOT NULL DEFAULT 0, is_archived INTEGER NOT NULL DEFAULT 0,
  image_flag INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE product_images (product_id INTEGER PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE, mime TEXT NOT NULL, data BLOB NOT NULL, updated_at TEXT NOT NULL);

CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL UNIQUE, email TEXT,
  total_spend INTEGER NOT NULL DEFAULT 0, order_count INTEGER NOT NULL DEFAULT 0, last_purchase TEXT, created_at TEXT NOT NULL);

CREATE TABLE counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL);
INSERT INTO counters VALUES ('order', 0);

CREATE TABLE orders (
  id INTEGER PRIMARY KEY, order_number TEXT NOT NULL UNIQUE, request_id TEXT NOT NULL UNIQUE,
  worker_id INTEGER NOT NULL REFERENCES users(id), worker_name TEXT NOT NULL,
  customer_id INTEGER REFERENCES customers(id), customer_name TEXT, customer_phone TEXT,
  subtotal INTEGER NOT NULL, discount INTEGER NOT NULL, tax INTEGER NOT NULL, total INTEGER NOT NULL,
  tendered INTEGER NOT NULL, change_due INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'Completed', exchange_of TEXT, created_at TEXT NOT NULL);
CREATE INDEX ix_orders_created ON orders(created_at);
CREATE INDEX ix_orders_worker ON orders(worker_id, created_at);
CREATE TABLE order_items (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), product_id INTEGER NOT NULL,
  product_name TEXT NOT NULL, specs TEXT, color TEXT, quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price INTEGER NOT NULL, unit_cost INTEGER, discount_pct REAL NOT NULL DEFAULT 0, line_total INTEGER NOT NULL,
  refunded_qty INTEGER NOT NULL DEFAULT 0 CHECK (refunded_qty <= quantity));
CREATE INDEX ix_items_order ON order_items(order_id);
CREATE TABLE payments (id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), method TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0), network TEXT, reference TEXT, payer_phone TEXT);
CREATE INDEX ix_payments_order ON payments(order_id);
CREATE TABLE refunds (id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), request_id TEXT NOT NULL UNIQUE,
  by_id INTEGER NOT NULL, by_name TEXT NOT NULL, reason TEXT NOT NULL, amount INTEGER NOT NULL, restock INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE refund_items (id INTEGER PRIMARY KEY, refund_id INTEGER NOT NULL REFERENCES refunds(id), order_item_id INTEGER NOT NULL REFERENCES order_items(id), quantity INTEGER NOT NULL, amount INTEGER NOT NULL);

CREATE TABLE serials (imei TEXT PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id),
  status TEXT NOT NULL DEFAULT 'in_stock' CHECK (status IN ('in_stock','sold','faulty')), order_id INTEGER, added_at TEXT NOT NULL, sold_at TEXT);
CREATE INDEX ix_serials_product ON serials(product_id, status);
CREATE TABLE stock_movements (id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL, type TEXT NOT NULL, delta INTEGER NOT NULL,
  note TEXT, order_id INTEGER, user_id INTEGER NOT NULL, user_name TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX ix_moves_product ON stock_movements(product_id, created_at);
CREATE TABLE held_carts (id INTEGER PRIMARY KEY, worker_id INTEGER NOT NULL, label TEXT, data TEXT NOT NULL, held_at TEXT NOT NULL);
CREATE TABLE audit_logs (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, user_name TEXT NOT NULL, action TEXT NOT NULL, description TEXT NOT NULL, amount INTEGER, created_at TEXT NOT NULL);
CREATE INDEX ix_audit_created ON audit_logs(created_at);

-- Neutral defaults only. No users, products, categories or customers.
INSERT INTO settings (key, value) VALUES
 ('shopName',''), ('shopPhone',''), ('shopAddress',''), ('logo',''), ('brandColor','#FF4D00'),
 ('currency','GHS'), ('receiptHeader',''), ('receiptFooter',''), ('orderPrefix','INV-'),
 ('defaultTaxPct','0'), ('promoPct','0'), ('maxDiscountPct.Worker','0'), ('maxDiscountPct.Manager','90'),
 ('defaultLowStock','3'), ('paymentMethods','["Cash","MoMo","Card","Transfer"]'),
 ('momoNetworks','["MTN","Telecel","AirtelTigo"]'), ('priceBands','[]'),
 ('refundReasons','["Faulty","Wrong item","Changed mind"]'),
 ('features','{"imei":true,"barcode":true,"holds":true,"customers":true}'),
 ('workerPermissions','{"refund":false,"addCustomer":true,"holdCart":true}');
```

Create the Turso database. You can use the Turso web dashboard, or the CLI (on Windows, run it inside WSL):

```bash
turso auth login
turso db create sellpilot
turso db shell sellpilot < migrations/0001_init.sql
turso db show sellpilot --url
turso db tokens create sellpilot
```

Create `wrangler.jsonc`:

```jsonc
{
  "name": "sellpilot",
  "main": "worker/index.ts",
  "compatibility_date": "2026-12-01",
  "assets": {
    "directory": "./dist",
    "not_found_handling": "single-page-application",
    "run_worker_first": ["/api/*"]
  }
}
```

For local work put these four in `.dev.vars`, and add `.dev.vars` to `.gitignore`. Use a **separate test database** locally.

```
TURSO_DATABASE_URL=libsql://...
TURSO_AUTH_TOKEN=...
PEPPER=<long random string, never change it after launch>
SETUP_TOKEN=<long random string you type once on the setup screen>
```

Changing or losing `PEPPER` makes every password stop working. Keep a copy somewhere safe.

## Phase 4: sign-in and first Manager

The browser stretches the password, then the server seals the result with `PEPPER`. A stolen database cannot be attacked without that secret, and the server stays within the CPU limit.

Create `src/lib/password.ts`:

```ts
const toHex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
export const newSalt = () => toHex(crypto.getRandomValues(new Uint8Array(16)).buffer);
export async function clientHash(password: string, salt: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return toHex(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 600_000 }, key, 256));
}
```

Create `worker/auth.ts`:

```ts
import type { Context, Next } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { createClient, type Client } from '@libsql/client/web';

export type Env = { TURSO_DATABASE_URL: string; TURSO_AUTH_TOKEN: string; PEPPER: string; SETUP_TOKEN: string };
export type User = { id: number; fullName: string; role: 'Manager' | 'Worker' };
export type App = { Bindings: Env; Variables: { db: Client; user: User } };

const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
export const now = () => new Date().toISOString();
export const sha256 = async (s: string) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
export async function hmac(secret: string, msg: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(msg)));
}
export function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function withDb(c: Context<App>, next: Next) {
  c.set('db', createClient({ url: c.env.TURSO_DATABASE_URL, authToken: c.env.TURSO_AUTH_TOKEN }));
  await next();
}

export async function startSession(c: Context<App>, userId: number) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
  await c.get('db').execute({
    sql: 'INSERT INTO sessions VALUES (?,?,?)',
    args: [await sha256(token), userId, new Date(Date.now() + 12 * 3600_000).toISOString()],
  });
  setCookie(c, 'sp', token, { httpOnly: true, secure: true, sameSite: 'Strict', path: '/', maxAge: 12 * 3600 });
}

export const requireRole = (...roles: User['role'][]) => async (c: Context<App>, next: Next) => {
  const token = getCookie(c, 'sp');
  if (!token) return c.json({ error: 'Sign in required' }, 401);
  const r = await c.get('db').execute({
    sql: `SELECT u.id, u.full_name, u.role FROM sessions s JOIN users u ON u.id = s.user_id
          WHERE s.token_hash = ? AND s.expires_at > ? AND u.is_active = 1`,
    args: [await sha256(token), now()],
  });
  const row = r.rows[0];
  if (!row) return c.json({ error: 'Session expired' }, 401);
  const user: User = { id: Number(row.id), fullName: String(row.full_name), role: row.role as User['role'] };
  if (!roles.includes(user.role)) return c.json({ error: 'Not allowed' }, 403);
  c.set('user', user);
  await next();
};
```

Create `worker/index.ts` (add the Phase 5 routes here):

```ts
import { Hono } from 'hono';
import { hmac, now, same, startSession, withDb, type App } from './auth';
import { checkout } from './checkout';
import { requireRole } from './auth';

const app = new Hono<App>().basePath('/api');

app.use('*', async (c, next) => {
  const origin = c.req.header('Origin');
  if (c.req.method !== 'GET' && origin && origin !== new URL(c.req.url).origin) return c.json({ error: 'Bad origin' }, 403);
  await next();
  c.header('Cache-Control', c.res.headers.get('Cache-Control') ?? 'no-store');
});
app.use('*', withDb);

app.get('/setup', async (c) => {
  const r = await c.get('db').execute('SELECT EXISTS(SELECT 1 FROM users) AS done');
  return c.json({ needsSetup: !Number(r.rows[0].done) });
});

// Creates the first Manager. Works once, and only with the SETUP_TOKEN secret.
app.post('/setup', async (c) => {
  const b = await c.req.json<{ token: string; fullName: string; email: string; salt: string; clientHash: string }>();
  if (!c.env.SETUP_TOKEN || !same(b.token ?? '', c.env.SETUP_TOKEN)) return c.json({ error: 'Wrong setup code' }, 403);
  const r = await c.get('db').execute({
    sql: `INSERT INTO users (email, full_name, role, salt, password_hash, created_at)
          SELECT ?, ?, 'Manager', ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM users) RETURNING id`,
    args: [b.email.trim().toLowerCase(), b.fullName.trim(), b.salt, await hmac(c.env.PEPPER, b.clientHash), now()],
  });
  if (!r.rows[0]) return c.json({ error: 'Already set up' }, 409);
  await startSession(c, Number(r.rows[0].id));
  return c.json({ ok: true });
});

app.post('/auth/salt', async (c) => {
  const email = (await c.req.json<{ email: string }>()).email.trim().toLowerCase();
  const r = await c.get('db').execute({ sql: 'SELECT salt FROM users WHERE email = ?', args: [email] });
  // Unknown emails get a stable fake salt, so accounts cannot be discovered.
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
  const u = (await db.execute({ sql: 'SELECT id, password_hash, is_active FROM users WHERE email = ?', args: [email] })).rows[0];
  const hash = await hmac(c.env.PEPPER, b.clientHash);
  if (!u || !Number(u.is_active) || !same(hash, String(u.password_hash))) {
    await db.execute({ sql: 'INSERT INTO login_attempts VALUES (?,?)', args: [key, now()] });
    return c.json({ error: 'Wrong email or password' }, 401);
  }
  await db.batch([
    { sql: 'DELETE FROM login_attempts WHERE key = ?', args: [key] },
    { sql: 'UPDATE users SET last_login = ? WHERE id = ?', args: [now(), u.id] },
  ], 'write');
  await startSession(c, Number(u.id));
  return c.json({ ok: true });
});

app.post('/orders', requireRole('Manager', 'Worker'), checkout);

export default app;
```

Frontend:

- On start call `GET /api/setup`. If `needsSetup`, show a **Set up your shop** screen: setup code, shop name, your name, email, password (10+ characters).
- Login: `POST /api/auth/salt`, then `clientHash()`, then `POST /api/auth/login`.
- `AuthContext` reads `GET /api/auth/me`. Logout calls `POST /api/auth/logout`, which deletes the session row and clears the cookie. Remove the `localStorage` session.
- When a Manager creates an account or resets a password, that browser makes the salt and hash. Set `must_change_password = 1`, and have the server refuse other actions until it is changed.
- Deactivating or resetting an account deletes its sessions.

## Phase 5: move data to the API

Money is stored in **pesewas**. Convert only when reading input or displaying, and show two decimals (the current `money()` rounds to whole cedis).

### Checkout (tested code)

Create `worker/checkout.ts`:

```ts
import type { Context } from 'hono';
import type { InStatement } from '@libsql/client/web';
import { now, sha256, type App } from './auth';

type Body = {
  requestId: string; saleDiscountPct: number; approval?: string;
  lines: { productId: number; quantity: number; discountPct?: number; imeis?: string[] }[];
  payments: { method: string; amount: number; network?: string; reference?: string }[]; // pesewas
  customer?: { name?: string; phone?: string }; // phone already normalised to +233
};
class Reject extends Error {}
const pct = (n: unknown) => Math.min(90, Math.max(0, Number(n) || 0));
const marks = (n: number) => Array(n).fill('?').join(',');

export async function checkout(c: Context<App>) {
  const b = await c.req.json<Body>();
  const user = c.get('user');
  if (!b.requestId || !b.lines?.length) return c.json({ error: 'Cart is empty' }, 400);
  if (b.lines.some((l) => !Number.isInteger(l.quantity) || l.quantity < 1)) return c.json({ error: 'Invalid quantity' }, 400);
  if (new Set(b.lines.map((l) => l.productId)).size !== b.lines.length) return c.json({ error: 'Duplicate line' }, 400);
  if (b.payments.some((p) => !Number.isInteger(p.amount) || p.amount <= 0)) return c.json({ error: 'Invalid payment' }, 400);
  if (b.payments.some((p) => p.method === 'MoMo' && !p.reference?.trim())) return c.json({ error: 'MoMo reference required' }, 400);

  const tx = await c.get('db').transaction('write');
  try {
    const dup = await tx.execute({ sql: 'SELECT order_number FROM orders WHERE request_id = ?', args: [b.requestId] });
    if (dup.rows[0]) return c.json({ orderNumber: dup.rows[0].order_number, repeated: true });

    const [settings, products] = await tx.batch([
      'SELECT key, value FROM settings',
      { sql: `SELECT * FROM products WHERE is_archived = 0 AND id IN (${marks(b.lines.length)})`, args: b.lines.map((l) => l.productId) },
    ]);
    const s = new Map(settings.rows.map((r) => [String(r.key), String(r.value)]));
    const byId = new Map(products.rows.map((p) => [Number(p.id), p]));

    // Highest discount this sale may use: the role limit, or a manager's approval.
    let limit = pct(s.get(`maxDiscountPct.${user.role}`));
    if (b.approval) {
      const a = await tx.execute({
        sql: 'DELETE FROM approvals WHERE token_hash = ? AND worker_id = ? AND expires_at > ? RETURNING max_pct',
        args: [await sha256(b.approval), user.id, now()],
      });
      if (a.rows[0]) limit = Math.max(limit, pct(a.rows[0].max_pct));
    }

    let subtotal = 0;
    const items = b.lines.map((l) => {
      const p = byId.get(l.productId);
      if (!p) throw new Reject('A product is no longer available');
      if (Number(p.stock) < l.quantity) throw new Reject(`Not enough stock: ${p.name}`);
      const imeis = [...new Set(l.imeis ?? [])];
      if (Number(p.tracks_imei) && imeis.length !== l.quantity) throw new Reject(`Select ${l.quantity} IMEI for ${p.name}`);
      const d = pct(l.discountPct);
      if (d > limit) throw new Reject(`Discount above ${limit}% needs a manager`);
      const total = Math.round(Number(p.price) * l.quantity * (1 - d / 100));
      subtotal += total;
      return { ...l, d, imeis: Number(p.tracks_imei) ? imeis : [], p, total };
    });

    const manual = pct(b.saleDiscountPct);
    if (manual > limit) throw new Reject(`Discount above ${limit}% needs a manager`);
    const discount = Math.round((subtotal * Math.max(manual, pct(s.get('promoPct')))) / 100);
    const tax = Math.round(((subtotal - discount) * Math.max(0, Number(s.get('defaultTaxPct')) || 0)) / 100);
    const total = subtotal - discount + tax;
    if (total <= 0) throw new Reject('Total must be above zero');

    const tendered = b.payments.reduce((n, p) => n + p.amount, 0);
    const nonCash = b.payments.filter((p) => p.method !== 'Cash').reduce((n, p) => n + p.amount, 0);
    if (tendered < total) throw new Reject('Payments do not cover the total');
    if (nonCash > total) throw new Reject('Only cash may exceed the total');
    const change = tendered - total;

    const at = now();
    const seq = await tx.execute("UPDATE counters SET value = value + 1 WHERE name = 'order' RETURNING value");
    const orderNumber = `${s.get('orderPrefix') ?? ''}${String(seq.rows[0].value).padStart(5, '0')}`;

    const phone = b.customer?.phone || null;
    const name = b.customer?.name?.trim() || null;
    let customerId: number | null = null;
    if (phone) {
      if (name) await tx.execute({ sql: 'INSERT INTO customers (name, phone, created_at) VALUES (?,?,?) ON CONFLICT(phone) DO NOTHING', args: [name, phone, at] });
      const r = await tx.execute({
        sql: 'UPDATE customers SET total_spend = total_spend + ?, order_count = order_count + 1, last_purchase = ? WHERE phone = ? RETURNING id',
        args: [total, at, phone],
      });
      customerId = r.rows[0] ? Number(r.rows[0].id) : null;
    }

    const order = await tx.execute({
      sql: `INSERT INTO orders (order_number, request_id, worker_id, worker_name, customer_id, customer_name, customer_phone,
            subtotal, discount, tax, total, tendered, change_due, created_at) VALUES (${marks(14)}) RETURNING id`,
      args: [orderNumber, b.requestId, user.id, user.fullName, customerId, name, phone, subtotal, discount, tax, total, tendered, change, at],
    });
    const orderId = Number(order.rows[0].id);

    const writes: InStatement[] = [];
    const serialChecks: { index: number; expected: number }[] = [];
    for (const it of items) {
      writes.push(
        { sql: `INSERT INTO order_items (order_id, product_id, product_name, specs, color, quantity, unit_price, unit_cost, discount_pct, line_total)
                VALUES (${marks(10)})`,
          args: [orderId, it.productId, it.p.name, it.p.specs, it.p.color, it.quantity, it.p.price, it.p.cost_price, it.d, it.total] },
        // CHECK (stock >= 0) makes overselling fail the whole sale.
        { sql: 'UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ?', args: [it.quantity, at, it.productId] },
        { sql: `INSERT INTO stock_movements (product_id, type, delta, order_id, user_id, user_name, created_at) VALUES (?,'sale',?,?,?,?,?)`,
          args: [it.productId, -it.quantity, orderId, user.id, user.fullName, at] },
      );
      if (it.imeis.length) {
        serialChecks.push({ index: writes.length, expected: it.imeis.length });
        writes.push({
          sql: `UPDATE serials SET status='sold', order_id=?, sold_at=? WHERE product_id=? AND status='in_stock' AND imei IN (${marks(it.imeis.length)})`,
          args: [orderId, at, it.productId, ...it.imeis],
        });
      }
    }
    // Store what the shop kept: change comes out of the cash rows.
    let due = change;
    for (const p of b.payments) {
      const back = p.method === 'Cash' ? Math.min(due, p.amount) : 0;
      due -= back;
      if (p.amount - back > 0) writes.push({
        sql: 'INSERT INTO payments (order_id, method, amount, network, reference) VALUES (?,?,?,?,?)',
        args: [orderId, p.method, p.amount - back, p.network ?? null, p.reference ?? null],
      });
    }
    writes.push({
      sql: `INSERT INTO audit_logs (user_id, user_name, action, description, amount, created_at) VALUES (?,?,'SALE_COMPLETED',?,?,?)`,
      args: [user.id, user.fullName, `Order ${orderNumber}`, total, at],
    });

    const results = await tx.batch(writes);
    if (serialChecks.some((x) => results[x.index].rowsAffected !== x.expected)) throw new Reject('An IMEI was already sold');
    await tx.commit();
    return c.json({ orderId, orderNumber, subtotal, discount, tax, total, tendered, change });
  } catch (e) {
    if (e instanceof Reject) return c.json({ error: e.message }, 409);
    throw e;
  } finally {
    tx.close(); // rolls back anything not committed
  }
}
```

The browser creates `requestId = crypto.randomUUID()` when checkout opens and reuses it on retry, so a slow network cannot record a sale twice.

### Other endpoints

All need a session. **M** = Manager only, **A** = any signed-in user.

| Endpoint | Who | Notes |
|---|---|---|
| `GET /api/auth/me`, `POST /api/auth/logout`, `POST /api/auth/password` | A | |
| `POST /api/approvals` | A | Manager types email and password at the till. Returns a 5-minute, one-use token. Same login rate limit. |
| `GET /api/settings` / `PUT /api/settings` | A / M | Before sign-in, expose only shop name, logo and colour (`GET /api/public`). |
| `GET/POST/PATCH/DELETE /api/users` | M | |
| `GET /api/products` | A | **Never send `cost_price` to Workers.** |
| `POST/PATCH/DELETE /api/products` | M | Delete only if never sold or moved, else archive. |
| `PUT /api/products/:id/image` / `GET /api/images/:id` | M / A | Accept JPEG, PNG or WebP up to 200 KB. |
| `POST /api/products/:id/stock` | M | Restock, correction, damaged. Adds a movement row. IMEI items take one valid, unused IMEI per unit. |
| `/api/categories` | read A, write M | |
| `/api/customers` | read and add A, edit and delete M | Worker adding depends on permissions. |
| `GET /api/orders` | A | Workers get only their own. |
| `POST /api/orders/:id/refund` | M, or Worker if allowed | One write transaction, see below. |
| `/api/holds` | A | Keep IMEIs in the saved data. Workers see their own. |
| `GET /api/reports/summary`, `GET /api/audit` | M | Add up in SQL, subtract refunds, paginate. |
| `GET /api/backup`, `POST /api/restore` | M | Include images. Never export password hashes. Never restore users from a file. |

Refund rules, all inside one `transaction('write')`:

- Refundable quantity is `quantity - refunded_qty`. The `CHECK` blocks over-refunds.
- Refund value is the item's share of the order total, including sale discount and tax. The last refund takes the remainder so rounding adds up.
- Good item: stock goes up, a `refund` movement is added, its IMEI returns to `in_stock`.
- Faulty item: no restock, IMEI becomes `faulty`, movement has `delta = 0` with a note.
- Reduce the customer's spend. Set status to `Partially refunded` or `Refunded`.

### Frontend changes

- Add `src/lib/api.ts` (one `fetch` wrapper that shows server errors and goes to login on 401) and a small `useQuery` hook with refetch. Replace every `useLiveQuery` and `db.*` call. Refetch after each change, and every 30 s on the till and dashboard.
- The open cart may stay on the device. Keep the types from `db.ts` in `types.ts`, then remove Dexie, `cartOps`, `stockOps`, `refundOps` and `heldCartOps` once nothing imports them.
- `public/sw.js`: **must not cache `/api/`**. The current "everything else" rule would store private data on shared devices. Add `if (new URL(request.url).pathname.startsWith('/api/')) return;` and rename the cache to `sellpilot-v3`.

## Phase 6: the Manager controls everything

| Area | Manager can |
|---|---|
| People | Create Managers and Workers, edit names and emails, reset passwords, deactivate. Delete only accounts with no history. The last active Manager cannot be removed, demoted or deactivated. |
| Catalog | Add, edit, archive, delete products, photos, barcodes, IMEIs. Create, rename, reorder and delete categories (move products first). |
| Selling | Sell at the till like a Worker (remove "this catalog is read-only" and add Cart to Manager navigation), refund, view all orders. |
| Customers | Add, edit, delete (old orders keep the name). |
| Shop identity | Name, phone, address, logo, colour, receipt header and footer, order prefix, currency. |
| Money rules | Tax, promo, discount limit per role, payment methods, MoMo networks, refund reasons, price filter bands, low-stock default. |
| Features | Turn IMEI, barcode, held carts and customers on or off. Choose what Workers may do. |
| Data | Export backup, restore, view the activity log. |

Add a Settings tab for **Shop**, **Categories**, **Sales rules**, **Features** and **My account**. The server must enforce each setting, not only hide buttons.

Hard-coded items to replace: "SellPilot" name and logo (`Layout`, `Login`, `ReceiptView`, `App`), the category list in `ProductForm`, "Mobile Phones" headings, "Search phones…" text, price bands in `useProductFilters`, payment options in `CheckoutModal`, `GH₵` strings, colour values. The page title and installed-app name in `index.html` and `manifest.webmanifest` stay fixed unless the Worker generates them from settings.

"Customize" here means everything in this table. Changing layouts or adding new features still needs code.

## 7. Deploy

```bash
npx wrangler login
npx wrangler secret put TURSO_DATABASE_URL
npx wrangler secret put TURSO_AUTH_TOKEN
npx wrangler secret put PEPPER
npx wrangler secret put SETUP_TOKEN
npm run build
npx wrangler deploy
```

Then open the site, complete setup at once, and optionally attach your own domain in the Cloudflare dashboard. Sales typed into the old browser-only version do not move across.

## 8. Launch checklist

- [ ] Fresh database: setup screen appears, and the product list is empty
- [ ] Setup with a wrong code fails, and a second setup fails
- [ ] A Worker calling Manager endpoints directly gets 403, and never receives `cost_price`
- [ ] Two devices selling the last unit: only one succeeds
- [ ] Double-tapping Pay creates one order
- [ ] IMEI sale, then refund, then resale works
- [ ] Partial refund updates stock, customer and dashboard
- [ ] Sixth wrong password is blocked
- [ ] A password check and a sale stay under the CPU limit (see Worker logs, error 1102 means over)
- [ ] Backup downloads, and restores into a test database
- [ ] Receipt prints with your shop details

## 9. Issues found in the current code

**Blocks the build**

1. `App.tsx`: broken route tags (`<Protected}>>>`, unclosed `Route`, stray `</div>`).
2. `App.tsx`: the outer guard allows only Managers, so Workers would be locked out.
3. `Settings.tsx`: unclosed `div`, missing `logQuery` state, invalid `db.X` types.
4. `authService.ts`: `hashPassword` is imported and declared again; `hexToBytes` and `toHex` do not exist.

**Breaks features (fix while moving to the API)**

5. IMEI sales and refunds fail: `serials` is keyed by `imei`, but the code updates by a `serial.id` that does not exist.
6. Password reset buttons are disabled for every account (the condition in `Settings.tsx` can never pass).
7. Edit Product can open with blank or default fields: the form reads the product only when first mounted. Give it `key={editingProduct?.id ?? 'new'}`.
8. The store promo is saved but never applied at checkout. The new checkout applies the larger of promo and sale discount.
9. Refunding IMEI items does not add stock back.
10. Faulty refunds log a second stock reduction, so the history no longer matches stock.
11. Held carts lose their IMEIs, and the app says out-of-stock lines "were not restored" when they were.
12. Dashboard and analytics count partly refunded orders at full value.
13. Changing stock in the product form leaves no movement record. Make stock read-only there after creation.

**Security and safety**

14. Default login `manager@example.com` / `admin123` is in the code and in `dist/`.
15. Passwords use one round of SHA-256.
16. Permissions and prices are enforced only in the browser. Line discounts are not rechecked at checkout.
17. Cash overpayment is saved as money received, which inflates cash totals.
18. Order numbers come from a row count, so two devices could create the same one.
19. Customers are deleted with one tap, with no confirmation.

**Not built yet**

20. The database types mention shifts and expenses, but there is no screen for them. They are left out of this migration; add them later if needed.

## 10. How this was checked

Issues 1, 3 and 4 come from running TypeScript and Vite on the uploaded source. Issue 5 was reproduced in a test database. The schema, setup, login and checkout code above were type-checked and run against a local libSQL database. They have **not** been run on Cloudflare or a hosted Turso database. The other endpoints, screens and refund logic are specifications still to be written. All other issues come from reading the code.
