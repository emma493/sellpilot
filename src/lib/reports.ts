/** Pure report maths over order arrays — easy to test in Phase 6. */
import { Order } from './db';

/** Filter orders to the date range [startISO, endISO] inclusive. */
export function filterOrdersByDate(orders: Order[], startISO: string, endISO: string): Order[] {
  return orders.filter((o) => {
    const ts = o.timestamp;
    return ts >= startISO && ts <= endISO;
  });
}

/** All revenue from completed (non-refunded) orders in the range. */
export function revenue(orders: Order[], startISO?: string, endISO?: string): number {
  const list = startISO !== undefined ? filterOrdersByDate(orders, startISO, endISO) : orders;
  return list.filter((o) => o.status !== 'Refunded').reduce((s, o) => s + o.totalAmount, 0);
}

/** Gross profit = revenue - sum of product costs at time of sale.
 *  Uses the frozen unitCost from each order item. */
export function grossProfit(orders: Order[], startISO?: string, endISO?: string): number {
  const list = startISO !== undefined ? filterOrdersByDate(orders, startISO, endISO) : orders;
  const revenue = list.filter((o) => o.status !== 'Refunded').reduce((s, o) => s + o.totalAmount, 0);
  const cost = list.filter((o) => o.status !== 'Refunded').reduce((sum, o) => sum + o.reduce((c, it) => c + (it.unitCost ?? 0), 0), 0);
  return revenue - cost;
}

/** Group orders by a key function. */
export function groupBy<T>(orders: Order[], keyFn: (o: Order) => T): Map<T, Order[]> {
  const map = new Map<T, Order[]>();
  for (const o of orders) {
    const key = keyFn(o);
    const existing = map.get(key) ?? [];
    map.set(key, [...existing, o]);
  }
  return map;
}

/** Compare current period vs previous period.
 *  Returns { current, previous, change, changePct } for the given revenue function. */
export function compare(
  revenueFn: (orders: Order[], startISO?: string, endISO?: string) => number,
  orders: Order[],
  currentStart: string,
  currentEnd: string,
  previousStart: string,
  previousEnd: string,
) {
  const current = revenueFn(orders, currentStart, currentEnd);
  const previous = revenueFn(orders, previousStart, previousEnd);
  const change = current - previous;
  const changePct = previous === 0 ? (current === 0 ? 0 : 100) : ((change / previous) * 100).toFixed(1);
  return { current, previous, change, changePct: Number(changePct) };
}

export { filterOrdersByDate };