/** Pure report maths over order arrays — easy to test in Phase 6. */
import { Order } from './db';

/** Filter orders to the date range [startISO, endISO] inclusive. */
export function filterOrdersByDate(orders: Order[], startISO: string, endISO: string): Order[] {
  return orders.filter((o) => {
    const ts = o.timestamp;
    return ts >= startISO && ts <= endISO;
  });
}

/** All revenue from non-refunded orders in the range, counting only the kept portion.
 *  - Completed orders: full totalAmount
 *  - Partially refunded orders: totalAmount minus refund amounts (kept portion)
 *  - Fully refunded orders: 0
 *  - Part-paid orders: count only payments received */
export function revenue(orders: Order[], startISO?: string, endISO?: string): number {
  const list = startISO !== undefined ? filterOrdersByDate(orders, startISO, endISO) : orders;
  return list.filter((o) => o.status !== 'Refunded').reduce((s, o) => s + o.totalAmount, 0);
}

/** Net revenue = totalAmount minus refunds in the period.
 *  Partly refunded orders count only the kept portion (totalAmount - sum of refund amounts).
 *  Fully refunded orders contribute 0.
 *  Part-paid orders count only payments received. */
export function netRevenue(orders: Order[], startISO?: string, endISO?: string): number {
  const list = startISO !== undefined ? filterOrdersByDate(orders, startISO, endISO) : orders;
  return list.reduce((s, o) => {
    if (o.status === 'Refunded') return s; // fully refunded → 0
    if (o.status === 'Partially refunded') {
      const refunded = (o.refunds ?? []).reduce((sum, r) => sum + (r.amount ?? 0), 0);
      return s + Math.max(0, o.totalAmount - refunded);
    }
    if (o.status === 'Part-paid') {
      const paid = (o.payments ?? []).reduce((sum, p) => sum + (p.amount ?? 0), 0);
      return s + paid;
    }
    // Completed orders: full totalAmount
    return s + o.totalAmount;
  }, 0);
}

/** Gross profit = ∑(Net line price - Unit cost) × Qty.
 *  Uses the frozen unitCost from each order item (Phase 2), never today's costPrice.
 *  Discount is spread across lines with the same totalAmount / sum(subtotals) ratio
 *  (same proportional logic used for refund amounts). */
export function grossProfit(orders: Order[], startISO?: string, endISO?: string): { profit: number; itemsWithNoCost: Array<{ productName: string; orderId: number }>; noCostCount: number } {
  const list = startISO !== undefined ? filterOrdersByDate(orders, startISO, endISO) : orders;

  // Compute net revenue first (for denominator later)
  const netRev = netRevenue(list);

  // Build per-line net price by spreading discount proportionally
  // (same ratio logic as refund amounts: totalAmount / sum(subtotals))
  const lines: Array<{ orderId: number; productName: string; quantity: number; unitPrice: number; unitCost: number | null; subtotal: number; netLinePrice: number }> = [];

  let noCostCount = 0;
  const itemsWithNoCost: Array<{ productName: string; orderId: number }> = [];

  for (const o of list) {
    if (o.status === 'Refunded') continue;
    // Compute discount ratio for this order: totalAmount / sum of subtotals
    const orderSubtotalTotal = o.items.reduce((sum, it) => sum + it.subtotal, 0);
    const discountRatio = orderSubtotalTotal > 0 ? o.totalAmount / orderSubtotalTotal : 1;

    for (const i of o.items) {
      const netLinePrice = i.subtotal * discountRatio; // proportional share of total after discount
      const hasCost = i.unitCost !== undefined && i.unitCost !== null;
      if (!hasCost) {
        noCostCount += 1;
        itemsWithNoCost.push({ productName: i.productName, orderId: o.id ?? 0 });
      }
      lines.push({
        orderId: o.id ?? 0,
        productName: i.productName,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        unitCost: hasCost ? i.unitCost! : null,
        subtotal: i.subtotal,
        netLinePrice,
      });
    }
  }

  const gross = lines.reduce((sum, l) => {
    if (l.unitCost === null) return sum; // skip items without cost (already counted)
    return sum + (l.netLinePrice - l.unitCost) * l.quantity;
  }, 0);

  return { profit: gross, itemsWithNoCost, noCostCount };
}

/** Net profit = Gross profit minus expenses in the range. */
export function netProfit(orders: Order[], expenses: any[], startISO?: string, endISO?: string): { grossProfit: number; expenses: number; netProfit: number } {
  const gp = grossProfit(orders, startISO, endISO);
  const expensesInRange = expenses?.filter((e) => {
    const eDate = new Date(e.date);
    const start = startISO ? new Date(startISO) : null;
    const end = endISO ? new Date(endISO) : null;
    if (start && eDate < start) return false;
    if (end && eDate > end) return false;
    return true;
  }).reduce((sum, e) => sum + e.amount, 0) ?? 0;

  return { grossProfit: gp.profit, expenses: expensesInRange, netProfit: gp.profit - expensesInRange };
}

/** Count items with no cost price in the order list. */
export function itemsWithNoCostCount(orders: Order[], startISO?: string, endISO?: string): { count: number; productNames: string[] } {
  const list = startISO !== undefined ? filterOrdersByDate(orders, startISO, endISO) : orders;
  const names = new Set<string>();
  for (const o of list) {
    if (o.status === 'Refunded') continue;
    for (const i of o.items) {
      if (i.unitCost === undefined || i.unitCost === null) {
        names.add(i.productName);
      }
    }
  }
  return { count: names.size, productNames: Array.from(names) };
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