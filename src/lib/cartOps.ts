import { toast } from 'sonner';
import { db, type CheckoutInput, type Order, type OrderItem, type Product, type Role } from './db';
import { nextOrderNumber, todayISO, normalizeGhPhone } from './utils';
import { verifyPassword } from './crypto';

export function clampPct(n: number): number {
  if (Number.isNaN(n)) return 0;
  return Math.min(90, Math.max(0, n));
}

/** Maximum discount percent allowed for a role.
 *  Reads settings maxDiscountPct.Worker (default 5) and
 *  maxDiscountPct.Manager (default 90).
 */
export async function maxDiscountFor(role: Role): Promise<number> {
  const key = `maxDiscountPct.${role}`;
  const s = await db.settings.where('key').equals(key).first();
  if (s?.value != null) {
    const v = Number(s.value);
    if (!Number.isNaN(v)) return Math.min(90, Math.max(0, v));
  }
  return role === 'Manager' ? 90 : 5;
}

/** Validate a manager's credentials for discount override. */
export async function verifyManager(email: string, password: string): Promise<{ ok: boolean; fullName?: string }> {
  const u = await db.users.where('email').equals(email.trim().toLowerCase()).first();
  if (!u || u.role !== 'Manager') return { ok: false };
  const valid = await verifyPassword(password, u.salt, u.passwordHash);
  if (!valid) return { ok: false };
  return { ok: true, fullName: u.fullName };
}

/** Line total after per-line discount. */
export function lineTotal(unitPrice: number, qty: number, discountPct?: number): number {
  const d = clampPct(Number(discountPct ?? 0));
  return qty * unitPrice * (1 - d / 100);
}

export interface CartTotals {
  sub: number;
  disc: number;
  tax: number;
  total: number;
}

export function totalsFor(
  lines: Array<{ unitPrice: number; qty: number; discountPct?: number }>,
  saleDiscountPct: number,
  taxPct: number,
): CartTotals {
  const sub = lines.reduce((s, l) => s + lineTotal(l.unitPrice, l.qty, l.discountPct), 0);
  const disc = (sub * clampPct(saleDiscountPct)) / 100;
  const tax = ((sub - disc) * Math.max(0, Number(taxPct) || 0)) / 100;
  const total = Math.max(0, sub - disc + tax);
  return { sub, disc, tax, total };
}

/** Add a product to the persistent cart (creates or increments the line). */
export async function addToCart(product: Product): Promise<void> {
  if (product.id == null) return;
  const existing = await db.cart.where('productId').equals(product.id).first();
  if (existing) {
    await db.cart.update(existing.id!, { quantity: existing.quantity + 1 });
  } else {
    await db.cart.add({
      productId: product.id,
      quantity: 1,
      selectedSpecs: product.specs,
      selectedColor: product.color,
      discountPct: 0,
    });
  }
}

export async function changeQty(lineId: number, delta: number): Promise<void> {
  const line = await db.cart.get(lineId);
  if (!line) return;
  const next = line.quantity + delta;
  if (next <= 0) await db.cart.delete(lineId);
  else await db.cart.update(lineId, { quantity: next });
}

export async function setLineDiscount(
  lineId: number,
  pct: number,
  workerId: number,
  workerName: string,
  workerRole: Role,
  overrideByEmail?: string,
  overridePassword?: string,
): Promise<{ applied: number; clamped: boolean; overrideUsed: boolean; needsOverride: boolean }> {
  const line = await db.cart.get(lineId);
  if (!line) return { applied: 0, clamped: false, overrideUsed: false, needsOverride: false };

  const maxPct = await maxDiscountFor(workerRole);
  let applied = clampPct(pct);
  let clamped = false;
  let overrideUsed = false;
  let needsOverride = false;

  if (pct > maxPct) {
    if (overrideByEmail && overridePassword) {
      // Manager override: verify credentials, allow up to Manager's max.
      const mgr = await verifyManager(overrideByEmail, overridePassword);
      if (mgr.ok && mgr.fullName) {
        const managerMax = await maxDiscountFor('Manager');
        applied = clampPct(Math.min(pct, managerMax));
        overrideUsed = true;
        workerName = mgr.fullName; // log under the manager's name
      } else {
        // Invalid credentials → clamp to worker max.
        applied = maxPct;
        clamped = true;
        toast.error('Invalid manager credentials. Discount clamped.');
      }
    } else {
      applied = maxPct;
      clamped = true;
      needsOverride = true;
      toast.error(`${workerRole === 'Manager' ? 'Managers' : 'Workers'} can discount up to ${maxPct}%`);
    }
  }

  await db.cart.update(lineId, { discountPct: applied });

  if (applied > 0) {
    await db.workerLogs.add({
      workerId,
      workerName: overrideUsed ? workerName : workerName,
      actionType: overrideUsed ? 'DISCOUNT_OVERRIDE' : 'CART_UPDATED',
      description: `Discount ${applied}% on cart line${overrideUsed ? ` (override by ${workerName})` : ''}`,
      amount: applied,
      timestamp: todayISO(),
    });
  }

  return { applied, clamped, overrideUsed, needsOverride };
}

