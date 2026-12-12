import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Supplier } from '../../lib/db';
import { cn, money } from '../../lib/utils';
import { useAuth } from '../../store/AuthContext';
import { toast } from 'sonner';
import { Plus } from 'lucide-react';

export default function Suppliers() {
  const { user } = useAuth();

  const [formName, setFormName] = useState<string>('');
  const [formPhone, setFormPhone] = useState<string>('');
  const [formAddress, setFormAddress] = useState<string>('');
  const [formNote, setFormNote] = useState<string>('');
  const formNameRef = useRef<HTMLInputElement>(null);
  const formPhoneRef = useRef<HTMLInputElement>(null);

  const suppliers = useLiveQuery(() => db.suppliers.orderBy('name').toArray(), []);

  async function handleAdd() {
    if (!formName.trim()) {
      toast.error('Supplier name is required');
      return;
    }
    if (!formPhone.trim()) {
      toast.error('Phone number is required');
      return;
    }
    try {
      await db.suppliers.add({
        name: formName.trim(),
        phone: formPhone.trim(),
        address: formAddress.trim() || undefined,
        note: formNote.trim() || undefined,
      });
      setFormName('');
      setFormPhone('');
      setFormAddress('');
      setFormNote('');
      toast.success('Supplier added');
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to add supplier');
    }
  }

  return (
    <div className="p-4">
      <h2 className="text-[20px] font-bold text-ink mb-4">Suppliers</h2>

      <div className="rounded-[20x] bg-white p-5 shadow-soft mb-6">
        <p className="text-[15px] font-bold text-ink">Add Supplier</p>
        <form onSubmit={(e) => {
          e.preventDefault();
          handleAdd();
        }}>
          <div className="grid grid-cols-2 gap-4 mb-4">
            <div>
              <label className="block text-xs font-semibold text-muted mb-1">Name</label>
              <input
                ref={formNameRef}
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
                placeholder="Supplier name"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-muted mb-1">Phone</label>
              <input
                ref={formPhoneRef}
                value={formPhone}
                onChange={(e) => setFormPhone(e.target.value)}
                className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
                placeholder="+233 24 123 4567"
                required
              />
            </div>
          </div>

          <div className="mb-4">
            <label className="block text-xs font-semibold text-muted mb-1">Address</label>
            <input
              value={formAddress}
              onChange={(e) => setFormAddress(e.target.value)}
              className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
              placeholder="Street, City, Region"
            />
          </div>

          <div className="mb-4">
            <label className="block text-xs font-semibold text-muted mb-1">Note</label>
            <input
              value={formNote}
              onChange={(e) => setFormNote(e.target.value)}
              className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
              placeholder="e.g. Preferred vendor for phones"
            />
          </div>

          <button
            type="submit"
            className="w-full h-11 rounded-full bg-ink px-5 text-[13px] font-bold text-white transition hover:brightness-105"
          >
            Add Supplier
          </button>
        </form>
      </div>

      <div className="rounded-[20x] bg-white p-5 shadow-soft">
        <p className="text-[15px] font-bold text-ink">Supplier List</p>

        {suppliers.length === 0 ? (
          <p className="text-[13px] text-muted">No suppliers yet. Add one above.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-[#F3F4F6] text-muted">
                  <th className="px-5 py-3.5 font-semibold">Name</th>
                  <th className="px-5 py-3.5 font-semibold">Phone</th>
                  <th className="px-5 py-3.5 font-semibold">Address</th>
                  <th className="px-5 py-3.5 font-semibold">Note</th>
                  <th className="px-5 py-3.5 font-semibold" /> </th>
                </tr>
              </thead>
              <tbody>
                {suppliers.map((s) => (
                  <tr key={s.id} className="border-b border-[#F9FAFB] hover:bg-[#FDFDFD]">
                    <td className="px-5 py-3.5 text-ink">{s.name}</td>
                    <td className="px-5 py-3.5 text-muted">{s.phone}</td>
                    <td className="px-5 py-3.5 text-muted">{s.address || '-'}</td>
                    <td className="px-5 py-3.5 text-muted">{s.note || '-'}</td>
                    <td className="px-5 py-3.5">
                      <button
                        className="rounded-full bg-[#F3F4F6] px-2 text-[11px] text-ink transition hover:bg-gray-50"
                        title="View details"
                      >
                        View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}