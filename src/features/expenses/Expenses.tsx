import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Calendar,
  DollarSign,
  Menu,
  Milk,
  Phone,
  SlidersHorizontal,
  Trash,
  X,
} from 'lucide-react';
import { db, type Expense, type Shift, type User } from '../../lib/db';
import { cn, money } from '../../lib/utils';
import { useAuth } from '../../store/AuthContext';
import { CategoryPill, SearchInput } from '../../components/ui';
import { toast } from 'sonner';

export default function Expenses() {
  const { user, role } = useAuth();

  // --- Form state ---
  const [formDate, setFormDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [formAmount, setFormAmount] = useState<number>(0);
  const [formCategory, setFormCategory] = useState<'Rent' | 'Transport' | 'Airtime and data' | 'Salaries' | 'Utilities' | 'Repairs' | 'Stock' | 'Other'>('Transport');
  const [formPaidFrom, setFormPaidFrom] = useState<'Till' | 'MoMo' | 'Bank' | 'Owner'>('Till');
  const [formNote, setFormNote] = useState<string>('');
  const formNoteRef = useRef<HTMLTextAreaElement>(null);

  const categories = [
    'Rent', 'Transport', 'Airtime and data', 'Salaries', 'Utilities', 'Repairs', 'Stock', 'Other',
  ] as const;

  // --- Table state ---
  const [filterCategory, setFilterCategory] = useState<'All' | (typeof categories)[number]>('All');
  const [filterDate, setFilterDate] = useState<string>('');

  // --- Live data ---
  const allShifts = useLiveQuery(() => db.shifts.toArray(), []);
  const allExpenses = useLiveQuery(() => db.expenses.orderBy('date').reverse().toArray(), []);

  // --- Monthly totals per category ---
  const monthlyTotals = useMemo(() => {
    const map = new Map<string, number>();
    const now = new Date();
    const month = now.getMonth() + 1;
    const year = now.getFullYear();

    for (const e of allExpenses ?? []) {
      const eDate = new Date(e.date);
      if (eDate.getMonth() + 1 === month && eDate.getFullYear() === year) {
        map.set(e.category, (map.get(e.category) ?? 0) + e.amount);
      }
    }
    return map;
  }, [allExpenses]);

  // --- Filtered expenses ---
  const filteredExpenses = useMemo(() => {
    return (allExpenses ?? []).filter((e) => {
      const catMatch = filterCategory === 'All' || e.category === filterCategory;
      const dateMatch = !filterDate || new Date(e.date).toISOString().split('T')[0] === filterDate;
      return catMatch && dateMatch;
    });
  }, [allExpenses, filterCategory, filterDate]);

  // --- Category totals for the filtered set ---
  const categoryTotals = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of filteredExpenses) {
      map.set(e.category, (map.get(e.category) ?? 0) + e.amount);
    }
    return map;
  }, [filteredExpenses]);

  // --- Can worker record expenses? ---
  const canWorkerRecord = role === 'Worker' && allShifts?.some((s) => s.status === 'Open');

  // --- Handle form submit ---
  async function handleAdd() {
    // Validation
    if (formAmount <= 0) {
      toast.error('Amount must be greater than 0');
      return;
    }
    const future = new Date();
    future.setDate(future.getDate() + 1);
    if (new Date(formDate) > future) {
      toast.error('Date must not be in the future');
      return;
    }
    if (!formCategory) {
      toast.error('Category is required');
      return;
    }
    if (formCategory === 'Other' && !formNote.trim()) {
      toast.error('A note is required for "Other" category');
      return;
    }

    // Worker can only add Till expenses during an open shift
    if (role === 'Worker' && formPaidFrom === 'Till') {
      const openShift = allShifts?.find((s) => s.status === 'Open');
      if (!openShift) {
        toast.error('You can only record Till expenses during an open shift');
        return;
      }
    }

    const newExpense: Expense = {
      id: undefined,
      date: formDate,
      amount: formAmount,
      category: formCategory,
      paidFrom: formPaidFrom,
      note: formCategory === 'Other' ? formNote : undefined,
      shiftId: role === 'Worker' && formPaidFrom === 'Till' ? (allShifts?.find((s) => s.status === 'Open')?.id ?? undefined) : undefined,
      userId: user!.id!,
      userName: user!.fullName,
    };

    try {
      await db.expenses.add(newExpense);
      // If paid from Till, also update the shift's countedCash and variance
      if (formPaidFrom === 'Till') {
        const shift = allShifts?.find((s) => s.status === 'Open');
        if (shift) {
          const counted = (shift.countedCash ?? 0) + formAmount;
          await db.shifts.update(shift.id!, { countedCash: counted });
          // Recompute expected: openingFloat + cashTaken - changeGiven - refunds - expenses + debtPayments
          // For now just update variance roughly (this is simplified)
          await db.shifts.update(shift.id!, {
            variance: (shift.openingFloat ?? 0) + (shift.countedCash ?? 0) - (shift.countedCash ?? 0) - formAmount,
          });
        }
      }
      setFormAmount(0);
      setFormNote('');
      setFormCategory('Transport');
      toast.success('Expense recorded');
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to record expense');
    }
  }

  // --- Handle delete (Manager only) ---
  async function handleDelete(id: number) {
    if (role !== 'Manager') {
      toast.error('Only managers can delete expenses');
      return;
    }
    try {
      await db.expenses.delete(id);
      toast.success('Expense deleted');
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to delete expense');
    }
  }

  return (
    <div className="p-4">
      <h2 className="text-[20px] font-bold text-ink mb-4">Expenses</h2>

      {/* --- Form --- */}
      <div className="rounded-[20px] bg-white p-5 shadow-soft mb-6">
        <p className="text-[15px] font-bold text-ink">Record Expense</p>
        <form
          onSubmit={e => {
            e.preventDefault();
            handleAdd();
          }}
        >
          <div className="grid grid-cols-2 gap-4 mb-4">
            <div>
              <label className="block text-xs font-semibold text-muted mb-1">Date</label>
              <input
                type="date"
                value={formDate}
                onChange={(e) => setFormDate(e.target.value)}
                min={new Date().toISOString().split('T')[0]}
                className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-muted mb-1">Amount (GH₵)</label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={formAmount}
                onChange={(e) => setFormAmount(Number(e.target.value) || 0)}
                className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
                placeholder="0.00"
              />
            </div>
          </div>

          <div className="mb-4">
            <label className="block text-xs font-semibold text-muted mb-1">Category</label>
            <div className="grid grid-cols-2 gap-2">
              {categories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setFormCategory(cat as any)}
                  className={cn(
                    'rounded-full px-3 py-1.5 text-[11px] font-semibold transition',
                    formCategory === cat
                      ? 'bg-brand-50 text-brand-600'
                      : 'text-[#374151] hover:bg-gray-50',
                  )}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="mb-4">
            <label className="block text-xs font-semibold text-muted mb-1">Paid from</label>
            <div className="grid grid-cols-2 gap-2">
              {[ 'Till', 'MoMo', 'Bank', 'Owner' ].map((pf) => (
                <button
                  key={pf}
                  onClick={() => setFormPaidFrom(pf as any)}
                  className={cn(
                    'rounded-full px-3 py-1.5 text-[11px] font-semibold transition',
                    formPaidFrom === pf
                      ? 'bg-brand-50 text-brand-600'
                      : 'text-[#374151] hover:bg-gray-50',
                  )}
                >
                  {pf}
                </button>
              ))}
            </div>
          </div>

          {formCategory === 'Other' && (
            <div className="mb-4">
              <label className="block text-xs font-semibold text-muted mb-1">Note (required for Other)</label>
              <textarea
                ref={formNoteRef}
                value={formNote}
                onChange={(e) => setFormNote(e.target.value)}
                rows={2}
                placeholder="e.g. Gift for partner..."
                className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
                required
              /></label>
            </div>
          )}

          <button
            type="submit"
            disabled={!formAmount || formCategory === 'Other' && !formNote.trim()}
            className="w-full h-11 rounded-full bg-ink px-5 text-[13px] font-bold text-white transition hover:brightness-105"
          >
            {role === 'Worker' && !canWorkerRecord
              ? 'Shift not open'
              : 'Record Expense'}
          </button>
        </form>
      </div>

      {/* --- Table with filters --- */}
      {role === 'Manager' && (
        <div className="rounded-[20px] bg-white p-5 shadow-soft">
          <p className="text-[15px] font-bold text-ink">Filters</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-semibold text-muted mb-1">Category</label>
              <select
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value as any)}
                className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
              >
                <option value="All">All categories</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-muted mb-1">Date</label>
              <input
                type="date"
                value={filterDate}
                onChange={(e) => setFilterDate(e.target.value)}
                className="w-full h-10 rounded-2xl bg-[#F9FAFB] px-4 text-[13px] text-ink outline-none focus:ring-2 focus:ring-brand-100"
              />
            </div>
          </div>
        </div>
      )}

      {/* --- Expenses table --- */}
      <div className="mt-6 rounded-[20px] bg-white p-5 shadow-soft">
        <p className="text-[15px] font-bold text-ink">Expense History</p>

        {filteredExpenses.length === 0 ? (
          <p className="text-[13px] text-muted">No expenses recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-[#F3F4F6] text-muted">
                  <th className="px-5 py-3.5 font-semibold">Date</th>
                  <th className="px-5 py-3.5 font-semibold">Amount</th>
                  <th className="px-5 py-3.5 font-semibold">Category</th>
                  <th className="px-5 py-3.5 font-semibold">Paid from</th>
                  <th className="px-5 py-3.5 font-semibold">Note</th>
                  <th className="px-5 py-3.5 font-semibold">By</th>
                  {role === 'Manager' && <th className="px-5 py-3.5 font-semibold" /> }
                </tr>
              </thead>
              <tbody>
                {filteredExpenses.map((e) => (
                  <tr key={e.id} className="border-b border-[#F9FAFB] hover:bg-[#FDFDFD]">
                    <td className="px-5 py-3.5 text-muted">{e.date}</td>
                    <td className="px-5 py-3.5 font-bold text-brand-600">{money(e.amount)}</td>
                    <td className="px-5 py-3.5 text-muted">{e.category}</td>
                    <td className="px-5 py-3.5 text-muted">{e.paidFrom}</td>
                    <td className="px-5 py-3.5 text-muted">{e.note || '-'}</td>
                    <td className="px-5 py-3.5 text-ink"><span className="font-bold">{e.userName}</span></td>
                    {role === 'Manager' && (
                      <td className="px-5 py-3.5">
                        {role === 'Manager' ? (
                          <button
                            onClick={() => handleDelete(e.id!)}
                            title="Delete"
                            className="rounded-full bg-red-50 px-2 text-[11px] font-bold text-red-500 transition hover:bg-red-100"
                          >
                            Delete
                          </button>
                        ) : (
                          <span className="text-[11px] text-faint">Recorded by {e.userName}</span>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* --- Monthly totals per category --- */}
        {role === 'Manager' && (
          <div className="mt-6 p-4 bg-[#F9FAFB] rounded-[16px]">
            <p className="text-[15px] font-bold text-ink">Monthly Total</p>
            <p className="text-xs text-faint">Current month ({new Date().toLocaleString('en-GB', { month: 'short' })})</p>
            <div className="mt-3 space-y-2">
              {categories.map((cat) => {
                const total = monthlyTotals.get(cat) ?? 0;
                if (total > 0) {
                  return (
                    <div key={cat} className="flex items-center justify-between text-[12px]">
                      <span className="text-muted">{cat}</span>
                      <span className="font-bold text-brand-600">{money(total)}</span>
                    </div>
                  );
                }
                return null;
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}