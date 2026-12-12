import { db, type CartLine, type HeldCart, type HeldCartLine } from './db';
import { todayISO } from './utils';

/** Copy live cart lines into heldCarts and clear db.cart. */
export async function saveHold({
  workerId,
  workerName,
  saleDiscountPct,
  taxPct,
  lines,
  customerName,
  customerPhone,
  label,
}: {
  workerId: number;
  workerName: string;
  saleDiscountPct: number;
  taxPct: number;
  lines: CartLine[];
  customerName?: string;
  customerPhone?: string;
  label?: string;
}): Promise<void> {
  const now = todayISO();
  const heldLines: HeldCartLine[] = lines.map((l) => ({
    productId: l.productId,
    productName: '', // will be filled below
    specs: l.selectedSpecs,
    color: l.selectedColor,
    quantity: l.quantity,
    unitPrice: 0, // will be filled below
    unitCost: undefined,
    subtotal: 0,
    discountPct: l.discountPct,
    imeis: l.imeis,
  }));

  // Fetch product details for the lines.
  const productIds = lines.map((l) => l.productId);
  const products = await db.products.bulkGet(productIds);
  for (let i = 0; i < heldLines.length; i++) {
    const p = products[i];
    if (p) {
      heldLines[i].productName = p.name;
      heldLines[i].unitPrice = p.price;
      heldLines[i].subtotal = p.price * heldLines[i].quantity;
    }
  }

  const subtotal = heldLines.reduce((s, l) => s + l.subtotal, 0);
  const discount = (subtotal * Math.min(90, Math.max(0, saleDiscountPct))) / 100;
  const tax = ((subtotal - discount) * Math.max(0, taxPct)) / 100;
  const total = Math.max(0, subtotal - discount + tax);

  await db.transaction('rw', db.heldCarts, db.cart, async () => {
    await db.heldCarts.add({
      workerId,
      workerName,
      label,
      customerName,
      customerPhone,
      saleDiscountPct,
      taxPct,
      lines: heldLines,
      subtotal,
      discount,
      tax,
      total,
      heldAt: now,
      updatedAt: now,
    });
    await db.cart.clear();
  });
}

/** List all held carts, newest first. */
export async function listHolds(): Promise<HeldCart[]> {
  return db.heldCarts.orderBy('heldAt').reverse().toArray();
}

/** Restore a held cart back into db.cart and delete it from heldCarts.
 *  Returns the held cart data so the caller can apply it (discount, tax, customer, IMEIs).
 */
export async function restoreHold(id: number): Promise<HeldCart | null> {
  const held = await db.heldCarts.get(id);
  if (!held) return null;

  await db.transaction('rw', db.heldCarts, db.cart, async () => {
    // Clear current cart first.
    await db.cart.clear();
    // Add held lines to cart.
    for (const line of held.lines) {
      await db.cart.add({
        productId: line.productId,
        quantity: line.quantity,
        selectedSpecs: line.specs,
        selectedColor: line.color,
        discountPct: line.discountPct ?? 0,
        imeis: [], // IMEIs are not restored; cashier must re-select at checkout.
      });
    }
    await db.heldCarts.delete(id);
  });

  return held;
}

/** Delete a held cart without restoring it. */
export async function deleteHold(id: number): Promise<void> {
  await db.heldCarts.delete(id);
}

/** Delete holds older than 24 hours. Call on app start. */
export async function autoDeleteOldHolds(): Promise<number> {
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const oldHolds = await db.heldCarts.where('heldAt').below(cutoff).toArray();
  if (oldHolds.length === 0) return 0;
  await db.transaction('rw', db.heldCarts, async () => {
    for (const h of oldHolds) {
      await db.heldCarts.delete(h.id!);
    }
  });
  return oldHolds.length;
}
