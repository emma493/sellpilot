import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { db, type User } from '../lib/db';
import { verifyPassword } from '../lib/crypto';
import { todayISO } from '../lib/utils';

export type SessionUser = Omit<User, 'passwordHash' | 'salt'>;

interface AuthState {
  user: SessionUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => void;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);
const SESSION_KEY = 'sellpilot.session';

function stripSecrets(u: User): SessionUser {
  const { passwordHash: _ph, salt: _s, ...rest } = u;
  return rest;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) {
        setUser(null);
        return;
      }
      const { userId } = JSON.parse(raw) as { userId: number };
      const u = await db.users.get(userId);
      if (u && u.isActive) setUser(stripSecrets(u));
      else {
        localStorage.removeItem(SESSION_KEY);
        setUser(null);
      }
    } catch {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    refresh().finally(() => setLoading(false));
  }, [refresh]);

  const login = useCallback(async (email: string, password: string) => {
    const u = await db.users.where('email').equals(email.trim().toLowerCase()).first();
    if (!u) return { ok: false as const, error: 'Account not found.' };
    if (!u.isActive) return { ok: false as const, error: 'Account is deactivated. Contact your manager.' };
    const valid = await verifyPassword(password, u.salt, u.passwordHash);
    if (!valid) return { ok: false as const, error: 'Incorrect password.' };
    await db.users.update(u.id!, { lastLogin: todayISO() });
    await db.workerLogs.add({
      workerId: u.id!,
      workerName: u.fullName,
      actionType: 'LOGIN',
      description: `${u.fullName} signed in`,
      timestamp: todayISO(),
    });
    localStorage.setItem(SESSION_KEY, JSON.stringify({ userId: u.id }));
    setUser(stripSecrets(u));
    return { ok: true as const };
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem(SESSION_KEY);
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
