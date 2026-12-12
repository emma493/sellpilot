import { db, type AuditEntry, type Product, type Order, type OrderStatus, type Payment, type Shift, type Setting, type User } from './db';
import { isValidImei } from './utils';

/** Single chokepoint for every stock change.
 *
 * Runs inside db.transaction('rw', db.products, db.stockMovements, ...) so
 * the product stock and the movement audit record are written atomically.
 * The sum of all deltas for a product always equals its current stock.
 *
 * For tracked (IMEI) products being restocked, pass `imeis` — one per unit.
 * Each IMEI is validated with isValidImei(), checked for duplicates against
 * the unique imei index, and becomes a serials row with status 'in_stock'.
 * Stock is then set to the count of in_stock serials for that product.
 */
export async function adjustStock({
  productId,
  delta,
  type,
  note,
  who,
  imeis,
}: {
  productId: number;
  delta: number;
  type: StockMovement['type'];
  note: string;
  who: { id: number; name: string };
  imeis?: string[];
}): Promise<void> {
  await db.transaction('rw', db.products, db.stockMovements, db.serials, async () => {
    const p = await db.products.get(productId);
    if (!p) throw new Error('Product not found');

    // For tracked products being restocked, create serial rows per IMEI.
    if (p.tracksImei && type === 'restock' && imeis && imeis.length > 0) {
      // Validate each IMEI.
      for (const imei of imeis) {
        if (!isValidImei(imei)) {
          throw new Error(`Invalid IMEI: ${imei}`);
        }
      }
      // Reject duplicates against the unique imei index.
      const existing = await db.serials
        .where('imei')
        .anyOf(imeis)
        .count();
      if (existing > 0) {
        throw new Error('One or more IMEIs already exist in stock.');
      }

      const now = new Date().toISOString();
      const serials: Omit<Serial, 'id'>[] = imeis.map((imei) => ({
        imei,
        productId,
        status: 'in_stock',
        addedAt: now,
      }));
      await db.serials.bulkAdd(serials);
    }

    const before = p.stock ?? 0;

    // For tracked products, stock is derived from in_stock serials.
    let after: number;
    if (p.tracksImei) {
      after = await db.serials
        .where('productId')
        .equals(productId)
        .filter((s) => s.status === 'in_stock')
        .count();
    } else {
      after = before + delta;
      if (after < 0) throw new Error('Stock cannot go below zero');
    }

    await db.products.update(productId, { stock: after });
    await db.stockMovements.add({
      productId,
      type,
      delta,
      before,
      after,
      note,
      userId: who.id,
      userName: who.name,
      timestamp: new Date().toISOString(),
    });
  });
}

/** Helper to record a stock change with the current user. */
export function stockWho(user: { id: number; name: string } | null | undefined) {
  return {
    id: user?.id ?? 0,
    name: user?.name ?? 'Unknown',
  };
}

/** Diff old product row against a patch and write one AuditEntry per changed watched field.
 *  The watched fields are: price, originalPrice, costPrice, name, lowStockThreshold, isArchived.
 *  This function must be called inside a db.transaction('rw', db.products, db.auditLog) so
 *  the product update and audit records are written atomically.
 */
export async function updateProduct(
  productId: number,
  patch: Partial<Product>,
  who: { id: number; name: string },
) {
  const allowedFields = ['price', 'originalPrice', 'costPrice', 'name', 'lowStockThreshold', 'isArchived'];
  const allowedPatch: Record<string, unknown> = {};

  // Read current product
  const oldProduct = await db.products.get(productId);
  if (!oldProduct) throw new Error('Product not found');

  // Compute diffs for allowed fields
  for (const field of allowedFields) {
    const oldVal = oldProduct[field];
    const newVal = patch[field as keyof Product];
    if (oldVal !== newVal) {
      allowedPatch[field] = newVal;
      await db.auditLog.add({
        id: undefined,
        timestamp: new Date().toISOString(),
        userId: who.id,
        userName: who.name,
        entity: 'product' as const,
        entityId: productId,
        action: 'update',
        field: field,
        oldValue: String(oldVal),
        newValue: String(newVal),
      });
    }
  }

  // Apply the allowed patch to the product
  if (Object.keys(allowedPatch).length > 0) {
    await db.products.update(productId, allowedPatch);
  }
}
