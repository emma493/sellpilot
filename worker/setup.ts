import type { Context } from 'hono';
import { hmac, now, same, startSession, type App } from './auth';
import { PRESETS, UNITS, FEATURE_INFO, ghPhone, type BusinessId } from '../shared/business';

type SetupBody = {
  token: string;
  account: { fullName: string; email: string; salt: string; clientHash: string };
  business: { types: BusinessId[]; shopName: string; shopPhone: string; region: string; town: string; logo: string; brandColor: string };
  categories: string[]; units: string[]; features: string[];
  sales: { paymentMethods: string[]; momoNetworks: string[]; taxPct: number; lowStock: number; workerDiscount: number; managerDiscount: number };
  receipt: { header: string; footer: string; orderPrefix: string };
};

/** Max 5 wrong setup codes per IP in 15 minutes. */
async function checkCode(c: Context<App>, token: string): Promise<Response | null> {
  const db = c.get('db');
  const key = `setup|${c.req.header('CF-Connecting-IP') ?? ''}`;
  const since = new Date(Date.now() - 15 * 60_000).toISOString();
  const tries = await db.execute({ sql: 'SELECT COUNT(*) n FROM login_attempts WHERE key = ? AND at > ?', args: [key, since] });
  if (Number(tries.rows[0].n) >= 5) return c.json({ error: 'Too many wrong codes. Wait 15 minutes.' }, 429);
  if (!c.env.SETUP_TOKEN || !same(token ?? '', c.env.SETUP_TOKEN)) {
    await db.execute({ sql: 'INSERT INTO login_attempts VALUES (?,?)', args: [key, now()] });
    return c.json({ error: 'Wrong setup code' }, 403);
  }
  return null;
}

const hasUsers = async (c: Context<App>) =>
  Number((await c.get('db').execute('SELECT EXISTS(SELECT 1 FROM users) AS done')).rows[0].done) === 1;

export async function verifyCode(c: Context<App>) {
  if (await hasUsers(c)) return c.json({ error: 'Already set up' }, 409);
  const { token } = await c.req.json<{ token: string }>();
  return (await checkCode(c, token)) ?? c.json({ ok: true });
}

export async function completeSetup(c: Context<App>) {
  const b = await c.req.json<SetupBody>();
  const bad = await checkCode(c, b.token);
  if (bad) return bad;

  // Never trust the browser: validate everything again.
  const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
  const list = (v: unknown, max = 40) => [...new Set((Array.isArray(v) ? v : []).map((x) => text(x, 40)).filter(Boolean))].slice(0, max);
  const num = (v: unknown, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number(v) || 0));

  const email = text(b.account?.email, 120).toLowerCase();
  const fullName = text(b.account?.fullName, 80);
  const shopName = text(b.business?.shopName, 80);
  const phone = ghPhone(b.business?.shopPhone ?? '');
  const types = list(b.business?.types).filter((t) => t in PRESETS);
  if (!fullName || !/^\S+@\S+\.\S+$/.test(email)) return c.json({ error: 'Check your name and email' }, 400);
  if (!/^[0-9a-f]{32}$/.test(b.account.salt ?? '') || !/^[0-9a-f]{64}$/.test(b.account.clientHash ?? '')) return c.json({ error: 'Bad password data' }, 400);
  if (!shopName || !phone || !types.length) return c.json({ error: 'Business name, Ghana phone and business type are required' }, 400);

  const logo = String(b.business.logo ?? '');
  if (logo && (!/^data:image\/(png|jpeg|webp);base64,/.test(logo) || logo.length > 150_000)) return c.json({ error: 'Logo is too large' }, 400);
  const color = /^#[0-9a-fA-F]{6}$/.test(b.business.brandColor) ? b.business.brandColor : '#2563EB';

  const units = list(b.units).filter((u) => u in UNITS);
  const picked = new Set(list(b.features).filter((f) => f in FEATURE_INFO));
  const features = Object.fromEntries(Object.keys(FEATURE_INFO).map((f) => [f, picked.has(f)]));
  const methods = list(b.sales?.paymentMethods).filter((m) => ['Cash', 'MoMo', 'Card', 'Transfer'].includes(m));
  const categories = list(b.categories);

  const settings: Record<string, string> = {
    businessTypes: JSON.stringify(types),
    shopName, shopPhone: phone, brandColor: color, logo, currency: 'GHS',
    region: text(b.business.region, 40), town: text(b.business.town, 60),
    shopAddress: [text(b.business.town, 60), text(b.business.region, 40)].filter(Boolean).join(', '),
    units: JSON.stringify(units.length ? units : ['piece']),
    features: JSON.stringify(features),
    paymentMethods: JSON.stringify(methods.length ? methods : ['Cash']),
    momoNetworks: JSON.stringify(list(b.sales?.momoNetworks)),
    defaultTaxPct: String(num(b.sales?.taxPct, 0, 50)),
    defaultLowStock: String(num(b.sales?.lowStock, 0, 10_000)),
    'maxDiscountPct.Worker': String(num(b.sales?.workerDiscount, 0, 90)),
    'maxDiscountPct.Manager': String(num(b.sales?.managerDiscount, 0, 90)),
    receiptHeader: text(b.receipt?.header, 120),
    receiptFooter: text(b.receipt?.footer, 160),
    orderPrefix: text(b.receipt?.orderPrefix, 8) || 'INV-',
  };

  const passwordHash = await hmac(c.env.PEPPER, b.account.clientHash);
  // One transaction: the whole setup is saved, or none of it.
  const tx = await c.get('db').transaction('write');
  let userId: number;
  try {
    const r = await tx.execute({
      sql: `INSERT INTO users (email, full_name, role, salt, password_hash, created_at)
            SELECT ?, ?, 'Manager', ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM users) RETURNING id`,
      args: [email, fullName, b.account.salt, passwordHash, now()],
    });
    if (!r.rows[0]) return c.json({ error: 'Already set up' }, 409);
    userId = Number(r.rows[0].id);
    for (const [key, value] of Object.entries(settings)) {
      await tx.execute({ sql: 'INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', args: [key, value] });
    }
    for (const [i, name] of categories.entries()) {
      await tx.execute({ sql: 'INSERT OR IGNORE INTO categories (name, sort) VALUES (?,?)', args: [name, i] });
    }
    await tx.commit();
  } finally {
    tx.close();
  }
  await startSession(c, userId);
  return c.json({ ok: true });
}
