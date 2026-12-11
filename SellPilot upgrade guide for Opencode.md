# SellPilot upgrade guide for AI Studio

Dec 11, 2026 · @Emmanuel

This guide tells AI Studio, phase by phase, exactly which SellPilot files to open, what to change and how to prove each change works, so the shop app grows from a demo into software a Ghanaian phone shop can trust with real money.

## How to work with AI Studio

Treat AI Studio like a fast contractor with a short memory: it builds well when you hand it one small room at a time with the blueprint open, and it makes a mess when you say "renovate the house." Everything below is written so you can paste one phase, or even one bullet, at a time.

**The loop for every change**

1. Paste the project (or only the files named in that step) into the chat.
2. Paste the master prompt below, then the one bullet you want done.
3. Ask for a short plan first: which files change, which are new, whether the database version changes.
4. Let it write the code, then run `npm run lint` and `npm run build` (the build runs `tsc -b`, so type errors surface immediately).
5. Walk the "prove it works" check listed under the step, by hand, in the browser.
6. Only then move to the next bullet. Never stack three unfinished changes.

**Master prompt (paste this first, every session)**

```text
You are working on SellPilot, an offline-first phone-shop POS.
Stack: React 19, TypeScript, Vite, Tailwind 3, Dexie (IndexedDB), react-router (HashRouter), sonner toasts, lucide-react icons, recharts.
Currency is Ghana cedis (GHS). Roles: Manager and Worker.

Rules:
- Change only what I ask. Do not reformat unrelated code.
- Reuse existing helpers: cn() and money() from src/lib/utils.ts, toast from sonner, components from src/components/ui.tsx.
- Match the existing look: rounded-[20px] cards, shadow-soft, brand-600 orange, h-11 rounded-full buttons.
- Any change to a stored shape needs a NEW Dexie version in src/lib/db.ts with an upgrade() that backfills old rows. Never edit version(1) or version(2).
- Any write that touches more than one table must run inside db.transaction('rw', ...).
- Never edit dist/. It is build output.
- Return complete changed files, not fragments.
- After the code, list the manual steps I should click through to prove it works.
```

**Rules of thumb that save hours**

- Money is the dangerous part. Anything that changes stock, spend or order totals must live in `src/lib/cartOps.ts` (or a sibling file in `src/lib/`), never inside a component.
- Ask for the plan before the code. If the plan names a table or field that does not exist, stop and fix the plan.
- When something breaks, paste the exact error and the one file involved, not the whole project.

## What the app is today

SellPilot is a React and Dexie app: every product, order and customer lives in the browser's IndexedDB, and one file, `cartOps.ts`, holds the money logic. Knowing which file owns what tells AI Studio where each fix lands.

| File | What it owns | Why it matters for the roadmap |
| --- | --- | --- |
| `src/lib/db.ts` | Dexie schema (currently version 2), all TypeScript types | Every new field or table needs a new version here |
| `src/lib/cartOps.ts` | `totalsFor`, `addToCart`, `checkout` | Phases 1, 3 and 4 all change `checkout` |
| `src/features/pos/WorkerPOS.tsx` | The selling screen, builds the receipt snapshot | Duplicates the total maths that `checkout` also does |
| `src/features/pos/CheckoutModal.tsx` | Payment method, tendered, customer name and phone | Gets MoMo, split payments, validation |
| `src/features/pos/ReceiptModal.tsx` | The `#thermal-receipt` block and the Print button | Print fix, IMEI lines, shop footer |
| `src/features/orders/Orders.tsx` | Order list, `refund()` with `confirm()` | Refund modal, partial refunds, customer reversal |
| `src/features/customers/Customers.tsx` | Directory, add form, spend badges | Reads `totalSpend` and `orderCount` that nothing updates |
| `src/features/products/Products.tsx` | Manager catalog, a read-only grid | The "Add New Product" button does nothing |
| `public/sw.js` | Offline cache | Cache-first, so updates never arrive |
| `src/lib/crypto.ts` and `seed.ts` | SHA-256 hashing, seeded `manager@example.com` / `admin123` | Phase 6 security |

