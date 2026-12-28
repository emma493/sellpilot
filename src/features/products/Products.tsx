import { useState } from 'react';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { type Product } from '../../lib/db';
import ProductCard from '../../components/ProductCard';
import ProductForm from './ProductForm';
import { isValidImei } from '../../lib/utils';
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
import { useCart } from '../../store/CartContext';
import WorkerPOS from '../pos/WorkerPOS';
import { SORT_OPTIONS, useProductFilters } from '../catalog/useProductFilters';
import FilterPanel from '../catalog/FilterPanel';
import { useQuery, useMutation } from '../../lib/useQuery';
import { sendJSON } from '../../lib/api';
import { extrasBody, type Extras } from '../shop/ProductExtras';

interface StockMovement {
  id: number;
  productId: number;
  type: string;
  delta: number;
  note: string | null;
  orderId: number | null;
  userId: number;
  userName: string;
  createdAt: string;
}

function StockDrawer({
  open,
  onClose,
  product,
}: {
  open: boolean;
  onClose: () => void;
  product: Product;
}) {
  const [type, setType] = useState<'restock' | 'correction' | 'damaged'>('restock');
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState('');
  const [imeis, setImeis] = useState('');
  const [busy, setBusy] = useState(false);
  const tracksImei = product.tracksImei ?? false;
  const { data: movements, refetch: refetchMovements } = useQuery<StockMovement[]>(`/api/products/${product.id}/movements`, [product.id], 0);

  const { run: stockRun } = useMutation();

  const requiresNote = type === 'correction' || type === 'damaged';
  const useImeiInput = tracksImei && type === 'restock';

  const parsedImeis = useImeiInput ? imeis.split(/\s+/).filter(Boolean) : [];
  const delta = type === 'damaged' ? -Math.abs(Number(quantity)) : Math.abs(Number(quantity));

  async function handleAdjust() {
    if (product.id == null) return;
    if (useImeiInput) {
      if (parsedImeis.length === 0) {
        toast.error('Enter at least one IMEI');
        return;
      }
      for (const imei of parsedImeis) {
        if (!isValidImei(imei)) {
          toast.error(`Invalid IMEI: ${imei}`);
          return;
        }
      }
    } else {
      if (!quantity || Number(quantity) <= 0) {
        toast.error('Enter a valid quantity');
        return;
      }
    }
    if (requiresNote && !note.trim()) {
      toast.error(`${type} requires a reason`);
      return;
    }
    setBusy(true);
    try {
      const res = await stockRun(`/api/products/${product.id}/stock`, {
        type,
        delta: useImeiInput ? parsedImeis.length : delta,
        note: note.trim() || `${type} ${parsedImeis.length || quantity} unit(s)`,
        imeis: useImeiInput ? parsedImeis : undefined,
      });
      if (res) {
        setQuantity(1);
        setNote('');
        setImeis('');
        toast.success('Stock adjusted');
        void refetchMovements();
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Adjustment failed');
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;

  return (
    <SlideOver
      open={open}
      onClose={onClose}
      title={`Stock: ${product.name}`}
      footer={
        <div className="flex gap-2">
          <button
            onClick={onClose}
            className="h-11 flex-1 rounded-full bg-[#F3F4F6] text-[13px] font-bold text-ink transition hover:bg-[#E9EBEF]"
          >
            Close
          </button>
          <button
            onClick={handleAdjust}
            disabled={busy}
            className="h-11 flex-[2] rounded-full bg-gradient-to-br from-[#FF7A00] to-[#FF4D00] text-[13px] font-bold text-white shadow-glow transition disabled:opacity-60"
          >
            {busy ? 'Saving…' : 'Apply'}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="block text-xs font-semibold text-ink mb-1">Adjustment type</label>
          <select
            value={type}
            onChange={(e) => setType(e.target.value as 'restock' | 'correction' | 'damaged')}
            className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
          >
            <option value="restock">Restock (+)</option>
            <option value="correction">Correction (±)</option>
            <option value="damaged">Damaged (–)</option>
          </select>
        </div>
        {useImeiInput ? (
          <div>
            <label className="block text-xs font-semibold text-ink mb-1">
              IMEIs (one per line, {parsedImeis.length} entered)
            </label>
            <textarea
              value={imeis}
              onChange={(e) => setImeis(e.target.value)}
              placeholder="356938035643809\n356938035643810\n..."
              rows={4}
              className="w-full h-32 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
            />
            <p className="mt-1 text-[11px] text-faint">
              Each IMEI must be 15 digits and pass the Luhn check. Duplicates are rejected.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-ink mb-1">Quantity</label>
              <input
                type="number"
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value) || 1)}
                min="1"
                className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink mb-1">Current stock</label>
              <input
                type="number"
                value={product.stock ?? 0}
                readOnly
                className="w-full h-10 rounded-2xl bg-[#F3F4F6] px-4 text-[13px] text-ink outline-none"
              />
            </div>
          </div>
        )}
        {requiresNote && (
          <div>
            <label className="block text-xs font-semibold text-ink mb-1">Reason (required)</label>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Found 1 unit with cracked screen"
              className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
            />
          </div>
        )}
        {!requiresNote && !useImeiInput && (
          <div>
            <label className="block text-xs font-semibold text-ink mb-1">Note</label>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional note"
              className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
            />
          </div>
        )}
        <div className="border-t border-[#F3F4F6] pt-4">
          <h4 className="text-[12px] font-bold text-ink mb-3">Stock history</h4>
          {(movements ?? []).length === 0 ? (
            <p className="text-xs text-muted">No stock movements yet.</p>
          ) : (
            <div className="space-y-2">
              {(movements ?? []).map((m) => (
                <div key={m.id} className="flex justify-between items-center p-2 rounded-xl bg-[#F9FAFB]">
                  <div>
                    <p className="text-xs font-bold text-ink">{m.type}</p>
                    <p className="text-[11px] text-muted">
                      {m.delta > 0 ? '+' : ''}{m.delta} · {m.userName}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-bold text-ink">{m.delta > 0 ? '+' : ''}{m.delta === m.delta ? m.delta : 0}</p>
                    <p className="text-[11px] text-muted">{m.note ?? ''}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </SlideOver>
  );
}

function ManagerProducts() {
  const { data: products, refetch: refetchProducts } = useQuery<Product[]>('/api/products', [], 30000);
  const { data: categories } = useQuery<string[]>('/api/categories', [], 30000);
  const { addLine } = useCart();
  const [showArchived, setShowArchived] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<{ id: number; name: string } | null>(null);
  const [stockOpen, setStockOpen] = useState(false);
  const [stockProduct, setStockProduct] = useState<Product | null>(null);

  const { run: createProductRun } = useMutation();
  const { run: updateProductRun } = useMutation();
  const { run: deleteProductRun } = useMutation();

  const visibleProducts = (products ?? []).filter((p) => showArchived || !p.isArchived);
  const f = useProductFilters(visibleProducts);
  const [filterOpen, setFilterOpen] = useState(false);

  async function handleSave(values: {
    name: string;
    brand: string;
    model: string;
    specs: string;
    color: string;
    category: string;
    price: number;
    originalPrice: number;
    costPrice?: number;
    stock: number;
    lowStockThreshold: number;
    tracksImei: boolean;
    isArchived: boolean;
    unit: string;
    wholesalePrice: string;
    wholesaleMin: string;
    expiryDate: string;
    warrantyMonths: string;
    packs: { name: string; size: string; price: string }[];
  }) {
    try {
      let productId: number | null = editingProduct?.id ?? null;
      if (editingProduct) {
        const res = await updateProductRun(`/api/products/${editingProduct.id}`, {
          name: values.name,
          brand: values.brand,
          model: values.model,
          specs: values.specs,
          color: values.color,
          categoryId: Number(values.category) || undefined,
          price: values.price,
          originalPrice: values.originalPrice,
          costPrice: values.costPrice,
          stock: values.stock,
          lowStockThreshold: values.lowStockThreshold,
          tracksImei: values.tracksImei,
          isArchived: values.isArchived,
        }, 'PATCH');
        if (res) {
          toast.success('Product updated');
        }
      } else {
        const res = await createProductRun('/api/products', {
          name: values.name,
          brand: values.brand,
          model: values.model,
          specs: values.specs,
          color: values.color,
          categoryId: Number(values.category) || undefined,
          price: values.price,
          originalPrice: values.originalPrice,
          costPrice: values.costPrice,
          stock: values.stock,
          lowStockThreshold: values.lowStockThreshold,
          tracksImei: values.tracksImei,
          isPopular: false,
          isArchived: values.isArchived,
        });
        if (res && (res as any).id) {
          productId = (res as any).id;
          toast.success('Product added');
        }
      }
      // Save extras (unit, wholesale, expiry, warranty, packs) separately.
      if (productId != null) {
        try {
          await sendJSON('PUT', `/api/products/${productId}/extras`, extrasBody(values as Extras));
        } catch {
          // extras save failed — product was still created
        }
      }
    } catch {
      toast.error('Failed to save product');
    } finally {
      setFormOpen(false);
      setEditingProduct(null);
      void refetchProducts();
    }
  }

  async function handleArchive(product: Product) {
    if (product.id == null) return;
    const res = await deleteProductRun(`/api/products/${product.id}`, undefined, 'DELETE');
    if (res && (res as any).archived) {
      toast.success('Product archived (has order history)');
    } else if (res) {
      toast.success('Product deleted');
    }
    void refetchProducts();
  }

  const list = products ?? [];

  return (
    <div className="mx-auto max-w-7xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight text-ink">Products</h1>
          <p className="text-[13px] text-muted">
            {list.length} phones in catalog{showArchived ? ' (incl. archived)' : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput
            value={f.query}
            onChange={(e) => f.setQuery(e.target.value)}
            placeholder="Search phones, brands, specs…"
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
          <GradientButton onClick={() => setFormOpen(true)}>
            <Plus size={15} strokeWidth={2.5} /> Add New Product
          </GradientButton>
          {showArchived ? (
            <button
              onClick={() => setShowArchived(false)}
              className="h-10 rounded-full bg-red-50 px-3 text-[12px] font-bold text-red-600 transition hover:bg-red-100"
            >
              Hide archived
            </button>
          ) : (
            <button
              onClick={() => setShowArchived(true)}
              className="h-10 rounded-full bg-[#F3F4F6] px-3 text-[12px] font-bold text-ink transition hover:bg-[#E9EBEF]"
            >
              Show archived
            </button>
          )}
        </div>
      </div>

      <div className="mt-4">
        <BrandTabs brands={f.brands} active={f.brand} onChange={f.setBrand} total={list.length} />
      </div>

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
              <span>Home</span>
              <span className="mx-1 text-faint">/</span>
              <span>Mobile Phones</span>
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
            <div className="mt-3 grid grid-cols-2 gap-4 md:grid-cols-3 md:gap-5 xl:grid-cols-4">
              {f.filtered.map((p) => (
                <ProductCard
                  key={p.id}
                  product={p}
                  index={0}
                  onAdd={() => {
                    if (p.id == null) return;
                    const pid = p.id;
                    addLine({
                      productId: pid,
                      quantity: 1,
                      selectedSpecs: p.specs,
                      selectedColor: p.color,
                      discountPct: 0,
                      imeis: [],
                    });
                    toast.success(`${p.name} added to cart`);
                  }}
                  onEdit={(product) => {
                    setEditingProduct({ id: product.id!, name: product.name });
                    setFormOpen(true);
                  }}
                  onArchive={(product) => void handleArchive(product)}
                  onStockAdjust={(product) => {
                    setStockProduct(product);
                    setStockOpen(true);
                  }}
                />
              ))}
            </div>
          )}
        </section>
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

      <StockDrawer
        open={stockOpen}
        onClose={() => setStockOpen(false)}
        product={stockProduct!}
      />

      <ProductForm
        open={formOpen}
        onClose={() => setFormOpen(false)}
        product={editingProduct ? list.find((p) => p.id === editingProduct.id) : undefined}
        categories={categories ?? []}
        onSave={handleSave}
      />
    </div>
  );
}

export default function Products() {
  const { user } = useAuth();
  if (user?.role === 'Worker') return <WorkerPOS title="Products" />;
  return <ManagerProducts />;
}
