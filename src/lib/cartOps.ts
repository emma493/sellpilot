import { toast } from 'sonner';
import { db, type OrderItem, type Product } from './db';
import { nextOrderNumber, todayISO, normalizeGhPhone } from './utils';

export function clampPct(n: number): number {
  if (Number.isNaN(n)) return 0;
  return Math.min(90, Math.max(0, n));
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

export async function setLineDiscount(lineId: number, pct: number): Promise<void> {
  const line = await db.cart.get(lineId);
  if (!line) return;
  await db.cart.update(lineId, { discountPct: clampPct(pct) });
}

/** Checkout: creates order + decrements stock + writes worker log + clears cart. */
export async function checkout(
  workerId: number,
  workerName: string,
  paymentMethod: string,
  saleDiscountPct: number,
  taxPct: number,
  tendered?: number,
  customerName?: string,
  customerPhone?: string,
): Promise<{ ok: boolean; orderNumber?: string; total?: number; error?: string; customerId?: number }> {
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

  // Validate tendered for cash sales.
  if (paymentMethod === 'Cash') {
    const t = tendered == null ? 0 : tendered;
    if (!Number.isFinite(t) || t < 0) {
      return { ok: false, error: 'Tendered amount is invalid.' };
    }
    if (t < roundedTotal) {
      return { ok: false, error: 'Tendered amount is less than total.' };
    }
  }

  const orderNumber = nextOrderNumber(await db.orders.count());
  const now = todayISO();
  let customerId: number | undefined;

  await db.transaction(
    'rw',
    [db.orders, db.products, db.cart, db.workerLogs, db.customers, db.stockMovements, db.serials],
    async () => {
    // Match customers by phone (the real identity in a Ghanaian shop), not by name.
    const name = customerName && customerName.trim() ? customerName.trim() : undefined;
    const rawPhone = customerPhone && customerPhone.trim() ? customerPhone.trim() : undefined;

    let normalizedPhone: string | undefined;

    if (rawPhone) {
      const normalized = normalizeGhPhone(rawPhone);
      if (!normalized) {
        toast.error('Invalid Ghana phone number. Use format like +233 24 123 4567.');
        return { ok: false, error: 'Invalid phone number.' };
      }
      normalizedPhone = normalized;
    }
    // No phone given → walk-in, no customerId, no customer record created.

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

    await db.orders.add({
      orderNumber,
      workerId,
      workerName,
      customerId,
      customerName: customerName || undefined,
      customerPhone: normalizedPhone || undefined,
      items,
      subtotal: Number(subtotal.toFixed(2)),
      discount,
      totalAmount: roundedTotal,
      paymentMethod,
      status: 'Completed',
      timestamp: now,
    });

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
  });

  // Persist tax default for next time (best-effort).
  try {
    const existing = await db.settings.where('key').equals('defaultTaxPct').first();
    if (existing?.id != null) await db.settings.update(existing.id, { value: String(taxPct) });
    else await db.settings.add({ key: 'defaultTaxPct', value: String(taxPct) });
  } catch {
    /* ignore */
  }

  return { ok: true, orderNumber, total: roundedTotal, customerId };
}