**Bugs I found by reading the code**

- `checkout()` creates a customer with `totalSpend: 0, orderCount: 0` and never updates either, so the Customers page badges stay at zero forever.
- Customers are matched with `db.customers.where('name').equals(...)`, so two different "John"s become one person and the same person under two spellings becomes two.
- The customer is created *outside* the `db.transaction(...)` block. If the sale then fails, you keep an orphan customer.
- `nextOrderNumber(await db.orders.count())` builds order numbers from a row count, which can repeat after a restore or a deleted row.
- `sw.js` lists `manifest.webmanifest` in `cache.addAll`, but that file does not exist. `addAll` is all-or-nothing, so the failure is swallowed by `.catch` and **nothing** gets pre-cached. The fetch handler is cache-first, so once a file is cached it never refreshes.
- There is no `@media print` rule anywhere, so both Print buttons (`ReceiptModal` and the order list) call `window.print()` on the entire page.
- The Bell and Heart buttons in `Layout.tsx` have no `onClick`. The heart on `ProductCard.tsx` only flips local state and forgets it on refresh.
- `OrderStatus` includes `'Pending'`, and `Orders.tsx` has a Pending tab, but no code path ever creates a pending order.
- Cash `tendered` is typed as a plain number with `min={0}` only in HTML, which the checkout function never re-checks for negatives or `NaN`.

## Phase 1: Fix what is broken (about 1 day)

Imagine the shop closes tonight and the owner opens Customers: every buyer shows GH₵0 and 0 orders, and the receipt printer spits out the whole screen. These ten fixes make the numbers true before anything new is built. Do them in the order below, and add **one** Dexie `version(3)` for the whole phase.

### 1. Customer totals at checkout, reversed on refund

Today `checkout()` writes the order but never touches the customer. Move the customer lookup *inside* the transaction and update it there.

- In `cartOps.ts`, `db.customers is already in the transaction list, so i`nside it, after `db.orders.add`, do `totalSpend += roundedTotal`, `orderCount += 1`, `lastPurchase = now`.
- In `Orders.tsx` `refund()`, add `db.customers` to the transaction and do the reverse: `totalSpend = max(0, totalSpend - o.totalAmount)`, `orderCount = max(0, orderCount - 1)`.
- In the new `version(3).upgrade()`, recompute every customer from the existing non-refunded orders, so old data heals itself.
- **Prove it:** sell GH₵500 to a customer, see GH₵500 and 1 order on Customers; refund it, see 0 and 0.

### 2. Match customers by phone, not by name

Phone is the real identity in a Ghanaian shop. Add `normalizeGhPhone()` to `utils.ts` (see fix 6), then in `checkout()` replace `where('name').equals(name)` with `where('phone').equals(normalizedPhone)`.

- Found by phone: reuse that customer, and only fill the name if it was blank.
- No phone given: record the sale as a walk-in (no `customerId`). Do not create a nameless-phone customer.
- In the same `upgrade()`, normalize every stored `customers.phone` and `orders.customerPhone`.
- **Prove it:** sell twice using `024 123 4567` then `+233241234567`. You get one customer with 2 orders.

### 3. Make the app installable

Create `public/manifest.webmanifest` and link it in `index.html`.

```json
{
  "name": "SellPilot",
  "short_name": "SellPilot",
  "start_url": "./",
  "scope": "./",
  "display": "standalone",
  "background_color": "#FFFFFF",
  "theme_color": "#FF4D00",
  "icons": [
    { "src": "icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any maskable" }
  ]
}
```

- In `index.html` `<head>` add `<link rel="manifest" href="manifest.webmanifest" />` and `<meta name="theme-color" content="#FF4D00" />`. Use relative paths because the app uses `HashRouter`.
- Export `icon-192.png` and `icon-512.png` from `favicon.svg` into `public/`. Chrome wants PNGs to offer the Install button.
- **Prove it:** Chrome DevTools, Application, Manifest shows no errors and "Install" appears in the address bar.

