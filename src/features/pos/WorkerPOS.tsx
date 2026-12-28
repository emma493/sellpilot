import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronRight, Clock, Plus, ShoppingCart, X, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { type CartLine, type Payment } from '../../lib/db';
import ProductCard from '../../components/ProductCard';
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
import CartPanel from './CartPanel';
import CheckoutModal from './CheckoutModal';
import ReceiptModal from './ReceiptModal';
import { useQuery } from '../../lib/useQuery';
import { useCart } from '../../store/CartContext';

export default function WorkerPOS({ title = 'Products' }: { title?: string }) {
  const { user } = useAuth();
  const { lines: cartLines, addLine, setLineQuantity, removeLine, clearCart, setImeis } = useCart();
  const [saleDiscount, setSaleDiscount] = useState(0);
  const [tax, setTax] = useState(0);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<any>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [selectedImeis, setSelectedImeis] = useState<Record<number, string[]>>({});
  const [holdCount, setHoldCount] = useState(0);
  const [availableImeis, setAvailableImeis] = useState<Record<number, string[]>>({});

  const { data: productsRaw } = useQuery<any[]>('/api/products', [], 30000);
  const products = (productsRaw ?? []).filter((p) => !p.isArchived);
  const { data: settingsMap } = useQuery<Record<string, string>>('/api/settings', [], 30000);

  const maxSaleDisc = settingsMap ? Number(settingsMap['maxDiscountPct.Worker']) || 0 : 0;

  useEffect(() => {
    if (settingsMap?.defaultTaxPct != null) {
      const v = Number(settingsMap.defaultTaxPct);
      if (!Number.isNaN(v)) setTax(v);
    }
  }, [settingsMap?.defaultTaxPct]);

  const refreshHoldCount = async () => {
    try {
      const res = await fetch('/api/holds');
      const holds = await res.json();
      setHoldCount(Array.isArray(holds) ? holds.length : 0);
    } catch {
      setHoldCount(0);
    }
  };

  useEffect(() => {
    refreshHoldCount();
  }, []);

  const f = useProductFilters(products);

  // Cart computations from local cart lines
  const detailed = useMemo(() => {
    return cartLines.map((l) => {
      const p = products.find((x) => x.id === l.productId);
      if (!p) return null;
      const lineTotal = Math.round(Number(p.price) * l.quantity * (1 - (l.discountPct ?? 0) / 100));
      return {
        line: l,
        product: p,
        lineTotal,
      } as { line: typeof l; product: typeof p; lineTotal: number };
    }).filter(Boolean) as { line: CartLine; product: typeof products[number]; lineTotal: number }[];
  }, [cartLines, products]);

  const sub = useMemo(() => detailed.reduce((s, d) => s + d.lineTotal, 0), [detailed]);
  const disc = useMemo(() => Math.round((sub * Math.max(saleDiscount, settingsMap?.promoPct ? Number(settingsMap.promoPct) : 0)) / 100), [sub, saleDiscount, settingsMap?.promoPct]);
  const taxAmt = useMemo(() => Math.round(((sub - disc) * Math.max(0, tax)) / 100), [sub, disc, tax]);
  const total = useMemo(() => sub - disc + taxAmt, [sub, disc, taxAmt]);
  const count = useMemo(() => cartLines.reduce((s, l) => s + l.quantity, 0), [cartLines]);

  const maxDisc = useMemo(() => products.reduce((m, p) => Math.max(m, discountPct(p)), 0), [products]);

  useEffect(() => {
    const loadImeis = async () => {
      const map: Record<number, string[]> = {};
      for (const d of detailed) {
        if (d.product.tracksImei && d.product.id != null) {
          try {
            const res = await fetch(`/api/serials?productId=${d.product.id}&status=in_stock`);
            const imeis = await res.json();
            map[d.product.id] = Array.isArray(imeis) ? imeis : [];
          } catch {
            map[d.product.id] = [];
          }
        }
      }
      setAvailableImeis(map);
    };
    loadImeis();
  }, [detailed]);

  async function handleAdd(productId: number) {
    const p = products.find((x) => x.id === productId);
    if (!p) return;
    if ((p.stock ?? 0) <= 0) {
      toast.error('Out of stock');
      return;
    }
    addLine({
      productId: p.id,
      quantity: 1,
      selectedSpecs: p.specs,
      selectedColor: p.color,
      discountPct: 0,
      imeis: [],
    });
    toast.success(`${p.name} added to cart`);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) setDrawerOpen(true);
  }

  function openCheckout() {
    if (detailed.length === 0) {
      toast.error('Cart is empty');
      return;
    }
    for (const d of detailed) {
      if (d.product.tracksImei) {
        const lineImeis = selectedImeis[d.line.id ?? 0] ?? [];
        if (lineImeis.length < d.line.quantity) {
          toast.error(`Select ${d.line.quantity - lineImeis.length} more IMEI for ${d.product.name}`);
          return;
        }
      }
    }
    setPayments([{ method: 'Cash', amount: total }]);
    setCheckoutOpen(true);
  }

  const onSelectImei = useCallback(
    (lineId: number, imei: string) => {
      setSelectedImeis((prev) => {
        const current = prev[lineId] ?? [];
        if (current.includes(imei)) {
          return { ...prev, [lineId]: current.filter((i) => i !== imei) };
        }
        return { ...prev, [lineId]: [...current, imei] };
      });
    },
    [],
  );

  async function handleCompleteSale(paymentsToUse?: Payment[]) {
    if (!user || detailed.length === 0 || busy) return;
    setBusy(true);
    try {
      const requestId = crypto.randomUUID();
      const lines = detailed.map((d) => ({
        productId: d.line.productId,
        quantity: d.line.quantity,
        discountPct: d.line.discountPct,
        imeis: d.product.tracksImei ? (selectedImeis[d.line.id ?? 0] ?? []) : [],
      }));
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId,
          saleDiscountPct: saleDiscount,
          lines,
          payments: paymentsToUse ?? payments,
          customer: {
            name: customerName || undefined,
            phone: customerPhone || undefined,
          },
        }),
      });
      const result = await res.json();
      if (!res.ok) {
        toast.error(result.error ?? 'Checkout failed');
        setBusy(false);
        return;
      }
      setReceipt({
        orderNumber: result.orderNumber,
        lines: detailed.map((d) => ({
          productId: d.line.productId,
          productName: d.product.name,
          quantity: d.line.quantity,
          unitPrice: d.product.price,
          discountPct: d.line.discountPct ?? 0,
          subtotal: d.lineTotal,
          imeis: d.product.tracksImei ? (selectedImeis[d.line.id ?? 0] ?? []) : [],
        })),
        sub,
        disc,
        tax: taxAmt,
        total: result.total,
        tendered: result.tendered,
        change: result.change,
        pay: payments.map((p) => p.method).join(', '),
        cashier: user.fullName,
        ts: new Date().toISOString(),
        payments,
      });
      setCheckoutOpen(false);
      setDrawerOpen(false);
      setSaleDiscount(0);
      setSelectedImeis({});
      clearCart();
      toast.success(`Order ${result.orderNumber} completed`);
    } catch (e: any) {
      toast.error(e?.message ?? 'Checkout failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleHold() {
    if (!user || detailed.length === 0) {
      toast.error('Cart is empty');
      return;
    }
    const label = window.prompt('Label for this hold (optional):', '');
    const data = JSON.stringify({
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
    });
    try {
      const res = await fetch('/api/holds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: label || undefined, data }),
      });
      if (res.ok) {
        toast.success('Cart held');
        setSaleDiscount(0);
        setTax(0);
        setCustomerName('');
        setCustomerPhone('');
        setSelectedImeis({});
        clearCart();
        await refreshHoldCount();
      } else {
        toast.error('Failed to hold cart');
      }
    } catch {
      toast.error('Failed to hold cart');
    }
  }

  async function handleResumeHold(heldCartId: number) {
    if (!user) return;
    if (detailed.length > 0) {
      if (!window.confirm('Current cart has items. Replace with held cart?')) return;
    }
    try {
      const res = await fetch(`/api/holds/${heldCartId}`);
      const held = await res.json();
      if (!held || !held.data) {
        toast.error('Hold not found');
        await refreshHoldCount();
        return;
      }
      const parsed = typeof held.data === 'string' ? JSON.parse(held.data) : held.data;
      const unavailable: string[] = [];
      for (const line of parsed.lines) {
        const p = products.find((x) => x.id === line.productId);
        if (!p || (p.stock ?? 0) < line.quantity) {
          unavailable.push(line.productName);
        }
      }
      if (unavailable.length > 0) {
        toast.error(`Out of stock: ${unavailable.join(', ')}. These lines were not restored.`);
        await refreshHoldCount();
        return;
      }
      clearCart();
      for (const line of parsed.lines) {
        addLine({
          productId: line.productId,
          quantity: line.quantity,
          selectedSpecs: line.selectedSpecs,
          selectedColor: line.selectedColor,
          discountPct: line.discountPct ?? 0,
          imeis: line.imeis ?? [],
        });
        if (line.imeis?.length) {
          setSelectedImeis((prev) => ({ ...prev, [line.productId]: line.imeis }));
        }
      }
      setSaleDiscount(parsed.saleDiscountPct ?? 0);
      setTax(parsed.taxPct ?? 0);
      setCustomerName(parsed.customerName ?? '');
      setCustomerPhone(parsed.customerPhone ?? '');
      toast.success(`Resumed hold "${held.label || held.id}"`);
      await refreshHoldCount();
    } catch {
      toast.error('Failed to resume hold');
    }
  }

  async function handleDeleteHold(heldCartId: number) {
    if (!window.confirm('Delete this held cart?')) return;
    try {
      const res = await fetch(`/api/holds/${heldCartId}`, { method: 'DELETE' });
      if (res.ok) {
        toast.success('Hold deleted');
        await refreshHoldCount();
      }
    } catch {
      toast.error('Failed to delete hold');
    }
  }

  async function handleScan(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const code = e.currentTarget.value;
    if (!code) return;

    // Try barcode lookup via products
    if (/^\d+$/.test(code) && code.length >= 8 && code.length <= 14) {
      const p = products.find((x) => x.barcode === code);
      if (p) {
        handleAdd(p.id);
        e.currentTarget.value = '';
        return;
      }
    }

    // Try IMEI lookup
    if (/^\d{15}$/.test(code)) {
      try {
        const res = await fetch(`/api/serials?imei=${code}`);
        const data = await res.json();
        if (data.found && data.productId) {
          const p = products.find((x) => x.id === data.productId);
          if (p) {
            handleAdd(p.id);
            // Assign IMEI to the new cart line
            const newLine = cartLines.find((l) => l.productId === p.id && (!l.imeis || l.imeis.length === 0));
            if (newLine && newLine.id != null) {
              setLineQuantity(newLine.id, newLine.quantity);
              setImeis(newLine.id, [code]);
              setSelectedImeis((prev) => ({ ...prev, [String(newLine.id)]: [code] }));
            }
            toast.success(`Added ${p.name} (IMEI: ${code})`);
          }
        } else {
          toast.error(`Unknown code: ${code}`);
        }
      } catch {
        toast.error(`Unknown code: ${code}`);
      }
      e.currentTarget.value = '';
      return;
    }

    toast.error(`Unknown code: ${code}`);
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
      onQty={(id, delta) => void setLineQuantity(id, delta)}
      onLineDisc={async (_id, _pct) => ({ applied: 0, clamped: false, overrideUsed: false, needsOverride: false })}
      onRemove={(id) => void removeLine(id)}
      onClear={() => void clearCart()}
      onCheckout={openCheckout}
      busy={busy}
      selectedImeis={selectedImeis}
      availableImeis={availableImeis}
      onSelectImei={onSelectImei}
      holdCount={holdCount}
      onResumeHold={handleResumeHold}
      onDeleteHold={handleDeleteHold}
      maxSaleDisc={maxSaleDisc}
    />
  );

  return (
    <div className="mx-auto max-w-7xl pb-24 lg:pb-0">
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

      <div className="mt-4">
        <BrandTabs brands={f.brands} active={f.brand} onChange={f.setBrand} total={products.length} />
      </div>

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

      {f.chips.length > 0 && (
        <div className="mt-3">
          <FilterChips chips={f.chips} onClearAll={f.clearAdvanced} />
        </div>
      )}

      <div className="mt-4 flex items-start gap-5">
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

        <aside className="hidden shrink-0 rounded-[28px] bg-white p-5 shadow-shell lg:block lg:w-[340px] lg:self-start lg:sticky lg:top-0 xl:w-[360px]">
          {panel}
        </aside>
      </div>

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

      {count > 0 && !drawerOpen && (
        <button
          onClick={() => setDrawerOpen(true)}
          className="fixed inset-x-4 bottom-4 z-30 flex h-[56px] items-center justify-between rounded-full bg-ink px-5 text-white shadow-shell lg:hidden"
        >
          <span className="flex items-center gap-2 text-[13px] font-bold">
            <ShoppingCart size={16} /> View cart · {count} item{count === 1 ? '' : 's'}
          </span>
          <span className="text-[15px] font-extrabold">{total.toLocaleString()}</span>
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
