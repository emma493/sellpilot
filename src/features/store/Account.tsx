import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { LogOut, MapPin, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { GH_REGIONS, ghPhone } from '../../../shared/business';
import { useQuery } from '../../lib/useQuery';
import { postJSON, sendJSON } from '../../lib/api';
import { clientHash, newSalt } from '../../lib/password';
import { input, primary, secondary } from '../../lib/online';
import { cn } from '../../lib/utils';

export type Address = { id: number; label: string; region: string; town: string; landmark: string; gps: string };
export type Me = { id: number; fullName: string; phone: string; addresses: Address[] };

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
const card = 'space-y-3 rounded-3xl bg-white p-4 shadow-soft';

/** /account: sign in or sign up with phone and password. */
export function Account() {
  const [signup, setSignup] = useState(false);
  const [f, setF] = useState({ fullName: '', phone: '', password: '', confirm: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!ghPhone(f.phone)) return setError('Enter a Ghana number, e.g. 024 123 4567.');
    if (signup && !f.fullName.trim()) return setError('Enter your full name.');
    if (signup && f.password.length < 8) return setError('Password needs at least 8 characters.');
    if (signup && f.password !== f.confirm) return setError('The two passwords do not match.');
    setBusy(true);
    try {
      if (signup) {
        const salt = newSalt();
        await postJSON('/api/shop/signup', { fullName: f.fullName, phone: f.phone, salt, clientHash: await clientHash(f.password, salt) });
      } else {
        const { salt } = await postJSON('/api/shop/salt', { phone: f.phone });
        await postJSON('/api/shop/login', { phone: f.phone, clientHash: await clientHash(f.password, salt) });
      }
      const next = params.get('next') ?? '';
      navigate(/^\/[a-z-]*$/.test(next) ? next : '/profile', { replace: true }); // only our own pages
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className={cn(card, 'mx-auto max-w-sm')}>
      <h1 className="text-xl font-extrabold text-ink">{signup ? 'Create your account' : 'Sign in'}</h1>
      {signup && <input aria-label="Full name" placeholder="Full name" autoComplete="name" className={input} value={f.fullName} onChange={set('fullName')} />}
      <input aria-label="Phone number" placeholder="Phone number" type="tel" autoComplete="tel" className={input} value={f.phone} onChange={set('phone')} />
      <input aria-label="Password" placeholder="Password" type="password" autoComplete={signup ? 'new-password' : 'current-password'} className={input} value={f.password} onChange={set('password')} />
      {signup && <input aria-label="Confirm password" placeholder="Confirm password" type="password" autoComplete="new-password" className={input} value={f.confirm} onChange={set('confirm')} />}
      {error && <p role="alert" className="text-[13px] font-medium text-red-600">{error}</p>}
      <button disabled={busy} className={cn(primary, 'w-full')}>{busy ? 'Please wait…' : signup ? 'Sign up' : 'Sign in'}</button>
      <button type="button" className="w-full text-sm font-bold text-brand-600" onClick={() => { setSignup(!signup); setError(''); }}>
        {signup ? 'I already have an account' : 'New here? Create an account'}
      </button>
      {!signup && <p className="text-center text-xs text-muted">Forgot your password? Call the shop.</p>}
    </form>
  );
}

export function AddressForm({ onSaved, open = false }: { onSaved: () => void; open?: boolean }) {
  const [show, setShow] = useState(open);
  const [f, setF] = useState({ label: 'Home', region: '', town: '', landmark: '', gps: '' });
  const [error, setError] = useState('');
  if (!show) return <button type="button" onClick={() => setShow(true)} className={cn(secondary, 'flex w-full items-center justify-center gap-1')}><Plus size={15} /> Add a location</button>;

  async function save(e: FormEvent) {
    e.preventDefault();
    try {
      await postJSON('/api/shop/addresses', f);
      setShow(false);
      setF({ label: 'Home', region: '', town: '', landmark: '', gps: '' });
      setError('');
      onSaved();
    } catch (err) {
      setError(message(err));
    }
  }
  const field = (k: 'label' | 'town' | 'landmark' | 'gps', placeholder: string) => (
    <input aria-label={placeholder} placeholder={placeholder} className={input} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
  );
  return (
    <form onSubmit={save} className={card}>
      {field('label', 'Name, e.g. Home, Shop, Site')}
      <select aria-label="Region" className={input} value={f.region} onChange={(e) => setF({ ...f, region: e.target.value })}>
        <option value="">Region</option>
        {GH_REGIONS.map((r) => <option key={r}>{r}</option>)}
      </select>
      {field('town', 'Town or area')}
      {field('landmark', 'Street or landmark')}
      {field('gps', 'GhanaPost GPS (optional)')}
      {error && <p className="text-[13px] text-red-600">{error}</p>}
      <button className={cn(primary, 'w-full')}>Save location</button>
    </form>
  );
}

export function Profile() {
  const { data: me, error, refetch } = useQuery<Me>('/api/shop/me');
  const [pw, setPw] = useState({ old: '', next: '', confirm: '' });
  const navigate = useNavigate();
  if (error) return <Account />;
  if (!me) return null;

  async function run(action: () => Promise<unknown>, done: string) {
    try { await action(); toast.success(done); refetch(); } catch (e) { toast.error(message(e)); }
  }

  function changePassword(e: FormEvent) {
    e.preventDefault();
    if (pw.next.length < 8 || pw.next !== pw.confirm) return void toast.error('New password: 8+ characters, typed the same twice.');
    void run(async () => {
      const { salt: oldSalt } = await postJSON('/api/shop/salt', { phone: me!.phone });
      const salt = newSalt();
      await postJSON('/api/shop/password', { oldHash: await clientHash(pw.old, oldSalt), salt, clientHash: await clientHash(pw.next, salt) });
      setPw({ old: '', next: '', confirm: '' });
    }, 'Password changed');
  }

  return (
    <div className="mx-auto max-w-lg space-y-3">
      <form className={card} onSubmit={(e) => { e.preventDefault(); const fullName = new FormData(e.currentTarget).get('name'); void run(() => sendJSON('PUT', '/api/shop/me', { fullName }), 'Saved'); }}>
        <p className="text-xs font-bold text-muted">{me.phone}</p>
        <input name="name" aria-label="Full name" className={input} defaultValue={me.fullName} />
        <button className={secondary}>Save name</button>
      </form>

      <h2 className="pt-2 text-sm font-extrabold text-ink">Saved locations</h2>
      {me.addresses.map((a) => (
        <div key={a.id} className="flex items-center gap-3 rounded-2xl bg-white p-4">
          <MapPin className="text-brand-600" />
          <div className="min-w-0 flex-1"><p className="text-sm font-bold">{a.label}</p><p className="text-xs text-muted">{[a.landmark, a.town, a.region, a.gps].filter(Boolean).join(', ')}</p></div>
          <button aria-label={`Delete ${a.label}`} className="text-red-600" onClick={() => void run(() => sendJSON('DELETE', `/api/shop/addresses/${a.id}`), 'Removed')}><Trash2 size={16} /></button>
        </div>
      ))}
      <AddressForm onSaved={refetch} />

      <form className={card} onSubmit={changePassword}>
        <h2 className="text-sm font-extrabold text-ink">Change password</h2>
        {(['old', 'next', 'confirm'] as const).map((k) => (
          <input key={k} type="password" aria-label={{ old: 'Current password', next: 'New password', confirm: 'Confirm new password' }[k]}
            placeholder={{ old: 'Current password', next: 'New password', confirm: 'Confirm new password' }[k]} className={input} value={pw[k]} onChange={(e) => setPw({ ...pw, [k]: e.target.value })} />
        ))}
        <button className={secondary}>Change password</button>
      </form>

      <button className="flex w-full items-center justify-center gap-2 py-3 text-sm font-bold text-red-600" onClick={() => void run(async () => { await postJSON('/api/shop/logout', {}); navigate('/'); }, 'Signed out')}>
        <LogOut size={16} /> Sign out
      </button>
    </div>
  );
}