### 4. Service worker that stops serving stale code

The current worker is cache-first for everything, so a new deploy never reaches a shop that already opened the app. Rewrite `public/sw.js` with three rules:

- Navigations (`request.mode === 'navigate'`): **network first**, fall back to cached `index.html` when offline.
- Files under `/assets/` (Vite hashes their names): **cache first**, because a new build means a new filename.
- Everything else: **stale-while-revalidate**, serve the cached copy now and refresh it in the background.
- Remove `self.skipWaiting()` from `install`. Instead listen for `message` with `{ type: 'SKIP_WAITING' }`. Bump `CACHE` to `sellpilot-v2`, and cache each core file separately so one missing file cannot cancel the lot.
- In `App.tsx`, after `register('sw.js')`, watch `reg.onupdatefound`. When the new worker reaches `installed`, show a sonner toast: **"Update available"** with a **Reload** button that posts `SKIP_WAITING` and reloads on `controllerchange`.
- **Prove it:** change any text, rebuild, reload once. The toast appears. Click Reload and the new text shows.

### 5. Print only the receipt

Add this to `src/index.css`, and make the Orders page Print button open the receipt first.

```css
@media print {
  @page { size: 80mm auto; margin: 0; }
  body * { visibility: hidden !important; }
  #thermal-receipt, #thermal-receipt * { visibility: visible !important; }
  #thermal-receipt { position: absolute; left: 0; top: 0; width: 80mm; max-width: none; }
}
```

- Extract the receipt markup from `ReceiptModal.tsx` into a `ReceiptView` component, and add `orderToReceipt(order)` so `Orders.tsx` can reuse it. The Printer icon then opens the receipt modal and calls `window.print()` after it renders.
- **Prove it:** Print Preview shows one narrow receipt and nothing else.

### 6. Ghana phone format and validation

```ts
export function normalizeGhPhone(raw: string): string | null {
  const d = raw.replace(/[\s()-]/g, '');
  const m = /^(?:\+233|233|0)(\d{9})$/.exec(d);
  return m ? `+233${m[1]}` : null;
}
```

- Change both placeholders (`CheckoutModal.tsx` and `Customers.tsx`) to `+233 24 123 4567`.
- Validate on blur and again in `checkout()`. A non-empty but invalid number blocks the sale with a clear toast; an empty one is allowed (walk-in).
- Always store the normalized form.

### 7. Stricter checkout validation

In `checkout()` before anything is written, reject: tendered that is `NaN`, negative or infinite; a total of 0 or less; line quantities that are not whole numbers of 1 or more; tax outside 0 to 100. In `CheckoutModal.tsx`, clamp the Tendered input with `Math.max(0, …)` and disable **Complete sale** until the form is valid. Return `{ ok: false, error }` so the toast shows the reason.

### 8. Pending status: remove it

Nothing ever creates a pending order, so the tab is a lie. Remove `'Pending'` from the `TABS` array in `Orders.tsx` and from `OrderStatus` in `db.ts`. Phase 3 brings held carts and Phase 4 brings part-paid layaway, and each of those gets its own honest status when it exists.

### 9. Dead Bell and Wishlist buttons

- Delete the Wishlist button in `Layout.tsx` and the heart in `ProductCard.tsx`. A POS has no wishlist.
- Wire the Bell for managers as a dropdown of low-stock products (stock 5 or less for now, per-product thresholds arrive in Phase 2), with a red count badge. Workers do not see the Bell.

### 10. Refund modal instead of `confirm()`

Build a `RefundModal` in `src/components/ui.tsx`: it shows the order number, items and total, a **Reason** dropdown (Customer returned, Faulty, Wrong item, Other), a red **Refund GH₵…** button that disables while busy, closes on Escape and on backdrop click. Save `refundReason`, `refundedAt` and `refundedBy` on the order and write them into the `workerLogs` description.

**Phase 1 done when:** `npm run lint` and `npm run build` pass, and a sale then a refund leaves stock, customer totals and the dashboard exactly where they started.

## Phase 2: Product and stock management (2 to 3 days)

