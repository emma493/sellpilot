import { useCallback, useEffect, useState } from 'react';
import type { Product } from '../../lib/db';
import { SlideOver } from '../../components/ui';
import { ProductExtras, type Extras, emptyExtras } from '../shop/ProductExtras';
import { useConfig } from '../../store/ConfigContext';

interface ProductFormProps {
  open: boolean;
  onClose: () => void;
  product?: Product; // when editing, pre-fill fields
  onSave: (values: {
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
    unit: string;
    wholesalePrice: string;
    wholesaleMin: string;
    expiryDate: string;
    warrantyMonths: string;
    packs: { name: string; size: string; price: string }[];
  }) => void;
  categories: string[];
}

function showModel(businessTypes: string[]) {
  return businessTypes.includes('electronics');
}
function showSpecs(businessTypes: string[]) {
  return businessTypes.includes('electronics');
}
function showColor(businessTypes: string[]) {
  return businessTypes.includes('electronics') || businessTypes.includes('fashion');
}
function showTracksImei(features: Record<string, boolean>, businessTypes: string[]) {
  return features.imei === true && businessTypes.includes('electronics');
}

export default function ProductForm({ open, onClose, product, onSave, categories }: ProductFormProps) {
  const { businessTypes, features, units } = useConfig();
  const [name, setName] = useState(product?.name ?? '');
  const [brand, setBrand] = useState(product?.brand ?? '');
  const [model, setModel] = useState(product?.model ?? '');
  const [specs, setSpecs] = useState(product?.specs ?? '');
  const [color, setColor] = useState(product?.color ?? '');
  const [category, setCategory] = useState(product?.category ?? (categories[0] ?? ''));
  const [price, setPrice] = useState(product?.price ?? 0);
  const [originalPrice, setOriginalPrice] = useState(product?.originalPrice ?? 0);
  const [costPrice, setCostPrice] = useState(product?.costPrice ?? 0);
  const [stock, setStock] = useState(product?.stock ?? 0);
  const [lowStockThreshold, setLowStockThreshold] = useState(product?.lowStockThreshold ?? 3);
  const [tracksImei, setTracksImei] = useState(showTracksImei(features, businessTypes) ? (product?.tracksImei ?? false) : false);
  const [isArchived, setIsArchived] = useState(product?.isArchived ?? false);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(product?.imageUrl ?? null);
  const [busy, setBusy] = useState(false);
  const [extras, setExtras] = useState<Extras>(() => emptyExtras((product as any)?.unit ?? (units[0] ?? 'piece')));

  // When editing, load packs from server into extras
  useEffect(() => {
    if (!open || !product) return;
    (async () => {
      try {
        const res = await fetch(`/api/packs`);
        const packs = await res.json();
        const productPacks = Array.isArray(packs) ? packs.filter((p: any) => p.productId === product.id) : [];
        setExtras((e) => ({
          ...e,
          unit: (product as any).unit ?? e.unit,
          wholesalePrice: ((product as any).wholesalePrice ?? 0) > 0 ? String((product as any).wholesalePrice) : '',
          wholesaleMin: ((product as any).wholesaleMinQty ?? 0) > 0 ? String((product as any).wholesaleMinQty) : '',
          expiryDate: (product as any).expiryDate ?? '',
          warrantyMonths: ((product as any).warrantyMonths ?? 0) > 0 ? String((product as any).warrantyMonths) : '',
          packs: productPacks.map((p: any) => ({
            name: p.name,
            size: String(p.size),
            price: String(p.price),
          })),
        }));
      } catch { /* packs not available yet */ }
    })();
  }, [open, product]);

  /** Resize an image file to 600px wide JPEG at 0.8 quality. */
  const resizeImage = useCallback((file: File): Promise<Blob> => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxWidth = 600;
        const scale = maxWidth / img.width;
        if (scale < 1) {
          canvas.width = maxWidth;
          canvas.height = Math.max(1, img.height * scale);
        } else {
          canvas.width = img.width;
          canvas.height = img.height;
        }
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('No canvas context'));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error('toBlob failed'))),
          'image/jpeg',
          0.8,
        );
      };
      img.onerror = () => reject(new Error('Image load failed'));
      img.src = URL.createObjectURL(file);
    });
  }, []);

  const handleImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    setImageFile(file);
    try {
      const blob = await resizeImage(file);
      setImagePreview(URL.createObjectURL(blob));
    } catch {
      setImagePreview(URL.createObjectURL(file));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      let imageBlob: Blob | undefined;
      let imageUrl: string | undefined;
      if (imageFile) {
        imageBlob = await resizeImage(imageFile);
        imageUrl = undefined; // uploaded photo replaces any remote URL
      } else if (product) {
        imageUrl = product.imageUrl;
      }
      onSave({
        name: name.trim(),
        brand: brand.trim(),
        model: model.trim(),
        specs: specs.trim(),
        color: color.trim(),
        category,
        price,
        originalPrice,
        costPrice: costPrice || undefined,
        stock,
        imageBlob,
        imageUrl,
        lowStockThreshold,
        tracksImei: showTracksImei(features, businessTypes) ? tracksImei : false,
        isArchived,
        unit: extras.unit,
        wholesalePrice: extras.wholesalePrice,
        wholesaleMin: extras.wholesaleMin,
        expiryDate: extras.expiryDate,
        warrantyMonths: extras.warrantyMonths,
        packs: extras.packs,
      });
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  const showModelField = showModel(businessTypes);
  const showSpecsField = showSpecs(businessTypes);
  const showColorField = showColor(businessTypes);
  const showImeiField = showTracksImei(features, businessTypes);

  return (
    <SlideOver
      open={open}
      onClose={onClose}
      title={product ? 'Edit Product' : 'Add New Product'}
      footer={
        <div className="flex gap-2">
          <button
            onClick={onClose}
            className="h-11 flex-1 rounded-full bg-[#F3F4F6] text-[13px] font-bold text-ink transition hover:bg-[#E9EBEF]"
          >
            Cancel
          </button>
          <button
            onClick={(e) => {
              e.preventDefault();
              const form = e.currentTarget.closest('form');
              form?.requestSubmit();
            }}
            disabled={busy || !name.trim()}
            className="h-11 flex-[2] rounded-full bg-gradient-to-br from-brand-500 to-brand-700 text-[13px] font-bold text-white shadow-glow transition disabled:opacity-60"
          >
            {busy ? 'Saving…' : 'Save Product'}
          </button>
        </div>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid gap-4">
          <div>
            <label className="block text-xs font-semibold text-ink mb-1">Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. iPhone 17 Pro"
              className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
            />
          </div>
          {showBrandField() && (
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-ink mb-1">Brand</label>
                <input
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  placeholder="e.g. Apple"
                  className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
                />
              </div>
              {showModelField && (
                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">Model</label>
                  <input
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder="e.g. 17 Pro"
                    className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
                  />
                </div>
              )}
            </div>
          )}
          {showSpecsField && (
            <div>
              <label className="block text-xs font-semibold text-ink mb-1">Specs (RAM/Storage)</label>
              <input
                value={specs}
                onChange={(e) => setSpecs(e.target.value)}
                placeholder="e.g. 8/256"
                className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
              />
              <p className="mt-1 text-[11px] text-faint">Used for RAM/storage filters</p>
            </div>
          )}
          {showColorField && (
            <div>
              <label className="block text-xs font-semibold text-ink mb-1">Colour</label>
              <input
                value={color}
                onChange={(e) => setColor(e.target.value)}
                placeholder="e.g. Silver"
                className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-ink mb-1">Category</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
            >
              {categories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-ink mb-1">Selling Price</label>
              <input
                type="number"
                value={price}
                onChange={(e) => setPrice(Number(e.target.value) || 0)}
                className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink mb-1">Original Price</label>
              <input
                type="number"
                value={originalPrice}
                onChange={(e) => setOriginalPrice(Number(e.target.value) || 0)}
                className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink mb-1">Cost Price</label>
              <input
                type="number"
                value={costPrice}
                onChange={(e) => setCostPrice(Number(e.target.value) || 0)}
                className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
              />
              <p className="mt-1 text-[11px] text-faint">Used for profit reports; leave 0 for unknown</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-ink mb-1">Stock</label>
              <input
                type="number"
                value={stock}
                onChange={(e) => setStock(Number(e.target.value) || 0)}
                className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink mb-1">Low Stock Threshold</label>
              <input
                type="number"
                value={lowStockThreshold}
                onChange={(e) => setLowStockThreshold(Number(e.target.value) || 3)}
                className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
              />
              <p className="mt-1 text-[11px] text-faint">Bell shows products at/below this</p>
            </div>
          </div>
          <ProductExtras value={extras} onChange={setExtras} />
          {showImeiField && (
            <div className="flex items-end">
              <label className="flex items-center gap-2 text-xs font-semibold text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={tracksImei}
                  onChange={(e) => setTracksImei(e.target.checked)}
                  className="rounded bg-[#F9FAFB] text-brand-600 focus:ring-brand-100"
                />
                Serial number (IMEI)
              </label>
            </div>
          )}
          <div className="border-2 border-dashed border-[#F3F4F6] rounded-2xl bg-[#F9FAFB]/50 p-4 text-center hover:bg-[#F3F4F6] transition">
            <svg className="mx-auto h-12 w-12 text-muted mb-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
            <p className="text-xs text-muted mb-2">Product photo</p>
            <input
              type="file"
              accept="image/*"
              onChange={handleImageChange}
              className="block w-full text-sm text-muted file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-brand-50 file:text-brand-600 hover:file:bg-brand-100"
            />
            {imagePreview && (
              <p className="mt-2 text-xs text-muted">Photo will be saved with product</p>
            )}
          </div>
          {product && (
            <div className="pt-2 border-t border-[#F3F4F6]">
              <label className="flex items-center gap-2 text-xs font-semibold text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={isArchived}
                  onChange={(e) => setIsArchived(e.target.checked)}
                  className="rounded bg-[#F9FAFB] text-brand-600 focus:ring-brand-100"
                />
                Archive this product
              </label>
            </div>
          )}
        </div>
      </form>
    </SlideOver>
  );
}

function showBrandField() {
  return true; // Brand always shown
}
