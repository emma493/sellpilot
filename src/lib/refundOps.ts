import { db, type Order, type OrderItem, type RefundRecord } from './db';
import { money } from './utils';

/** Compute how many of each line item are still refundable.
 *  Refundable = sold quantity - already refunded quantity across all refund records.
 */
function refundableQty(order: Order, item: OrderItem): number {
  const alreadyRefunded = (order.refunds ?? []).reduce((sum, r) => {
    const ri = r.items.find((ri) => ri.productId === item.productId);
    return sum + (ri ? ri.quantity : 0);
  }, 0);
  return Math.max(0, item.quantity - alreadyRefunded);
}

/** Compute per-unit refund value.
 *  unitRefund = (item.subtotal / item.quantity) * (order.totalAmount / sum of item subtotals)
 *  Round once at the end.
 */
function computeRefundAmount(
  order: Order,
  item: OrderItem,
  qty: number,
): number {
  const totalSubtotal = order.items.reduce((s, i) => s + i.subtotal, 0);
  if (totalSubtotal <= 0) return 0;
  const unitValue = (item.subtotal / item.quantity) * (order.totalAmount / totalSubtotal);
  return Number((unitValue * qty).toFixed(2));
}

/** Process a partial or full refund.
 *
 *  - Creates a RefundRecord and appends to order.refunds
 *  - Updates order status: 'Partially refunded' or 'Refunded'
 *  - Restocked items: stock += qty, refund movement
 *  - Faulty items: damaged movement, no restock, serials → 'faulty'
 *  - Non-faulty returned IMEIs → 'in_stock'; faulty IMEIs → 'faulty'
 *  - Customer totals drop by refunded amount; orderCount drops only when fully refunded
 */
export async function partialRefund({
  orderId,
  reason,
  items, // { productId, quantity, imeis[] } per item to refund
  restockByDefault = true,
  who,
}: {
  orderId: number;
  reason: string;
  items: { productId: number; quantity: number; imeis?: string[] }[];
  restockByDefault?: boolean;
  who: { id: number; name: string };
}): Promise<{ ok: boolean; error?: string; order?: Order; refundAmount?: number }> {
  const order = await db.orders.get(orderId);
  if (!order) return { ok: false, error: 'Order not found' };
  if (order.status === 'Refunded') return { ok: false, error: 'Order already fully refunded' };

  // Compute refundable quantities per item.
  const refundableByProduct = new Map<number, number>();
  for (const item of order.items) {
    refundableByProduct.set(item.productId, refundableQty(order, item));
  }

  // Validate requested quantities.
  let totalRefundAmount = 0;
  const validatedItems: { productId: number; quantity: number; amount: number; imeis?: string[] }[] = [];
  for (const item of items) {
    const refundable = refundableByProduct.get(item.productId) ?? 0;
    if (item.quantity < 1 || item.quantity > refundable) {
      return { ok: false, error: `Invalid quantity for product ${item.productId}` };
    }
    const orderItem = order.items.find((i) => i.productId === item.productId);
    if (!orderItem) return { ok: false, error: `Product ${item.productId} not in order` };
    const amount = computeRefundAmount(order, orderItem, item.quantity);
    totalRefundAmount = Number((totalRefundAmount + amount).toFixed(2));
    validatedItems.push({ ...item, amount });
  }

  const now = new Date().toISOString();
  const refundId = `ref-${Date.now()}`;

  await db.transaction(
    'rw',
    [db.orders, db.products, db.workerLogs, db.customers, db.stockMovements, db.serials],
    async () => {
      // Process each refunded item.
      for (const item of validatedItems) {
        const p = await db.products.get(item.productId);
        if (!p) continue;

        const restock =
          item.imeis && item.imeis.length > 0
            ? false // IMEI-tracked items: decide per-IMEI below
            : reason !== 'Faulty' && restockByDefault;

        // Handle serials.
        if (p.tracksImei && item.imeis) {
          for (const imei of item.imeis) {
            const serial = await db.serials.where('imei').equals(imei).first();
            if (serial && serial.status === 'sold' && serial.orderNumber === order.orderNumber) {
              if (reason === 'Faulty') {
                await db.serials.update(serial.id!, { status: 'faulty', soldAt: now });
              } else {
                await db.serials.update(serial.id!, { status: 'in_stock', orderNumber: undefined, soldAt: undefined });
              }
            }
          }
        }

        // Restock or damaged movement.
        if (reason === 'Faulty') {
          // Damaged movement, no restock.
          const before = p.stock ?? 0;
          await db.stockMovements.add({
            productId: item.productId,
            type: 'damaged',
            delta: -item.quantity,
            before,
            after: Math.max(0, before - item.quantity),
            note: `Refund ${order.orderNumber} (faulty)`,
            userId: who.id,
            userName: who.name,
            timestamp: now,
          });
        } else if (restock) {
          // Restock to inventory.
          const before = p.stock ?? 0;
          const after = before + item.quantity;
          await db.products.update(item.productId, { stock: after });
          await db.stockMovements.add({
            productId: item.productId,
            type: 'refund',
            delta: item.quantity,
            before,
            after,
            note: `Refund ${order.orderNumber}`,
            userId: who.id,
            userName: who.name,
            timestamp: now,
          });
        }
        // If not restocking and not faulty, item is simply gone (e.g. wrong item kept by customer).
      }

      // Build the refund record.
      const refundRecord: RefundRecord = {
        id: refundId,
        timestamp: now,
        byId: who.id,
        byName: who.name,
        reason,
        items: validatedItems,
        amount: totalRefundAmount,
        restock: reason !== 'Faulty' && restockByDefault,
      };

      // Append to order.refunds.
      const existingRefunds = order.refunds ?? [];
      const allRefunds: RefundRecord[] = [...existingRefunds, refundRecord];
      await db.orders.update(orderId, { refunds: allRefunds });

      // Update order status.
      const totalRefundedSoFar = allRefunds.reduce((s, r) => s + r.amount, 0);
      const fullyRefunded = Number((totalRefundedSoFar).toFixed(2)) >= order.totalAmount;
      const newStatus: 'Completed' | 'Partially refunded' | 'Refunded' = fullyRefunded
        ? 'Refunded'
        : 'Partially refunded';
      await db.orders.update(orderId, { status: newStatus });

      // Update customer totals.
      if (order.customerId != null) {
        const customer = await db.customers.get(order.customerId);
        if (customer) {
          await db.customers.update(order.customerId, {
            totalSpend: Math.max(0, Number((customer.totalSpend - totalRefundAmount).toFixed(2))),
            orderCount: fullyRefunded
              ? Math.max(0, (customer.orderCount ?? 0) - 1)
              : customer.orderCount ?? 0,
          });
        }
      }

      // Worker log.
      await db.workerLogs.add({
        workerId: who.id,
        workerName: who.name,
        actionType: 'ORDER_CANCELLED',
        description: `Refunded Order ${order.orderNumber} (${money(totalRefundAmount)}) · reason: ${reason} · by ${who.name}`,
        amount: totalRefundAmount,
        timestamp: now,
      });
    },
  );

  const updated = await db.orders.get(orderId);
  return { ok: true, order: updated, refundAmount: totalRefundAmount };
}
