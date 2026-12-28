import { useMemo, useState } from 'react';
import { useQuery, useMutation } from '../../lib/useQuery';
import { Camera, Flag, RotateCcw, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { type Product } from '../../lib/db';
import { placeholderSVG } from '../../lib/images';
import { cn, money } from '../../lib/utils';
import { SearchInput } from '../../components/ui';

interface ImageProduct extends Product {
  imageFlag: boolean;
}

function Thumb({ product, size = 'h-20 w-20' }: { product: ImageProduct; size?: string }) {
  const [err, setErr] = useState(false);
  const src = err ? placeholderSVG(product.name, product.specs) : (product.imageUrl ?? placeholderSVG(product.name, product.specs));
  return (
    <div className={cn('grid shrink-0 place-items-center overflow-hidden rounded-2xl bg-cardbg', size)}>
      <img
        key={src}
        src={src}
        alt={product.name}
        loading="lazy"
        onError={() => setErr(true)}
        className="max-h-full w-auto object-contain"
      />
    </div>
  );
}

export default function ImageAudit() {
  const { data: productsRaw, refetch: refetchProducts } = useQuery<ImageProduct[]>('/api/products', [], 0);
  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);

  const list = productsRaw ?? [];

  const stats = useMemo(() => {
    const withPhoto = list.filter((p) => !!p.imageUrl).length;
    const flagged = list.filter((p) => p.imageFlag).length;
    return { total: list.length, withPhoto, withoutPhoto: list.length - withPhoto, flagged };
  }, [list]);

  const visible = useMemo(() => {
    const flagged = list.filter((p) => p.imageFlag);
    const rest = list.filter((p) => !p.imageFlag);
    const q = query.trim().toLowerCase();
    const match = (p: ImageProduct) => !q || `${p.name} ${p.brand}`.toLowerCase().includes(q);
    return { flagged: flagged.filter(match), rest: rest.filter(match) };
  }, [list, query]);

  const { run: updateProductRun } = useMutation();

  async function persistImage(p: ImageProduct, url: string | null) {
    if (p.id == null) return;
    setSaving(true);
    try {
      if (url == null) {
        await updateProductRun(`/api/products/${p.id}`, { imageFlag: p.imageFlag }, 'PATCH');
        toast.success(`${p.name}: photo removed (placeholder will show)`);
      } else {
        toast.error('Image uploads are handled by the server — use the Settings shop screen.');
      }
      setEditingId(null);
    } finally {
      setSaving(false);
    }
  }

  function openEditor(p: ImageProduct) {
    setEditingId(p.id!);
    setDraft(p.imageUrl ?? '');
  }

  function resetToCatalog() {
    toast.info('Catalog photos were removed in the migration — upload a photo in Settings instead.');
  }

  async function toggleFlag(p: ImageProduct) {
    if (p.id == null) return;
    const res = await updateProductRun(`/api/products/${p.id}`, { imageFlag: !p.imageFlag }, 'PATCH');
    if (res) {
      if (!p.imageFlag) toast.info(`${p.name} flagged for image fix`);
      void refetchProducts();
    }
  }

  function Row({ p }: { p: ImageProduct }) {
    const isEditing = editingId === p.id;
    const preview = draft.trim() || placeholderSVG(p.name, p.specs);
    return (
      <div className={cn('rounded-[20px] bg-white p-4 shadow-soft', p.imageFlag && 'ring-2 ring-red-400')}>
        <div className="flex items-start gap-3">
          <Thumb product={p} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="truncate text-[14px] font-bold text-ink">{p.name}</p>
              {p.imageFlag && (
                <span className="shrink-0 rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-500">
                  FLAGGED
                </span>
              )}
            </div>
            <p className="text-[12px] text-muted">
              {p.brand} · {money(p.price)}
            </p>
            <p className="mt-1 truncate text-[11px] text-faint" title={p.imageUrl ?? '(no photo — placeholder)'}>
              {p.imageUrl ?? '(no photo — placeholder)'}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {!isEditing ? (
                <>
                  <button
                    onClick={() => openEditor(p)}
                    className="rounded-full bg-ink px-3.5 py-1.5 text-[12px] font-bold text-white transition hover:brightness-125"
                  >
                    Change photo
                  </button>
                  <button
                    onClick={() => toggleFlag(p)}
                    title={p.imageFlag ? 'Unflag' : 'Flag as wrong photo'}
                    className={cn(
                      'grid h-8 w-8 place-items-center rounded-full transition',
                      p.imageFlag ? 'bg-red-500 text-white' : 'bg-[#F3F4F6] text-muted hover:text-red-500',
                    )}
                  >
                    <Flag size={13} />
                  </button>
                  {p.imageUrl && (
                    <button
                      onClick={() => persistImage(p, null)}
                      title="Remove photo"
                      className="grid h-8 w-8 place-items-center rounded-full bg-[#F3F4F6] text-muted transition hover:text-red-500"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </>
              ) : null}
            </div>
          </div>
        </div>

        {isEditing && (
          <div className="mt-3 rounded-2xl bg-[#F9FAFB] p-3">
            <div className="flex items-start gap-3">
              <div className="grid h-24 w-24 shrink-0 place-items-center overflow-hidden rounded-xl bg-cardbg">
                <img src={preview} alt="Preview" className="max-h-full w-auto object-contain" onError={(e) => { (e.target as HTMLImageElement).src = placeholderSVG(p.name, p.specs); }} />
              </div>
              <div className="min-w-0 flex-1">
                <label className="text-[11px] font-bold uppercase tracking-wide text-muted">
                  Paste image URL
                  <input
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="https://…"
                    className="mt-1 h-10 w-full rounded-xl bg-white px-3 text-[13px] text-ink outline-none ring-1 ring-[#E5E7EB] focus:ring-2 focus:ring-brand-100"
                  />
                </label>
                <p className="mt-1 text-[11px] text-faint">Preview only — press Save to apply. Use royalty-free or licensed links.</p>
              </div>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <button
                onClick={() => persistImage(p, draft.trim() || null)}
                disabled={saving}
                className="flex items-center gap-1.5 rounded-full bg-gradient-to-br from-[#FF7A00] to-[#FF4D00] px-4 py-2 text-[12px] font-bold text-white shadow-glow transition hover:brightness-105 disabled:opacity-50"
              >
                <Save size={13} /> {saving ? 'Saving…' : 'Save photo'}
              </button>
              <button
                onClick={() => resetToCatalog()}
                disabled={saving}
                title="Reset to catalog"
                className="flex items-center gap-1.5 rounded-full bg-[#EDEEF1] px-4 py-2 text-[12px] font-bold text-ink transition hover:bg-[#E0E3E8] disabled:opacity-50"
              >
                <RotateCcw size={13} /> Reset to catalog
              </button>
              <button
                onClick={() => setEditingId(null)}
                className="rounded-full px-4 py-2 text-[12px] font-bold text-muted hover:text-ink"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-[22px] font-bold tracking-tight text-ink">
            <Camera size={20} /> Image Audit
          </h1>
          <p className="text-[13px] text-muted">
            Every product photo, large. Flag wrong ones — your edits survive restarts.
          </p>
        </div>
        <SearchInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a phone…" className="w-44 md:w-60" />
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        {[
          { label: 'Products', value: stats.total },
          { label: 'With photo', value: stats.withPhoto },
          { label: 'Placeholder', value: stats.withoutPhoto },
          { label: 'Flagged', value: stats.flagged },
        ].map((s) => (
          <div key={s.label} className="rounded-[20px] bg-white p-4 shadow-soft">
            <p className="text-[22px] font-extrabold text-ink">{s.value}</p>
            <p className="text-[12px] text-muted">{s.label}</p>
          </div>
        ))}
      </div>

      {visible.flagged.length > 0 && (
        <>
          <h2 className="mb-2 mt-6 text-[15px] font-bold text-red-500">Flagged for fix ({visible.flagged.length})</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {visible.flagged.map((p) => (
              <Row key={p.id} p={p} />
            ))}
          </div>
        </>
      )}

      <h2 className="mb-2 mt-6 text-[15px] font-bold text-ink">All products ({visible.rest.length})</h2>
      {visible.rest.length === 0 ? (
        <p className="rounded-[20px] bg-white p-8 text-center text-[13px] text-muted shadow-soft">No products match “{query}”.</p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {visible.rest.map((p) => (
            <Row key={p.id} p={p} />
          ))}
        </div>
      )}
    </div>
  );
}
