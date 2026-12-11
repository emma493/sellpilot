import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../lib/db';
import { totalsFor } from '../../lib/cartOps';

/** Shared live cart join + grocery1-style totals (line % + sale % + tax %). */
export function useCartDetails(saleDiscountPct: number, taxPct: number) {
  const products = useLiveQuery(() => db.products.orderBy('name').toArray(), []);
  const lines = useLiveQuery(() => db.cart.toArray(), []);

  const detailed = useMemo(() => {
    const map = new Map((products ?? []).map((p) => [p.id!, p]));
    return (lines ?? [])
      .map((l) => ({ line: l, product: map.get(l.productId)! }))
      .filter((d) => d.product);
  }, [lines, products]);

  const { sub, disc, tax, total } = useMemo(
    () =>
      totalsFor(
        detailed.map((d) => ({
          unitPrice: d.product.price,
          qty: d.line.quantity,
          discountPct: d.line.discountPct ?? 0,
        })),
        saleDiscountPct,
        taxPct,
      ),
    [detailed, saleDiscountPct, taxPct],
  );

  const count = detailed.reduce((s, d) => s + d.line.quantity, 0);

  return { products, lines, detailed, sub, disc, taxAmt: tax, total, count };
}
