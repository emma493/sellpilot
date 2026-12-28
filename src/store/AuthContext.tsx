import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { clientHash } from '../lib/password';
import { getJSON, postJSON } from '../lib/api';

export type SessionUser = { id: number; fullName: string; role: 'Manager' | 'Worker' | 'Delivery'; email: string };

interface AuthState {
  user: SessionUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => void;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const u = await getJSON('/api/auth/me') as SessionUser;
      setUser(u);
    } catch {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    refresh().finally(() => setLoading(false));
  }, [refresh]);

  const login = useCallback(async (email: string, password: string) => {
    try {
      const emailLower = email.trim().toLowerCase();
      const saltRes = await postJSON('/api/auth/salt', { email: emailLower }) as { salt: string };
      const salt = saltRes.salt;
      const hashed = await clientHash(password, salt);
      await postJSON('/api/auth/login', { email: emailLower, clientHash: hashed });
      const u = await getJSON('/api/auth/me') as SessionUser;
      setUser(u);
      return { ok: true as const };
    } catch (e: any) {
      return { ok: false as const, error: e?.message ?? 'Sign in failed.' };
    }
  }, []);

  const logout = useCallback(async () => {
    try { await postJSON('/api/auth/logout', {}); } catch { /* ignore */ }
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, loading, login, logout, refresh }), [user, loading, login, logout, refresh]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
