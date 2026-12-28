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
