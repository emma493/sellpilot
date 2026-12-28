import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { useQuery, useMutation } from '../../lib/useQuery';
import { clientHash, newSalt } from '../../lib/password';
import { input, primary, secondary } from '../../lib/online';

type Member = { id: number; fullName: string; email: string; role: string; active: number };
const card = 'space-y-2 rounded-3xl bg-white p-4 shadow-soft';

export default function Staff() {
  const { data, refetch } = useQuery<Member[]>('/api/online/staff');
  const { run, busy, error } = useMutation();
  const [f, setF] = useState({ fullName: '', email: '', password: '', role: 'Worker' });
  const [reset, setReset] = useState({ phone: '', password: '' });

  async function add(e: FormEvent) {
    e.preventDefault();
    if (f.password.length < 10) return void toast.error('Password needs at least 10 characters.');
    const salt = newSalt();
    if (await run('/api/online/staff', { fullName: f.fullName, email: f.email, role: f.role, salt, clientHash: await clientHash(f.password, salt) })) {
      toast.success('Account created');
      setF({ fullName: '', email: '', password: '', role: 'Worker' });
      refetch();
    }
  }
  async function resetCustomer(e: FormEvent) {
    e.preventDefault();
    if (reset.password.length < 8) return void toast.error('Password needs at least 8 characters.');
    const salt = newSalt();
    if (await run('/api/online/reset-shopper', { phone: reset.phone, salt, clientHash: await clientHash(reset.password, salt) })) {
      toast.success('Tell the customer the new password');
      setReset({ phone: '', password: '' });
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-3">
      <h1 className="text-[22px] font-bold text-ink">Staff</h1>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <form onSubmit={add} className={card}>
        <select aria-label="Role" className={input} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
          <option>Worker</option><option>Delivery</option><option>Manager</option>
        </select>
        <input aria-label="Full name" placeholder="Full name" required className={input} value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} />
        <input aria-label="Email" placeholder="Email" type="email" required className={input} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <input aria-label="Password" placeholder="Password (10+ characters)" type="password" autoComplete="new-password" required className={input} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        <button disabled={busy} className={primary}>Add account</button>
      </form>
      {data?.map((m) => (
        <div key={m.id} className="flex items-center gap-3 rounded-2xl bg-white p-3">
          <div className="min-w-0 flex-1"><p className="text-sm font-bold text-ink">{m.fullName}</p><p className="truncate text-xs text-muted">{m.email}</p></div>
          <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-bold">{m.role}{m.active ? '' : ' (off)'}</span>
          {m.role !== 'Manager' && (
            <button className="text-xs font-bold text-brand-600" onClick={async () => { await run(`/api/users/${m.id}`, { isActive: !m.active }, 'PATCH'); refetch(); }}>{m.active ? 'Turn off' : 'Turn on'}</button>
          )}
        </div>
      ))}
      <form onSubmit={resetCustomer} className={card}>
        <h2 className="text-sm font-extrabold text-ink">Reset a website customer’s password</h2>
        <p className="text-xs text-muted">Only after you are sure it is really them, for example by calling that number yourself.</p>
        <input aria-label="Customer phone" placeholder="Customer phone" className={input} value={reset.phone} onChange={(e) => setReset({ ...reset, phone: e.target.value })} />
        <input aria-label="New password" placeholder="New password" className={input} value={reset.password} onChange={(e) => setReset({ ...reset, password: e.target.value })} />
        <button disabled={busy} className={secondary}>Reset password</button>
      </form>
    </div>
  );
}
