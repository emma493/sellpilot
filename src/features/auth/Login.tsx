import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, Smartphone, User } from 'lucide-react';
import { useAuth } from '../../store/AuthContext';

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await login(email, password);
    setBusy(false);
    if (res.ok) navigate('/', { replace: true });
    else setError(res.error ?? 'Sign in failed.');
  }

  return (
    <div className="grid min-h-full place-items-center bg-canvas p-6">
      <div className="grid w-full max-w-3xl overflow-hidden rounded-[28px] bg-white shadow-shell md:grid-cols-2">
        {/* Brand panel */}
        <div className="relative hidden flex-col justify-between overflow-hidden bg-ink p-8 text-white md:flex">
          <div className="absolute -right-16 -top-16 h-64 w-64 rounded-full bg-brand-600/30 blur-3xl" />
          <div className="absolute -bottom-20 -left-10 h-64 w-64 rounded-full bg-brand-600/20 blur-3xl" />
          <div className="relative flex items-center gap-2">
            <span className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-[#FF7A00] to-[#FF4D00] text-sm font-black">S</span>
            <span className="text-xl font-extrabold">SellPilot</span>
          </div>
          <div className="relative">
            <h1 className="text-[28px] font-bold leading-tight tracking-tight">Phones shop, on autopilot.</h1>
            <p className="mt-2 text-sm text-white/70">Offline-first POS, inventory and worker tracking in one rounded workspace.</p>
            <ul className="mt-6 space-y-3 text-sm">
              {['Instant checkout with promos', 'Real-time stock updates', 'Per-worker sales audit trail'].map((t) => (
                <li key={t} className="flex items-center gap-2.5 text-white/85">
                  <span className="grid h-7 w-7 place-items-center rounded-full bg-white/10">
                    <Smartphone size={14} className="text-brand-200" />
                  </span>
                  {t}
                </li>
              ))}
            </ul>
          </div>
          <p className="relative text-xs text-white/50">100% offline · IndexedDB powered</p>
        </div>

        {/* Form panel */}
        <form onSubmit={submit} className="flex flex-col justify-center p-8">
          <h2 className="text-[22px] font-bold tracking-tight text-ink">Welcome back</h2>
          <p className="mt-1 text-[13px] text-muted">Sign in to open your shop workspace.</p>

          <label className="mt-6 text-[13px] font-semibold text-ink">Username</label>
          <div className="relative mt-1.5">
            <User size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-faint" />
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              className="h-11 w-full rounded-2xl bg-[#F9FAFB] pl-10 pr-4 text-sm outline-none transition focus:bg-white focus:ring-2 focus:ring-brand-100"
              placeholder="Enter email"
            />
          </div>

          <label className="mt-4 text-[13px] font-semibold text-ink">Password</label>
          <div className="relative mt-1.5">
            <Lock size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-faint" />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              className="h-11 w-full rounded-2xl bg-[#F9FAFB] pl-10 pr-4 text-sm outline-none transition focus:bg-white focus:ring-2 focus:ring-brand-100"
              placeholder="••••••••"
            />
          </div>

          {error && <p className="mt-3 rounded-2xl bg-red-50 px-4 py-2.5 text-[13px] font-medium text-red-500">{error}</p>}

          <button
            type="submit"
            disabled={busy}
            className="mt-6 h-[54px] rounded-full bg-gradient-to-br from-[#FF7A00] to-[#FF4D00] text-[15px] font-bold text-white shadow-glow transition hover:brightness-105 active:scale-[0.99] disabled:opacity-60"
          >
            {busy ? 'Signing in…' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
}