Today the catalog is a glass cabinet: the manager can look but not touch, because the **Add New Product** button on `Products.tsx` has no handler, and stock only ever moves when a sale or refund happens. This phase hands the manager the keys and, just as important, writes down every time a number changes. Use one `version(4)` for the whole phase.

### Step 0: stop the seed from undoing edits

This is the trap that will silently eat every edit in this phase. `ensureCatalog()` in `src/lib/seed.ts` runs on every app start and, for each seeded phone, overwrites `price`, `originalPrice`, `specs`, `category` and more by matching on `name`. Edit a price, reload, and it snaps back. Rename a phone and the original comes back as a duplicate. Archive one and it returns.

- Add a settings row `catalogSeeded = '1'`. Run `ensureCatalog()` only when that row is missing (first install), then set it.
- Keep the part that only *fills missing image blobs*, but never write price, name, specs or category again.
- **Prove it:** change a price, reload twice, the price stays.

### The new data shapes (`db.ts`)

```ts
// add to Product
costPrice?: number;          // what the shop paid
lowStockThreshold?: number;  // default 3
isArchived?: boolean;        // never index booleans in IndexedDB; filter in JS
tracksImei?: boolean;        // true for phones

// add to OrderItem (frozen at sale time, so later cost changes never rewrite history)
unitCost?: number;
imeis?: string[];

// two new tables
export interface StockMovement {
  id?: number; productId: number;
  type: 'restock' | 'correction' | 'damaged' | 'sale' | 'refund';
  delta: number; before: number; after: number;
  note?: string; orderNumber?: string;
  userId: number; userName: string; timestamp: string;
}
export interface Serial {
  id?: number; imei: string; productId: number;
  status: 'in_stock' | 'sold'; orderNumber?: string; addedAt: string; soldAt?: string;
}
// version(4).stores({ ...existing, stockMovements: '++id, productId, type, timestamp', serials: '&imei, productId, status' })
```

In `upgrade()`, set `lowStockThreshold = 3` and `tracksImei = true` for phone categories, leave `costPrice` undefined, and show a **"Set cost price"** banner until the manager fills it. Profit reports (Phase 5) must treat a missing cost as unknown, not zero.

### 1. Add, edit, archive products with image upload

- Build `ProductForm.tsx` inside the existing `SlideOver` from `ui.tsx`: name, brand, model, specs (with RAM and storage numbers so the filters keep working), colour, category, selling price, original price, cost price, threshold, tracks-IMEI switch.
- Wire the **Add New Product** button, and add Edit and Archive buttons on each manager card in `Products.tsx`.
- Image upload: a file input, then draw to a canvas at 600px wide, `toBlob('image/jpeg', 0.8)`, save it to `imageBlob` and clear `imageUrl`. Cards already render from `imageBlob`, so nothing else changes.
- **Archive, do not delete.** Orders, stock history and IMEIs point at the product, so the default action sets `isArchived = true`. Offer a true delete only when the product has no orders and no movements. Hide archived products in `WorkerPOS.tsx` and `useProductFilters.ts`, and give the manager a "Show archived" toggle.
- **Prove it:** add a phone with a photo, sell it as a worker, archive it, confirm it vanishes from the POS but its old orders still read correctly.

### 2. Stock adjustment with a history log

Create `src/lib/stockOps.ts` with one function every stock change must go through:

```ts
export async function adjustStock(
  productId: number, delta: number,
  type: StockMovement['type'], note: string, who: { id: number; name: string },
) {
  await db.transaction('rw', db.products, db.stockMovements, async () => {
    const p = await db.products.get(productId);
    if (!p) throw new Error('Product not found');
    const after = (p.stock ?? 0) + delta;
    if (after < 0) throw new Error('Stock cannot go below zero');
    await db.products.update(productId, { stock: after });
    await db.stockMovements.add({ productId, type, delta, before: p.stock ?? 0, after,
      note, userId: who.id, userName: who.name, timestamp: new Date().toISOString() });
  });
}
```

