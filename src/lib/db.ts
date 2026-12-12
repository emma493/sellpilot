import Dexie, { type Table } from 'dexie';
import { normalizeGhPhone } from './utils';

export type Role = 'Manager' | 'Worker';
export type ActionType = 'LOGIN' | 'SALE_COMPLETED' | 'CART_UPDATED' | 'ORDER_CANCELLED' | 'DISCOUNT_OVERRIDE';

export interface User {
  id?: number;
  email: string;
  passwordHash: string;
  salt: string;
  role: Role;
  fullName: string;
  avatar?: string;
  isActive: boolean;
  createdAt: string;
  lastLogin?: string;
}

export interface Supplier {
  id?: number;
  name: string;
  phone: string;
  address?: string;
  note?: string;
}

export interface Product {
  id?: number;
  name: string;
  brand: string;
  model: string;
  specs: string; // e.g. '8/256'
  color: string; // e.g. 'Silver'
  price: number;
  originalPrice: number;
  category: string; // Mobile, Grocery, Shoes, Funtiture, Electroic, Sports, Most Purchased
  stock: number;
  imageBlob?: Blob;
  imageUrl?: string; // remote CDN url (used for re-fetch / backup reference)
  isPopular: boolean;
  createdAt: string;
  ramGb?: number;
  storageGb?: number;
  rating?: number; // 0-5
  reviewCount?: number;
  /** Manager flag from the Image Audit page: this product's photo needs fixing. */
  imageFlag?: boolean;
  /** What the shop paid for the unit (undefined = not yet set, not zero). */
  costPrice?: number;
  /** Default 3. Stock at/below this triggers the low-stock bell. */
  lowStockThreshold?: number;
  /** Hidden from the catalog; filter in JS, never indexed in IDB. */
  isArchived?: boolean;
  /** True for phones: each unit gets a unique IMEI. */
  tracksImei?: boolean;
  /** Optional barcode/EAN for scanner lookup at the POS. */
  barcode?: string;
}

export interface CartLine {
  id?: number;
  productId: number;
  quantity: number;
  selectedSpecs: string;
  selectedColor: string;
  /** Per-line discount percent (0-90), grocery1-style. Optional for backwards compat. */
  discountPct?: number;
  /** Selected IMEIs for tracked products (one per unit). */
  imeis?: string[];
}

export interface ReceiptLine {
  productId: number;
  productName: string;
  quantity: number;
  unitPrice: number;
  discountPct: number;
  subtotal: number;
  imeis?: string[]; // IMEIs for tracked products
}

export interface LastReceipt {
  orderNumber: string;
  lines: ReceiptLine[];
  sub: number;
  disc: number;
  tax: number;
  total: number;
  tendered: number;
  change: number;
  pay: string;
  cashier: string;
  ts: string;
  payments?: Payment[];
}

export interface OrderItem {
  productId: number;
  productName: string;
  specs: string;
  color: string;
  quantity: number;
  unitPrice: number;
  unitCost?: number; // frozen at sale time
  subtotal: number;
  imeis?: string[]; // frozen at sale time, one per unit when tracksImei
}

export type OrderStatus = 'Completed' | 'Partially refunded' | 'Refunded' | 'Part-paid';

export type PaymentMethod = 'Cash' | 'MoMo' | 'Card' | 'Transfer' | 'Credit note';

export interface Payment {
  method: PaymentMethod;
  amount: number;
  network?: 'MTN' | 'Telecel' | 'AirtelTigo'; // MoMo only
  reference?: string; // MoMo transaction ID
  payerPhone?: string; // normalized +233…
  timestamp: string; // when the payment was recorded
  shiftId?: number; // the shift this payment was recorded in
}

export interface CheckoutInput {
  worker: { id: number; name: string; role: Role };
  saleDiscountPct: number;
  taxPct: number;
  payments: Payment[];
  customer?: { name?: string; phone?: string };
  exchangeOf?: string; // orderNumber this order was exchanged from
}

