import { db, type StockMovement, type Serial } from './db';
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
