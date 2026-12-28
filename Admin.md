# Task: add an Administrator account to SellPilot

Admin manages the company **and the system**. Manager keeps every ability to run the company. Worker is unchanged. Front end only; the backend comes later.

All code below has been applied, type-checked, built and tested in a browser. **Insert it exactly as written. Do not rewrite or "improve" it.**

## Step 0: start from the last version that builds

The latest code does not compile. Commit `65ea982` does. Run these in the project folder:

```bash
git add -u
git commit -m "Save unfinished work before adding Admin"
git switch -c admin-feature 65ea982
npm ci
npm run build
```

If the commit says there is nothing to commit, continue. The build must pass before Step 1. If any command fails otherwise, stop and report it. Do not delete branches or reset anything.

## Step 1: create these new files

### `src/lib/permissions.ts`

```ts
import type { Role } from './db';

/** Reserved id, so restored backups can never collide with the Admin. */
export const ADMIN_ID = 1_000_000;

export const isAdmin = (role?: Role) => role === 'Admin';

/** Admin and Manager both run the company. */
export const isManagement = (role?: Role) => role === 'Admin' || role === 'Manager';

/** Admin manages every account. Manager manages Workers only. */
export function canManageAccount(actor: Role | undefined, target: Role) {
  if (actor === 'Admin') return true;
  return actor === 'Manager' && target === 'Worker';
}
```

### `src/lib/authService.ts`

```ts
// Account creation lives here so a backend can replace it later.
import { db } from './db';
import { genSalt, hashPassword } from './crypto';
import { ADMIN_ID } from './permissions';
import { todayISO } from './utils';

export async function createFirstAdmin(fullName: string, email: string, password: string) {
  const emailLower = email.trim().toLowerCase();
  const salt = genSalt();
  // Hash before the transaction: WebCrypto would end an open IndexedDB transaction.
  const passwordHash = await hashPassword(password, salt);
  await db.transaction('rw', db.users, async () => {
    if (await db.users.where('role').equals('Admin').count()) {
      throw new Error('An Administrator already exists.');
    }
    if (await db.users.where('email').equals(emailLower).count()) {
      throw new Error('Email already taken.');
    }
    await db.users.add({
      id: ADMIN_ID,
      email: emailLower,
      passwordHash,
      salt,
      role: 'Admin',
      fullName: fullName.trim(),
      isActive: true,
      createdAt: todayISO(),
    });
  });
}
```

### `src/features/auth/SetupAdmin.tsx`

```tsx
import { useState } from 'react';
import { createFirstAdmin } from '../../lib/authService';

const FIELD = 'mt-1 h-11 w-full rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100';

export default function SetupAdmin() {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!fullName.trim() || !email.trim()) return setError('Name and email are required.');
    if (password.length < 8) return setError('Password must be at least 8 characters.');
    if (password !== confirm) return setError('Passwords do not match.');
    setBusy(true);
    setError(null);
    try {
      localStorage.removeItem('sellpilot.session');
      await createFirstAdmin(fullName, email, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Setup failed.');
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-full place-items-center bg-canvas p-6">
      <form onSubmit={submit} className="w-full max-w-sm rounded-[28px] bg-white p-8 shadow-shell">
        <h1 className="text-[22px] font-bold tracking-tight text-ink">Set up Administrator</h1>
        <p className="mt-1 text-[13px] text-muted">This account manages the company and the system.</p>

        <label className="mt-5 block text-[13px] font-semibold text-ink">
          Full name
          <input value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" className={FIELD} />
        </label>
        <label className="mt-3 block text-[13px] font-semibold text-ink">
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className={FIELD} />
        </label>
        <label className="mt-3 block text-[13px] font-semibold text-ink">
          Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" className={FIELD} />
        </label>
        <label className="mt-3 block text-[13px] font-semibold text-ink">
          Confirm password
          <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" className={FIELD} />
        </label>

        {error && <p className="mt-3 rounded-2xl bg-red-50 px-4 py-2.5 text-[13px] font-medium text-red-500">{error}</p>}

        <button type="submit" disabled={busy} className="mt-6 h-[54px] w-full rounded-full bg-gradient-to-br from-[#FF7A00] to-[#FF4D00] text-[15px] font-bold text-white shadow-glow disabled:opacity-60">
          {busy ? 'Creating…' : 'Create Administrator'}
        </button>
      </form>
    </div>
  );
}
```