/** Checkout: creates order + decrements stock + writes worker log + clears cart.
 *
 * Accepts a single CheckoutInput object. Returns the saved Order on success.
 * Supports split payments: the payments array lists each method+amount, and
 * their sum must equal the order total.
 */
export async function checkout(input: CheckoutInput):
  Promise<{ ok: true; order: Order } | { ok: false; error: string }> {
  const { worker, saleDiscountPct, taxPct, payments, customer, exchangeOf } = input;
  const { id: workerId, name: workerName } = worker;

  const lines = await db.cart.toArray();
  if (lines.length === 0) return { ok: false, error: 'Cart is empty.' };

  const products = await db.products.bulkGet(lines.map((l) => l.productId));
  const items: OrderItem[] = [];
  let subtotal = 0;

  for (let i = 0; i < lines.length; i++) {
    const p = products[i];
    if (!p) continue;
    if ((p.stock ?? 0) < lines[i].quantity) {
      toast.error(`Not enough stock for ${p.name}`);
      return { ok: false, error: `Insufficient stock: ${p.name}` };
    }
    const lt = lineTotal(p.price, lines[i].quantity, lines[i].discountPct);
    subtotal += lt;
    const lineImeis = lines[i].imeis ?? [];
    items.push({
      productId: p.id!,
      productName: p.name,
      specs: lines[i].selectedSpecs,
      color: lines[i].selectedColor,
      quantity: lines[i].quantity,
      unitPrice: p.price,
      unitCost: p.costPrice ?? undefined,
      subtotal: Number(lt.toFixed(2)),
      imeis: lineImeis,
    });
  }

  if (items.length === 0) return { ok: false, error: 'Cart is empty.' };

  // Validate line quantities: whole numbers of 1 or more.
  for (const l of lines) {
    if (!Number.isInteger(l.quantity) || l.quantity < 1) {
      return { ok: false, error: 'Invalid line quantity.' };
    }
  }

  const { disc, total } = totalsFor(
    items.map((it, idx) => ({
      unitPrice: it.unitPrice,
      qty: it.quantity,
      discountPct: lines[idx]?.discountPct ?? 0,
    })),
    saleDiscountPct,
    taxPct,
  );
  const discount = Number(disc.toFixed(2));
  const roundedTotal = Number(total.toFixed(2));

  // Validate total.
  if (!Number.isFinite(roundedTotal) || roundedTotal <= 0) {
    return { ok: false, error: 'Order total must be greater than zero.' };
  }

  // Validate tax rate.
  if (!Number.isFinite(taxPct) || taxPct < 0 || taxPct > 100) {
    return { ok: false, error: 'Tax rate must be between 0 and 100.' };
  }

  // Validate sale discount against role limit.
  const maxSaleDisc = await maxDiscountFor(worker.role);
  if (saleDiscountPct > maxSaleDisc) {
    return {
      ok: false,
      error: `Sale discount cannot exceed ${maxSaleDisc}% for ${worker.role}.`,
    };
  }

  // Validate every payment amount > 0.
  for (const p of payments) {
    if (!Number.isFinite(p.amount) || p.amount <= 0) {
      return { ok: false, error: `Payment amount for ${p.method} must be greater than zero.` };
    }
    // MoMo requires a reference.
    if (p.method === 'MoMo' && (!p.reference || !p.reference.trim())) {
      return { ok: false, error: 'MoMo transaction reference is required.' };
    }
  }

  // Validate split payments cover the total.
  const paidTotal = payments.reduce((s, p) => s + p.amount, 0);
  if (!Number.isFinite(paidTotal) || paidTotal < 0) {
    return { ok: false, error: 'Invalid payment amounts.' };
  }
  if (paidTotal < roundedTotal) {
    return { ok: false, error: 'Payments do not cover the total.' };
  }

  // Only Cash may exceed what is owed (excess = change).
  // Non-cash payments must each be ≤ the remaining amount after prior non-cash payments.
  let remaining = roundedTotal;
  for (const p of payments) {
    if (p.method === 'Cash') continue;
    if (p.amount > remaining) {
      return {
        ok: false,
        error: `${p.method} payment (GH₵${p.amount.toLocaleString()}) exceeds remaining balance (GH₵${remaining.toLocaleString()}). Only Cash may exceed the balance.`,
      };
    }
    remaining -= p.amount;
  }

  // Build payment breakdown record: sum amounts by method.
  const breakdown: Record<string, number> = {};
  for (const p of payments) {
    breakdown[p.method] = (breakdown[p.method] ?? 0) + p.amount;
  }
  const paymentMethod = Object.keys(breakdown).join(' + ');

  const orderNumber = nextOrderNumber(await db.orders.count());
  const now = todayISO();
  let customerId: number | undefined;
  let normalizedPhone: string | undefined;

  const name = customer?.name && customer.name.trim() ? customer.name.trim() : undefined;
  const rawPhone = customer?.phone && customer.phone.trim() ? customer.phone.trim() : undefined;

  if (rawPhone) {
    const normalized = normalizeGhPhone(rawPhone);
    if (!normalized) {
      toast.error('Invalid Ghana phone number. Use format like +233 24 123 4567.');
      return { ok: false, error: 'Invalid phone number.' };
    }
    normalizedPhone = normalized;
  }

  await db.transaction(
    'rw',
    [db.orders, db.products, db.cart, db.workerLogs, db.customers, db.stockMovements, db.serials],
    async () => {
      // Match customers by phone (the real identity in a Ghanaian shop), not by name.
      if (normalizedPhone) {
        const existingCustomer = await db.customers
          .where('phone')
          .equals(normalizedPhone)
          .first();
        if (existingCustomer) {
          customerId = existingCustomer.id;
          // Only fill the name if it was blank.
          if (!existingCustomer.name && name) {
            await db.customers.update(existingCustomer.id!, { name });
          }
        } else if (name) {
          // No nameless-phone customers: create only when we have a name.
          const result = await db.customers.add({
            name,
            phone: normalizedPhone,
            totalSpend: 0,
            orderCount: 0,
            createdAt: now,
          });
          customerId = result;
        }
        // Phone given but no name and no existing record → walk-in, no customerId.
      }

      const orderToAdd: Omit<Order, 'id'> = {
        orderNumber,
        workerId,
        workerName,
        customerId,
        customerName: name || undefined,
        customerPhone: normalizedPhone || undefined,
        items,
        subtotal: Number(subtotal.toFixed(2)),
        discount,
        totalAmount: roundedTotal,
        paymentMethod,
        paymentBreakdown: breakdown,
        payments,
        exchangeOf: exchangeOf || undefined,
        status: 'Completed',
        timestamp: now,
      };
      await db.orders.add(orderToAdd);

      // Credit the customer's lifetime totals.
      if (customerId != null) {
        const customer = await db.customers.get(customerId);
        if (customer) {
          await db.customers.update(customerId, {
            totalSpend: Number((customer.totalSpend + roundedTotal).toFixed(2)),
            orderCount: (customer.orderCount ?? 0) + 1,
            lastPurchase: now,
          });
        }
      }

      for (const item of items) {
        const p = await db.products.get(item.productId);
        if (p) {
          const before = p.stock ?? 0;
          let after: number;
          if (p.tracksImei) {
            // Mark the selected serials as sold with this order number.
            const lineImeis = item.imeis ?? [];
            for (const imei of lineImeis) {
              const serial = await db.serials.where('imei').equals(imei).first();
              if (serial && serial.status === 'in_stock') {
                await db.serials.update(serial.id!, {
                  status: 'sold',
                  orderNumber,
                  soldAt: now,
                });
              }
            }
            after = await db.serials
              .where('productId')
              .equals(item.productId)
              .filter((s) => s.status === 'in_stock')
              .count();
          } else {
            after = Math.max(0, before - item.quantity);
          }
          await db.products.update(item.productId, { stock: after });
          await db.stockMovements.add({
            productId: item.productId,
            type: 'sale',
            delta: -item.quantity,
            before,
            after,
            note: `Sale ${orderNumber}`,
            userId: workerId,
            userName: workerName,
            timestamp: now,
          });
        }
      }
      await db.cart.clear();
      await db.workerLogs.add({
        workerId,
        workerName,
        actionType: 'SALE_COMPLETED',
        description: `Processed Order ${orderNumber} for GH₵${roundedTotal.toLocaleString()}`,
        amount: roundedTotal,
        timestamp: now,
      });

      // The order was added above; the caller re-fetches it by orderNumber.
    });

  // Persist tax default for next time (best-effort).
  try {
    const existing = await db.settings.where('key').equals('defaultTaxPct').first();
    if (existing?.id != null) await db.settings.update(existing.id, { value: String(taxPct) });
    else await db.settings.add({ key: 'defaultTaxPct', value: String(taxPct) });
  } catch {
    /* ignore */
  }

  // The transaction returns the saved order; re-fetch to satisfy the return type.
  const savedOrder = await db.orders.where('orderNumber').equals(orderNumber).first();
  if (!savedOrder) {
    // Should never happen, but stay type-safe.
    return { ok: false, error: 'Order saved but could not be retrieved.' };
  }
  return { ok: true, order: savedOrder };
}
