import type { Context } from 'hono';
import type { InStatement } from '@libsql/client/web';
import { now, sha256, type App } from './auth';

type Body = {
  requestId: string; saleDiscountPct: number; approval?: string;
  // quantity = base units (grams for kg goods), or the number of packs when packId is set
  lines: { productId: number; packId?: number; quantity: number; discountPct?: number; imeis?: string[] }[];
  credit?: boolean; delivery?: { address: string; fee: number };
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
  if (new Set(b.lines.map((l) => `${l.productId}:${l.packId ?? 0}`)).size !== b.lines.length) return c.json({ error: 'Duplicate line' }, 400);
  if (b.payments.some((p) => !Number.isInteger(p.amount) || p.amount <= 0)) return c.json({ error: 'Invalid payment' }, 400);
  if (b.payments.some((p) => p.method === 'MoMo' && !p.reference?.trim())) return c.json({ error: 'MoMo reference required' }, 400);

  const tx = await c.get('db').transaction('write');
  try {
    const dup = await tx.execute({ sql: 'SELECT order_number FROM orders WHERE request_id = ?', args: [b.requestId] });
    if (dup.rows[0]) return c.json({ orderNumber: dup.rows[0].order_number, repeated: true });

    const ids = [...new Set(b.lines.map((l) => l.productId))];
    const [settings, products, packs] = await tx.batch([
      'SELECT key, value FROM settings',
      { sql: `SELECT * FROM products WHERE is_archived = 0 AND id IN (${marks(ids.length)})`, args: ids },
      { sql: `SELECT * FROM product_packs WHERE product_id IN (${marks(ids.length)})`, args: ids },
    ]);
    const s = new Map(settings.rows.map((r) => [String(r.key), String(r.value)]));
    const byId = new Map(products.rows.map((p) => [Number(p.id), p]));
    const packById = new Map(packs.rows.map((p) => [Number(p.id), p]));
    let features: Record<string, boolean> = {};
    try { features = JSON.parse(s.get('features') ?? '{}'); } catch { /* none */ }
    const used = new Map<number, number>(); // base units taken per product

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
      const scale = Number(p.qty_scale);
      const pack = l.packId ? packById.get(l.packId) : undefined;
      if (l.packId && (!features.packs || !pack || Number(pack.product_id) !== l.productId)) throw new Reject(`That pack is not available: ${p.name}`);

      const base = pack ? l.quantity * Number(pack.size) : l.quantity; // stock units taken
      const per = pack ? Number(pack.size) : scale;                     // base units in ONE priced unit
      used.set(l.productId, (used.get(l.productId) ?? 0) + base);
      if (used.get(l.productId)! > Number(p.stock)) throw new Reject(`Not enough stock: ${p.name}`);

      const isSerial = !!features.imei && !!Number(p.tracks_imei);
      const imeis = [...new Set(l.imeis ?? [])];
      if (isSerial && (pack || imeis.length !== l.quantity)) throw new Reject(`Select ${l.quantity} serial numbers for ${p.name}`);

      const bulk = !pack && features.wholesale && p.wholesale_price != null && Number(p.wholesale_min_qty) > 0 && base >= Number(p.wholesale_min_qty);
      const unitPrice = Number(pack ? pack.price : bulk ? p.wholesale_price : p.price);
      const unitCost = p.cost_price == null ? null : Math.round((Number(p.cost_price) * per) / scale);
      const d = pct(l.discountPct);
      if (d > limit) throw new Reject(`Discount above ${limit}% needs a manager`);
      const total = Math.round(((unitPrice * base) / per) * (1 - d / 100));
      subtotal += total;
      return { ...l, d, base, per, unitPrice, unitCost, unitName: String(pack ? pack.name : p.unit), imeis: isSerial ? imeis : [], p, total };
    });

    const manual = pct(b.saleDiscountPct);
    if (manual > limit) throw new Reject(`Discount above ${limit}% needs a manager`);
    const discount = Math.round((subtotal * Math.max(manual, pct(s.get('promoPct')))) / 100);
    const tax = Math.round(((subtotal - discount) * Math.max(0, Number(s.get('defaultTaxPct')) || 0)) / 100);
    const fee = features.delivery && b.delivery ? Math.max(0, Math.round(Number(b.delivery.fee) || 0)) : 0;
    const address = features.delivery && b.delivery ? String(b.delivery.address ?? '').trim().slice(0, 200) : '';
    const total = subtotal - discount + tax + fee;
    if (total <= 0) throw new Reject('Total must be above zero');

    const tendered = b.payments.reduce((n, p) => n + p.amount, 0);
    const nonCash = b.payments.filter((p) => p.method !== 'Cash').reduce((n, p) => n + p.amount, 0);
    const onCredit = !!b.credit && !!features.credit && tendered < total;
    if (onCredit && (!b.customer?.phone || !b.customer?.name?.trim())) throw new Reject('A credit sale needs the customer’s name and phone');
    if (tendered < total && !onCredit) throw new Reject('Payments do not cover the total');
    let allowed: string[] = ['Cash'];
    try { allowed = JSON.parse(s.get('paymentMethods') ?? '["Cash"]'); } catch { /* Cash only */ }
    if (b.payments.some((p) => !allowed.includes(p.method))) throw new Reject('Payment method not allowed');
    if (nonCash > total) throw new Reject('Only cash may exceed the total');
    const change = Math.max(0, tendered - total);
    const balanceDue = Math.max(0, total - tendered);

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
            subtotal, discount, tax, total, tendered, change_due, created_at, balance_due, delivery_address, delivery_fee, delivery_status)
            VALUES (${marks(18)}) RETURNING id`,
      args: [orderNumber, b.requestId, user.id, user.fullName, customerId, name, phone, subtotal, discount, tax, total, tendered, change, at,
        balanceDue, address || null, fee, address ? 'Pending' : null],
    });
    const orderId = Number(order.rows[0].id);

    const writes: InStatement[] = [];
    const serialChecks: { index: number; expected: number }[] = [];
    for (const it of items) {
      writes.push(
        { sql: `INSERT INTO order_items (order_id, product_id, product_name, specs, color, quantity, unit_price, unit_cost, discount_pct, line_total, unit_name, qty_scale)
                VALUES (${marks(12)})`,
          args: [orderId, it.productId, it.p.name, it.p.specs, it.p.color, it.base, it.unitPrice, it.unitCost, it.d, it.total, it.unitName, it.per] },
        // CHECK (stock >= 0) makes overselling fail the whole sale.
        { sql: 'UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ?', args: [it.base, at, it.productId] },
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
    return c.json({ orderId, orderNumber, subtotal, discount, tax, total, tendered, change, balanceDue });
  } catch (e) {
    if (e instanceof Reject) return c.json({ error: e.message }, 409);
    throw e;
  } finally {
    tx.close(); // rolls back anything not committed
  }
}