## Step 2: edit existing files

For each edit, locate the **Find** text (it occurs exactly once) and replace it with the **Replace with** text. Apply the edits in order. Files may use Windows line endings; keep them. If a Find text is missing, stop and report it instead of guessing.

### `src/lib/db.ts`

#### Edit 1: Add the role

Find:

```tsx
export type Role = 'Manager' | 'Worker';
```

Replace with:

```tsx
export type Role = 'Admin' | 'Manager' | 'Worker';
```

### `src/App.tsx`

#### Edit 2: Add imports

Find:

```tsx
import { AuthProvider, useAuth } from './store/AuthContext';
```

Replace with:

```tsx
import { AuthProvider, useAuth } from './store/AuthContext';
import { useLiveQuery } from 'dexie-react-hooks';
import SetupAdmin from './features/auth/SetupAdmin';
import { db } from './lib/db';
import { isManagement } from './lib/permissions';
```

#### Edit 3: Home redirect

Find:

```tsx
<Navigate to={user?.role === 'Manager' ? '/dashboard' : '/products'} replace />
```

Replace with:

```tsx
<Navigate to={isManagement(user?.role) ? '/dashboard' : '/products'} replace />
```

#### Edit 4: Look for an Admin

Find:

```tsx
  const [err, setErr] = useState<string | null>(null);

```

Replace with:

```tsx
  const [err, setErr] = useState<string | null>(null);
  const adminCount = useLiveQuery(() => db.users.where('role').equals('Admin').count(), []);

```

#### Edit 5: Show the setup screen when there is no Admin

Find:

```tsx
  return (
    <AuthProvider>
```

Replace with:

```tsx
  if (adminCount === undefined) return null;
  if (adminCount === 0) return <SetupAdmin />;

  return (
    <AuthProvider>
```

#### Edit 6: Let Admin open management pages

Find:

```tsx
<Protected roles={['Manager']} />
```

Replace with:

```tsx
<Protected roles={['Admin', 'Manager']} />
```

### `src/components/Layout.tsx`

#### Edit 7: Add import

Find:

```tsx
import { listHolds } from '../lib/heldCartOps';
```

Replace with:

```tsx
import { listHolds } from '../lib/heldCartOps';
import { isManagement } from '../lib/permissions';
import type { Role } from '../lib/db';
```

#### Edit 8: Navigation

Find:

```tsx
  if (user?.role === 'Manager') {
    return [
```

Replace with:

```tsx
  if (isManagement(user?.role)) {
    return [
```

#### Edit 9: Logo link

Find:

```tsx
navigate(user?.role === 'Manager' ? '/dashboard' : '/products')
```

Replace with:

```tsx
navigate(isManagement(user?.role) ? '/dashboard' : '/products')
```

#### Edit 10: Low-stock bell

Find:

```tsx
        {user?.role === 'Manager' && (
```

Replace with:

```tsx
        {isManagement(user?.role) && (
```

#### Edit 11: Route guard type

Find:

```tsx
roles?: Array<'Manager' | 'Worker'>;
```

Replace with:

```tsx
roles?: Role[];
```

#### Edit 12: Route guard redirect

Find:

```tsx
<Navigate to={user.role === 'Manager' ? '/dashboard' : '/products'} replace />
```

Replace with:

```tsx
<Navigate to={isManagement(user.role) ? '/dashboard' : '/products'} replace />
```

### `src/features/orders/Orders.tsx`

#### Edit 13: Add import

Find:

```tsx
import { useAuth } from '../../store/AuthContext';
```

Replace with:

