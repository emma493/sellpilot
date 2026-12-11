import { useState } from 'react';
import { Archive, Edit2, Plus, Zap } from 'lucide-react';
import type { Product } from '../lib/db';
import { productImageSrc, placeholderSVG } from '../lib/images';
import { cn, money } from '../lib/utils';
import { DiscountBadge, RatingStars } from './ui';

export default function ProductCard({
  product,
  index,
  onAdd,
  onEdit,
  onArchive,
  onStockAdjust,
}: {
  product: Product;
  index: number;
  onAdd: () => void;
  onEdit?: (product: Product) => void;
  onArchive?: (product: Product) => void;
  onStockAdjust?: (product: Product) => void;
}) {
  const [err, setErr] = useState(false);
  const out = (product.stock ?? 0) <= 0;
  const threshold = product.lowStockThreshold ?? 3;
  const low = !out && (product.stock ?? 0) <= threshold;
  const src = err ? placeholderSVG(product.name, product.specs) : productImageSrc(product);
  const pct =
    product.originalPrice > product.price
      ? Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)
      : 0;

  return (
    <div
      onClick={() => {
        if (!out) onAdd();
      }}
      title={out ? 'Out of stock' : `Add ${product.name} to cart`}
      className={cn(
        'group flex cursor-pointer flex-col rounded-[20px] bg-white p-3 shadow-soft transition duration-200 hover:-translate-y-1 hover:shadow-shell',
        out && 'cursor-not-allowed opacity-80 hover:translate-y-0',
      )}
    >
      <div className="relative grid h-[180px] w-full shrink-0 place-items-center overflow-hidden rounded-[16px] bg-cardbg">
        <img
          src={src}
          alt={product.name}
          loading="lazy"
          onError={() => setErr(true)}
          className="max-h-[160px] w-auto max-w-[85%] object-contain drop-shadow-xl transition duration-300 group-hover:scale-105"
        />
        {pct > 0 && (
          <span className="absolute left-2 top-2">
            <DiscountBadge pct={pct} />
          </span>
        )}
        {low && !out && (
          <span className="absolute right-2 top-2 inline-flex items-center gap-1 px-2 py-1 rounded-full bg-amber-100 text-[10px] font-bold text-amber-800 border border-amber-200">
            Low
          </span>
        )}
        {out && (
          <span className="absolute inset-x-2 bottom-2 rounded-full bg-ink/90 px-2.5 py-1 text-center text-[10px] font-bold uppercase tracking-wide text-white">
            Out of stock
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col px-1 pb-1 pt-2.5">
        <p className="text-[10px] font-bold uppercase tracking-wider text-faint">{product.brand}</p>
        <p className="mt-0.5 line-clamp-2 min-h-[32px] text-[13px] font-semibold leading-tight text-ink">
          {product.name}
        </p>
        <p className="mt-0.5 text-[11px] text-faint">
          {(product.ramGb ?? 0) > 0 ? `${product.ramGb}GB RAM · ` : ''}
          {(product.storageGb ?? 0) > 0 ? `${product.storageGb}GB · ` : ''}
          {product.color}
        </p>
        <RatingStars rating={product.rating ?? 0} count={product.reviewCount ?? 0} className="mt-1" />

        <div className="mt-1.5 flex items-end justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-[15px] font-extrabold text-ink">{money(product.price)}</p>
            {pct > 0 && (
              <p className="text-[12px] font-normal text-faint line-through">{money(product.originalPrice)}</p>
            )}
          </div>
          <button
            disabled={out}
            onClick={(e) => {
              e.stopPropagation();
              onAdd();
            }}
            title={out ? 'Out of stock' : `Add ${product.name} to cart`}
            className={cn(
              'grid h-9 w-9 shrink-0 place-items-center rounded-full text-white shadow-glow transition hover:scale-105 hover:brightness-105 active:scale-95 disabled:bg-gray-200 disabled:shadow-none',
              index % 2 === 0 ? 'bg-gradient-to-br from-[#FF7A00] to-[#FF4D00]' : 'bg-ink',
            )}
          >
            <Plus size={17} strokeWidth={2.5} />
          </button>
        </div>
        {(onEdit || onArchive || onStockAdjust) && (
          <div className="flex gap-2 mt-2">
            {onEdit && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onEdit(product);
                }}
                title="Edit product"
                className="flex-1 h-9 rounded-full bg-[#F3F4F6] text-[11px] font-bold text-ink transition hover:bg-brand-50 hover:text-white flex items-center justify-center gap-1.5"
              >
                <Edit2 size={12} />
                <span>Edit</span>
              </button>
            )}
            {onArchive && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onArchive(product);
                }}
                title="Archive product"
                className="flex-1 h-9 rounded-full bg-red-50 text-[11px] font-bold text-red-600 transition hover:bg-red-100 flex items-center justify-center gap-1.5"
              >
                <Archive size={12} />
                <span>Archive</span>
              </button>
            )}
            {onStockAdjust && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onStockAdjust(product);
                }}
                title="Adjust stock"
                className="flex-1 h-9 rounded-full bg-[#F3F4F6] text-[11px] font-bold text-ink transition hover:bg-brand-50 hover:text-white flex items-center justify-center gap-1.5"
              >
                <Zap size={12} />
                <span>Stock</span>
              </button>
            )}
          </div>
        )}
        {low && (
          <p className="mt-1 text-[11px] font-bold text-red-500">Only {product.stock} left in stock</p>
        )}
      </div>
    </div>
  );
}
