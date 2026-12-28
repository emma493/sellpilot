import type { Context, Next } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { createClient, type Client } from '@libsql/client/web';

export type Env = { TURSO_DATABASE_URL: string; TURSO_AUTH_TOKEN: string; PEPPER: string; SETUP_TOKEN: string };
export type User = { id: number; fullName: string; role: 'Manager' | 'Worker' | 'Delivery' };
export type App = { Bindings: Env; Variables: { db: Client; user: User } };

const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
export const now = () => new Date().toISOString();
export const sha256 = async (s: string) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
export async function hmac(secret: string, msg: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(msg)));
}
export function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function withDb(c: Context<App>, next: Next) {
  c.set('db', createClient({ url: c.env.TURSO_DATABASE_URL, authToken: c.env.TURSO_AUTH_TOKEN }));
  await next();
}

export async function startSession(c: Context<App>, userId: number) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
  await c.get('db').execute({
    sql: 'INSERT INTO sessions VALUES (?,?,?)',
    args: [await sha256(token), userId, new Date(Date.now() + 12 * 3600_000).toISOString()],
  });
  setCookie(c, 'sp', token, { httpOnly: true, secure: true, sameSite: 'Strict', path: '/', maxAge: 12 * 3600 });
}

export const requireRole = (...roles: User['role'][]) => async (c: Context<App>, next: Next) => {
  const token = getCookie(c, 'sp');
  if (!token) return c.json({ error: 'Sign in required' }, 401);
  const r = await c.get('db').execute({
    sql: `SELECT u.id, u.full_name, CASE WHEN u.is_delivery = 1 THEN 'Delivery' ELSE u.role END AS role FROM sessions s JOIN users u ON u.id = s.user_id
          WHERE s.token_hash = ? AND s.expires_at > ? AND u.is_active = 1`,
    args: [await sha256(token), now()],
  });
  const row = r.rows[0];
  if (!row) return c.json({ error: 'Session expired' }, 401);
  const user: User = { id: Number(row.id), fullName: String(row.full_name), role: row.role as User['role'] };
  if (!roles.includes(user.role)) return c.json({ error: 'Not allowed' }, 403);
  c.set('user', user);
  await next();
};