```tsx
import { useAuth } from '../../store/AuthContext';
import { isManagement } from '../../lib/permissions';
```

#### Edit 14: Page title

Find:

```tsx
{user?.role === 'Manager' ? 'Purchases' : 'My Orders'}
```

Replace with:

```tsx
{isManagement(user?.role) ? 'Purchases' : 'My Orders'}
```

#### Edit 15: Refund button

Find:

```tsx
{user?.role === 'Manager' && (o.status
```

Replace with:

```tsx
{isManagement(user?.role) && (o.status
```

### `src/lib/cartOps.ts`

#### Edit 16: Add import

Find:

```tsx
import { db,
```

Replace with:

```tsx
import { isManagement } from './permissions';
import { db,
```

#### Edit 17: Admin shares the Manager discount limit

Find:

```tsx
  const key = `maxDiscountPct.${role}`;
```

Replace with:

```tsx
  const key = `maxDiscountPct.${isManagement(role) ? 'Manager' : 'Worker'}`;
```

#### Edit 18: Default limit

Find:

```tsx
return role === 'Manager' ? 90 : 5;
```

Replace with:

```tsx
return isManagement(role) ? 90 : 5;
```

#### Edit 19: Admin can approve a discount override

Find:

```tsx
if (!u || u.role !== 'Manager') return { ok: false };
```

Replace with:

```tsx
if (!u || !u.isActive || !isManagement(u.role)) return { ok: false };
```

#### Edit 20: Message

Find:

```tsx
`${workerRole === 'Manager' ? 'Managers' : 'Workers'} can discount up to ${maxPct}%`
```

Replace with:

```tsx
`${workerRole}s can discount up to ${maxPct}%`
```

### `src/features/settings/Settings.tsx`

#### Edit 21: Add imports

Find:

```tsx
import { db, type Customer, type Order, type Product, type Setting, type User, type WorkerLog } from '../../lib/db';
```

Replace with:

```tsx
import { db, type Customer, type HeldCart, type Order, type Product, type Role, type Serial, type Setting, type Shift, type StockMovement, type User, type WorkerLog } from '../../lib/db';
import { canManageAccount, isAdmin, ADMIN_ID } from '../../lib/permissions';
```

#### Edit 22: Empty email field and a role picker

Find:

```tsx
const [email, setEmail] = useState('manager@example.com');
```

Replace with:

```tsx
const [email, setEmail] = useState('');
  const [newRole, setNewRole] = useState<Exclude<Role, 'Admin'>>('Worker');
```

#### Edit 23: Save the chosen role

Find:

```tsx
      role: 'Worker',
      fullName
```

Replace with:

```tsx
      role: isAdmin(user?.role) ? newRole : 'Worker',
      fullName
```

#### Edit 24: Success message

Find:

```tsx
toast.success(`Worker ${emailLower} created`);
```

Replace with:

```tsx
toast.success(`Account ${emailLower} created`);
```

#### Edit 25: Enforce permissions in the actions

Find:

```tsx
  async function toggleActive(id: number, current: boolean) {

```

Replace with:

```tsx
  async function toggleActive(id: number, current: boolean) {
    const target = await db.users.get(id);
    if (!target || id === user?.id || !canManageAccount(user?.role, target.role)) {
      toast.error('You are not allowed to change this account');
      return;
    }

```

#### Edit 26: Protect password reset

Find:

```tsx
  async function resetPassword(id: number, email: string) {

```

Replace with:

```tsx
  async function resetPassword(id: number, email: string) {
    const target = await db.users.get(id);
    if (!target || (id !== user?.id && !canManageAccount(user?.role, target.role))) {
      toast.error('You are not allowed to reset this password');
      return;
    }

```

#### Edit 27: Back up every table, without the Admin

Find:

```tsx
      users: await db.users.toArray(),

```

Replace with:

```tsx
      users: await db.users.where('role').notEqual('Admin').toArray(),
      stockMovements: await db.stockMovements.toArray(),
      serials: await db.serials.toArray(),
      heldCarts: await db.heldCarts.toArray(),
      shifts: await db.table('shifts').toArray(),

```

