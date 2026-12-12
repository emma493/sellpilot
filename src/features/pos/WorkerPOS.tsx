import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronRight, Clock, Plus, ShoppingCart, X, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { db, type LastReceipt, type Payment } from '../../lib/db';
import { addToCart, changeQty, checkout, setLineDiscount } from '../../lib/cartOps';
import { autoDeleteOldHolds, deleteHold, listHolds, restoreHold, saveHold } from '../../lib/heldCartOps';
import { money, resolveScan } from '../../lib/utils';
import ProductCard from '../../components/ProductCard';
import { orderToReceipt } from '../orders/Orders';
import {
  BrandTabs,
  EmptyState,
  FilterButton,
  FilterChips,
  GradientButton,
  SearchInput,
  SlideOver,
  SortSelect,
} from '../../components/ui';
import { useAuth } from '../../store/AuthContext';
import { SORT_OPTIONS, discountPct, useProductFilters } from '../catalog/useProductFilters';
import FilterPanel from '../catalog/FilterPanel';
import { useCartDetails } from './useCartDetails';
import CartPanel from './CartPanel';
import CheckoutModal from './CheckoutModal';
import ReceiptModal from './ReceiptModal';

export default function WorkerPOS({ title = 'Products' }: { title?: string }) {
  const { user } = useAuth();
  const [saleDiscount, setSaleDiscount] = useState(0);
  const [tax, setTax] = useState(0);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  /** Split payments: list of { method, amount, network?, reference?, payerPhone? } */
  const [payments, setPayments] = useState<Payment[]>([]);
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<LastReceipt | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  /** lineId -> selected IMEIs for tracked cart lines */
  const [selectedImeis, setSelectedImeis] = useState<Record<number, string[]>>({});
  /** Held carts count (shown on CartPanel button) */
  const [holdCount, setHoldCount] = useState(0);

  const productsRaw = useLiveQuery(() => db.products.orderBy('name').toArray(), []);
  const products = productsRaw ? productsRaw.filter((p) => !p.isArchived) : [];
  const taxSetting = useLiveQuery(() => db.settings.where('key').equals('defaultTaxPct').first(), []);

  useEffect(() => {
    if (taxSetting?.value != null) {
      const v = Number(taxSetting.value);
      if (!Number.isNaN(v)) setTax(v);
    }
  }, [taxSetting?.value]);

  // Auto-delete holds older than 24 hours on app start.
  useEffect(() => {
    autoDeleteOldHolds().then((deleted) => {
      if (deleted > 0) {
        toast.info(`Auto-deleted ${deleted} expired held cart(s) (older than 24h).`);
      }
      refreshHoldCount();
    });
  }, []);

  const refreshHoldCount = async () => {
    const holds = await listHolds();
    setHoldCount(holds.length);
  };

  const f = useProductFilters(products);
  const { detailed, sub, disc, taxAmt, total, count } = useCartDetails(saleDiscount, tax);

  /** Available in-stock IMEIs per productId for tracked products in the cart. */
  const [availableImeis, setAvailableImeis] = useState<Record<number, string[]>>({});

  useEffect(() => {
    const loadImeis = async () => {
      const map: Record<number, string[]> = {};
      for (const d of detailed) {
        if (d.product.tracksImei && d.product.id != null) {
          const serials = await db.serials
            .where('productId')
            .equals(d.product.id)
            .filter((s) => s.status === 'in_stock')
            .toArray();
          map[d.product.id] = serials.map((s) => s.imei);
        }
      }
      setAvailableImeis(map);
    };
    loadImeis();
  }, [detailed]);

  const maxDisc = useMemo(() => (products ?? []).reduce((m, p) => Math.max(m, discountPct(p)), 0), [products]);

  async function handleAdd(productId: number) {
    const p = await db.products.get(productId);
    if (!p) return;
    if ((p.stock ?? 0) <= 0) {
      toast.error('Out of stock');
      return;
    }
    await addToCart(p);
    toast.success(`${p.name} added to cart`);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) setDrawerOpen(true);
  }

  function openCheckout() {
    if (detailed.length === 0) {
      toast.error('Cart is empty');
      return;
    }
    // Block checkout if any tracked line is missing IMEIs.
    for (const d of detailed) {
      if (d.product.tracksImei) {
        const lineImeis = selectedImeis[d.line.id ?? 0] ?? [];
        if (lineImeis.length < d.line.quantity) {
          toast.error(`Select ${d.line.quantity - lineImeis.length} more IMEI for ${d.product.name}`);
          return;
        }
      }
    }
    // Initialize payments with total as Cash.
    setPayments([{ method: 'Cash', amount: total }]);
    setCheckoutOpen(true);
  }

  const onSelectImei = useCallback(
    (lineId: number, imei: string) => {
      setSelectedImeis((prev) => {
        const current = prev[lineId] ?? [];
        if (current.includes(imei)) {
          // Deselect
          return { ...prev, [lineId]: current.filter((i) => i !== imei) };
        }
        // Select
        return { ...prev, [lineId]: [...current, imei] };
      });
    },
    [],
  );

  async function handleCompleteSale(paymentsToUse?: Payment[]) {
    if (!user || detailed.length === 0 || busy) return;
    setBusy(true);
    const res = await checkout({
      worker: { id: user.id!, name: user.fullName, role: user.role },
      saleDiscountPct: saleDiscount,
      taxPct: tax,
      payments: paymentsToUse ?? payments,
      customer: {
        name: customerName || undefined,
        phone: customerPhone || undefined,
      },
    });
    setBusy(false);
    if (res.ok) {
      setReceipt(orderToReceipt(res.order));
      setCheckoutOpen(false);
      setDrawerOpen(false);
      setSaleDiscount(0);
      toast.success(`Order ${res.order.orderNumber} completed`);
    } else {
      toast.error(res.error ?? 'Checkout failed');
    }
  }

  async function handleHold() {
    if (!user || detailed.length === 0) {
      toast.error('Cart is empty');
      return;
    }
    const label = window.prompt('Label for this hold (optional):', '');
    await saveHold({
      workerId: user.id!,
      workerName: user.fullName,
      saleDiscountPct: saleDiscount,
      taxPct: tax,
      lines: detailed.map((d) => ({
        productId: d.line.productId,
        quantity: d.line.quantity,
        selectedSpecs: d.line.selectedSpecs,
        selectedColor: d.line.selectedColor,
        discountPct: d.line.discountPct ?? 0,
        imeis: selectedImeis[d.line.id ?? 0] ?? [],
      })),
      customerName: customerName || undefined,
      customerPhone: customerPhone || undefined,
      label: label || undefined,
    });
    toast.success('Cart held');
    setSaleDiscount(0);
    setTax(0);
    setCustomerName('');
    setCustomerPhone('');
    setSelectedImeis({});
    await refreshHoldCount();
  }

  async function handleResumeHold(heldCartId: number) {
    if (!user) return;
    // If current cart has items, ask to swap.
    if (detailed.length > 0) {
      if (!window.confirm('Current cart has items. Replace with held cart?')) return;
    }
    const held = await restoreHold(heldCartId);
    if (!held) {
      toast.error('Hold not found');
      await refreshHoldCount();
      return;
    }
    // Check stock for each line and warn about unavailable items.
    const unavailable: string[] = [];
    for (const line of held.lines) {
      const p = await db.products.get(line.productId);
      if (!p || (p.stock ?? 0) < line.quantity) {
        unavailable.push(line.productName);
      }
    }
    if (unavailable.length > 0) {
      toast.error(
        `Out of stock: ${unavailable.join(', ')}. These lines were not restored.`,
      );
    }
    // Apply held cart settings.
    setSaleDiscount(held.saleDiscountPct);
    setTax(held.taxPct);
    setCustomerName(held.customerName ?? '');
    setCustomerPhone(held.customerPhone ?? '');
    toast.success(`Resumed hold "${held.label || held.id}"`);
    await refreshHoldCount();
  }

  async function handleDeleteHold(heldCartId: number) {
    if (!window.confirm('Delete this held cart?')) return;
    await deleteHold(heldCartId);
    toast.success('Hold deleted');
    await refreshHoldCount();
  }

  async function handleScan(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const code = e.currentTarget.value;
    if (!code) return;

    const result = await resolveScan(code, db);

    if (result.type === 'none') {
      toast.error(`Unknown code: ${code}`);
      e.currentTarget.value = '';
      return;
    }

    if (result.type === 'search') {
      // Not a scan code; leave the text for normal search.
      return;
    }

    if (!result.productId) {
      toast.error(`Could not resolve: ${code}`);
      e.currentTarget.value = '';
      return;
    }

    const p = await db.products.get(result.productId);
    if (!p) {
      toast.error('Product not found.');
      e.currentTarget.value = '';
      return;
    }

    if ((p.stock ?? 0) <= 0) {
      toast.error('Out of stock');
      e.currentTarget.value = '';
      return;
    }

    await addToCart(p);

    if (result.type === 'imei' && result.imei && p.tracksImei) {
      const imei = result.imei;
      // Find the cart line we just added and assign the scanned IMEI.
      const cartLines = await db.cart.where('productId').equals(p.id!).toArray();
      const newLine = cartLines.find((l) => !l.imeis || l.imeis.length === 0);
      if (newLine && newLine.id != null) {
        await db.cart.update(newLine.id, { imeis: [imei] });
        const lineId = newLine.id;
        setSelectedImeis((prev) => ({
          ...prev,
          [lineId]: [imei],
        }));
      }
    }

    toast.success(
      result.type === 'imei' ? `Added ${p.name} (IMEI: ${result.imei})` : `Added ${p.name}`,
    );
    e.currentTarget.value = '';
  }

  const panel = (
    <CartPanel
      detailed={detailed}
      sub={sub}
      disc={disc}
      taxAmt={taxAmt}
      total={total}
      saleDiscount={saleDiscount}
      setSaleDiscount={setSaleDiscount}
      tax={tax}
      setTax={setTax}
      onQty={(id, delta) => void changeQty(id, delta)}
      onLineDisc={(id, pct, overrideByEmail?, overridePassword?) =>
        setLineDiscount(id, pct, user!.id!, user!.fullName, user!.role, overrideByEmail, overridePassword)
      }
      onRemove={(id) => void db.cart.delete(id)}
      onClear={() => void db.cart.clear()}
      onCheckout={openCheckout}
      busy={busy}
      selectedImeis={selectedImeis}
      availableImeis={availableImeis}
      onSelectImei={onSelectImei}
      holdCount={holdCount}
      onResumeHold={handleResumeHold}
      onDeleteHold={handleDeleteHold}
      workerId={user!.id!}
      workerName={user!.fullName}
      workerRole={user!.role}
    />
  );

  return (
    <div className="mx-auto max-w-7xl pb-24 lg:pb-0">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight text-ink">{title}</h1>
          <p className="text-[13px] text-muted">Tap any product to add it to the cart on the right.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput
            value={f.query}
            onChange={(e) => f.setQuery(e.target.value)}
            onKeyDown={handleScan}
            placeholder="Search phones, brands, specs… scan barcode or IMEI then Enter"
            className="w-44 md:w-60"
          />
          <span className="xl:hidden">
            <FilterButton
              onClick={() => setFilterOpen(true)}
              label={`Filter${f.activeFilterCount ? ` · ${f.activeFilterCount}` : ''}`}
            />
          </span>
          <span className="hidden sm:inline">
            <SortSelect value={f.sort} onChange={f.setSort} options={SORT_OPTIONS} />
          </span>
          <button
            onClick={() => setDrawerOpen(true)}
            title="Open cart"
            className="relative grid h-10 w-10 place-items-center rounded-full border border-[#F3F4F6] bg-white text-ink transition hover:border-brand-200 lg:hidden"
          >
            <ShoppingCart size={16} />
            {count > 0 && (
              <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-brand-600 px-1 text-[10px] font-extrabold text-white">
                {count}
              </span>
            )}
          </button>
          <GradientButton onClick={openCheckout}>
            <Plus size={15} strokeWidth={2.5} /> Create Order
          </GradientButton>
          <button
            onClick={handleHold}
            disabled={detailed.length === 0}
            className="h-10 rounded-full bg-[#F3F4F6] px-4 text-[13px] font-bold text-ink transition hover:bg-[#E9EBEF] disabled:opacity-50 flex items-center gap-2"
          >
            <Clock size={14} /> Hold
          </button>
        </div>
      </div>

      {/* Brand tabs */}
      <div className="mt-4">
        <BrandTabs brands={f.brands} active={f.brand} onChange={f.setBrand} total={products?.length ?? 0} />
      </div>

      {/* Flash deals strip */}
      {maxDisc > 0 && (
        <button
          onClick={() => {
            f.setOnSaleOnly(true);
            f.setSort('discount');
          }}
          title="Show discounted phones"
          className="mt-3 flex w-full items-center gap-3 overflow-hidden rounded-[20px] bg-gradient-to-r from-[#FF7A00] to-[#FF4D00] px-5 py-3 text-left text-white shadow-glow transition hover:brightness-105"
        >
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/20">
            <Zap size={17} className="fill-white" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[14px] font-extrabold">Flash Deals · up to {maxDisc}% off smartphones</span>
            <span className="block text-[12px] text-white/85">Tap to view all discounted phones</span>
          </span>
          <ChevronRight size={18} className="ml-auto shrink-0" />
        </button>
      )}

      {/* Active filter chips */}
      {f.chips.length > 0 && (
        <div className="mt-3">
          <FilterChips chips={f.chips} onClearAll={f.clearAdvanced} />
        </div>
      )}

      <div className="mt-4 flex items-start gap-5">
        {/* Left: filter sidebar (desktop) */}
        <aside className="hidden w-[240px] shrink-0 xl:block">
          <div className="thin-scroll sticky top-0 max-h-[85vh] overflow-y-auto rounded-[20px] bg-white p-4 shadow-soft">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-bold text-ink">Filters</h2>
              {f.activeFilterCount > 0 && (
                <button onClick={f.clearAll} className="text-[12px] font-bold text-brand-600 hover:underline">
                  Clear all
                </button>
              )}
            </div>
            <FilterPanel f={f} />
          </div>
        </aside>

        {/* Center: catalog */}
        <section className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-[13px] text-muted">
              <span className="hover:underline">Home</span>
              <span className="mx-1 text-faint">/</span>
              <span className="hover:underline">Mobile Phones</span>
              <span className="mx-1 text-faint">/</span>
              <span className="font-bold text-ink">{f.brand === 'All' ? 'All Brands' : f.brand}</span>
            </p>
            <p className="shrink-0 text-[13px] font-semibold text-ink">
              {f.filtered.length} product{f.filtered.length === 1 ? '' : 's'}
            </p>
          </div>

          {f.filtered.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                title="No phones match your filters"
                hint="Try a different brand, search term, or clear your filters to see more phones."
              />
              <button
                onClick={f.clearAll}
                className="mx-auto mt-3 block h-10 rounded-full bg-ink px-6 text-[13px] font-bold text-white transition hover:brightness-125"
              >
                Clear all filters
              </button>
            </div>
          ) : (
            <div className="mt-3 grid grid-cols-2 gap-4 md:gap-5 lg:grid-cols-3 xl:grid-cols-2">
              {f.filtered.map((p, i) => (
                <ProductCard key={p.id} product={p} index={i} onAdd={() => handleAdd(p.id!)} />
              ))}
            </div>
          )}
        </section>

        {/* Right: cart panel (desktop) */}
        <aside className="hidden shrink-0 rounded-[28px] bg-white p-5 shadow-shell lg:block lg:w-[340px] lg:self-start lg:sticky lg:top-0 xl:w-[360px]">
          {panel}
        </aside>
      </div>

      {/* Mobile filter drawer */}
      <SlideOver
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        title={`Filters${f.activeFilterCount ? ` (${f.activeFilterCount})` : ''}`}
        footer={
          <div className="flex gap-2">
            <button
              onClick={f.clearAdvanced}
              className="h-11 flex-1 rounded-full bg-[#F3F4F6] text-[13px] font-bold text-ink transition hover:bg-[#E9EBEF]"
            >
              Clear
            </button>
            <button
              onClick={() => setFilterOpen(false)}
              className="h-11 flex-[2] rounded-full bg-gradient-to-br from-[#FF7A00] to-[#FF4D00] text-[13px] font-bold text-white shadow-glow transition hover:brightness-105"
            >
              Show {f.filtered.length} result{f.filtered.length === 1 ? '' : 's'}
            </button>
          </div>
        }
      >
        <div className="pb-2 sm:hidden">
          <SortSelect value={f.sort} onChange={f.setSort} options={SORT_OPTIONS} />
        </div>
        <FilterPanel f={f} />
      </SlideOver>

      {/* Mobile: slide-over cart drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-black/40" onClick={() => setDrawerOpen(false)} />
          <div className="absolute inset-y-0 right-0 flex w-[400px] max-w-[92vw] flex-col rounded-l-[24px] bg-white p-5 shadow-shell">
            <div className="mb-2 flex items-center justify-end">
              <button
                onClick={() => setDrawerOpen(false)}
                title="Close cart"
                className="grid h-9 w-9 place-items-center rounded-full bg-[#F3F4F6] text-ink"
              >
                <X size={16} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto thin-scroll">{panel}</div>
          </div>
        </div>
      )}

      {/* Mobile: sticky bottom bar */}
      {count > 0 && !drawerOpen && (
        <button
          onClick={() => setDrawerOpen(true)}
          className="fixed inset-x-4 bottom-4 z-30 flex h-[56px] items-center justify-between rounded-full bg-ink px-5 text-white shadow-shell lg:hidden"
        >
          <span className="flex items-center gap-2 text-[13px] font-bold">
            <ShoppingCart size={16} /> View cart · {count} item{count === 1 ? '' : 's'}
          </span>
          <span className="text-[15px] font-extrabold">{money(total)}</span>
        </button>
      )}

      <CheckoutModal
        open={checkoutOpen}
        total={total}
        busy={busy}
        customerName={customerName}
        setCustomerName={setCustomerName}
        customerPhone={customerPhone}
        setCustomerPhone={setCustomerPhone}
        onClose={() => setCheckoutOpen(false)}
        onComplete={(res) => {
          setCheckoutOpen(false);
          if (res.change && res.change > 0) {
            toast.info(`Change due: GH₵${res.change.toLocaleString()}`);
          }
          if (res.ok && res.payments) {
            setPayments(res.payments);
            handleCompleteSale(res.payments);
          }
        }}
      />
      <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />
    </div>
  );
}