- A **Stock** drawer on each product card: pick Restock, Correction or Damaged, enter a quantity and a note (required for Correction and Damaged), and see the history list below.
- Make `checkout()` and `refund()` write `sale` and `refund` movements too, so the log is complete and the sum of deltas always equals current stock.
- **Prove it:** restock 5, mark 1 damaged, sell 2. The history shows +5, -1, -2 and the stock number matches the last `after`.

### 3. Cost price and low-stock threshold in use

- Snapshot `unitCost: p.costPrice` into each `OrderItem` inside `checkout()`.
- `ProductCard.tsx` shows an amber **Low** badge when `stock <= lowStockThreshold`, and the Phase 1 Bell reads the same rule.

### 4. IMEI and serial tracking

For a phone shop this is what separates a record from a receipt.

```ts
export function isValidImei(v: string): boolean {
  if (!/^\d{15}$/.test(v)) return false;
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    let d = Number(v[i]);
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}
```

- **Receiving:** for a `tracksImei` product, the Restock drawer takes one IMEI per line (or scanned), validates each with `isValidImei`, rejects duplicates against the unique `imei` index, and adds one `serials` row per phone. Stock becomes the count of `in_stock` serials.
- **Selling:** add `imeis?: string[]` to `CartLine`. In the cart, a tracked line shows an "Select IMEI" picker listing in-stock serials, and **Checkout is blocked until the number of chosen IMEIs equals the quantity.**
- **At checkout:** inside the transaction mark each serial `sold` with the order number, and store `imeis` on the `OrderItem`.
- **Receipt:** print `IMEI: 356938035643809` under the product line in `ReceiptView`. **Refund** flips the serial back to `in_stock`.
- **Prove it:** try to sell the same IMEI twice. The second attempt cannot find it in the picker.

**Phase 2 done when:** every stock number on screen can be explained by a row in the history log.

## Phase 3: Smarter selling (3 to 4 days)

Picture a Saturday queue: one customer pays GH₵1,000 in cash and the rest by MoMo, another gets called away mid-sale, a third returns one of two phones, and every cashier is scanning IMEI stickers. The current checkout handles exactly one payment method and one uninterrupted sale. This phase teaches it the real rhythm of the shop. Use one `version(5)`.

### Step 0: tidy `checkout()` before adding to it

`checkout()` takes eight positional arguments (`workerId, workerName, paymentMethod, saleDiscountPct, taxPct, tendered, customerName, customerPhone`). Every feature below adds more, so first turn it into one object, and make it return the saved order.

```ts
export interface CheckoutInput {
  worker: { id: number; name: string; role: Role };
  saleDiscountPct: number;
  taxPct: number;
  payments: Payment[];
  customer?: { name?: string; phone?: string };
}
export async function checkout(input: CheckoutInput):
  Promise<{ ok: true; order: Order } | { ok: false; error: string }>
```

Then delete the duplicate total maths in `WorkerPOS.handleCompleteSale()`. The receipt is built from the returned `order` with `orderToReceipt()` from Phase 1, so what prints is always what was saved.

### 1 and 2. Mobile Money and split payments (one design)

Treat "MoMo" and "split" as the same feature: an order carries a **list** of payments.

```ts
export interface Payment {
  method: 'Cash' | 'MoMo' | 'Card' | 'Transfer';
  amount: number;
  network?: 'MTN' | 'Telecel' | 'AirtelTigo'; // MoMo only
  reference?: string;                         // MoMo transaction ID
  payerPhone?: string;                        // normalized +233…
}
// Order gets:  payments: Payment[]   (keep paymentMethod as a label like "Cash + MoMo")
```

