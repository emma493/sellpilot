import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { db, type Product } from '../../lib/db';
import ProductCard from '../../components/ProductCard';
import ProductForm from './ProductForm';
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
import WorkerPOS from '../pos/WorkerPOS';
import { SORT_OPTIONS, useProductFilters } from '../catalog/useProductFilters';
import FilterPanel from '../catalog/FilterPanel';

function ManagerProducts() {
  const products = useLiveQuery(() => db.products.orderBy('name').toArray(), []);
  const [showArchived, setShowArchived] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<{ id: number; name: string } | null>(null);

  // Hide archived products by default; manager can opt in with the toggle.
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
    imageBlob?: Blob;
    imageUrl?: string;
    lowStockThreshold: number;
    tracksImei: boolean;
    isArchived: boolean;
  }) {
    try {
      if (editingProduct) {
        const existing = await db.products.get(editingProduct.id);
        if (existing) {
          const updates: Record<string, unknown> = {
            name: values.name,
            brand: values.brand,
            model: values.model,
            specs: values.specs,
            color: values.color,
            category: values.category,
            price: values.price,
            originalPrice: values.originalPrice,
            costPrice: values.costPrice,
            stock: values.stock,
            lowStockThreshold: values.lowStockThreshold,
            tracksImei: values.tracksImei,
            isArchived: values.isArchived,
          };
          if (values.imageBlob) {
            updates.imageBlob = values.imageBlob;
            updates.imageUrl = undefined;
          } else if (values.imageUrl) {
            updates.imageUrl = values.imageUrl;
          }
          await db.products.update(editingProduct.id, updates);
          toast.success('Product updated');
        }
      } else {
        await db.products.add({
          name: values.name,
          brand: values.brand,
          model: values.model,
          specs: values.specs,
          color: values.color,
          category: values.category,
          price: values.price,
          originalPrice: values.originalPrice,
          costPrice: values.costPrice,
          stock: values.stock,
          imageBlob: values.imageBlob,
          imageUrl: values.imageUrl,
          isPopular: false,
          createdAt: new Date().toISOString(),
          lowStockThreshold: values.lowStockThreshold,
          tracksImei: values.tracksImei,
          isArchived: values.isArchived,
        });
        toast.success('Product added');
      }
    } catch {
      toast.error('Failed to save product');
    } finally {
      setFormOpen(false);
      setEditingProduct(null);
    }
  }

  async function handleArchive(product: Product) {
    if (product.id == null) return;
    const allOrders = await db.orders.toArray();
    const usedInOrder = allOrders.some((o) => o.items.some((i) => i.productId === product.id));
    const movements = await db.stockMovements.where('productId').equals(product.id).count();
    if (usedInOrder || movements > 0) {
      await db.products.update(product.id, { isArchived: true });
      toast.success('Product archived');
    } else {
      if (window.confirm(`Delete "${product.name}"? This cannot be undone.`)) {
        await db.products.delete(product.id);
        toast.success('Product deleted');
      }
    }
  }

  return (
    <div className="mx-auto max-w-7xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight text-ink">Products</h1>
          <p className="text-[13px] text-muted">
            {visibleProducts.length} phones in catalog{showArchived ? ' (incl. archived)' : ''}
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
        <BrandTabs brands={f.brands} active={f.brand} onChange={f.setBrand} total={visibleProducts.length} />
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
              {f.filtered.map((p, i) => (
                <ProductCard
                  key={p.id}
                  product={p}
                  index={i}
                  onAdd={() => toast.info('Managers cannot sell — this catalog is read-only.')}
                  onEdit={(product) => {
                    setEditingProduct({ id: product.id!, name: product.name });
                    setFormOpen(true);
                  }}
                  onArchive={(product) => void handleArchive(product)}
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

      <ProductForm
        open={formOpen}
        onClose={() => setFormOpen(false)}
        product={editingProduct ? (products ?? []).find((p) => p.id === editingProduct.id) : undefined}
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