#### Edit 28: Open all tables for restore

Find:

```tsx
await db.transaction('rw', [db.users, db.products, db.orders, db.workerLogs, db.customers, db.settings], async () => {
```

Replace with:

```tsx
await db.transaction('rw', db.tables, async () => {
```

#### Edit 29: Restore never touches the Admin

Find:

```tsx
        if (dump.users) {
          await db.users.clear();
          await db.users.bulkAdd(dump.users as unknown as User[]);
        }
```

Replace with:

```tsx
        if (dump.users) {
          const admins = await db.users.where('role').equals('Admin').toArray();
          const adminEmails = new Set(admins.map((a) => a.email));
          await db.users.where('role').notEqual('Admin').delete();
          await db.users.bulkAdd(
            (dump.users as unknown as User[]).filter(
              (u) => u.role !== 'Admin' && u.id !== ADMIN_ID && !adminEmails.has(u.email),
            ),
          );
        }
        if (dump.stockMovements) {
          await db.stockMovements.clear();
          await db.stockMovements.bulkAdd(dump.stockMovements as unknown as StockMovement[]);
        }
        if (dump.serials) {
          await db.serials.clear();
          await db.serials.bulkAdd(dump.serials as unknown as Serial[]);
        }
        if (dump.heldCarts) {
          await db.heldCarts.clear();
          await db.heldCarts.bulkAdd(dump.heldCarts as unknown as HeldCart[]);
        }
        if (dump.shifts) {
          await db.table('shifts').clear();
          await db.table('shifts').bulkAdd(dump.shifts as unknown as Shift[]);
        }
```

#### Edit 30: Role picker in the form (Admin only)

Find:

```tsx
            <button type="submit" className="flex h-10
```

Replace with:

```tsx
            {isAdmin(user?.role) && (
              <div>
                <label className="text-xs font-semibold text-ink">Role</label>
                <select value={newRole} onChange={(e) => setNewRole(e.target.value as 'Manager' | 'Worker')} className="mt-1 h-10 w-full rounded-2xl bg-[#F9FAFB] px-4 text-sm outline-none focus:ring-2 focus:ring-brand-100">
                  <option value="Worker">Worker</option>
                  <option value="Manager">Manager</option>
                </select>
              </div>
            )}
            <button type="submit" className="flex h-10
```

#### Edit 31: Button label

Find:

```tsx
Create Worker

```

Replace with:

```tsx
Create account

```

#### Edit 32: Hide Admin from Managers

Find:

```tsx
{(workers ?? []).map((w) => {
```

Replace with:

```tsx
{(workers ?? []).filter((w) => isAdmin(user?.role) || w.role !== 'Admin').map((w) => {
```

#### Edit 33: Reset button only when allowed

Find:

```tsx
<button onClick={() => void resetPassword(w.id!, w.email)} title="Reset password" 
```

Replace with:

```tsx
<button onClick={() => void resetPassword(w.id!, w.email)} disabled={w.id !== user?.id && !canManageAccount(user?.role, w.role)} title="Reset password" 
```

#### Edit 34: Disable button only when allowed

Find:

```tsx
disabled={w.id === user?.id}
```

Replace with:

```tsx
disabled={w.id === user?.id || !canManageAccount(user?.role, w.role)}
```

#### Edit 35: Reset the role picker after creating

Find:

```tsx
    setPassword('');
    toast.success(
```

Replace with:

```tsx
    setPassword('');
    setNewRole('Worker');
    toast.success(
```

## Step 3: check

Run `npm run build` and `npm run lint`. Both must finish with no errors (lint warnings are expected). Then confirm:

- [ ] The "Set up Administrator" screen appears first, and not again after setup.
- [ ] Admin can create Managers and Workers.
- [ ] Manager can manage Workers only and does not see the Admin.
- [ ] A Worker opening `#/settings` is sent back to Products.
- [ ] After Export and Restore as Manager, the Admin can still sign in.