- In `CheckoutModal.tsx` replace the three big buttons with a payment list. Each row is a method picker plus an amount. A running **Remaining** chip shows `total - sum(payments)`, and **Add payment** pre-fills the remaining amount.
- A MoMo row also asks for the network and the transaction reference (the cashier reads it from the SMS). The reference is required, and the payer number goes through `normalizeGhPhone`.
- Rules enforced in `checkout()`, not only in the UI: payments must sum to at least the total; only the **Cash** row may exceed what is owed (that excess is the change); every amount is greater than 0.
- `upgrade()`: for every old order set `payments = [{ method: paymentMethod, amount: totalAmount }]`.
- Show every payment line on the receipt and in the order detail.
- This is a manual confirmation flow: the shop confirms the money on their own phone. A real MoMo API belongs to Phase 6 when there is a backend.
- **Prove it:** total GH₵1,200, pay GH₵700 cash plus GH₵500 MoMo with a reference. Try again with the MoMo reference blank and with only GH₵600 paid; both must be blocked.

### 3. Hold and resume carts

A held cart is a parked sale, not an order. Add a `heldCarts` table (`'++id, heldAt, workerId'`) storing the cart lines, sale discount, tax, customer name and phone, a short label, and who held it.

- Note that the live `db.cart` table has no `workerId`, so two cashiers on one tablet share one cart. Holding is also the clean fix: **Hold** copies the lines into `heldCarts` and clears `db.cart`.
- A **Held (n)** button in `CartPanel.tsx` opens a list. **Resume** is allowed only if the current cart is empty, or after asking to swap.
- Holding does not reserve stock, so re-check stock when resuming and show which lines are no longer available.
- Warn on logout when held carts exist. Auto-delete holds older than 24 hours.

### 4. Barcode and IMEI scan in the search box

USB and Bluetooth scanners behave like a keyboard that types digits then presses Enter, so no scanner library is needed.

- In `WorkerPOS.tsx`, add `onKeyDown` to the `SearchInput`. On Enter, run the text through `resolveScan()`:
  - 15 digits passing `isValidImei` and found as an `in_stock` serial: add that product to the cart **with that IMEI already selected**.
  - 8 to 14 digits: match a new optional `Product.barcode` field (add it with an index in `version(5)`).
  - Anything else: treat it as normal search text.
- Unknown code gives a red toast; a hit gives a success toast and clears the box, ready for the next scan.
- Optional later: a camera button using the browser `BarcodeDetector` API where supported.

### 5. Partial refunds and exchanges

Today a refund is all or nothing. Model refunds as their own records.

```ts
export interface RefundRecord {
  id: string; timestamp: string; byId: number; byName: string; reason: string;
  items: { productId: number; quantity: number; amount: number; imeis?: string[] }[];
  amount: number; restock: boolean; // false when the reason is Faulty
}
// Order gets: refunds?: RefundRecord[]   and status: 'Completed' | 'Partially refunded' | 'Refunded'
```

- The refund modal from Phase 1 now lists each item with a quantity stepper capped at *sold minus already refunded*.
- Refund value per unit: `subtotal / quantity * (totalAmount / sum of item subtotals)`, which spreads the sale discount and tax fairly. Round once, at the end.
- Returned items go back to stock with a `refund` movement. If the reason is **Faulty**, record a `damaged` movement instead and do not restock. Returned IMEIs flip back to `in_stock`, or to a new `faulty` status.
- Customer totals drop by the refunded amount, and `orderCount` drops only when the whole order is refunded.
- **Exchange** = a refund plus a new sale in one flow. Create the new order with `exchangeOf: oldOrderNumber` and a payment of method `Credit note` for the refunded value; the customer pays or receives only the difference.
- **Prove it:** sell two phones, refund one, and confirm stock, IMEI status, customer spend and the order label all agree.

### 6. POS keyboard shortcuts

Add `src/lib/useHotkeys.ts`, one `keydown` listener on `window`.

| Key | Action |
| --- | --- |
| `/` | Focus the search box |
| `F2` | Open checkout (same check as the button) |
| `F4` | Hold the cart |
| `Esc` | Close the top modal or drawer |
| `?` | Show this cheat sheet |

Ignore `/` and `?` while the user is typing in an input, textarea or select, and call `preventDefault()` on F-keys so the browser does not hijack them. Put the key hints in the placeholder and on the buttons ("Checkout (F2)").

### 7. Worker discount limits

