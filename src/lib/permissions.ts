import type { Role } from './db';

/** Admin is no longer a valid role after Phase 6 cleanup. */
export const isAdmin = () => false;

/** Admin and Manager both run the company. */
export const isManagement = (role?: Role) => role === 'Manager';

/** Admin manages every account. Manager manages Workers only. */
export function canManageAccount(actor: Role | undefined, target: Role) {
  if (actor === 'Manager') return target === 'Worker';
  return false;
}