import { db, type StockMovement } from './db';

/** Single chokepoint for every stock change.
 *
 * Runs inside db.transaction('rw', db.products, db.stockMovements, ...) so
 * the product stock and the movement audit record are written atomically.
 * The sum of all deltas for a product always equals its current stock.
 */
export async function adjustStock({
  productId,
  delta,
  type,
  note,
  who,
}: {
  productId: number;
  delta: number;
  type: StockMovement['type'];
  note: string;
  who: { id: number; name: string };
}): Promise<void> {
  await db.transaction('rw', db.products, db.stockMovements, async () => {
    const p = await db.products.get(productId);
    if (!p) throw new Error('Product not found');
    const before = p.stock ?? 0;
    const after = before + delta;
    if (after < 0) throw new Error('Stock cannot go below zero');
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