Today `clampPct` allows every user up to 90 percent, so a worker can discount a phone to almost nothing.

- Store settings rows `maxDiscountPct.Worker` (default 5) and `maxDiscountPct.Manager` (default 90), editable on the Settings page.
- In `cartOps.ts` add `maxDiscountFor(role)`. Enforce it in `setLineDiscount`, in the sale-discount input in `CartPanel.tsx`, **and again inside `checkout()`**, because UI limits can be bypassed.
- Over the limit: clamp, show a toast ("Workers can discount up to 5%"), and offer **Manager override**, which asks for a manager email and password and checks it with `verifyPassword`.
- Write every discount above 0 into `workerLogs`, with the override manager's name when one was used.

**Phase 3 done when:** a split MoMo and cash sale, a held cart, a scanned IMEI and a partial refund all work without a single stock or total drifting.

## Phase 4: Money and business operations (4 to 5 days)

The test for this phase is a closing-time question: "The drawer should hold GH₵2,340. Does it?" Right now nothing in SellPilot can answer that, and nothing records who owes the shop money. This is the phase where the app starts behaving like a till and a ledger. Use one `version(6)`.

### 1. Shift open and close with an end-of-day cash count

A shift is the time one worker is responsible for one cash drawer.

```ts
export interface Shift {
  id?: number; workerId: number; workerName: string;
  openedAt: string; openingFloat: number;
  closedAt?: string; countedCash?: number; expectedCash?: number; variance?: number;
  totalsByMethod?: Record<string, number>; note?: string;
  status: 'Open' | 'Closed';
}
// version(6): shifts: '++id, workerId, status, openedAt'  and orders gain a shiftId index
```

- **Opening:** when a worker reaches the POS with no open shift, show an **Open shift** modal asking for the opening float (cash already in the drawer). One open shift per worker. Block checkout without one, and stamp `shiftId` on every order, payment and expense.
- **Closing:** a **Close shift** button opens a counting screen with a row per note and coin (GH₵200, 100, 50, 20, 10, 5, 2, 1) that totals itself. Make it a **blind count**: the worker types the count before the expected figure is revealed, which is the single best honesty feature in till software.

```latex
\text{Expected cash} = \text{Opening float} + \text{Cash taken} - \text{Change given} - \text{Cash refunds} - \text{Cash expenses} + \text{Cash debt payments}
```

- Variance is counted minus expected. Show it in green when 0, amber for small differences, red beyond a manager-set tolerance (a settings row, default GH₵5).
- Save per-method totals (Cash, MoMo, Card, Transfer) on the shift and print a **Z-report** with the same `@media print` pattern as the receipt, targeting `#z-report`.
- Managers get a Shifts page listing every shift and its variance. Add `startShift`, `closeShift` and `expectedCashFor(shiftId)` to a new `src/lib/shiftOps.ts`.
- **Prove it:** open with GH₵100, sell GH₵300 cash, spend GH₵50 cash on an expense, close. Expected cash must read GH₵350.

### 2. Expenses tracking

```ts
export interface Expense {
  id?: number; date: string; amount: number;
  category: 'Rent' | 'Transport' | 'Airtime and data' | 'Salaries' | 'Utilities' | 'Repairs' | 'Stock' | 'Other';
  paidFrom: 'Till' | 'MoMo' | 'Bank' | 'Owner';
  note?: string; shiftId?: number; userId: number; userName: string;
}
// version(6): expenses: '++id, date, category, shiftId'
```

- Build `src/features/expenses/Expenses.tsx` (manager only: add the route under the existing `Protected roles={['Manager']}` group in `App.tsx` and a nav item in `Layout.tsx`). A form on top, a table below with category and date filters, and a monthly total per category.
- Workers may record a **Till** expense during their open shift (for example transport for a delivery) because it changes the drawer, but they cannot edit or delete one afterwards. Expenses paid from Till reduce `expectedCash`.
- Validate: amount above 0, date not in the future, category required, a note required for Other.

### 3. Installments, layaway and customer credit