export interface RefundRecord {
  id: string;
  timestamp: string;
  byId: number;
  byName: string;
  reason: string;
  items: { productId: number; quantity: number; amount: number; imeis?: string[] }[];
  amount: number;
  restock: boolean; // false when reason is Faulty
}

export interface Order {
  id?: number;
  orderNumber: string;
  workerId: number;
  workerName: string;
  customerId?: number;
  customerName?: string;
  customerPhone?: string;
  items: OrderItem[];
  subtotal: number;
  discount: number;
  totalAmount: number;
  paymentMethod: string;
  paymentBreakdown?: Record<string, number>; // e.g. { Cash: 1000, MoMo: 500 }
  payments?: Payment[]; // full split-payment list
  status: OrderStatus;
  timestamp: string;
  refundReason?: string;
  refundedAt?: string;
  refundedBy?: string;
  refunds?: RefundRecord[]; // history of partial/full refunds on this order
  exchangeOf?: string; // orderNumber this order was exchanged from
  saleType: 'Normal' | 'Layaway' | 'Credit'; // sale type: normal, layaway deposit, credit
  dueDate?: string; // for Credit sales: when balance must be paid by
}

export interface WorkerLog {
  id?: number;
  workerId: number;
  workerName: string;
  actionType: ActionType;
  description: string;
  amount?: number;
  timestamp: string;
}

export interface AuditEntry {
  id?: number;
  timestamp: string;
  userId: number;
  userName: string;
  entity: 'product' | 'order' | 'customer' | 'shift' | 'settings';
  entityId: number | string;
  action: string;
  field?: string;
  oldValue?: string;
  newValue?: string;
}

export interface Shift {
  id?: number;
  workerId: number;
  workerName: string;
  openedAt: string;
  openingFloat: number;
  closedAt?: string;
  countedCash?: number;
  expectedCash?: number;
  variance?: number;
  totalsByMethod?: Record<string, number>;
  note?: string;
  status: 'Open' | 'Closed';
}

export interface Expense {
  id?: number;
  date: string;
  amount: number;
  category: 'Rent' | 'Transport' | 'Airtime and data' | 'Salaries' | 'Utilities' | 'Repairs' | 'Stock' | 'Other';
  paidFrom: 'Till' | 'MoMo' | 'Bank' | 'Owner';
  note?: string;
  shiftId?: number;
  userId: number;
  userName: string;
}

export interface PurchaseOrderLine {
  productId: number;
  quantity: number;
  unitCost: number;
  received: number;
}

export interface PurchaseOrder {
  id?: number;
  poNumber: string;
  supplierId: number;
  status: 'Draft' | 'Ordered' | 'Partly received' | 'Received' | 'Cancelled';
  lines: PurchaseOrderLine[];
  paidAmount: number;
  createdAt: string;
  expectedAt?: string;
  note?: string;
}

export interface StockMovement {
  id?: number;
  productId: number;
  type: 'restock' | 'correction' | 'damaged' | 'sale' | 'refund';
  delta: number; // positive = stock in, negative = stock out
  before: number;
  after: number;
  note?: string;
  orderNumber?: string;
  userId: number;
  userName: string;
  timestamp: string;
}

export interface Serial {
  id?: number;
  imei: string;
  productId: number;
  status: 'in_stock' | 'sold' | 'faulty';
  orderNumber?: string;
  addedAt: string;
  soldAt?: string;
}

export interface HeldCartLine {
  productId: number;
  productName: string;
  specs: string;
  color: string;
  quantity: number;
  unitPrice: number;
  unitCost?: number;
  subtotal: number;
  discountPct?: number;
  imeis?: string[];
}

export interface HeldCart {
  id?: number;
  workerId: number;
  workerName: string;
  label?: string; // short user-friendly name for this hold
  customerName?: string;
  customerPhone?: string;
  saleDiscountPct: number;
  taxPct: number;
  lines: HeldCartLine[];
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  heldAt: string; // ISO timestamp when the cart was held
  updatedAt: string;
}

export interface Customer {
  id?: number;
  name: string;
  phone: string;
  email?: string;
  totalSpend: number;
  orderCount: number;
  lastPurchase?: string;
  createdAt: string;
}