Two different things look alike, so name them separately on the order as `saleType: 'Normal' | 'Layaway' | 'Credit'`.

- **Layaway:** the customer pays a deposit (a settings row sets the minimum, say 30 percent), takes the phone **only when fully paid**. Mark the IMEI `reserved` so nobody else can sell it.
- **Credit:** the customer takes the phone now and owes the balance by a **due date**. Only allowed for a customer with a valid phone number and within a per-customer `creditLimit`.
- Both are an order whose payments sum to less than the total. Give `Payment` a `timestamp` and `shiftId`, and add status `'Part-paid'` to `OrderStatus`. This is the honest home for the status Phase 1 removed.
- **Balance owed is derived, never stored.** `balance = totalAmount - sum(payments) - refunded`. Phase 1 showed what happens to cached totals like `totalSpend`: they drift. Compute balances in a `useLiveQuery` and keep one helper `balanceOf(order)`.
- Screens: a **Debts** tab on Customers with amount owed, oldest due date and ageing buckets (0 to 7, 8 to 30, over 30 days); an **Owes GH₵…** badge on the customer card; a **Record payment** modal that appends a payment, prints a small payment receipt and, on reaching zero, releases the IMEI to `sold` and the order to `Completed`.
- Show overdue debts on the Dashboard and in the Bell.
- **Prove it:** sell a GH₵2,000 phone with a GH₵600 deposit, pay GH₵700 later, then GH₵700. The balance reads 1,400, then 700, then 0 and the order becomes Completed.

### 4. Suppliers and purchase orders

```ts
export interface Supplier { id?: number; name: string; phone: string; address?: string; note?: string; }
export interface PurchaseOrder {
  id?: number; poNumber: string; supplierId: number;
  status: 'Draft' | 'Ordered' | 'Partly received' | 'Received' | 'Cancelled';
  lines: { productId: number; quantity: number; unitCost: number; received: number }[];
  paidAmount: number; createdAt: string; expectedAt?: string; note?: string;
}
// version(6): suppliers: '++id, name', purchaseOrders: '++id, poNumber, supplierId, status'
```

- Pages: **Suppliers** (list and add form) and **Purchase orders** (create, add lines, mark Ordered, **Receive**).
- `receivePurchaseOrder(poId, receivedLines, who)` in `stockOps.ts` calls `adjustStock(..., 'restock', 'PO-0012')` for each line and, for IMEI products, asks for the IMEIs just as the Phase 2 restock drawer does.
- On receiving, update the product cost with a **weighted average**, so profit stays sensible when the supplier price changes:

```latex
\text{New cost} = \frac{\text{Stock before} \times \text{Old cost} + \text{Qty received} \times \text{Unit cost}}{\text{Stock before} + \text{Qty received}}
```

- Show **Owed to supplier** (`sum(lines) - paidAmount`) and let the manager record supplier payments, optionally creating a matching expense.

### 5. Audit entries for price and stock edits

Stock changes already have `stockMovements`. Price and product edits need the same treatment through one table.

```ts
export interface AuditEntry {
  id?: number; timestamp: string; userId: number; userName: string;
  entity: 'product' | 'order' | 'customer' | 'shift' | 'settings';
  entityId: number | string; action: string;
  field?: string; oldValue?: string; newValue?: string;
}
// version(6): auditLog: '++id, entity, entityId, timestamp, userId'
```

- Add `updateProduct(id, patch, who)` that loads the old row, diffs the watched fields (`price`, `originalPrice`, `costPrice`, `name`, `lowStockThreshold`, `isArchived`) and writes one entry per changed field **in the same transaction** as the update. Route every product edit through it so none can skip the log.
- Also log discount overrides, refunds, shift variances and settings changes.
- UI: a **History** tab in the product drawer and a manager **Audit log** page with filters for user, entity and date. There is no delete button, ever.
- **Prove it:** change a price from 3,500 to 3,200 and see "Ama changed price 3500 to 3200" with a timestamp.

**Phase 4 done when:** at closing time the app can tell you what should be in the drawer, who owes the shop money, and who changed what.