export interface Setting {
  id?: number;
  key: string;
  value: string;
}

export class SellPilotDB extends Dexie {
  users!: Table<User, number>;
  products!: Table<Product, number>;
  cart!: Table<CartLine, number>;
  orders!: Table<Order, number>;
  workerLogs!: Table<WorkerLog, number>;
  customers!: Table<Customer, number>;
  settings!: Table<Setting, number>;
  stockMovements!: Table<StockMovement, number>;
  serials!: Table<Serial, number>;
  heldCarts!: Table<HeldCart, number>;

  constructor() {
    super('SellPilotDB');
    this.version(1).stores({
      users: '++id, &email, role, isActive, createdAt',
      products: '++id, name, brand, category, price, stock',
      cart: '++id, productId',
      orders: '++id, orderNumber, workerId, customerId, customerName, customerPhone, timestamp, status',
      workerLogs: '++id, workerId, timestamp, actionType',
      customers: '++id, name, phone',
      settings: '++id, &key',
    });
    // v2: filterable spec fields (no index change). Backfills legacy rows.
    this.version(2)
      .stores({
        users: '++id, &email, role, isActive, createdAt',
        products: '++id, name, brand, category, price, stock',
        cart: '++id, productId',
        orders: '++id, orderNumber, workerId, customerId, customerName, customerPhone, timestamp, status',
        workerLogs: '++id, workerId, timestamp, actionType',
        customers: '++id, name, phone',
        settings: '++id, &key',
      })
      .upgrade((tx) =>
        tx
          .table('products')
          .toCollection()
          .modify((p: Record<string, unknown>) => {
            if (p['ramGb'] == null || p['storageGb'] == null) {
              const m = /(\d+)\s*\/\s*(\d+)/.exec(String(p['specs'] ?? ''));
              if (m) {
                if (p['ramGb'] == null) p['ramGb'] = Number(m[1]);
                if (p['storageGb'] == null) p['storageGb'] = Number(m[2]);
              }
            }
            if (p['rating'] == null) p['rating'] = 4.2;
            if (p['reviewCount'] == null) p['reviewCount'] = 0;
          }),
      );

    // v3: customer lifetime totals (totalSpend, orderCount, lastPurchase) and
    // backfill from existing non-refunded orders so old data heals itself.
    this.version(3)
      .stores({
        users: '++id, &email, role, isActive, createdAt',
        products: '++id, name, brand, category, price, stock',
        cart: '++id, productId',
        orders: '++id, orderNumber, workerId, customerId, customerName, customerPhone, timestamp, status',
        workerLogs: '++id, workerId, timestamp, actionType',
        customers: '++id, name, phone',
        settings: '++id, &key',
      })
      .upgrade(async (tx) => {
        const customers = await tx.table('customers').toArray();
        const orders = await tx.table('orders').toArray();

        const aggByCustomer = new Map<number, { totalSpend: number; orderCount: number; lastPurchase: string }>();
        for (const order of orders) {
          if (order.status === 'Refunded') continue;
          if (!order.customerId) continue;
          const cur = aggByCustomer.get(order.customerId) || {
            totalSpend: 0,
            orderCount: 0,
            lastPurchase: '',
          };
          cur.totalSpend = Number((cur.totalSpend + order.totalAmount).toFixed(2));
          cur.orderCount += 1;
          if (!cur.lastPurchase || order.timestamp > cur.lastPurchase) {
            cur.lastPurchase = order.timestamp;
          }
          aggByCustomer.set(order.customerId, cur);
        }

        for (const c of customers) {
          const agg = aggByCustomer.get(c.id!);
          if (agg) {
            await tx.table('customers').update(c.id!, {
              totalSpend: agg.totalSpend,
              orderCount: agg.orderCount,
              lastPurchase: agg.lastPurchase,
            });
          } else {
            await tx.table('customers').update(c.id!, {
              totalSpend: 0,
              orderCount: 0,
              lastPurchase: undefined,
            });
          }
        }

        // Normalise every stored phone to canonical 0XXXXXXXXX form.
        for (const c of customers) {
          const normalized = c.phone ? normalizeGhPhone(c.phone) : c.phone;
          if (normalized !== c.phone) {
            await tx.table('customers').update(c.id!, { phone: normalized });
          }
        }
        for (const o of orders) {
          const normalized = o.customerPhone ? normalizeGhPhone(o.customerPhone) : o.customerPhone;
          if (normalized !== o.customerPhone) {
            await tx.table('orders').update(o.id!, { customerPhone: normalized });
          }
        }
      });

    // v4: refund audit fields on orders + stock movement audit log + IMEI serials.
    this.version(4)
      .stores({
        users: '++id, &email, role, isActive, createdAt',
        products: '++id, name, brand, category, price, stock',
        cart: '++id, productId',
        orders: '++id, orderNumber, workerId, customerId, customerName, customerPhone, timestamp, status',
        workerLogs: '++id, workerId, timestamp, actionType',
        customers: '++id, name, phone',
        settings: '++id, &key',
        stockMovements: '++id, productId, type, timestamp',
        serials: '&imei, productId, status',
      })
      .upgrade(async (tx) => {
        // Refund audit fields: backfill existing orders with undefined.
        const orders = await tx.table('orders').toArray();
        for (const o of orders) {
          await tx.table('orders').update(o.id!, {
            refundReason: undefined,
            refundedAt: undefined,
            refundedBy: undefined,
          });
        }

        // Set lowStockThreshold = 3 and tracksImei = true for phone categories.
        // costPrice is left undefined (unknown, not zero) until the manager sets it.
        const products = await tx.table('products').toArray();
        for (const p of products) {
          const updates: Record<string, unknown> = {};
          if (p.lowStockThreshold == null) updates.lowStockThreshold = 3;
          if (p.tracksImei == null && p.category === 'Mobile') updates.tracksImei = true;
          if (Object.keys(updates).length > 0) {
            await tx.table('products').update(p.id!, updates);
          }
        }
      });

    // v5: Phase 3 — split payments (paymentBreakdown on orders) + held carts.
    // Schema established here; heldCarts table used by Phase 3 held-cart feature.
    this.version(5)
      .stores({
        users: '++id, &email, role, isActive, createdAt',
        products: '++id, name, brand, category, price, stock, barcode',
        cart: '++id, productId',
        orders: '++id, orderNumber, workerId, customerId, customerName, customerPhone, timestamp, status',
        workerLogs: '++id, workerId, timestamp, actionType',
        customers: '++id, name, phone',
        settings: '++id, &key',
        stockMovements: '++id, productId, type, timestamp',
        serials: '&imei, productId, status',
        heldCarts: '++id, heldAt, workerId',
      })
      .upgrade(async (tx) => {
        // Backfill paymentBreakdown, payments, and refunds on existing orders from paymentMethod.
        const orders = await tx.table('orders').toArray();
        for (const o of orders) {
          await tx.table('orders').update(o.id!, {
            paymentBreakdown: { [o.paymentMethod]: o.totalAmount },
            payments: [{ method: o.paymentMethod as PaymentMethod, amount: o.totalAmount }],
            refunds: [],
          });
        }
      });
      // v6: Money & business operations — shifts + drawer reconciliation + customer owes.
      this.version(6)
        .stores({
          users: '++id, &email, role, isActive, createdAt',
          products: '++id, name, brand, category, price, stock, barcode',
          cart: '++id, productId',
          orders: '++id, orderNumber, workerId, customerId, customerName, customerPhone, timestamp, status',
          workerLogs: '++id, workerId, timestamp, actionType',
          customers: '++id, name, phone, owes',
          settings: '++id, &key',
          stockMovements: '++id, productId, type, timestamp',
          serials: '&imei, productId, status',
          heldCarts: '++id, heldAt, workerId',
          shifts: '++id, workerId, status, openedAt, closingFloat',
          suppliers: '++id, name, phone',
          purchaseOrders: '++id, poNumber, supplierId, status',
          auditLog: '++id, entity, entityId, timestamp, userId',
        })
        .upgrade(async (tx) => {
          // Backfill owes on customers from their unpaid/partial orders.
          const orders = await tx.table('orders').toArray();
          const customers = await tx.table('customers').toArray();
          const customerMap = new Map<number, { id: number; name: string; phone: string; owes: number }>();
          for (const c of customers) {
            customerMap.set(c.id!, { id: c.id!, name: c.name, phone: c.phone, owes: 0 });
          }
          for (const o of orders) {
            if (o.status === 'Refunded' || !o.customerId) continue;
            const cust = customerMap.get(o.customerId!);
            if (cust) {
              // If order paymentMethod is Cash and not fully covered by payments, customer owes the difference.
              const paid = (o.payments ?? []).reduce((sum: number, p: { amount: number }) => sum + p.amount, 0);
              const owed = Math.max(0, o.totalAmount - paid);
              // Accumulate per customer.
              cust.owes = Number((cust.owes + owed).toFixed(2));
              await tx.table('customers').update(cust.id, { owes: cust.owes });
            }
          }
          // Also ensure every customer row has the owes column (new in v6).
          for (const c of customers) {
            if (c.owes === undefined) {
              await tx.table('customers').update(c.id!, { owes: 0 });
            }
          }
          // Backfill shifts: one open shift per worker from existing orders' timestamps.
          const allWorkers = await tx.table('users').where('role').equals('Worker').toArray();
          const existingShiftIds = new Set<number>();
          const shifts = await tx.table('shifts').toArray();
          for (const s of shifts) {
            existingShiftIds.add(s.id!);
          }
          for (const w of allWorkers) {
            // Find the earliest open order for this worker to seed their first shift.
            const workerOrders = await tx.table('orders')
              .where('workerId')
              .equals(w.id)
              .filter((o) => o.status !== 'Refunded')
              .toArray();
            const sorted = workerOrders.sort((a, b) => (a.timestamp ?? '').localeCompare(b.timestamp ?? ''));
            const firstOrder = sorted.length > 0 ? sorted[0] : undefined;
            if (firstOrder && !existingShiftIds.has(w.id)) {
              await tx.table('shifts').add({
                id: w.id, // use worker id as shift id for simplicity
                workerId: w.id,
                workerName: w.fullName,
                openedAt: firstOrder.timestamp,
                status: 'Open',
                openingFloat: 0,
              });
            }
          }
        });
      // v7: Installments, layaway and customer credit.
      this.version(7)
        .stores({
          users: '++id, &email, role, isActive, createdAt',
          products: '++id, name, brand, category, price, stock, barcode',
          cart: '++id, productId',
          orders: '++id, orderNumber, workerId, customerId, customerName, customerPhone, timestamp, status',
          workerLogs: '++id, workerId, timestamp, actionType',
          customers: '++id, name, phone, creditLimit',
          settings: '++id, &key',
          stockMovements: '++id, productId, type, timestamp',
          serials: '&imei, productId, status',
          heldCarts: '++id, heldAt, workerId',
          shifts: '++id, workerId, status, openedAt, closingFloat',
          suppliers: '++id, name, phone',
          purchaseOrders: '++id, poNumber, supplierId, status',
          auditLog: '++id, entity, entityId, timestamp, userId',
        })
        .upgrade(async (tx) => {
          // Backfill saleType on existing orders: default to 'Normal'.
          const orders = await tx.table('orders').toArray();
          for (const o of orders) {
            if (!o.saleType) {
              await tx.table('orders').update(o.id!, { saleType: 'Normal' });
            }
          }
          // Backfill creditLimit on customers (default 0 = no credit).
          const customers = await tx.table('customers').toArray();
          for (const c of customers) {
            if (c.creditLimit === undefined) {
              await tx.table('customers').update(c.id!, { creditLimit: 0 });
            }
          }
          // Set minimum layaway deposit percent (default 30) in settings.
          const depositSettings = await db.settings.where('key').equals('layawayMinDeposit').first();
          if (!depositSettings) {
            await db.settings.add({ key: 'layawayMinDeposit', value: '30' });
          }
        });
  }
}

export const db = new SellPilotDB();
