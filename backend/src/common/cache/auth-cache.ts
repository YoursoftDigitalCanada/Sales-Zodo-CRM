import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { TtlCache } from './ttl-cache';

/**
 * Per-request auth data (session, membership, employee + role permissions,
 * session timeout) used to cost ~12 sequential queries on every API call.
 * It is now held in memory for a few seconds and dropped the moment any of
 * the underlying rows is written through Prisma, so logout, role changes,
 * deactivation and suspension still take effect immediately.
 */

// Off under Jest (tests swap mocked rows for the same ids between cases) and with AUTH_CACHE=off.
const CACHE_ON = process.env.JEST_WORKER_ID === undefined && process.env.AUTH_CACHE !== 'off';
const SESSION_TTL_MS = CACHE_ON ? 15_000 : 0;
const ACCESS_TTL_MS = CACHE_ON ? 30_000 : 0;
const SETTINGS_TTL_MS = CACHE_ON ? 60_000 : 0;

export const employeeAuthInclude = {
  role: { include: { permissions: { include: { permission: true } } } },
  tenant: true,
  user: true,
} satisfies Prisma.EmployeeInclude;

export type AuthEmployee = Prisma.EmployeeGetPayload<{ include: typeof employeeAuthInclude }>;
type Session = NonNullable<Awaited<ReturnType<typeof prisma.refreshToken.findUnique>>>;
type Membership = { id: string; tenant: AuthEmployee['tenant'] };

const sessions = new TtlCache<Session>(SESSION_TTL_MS);
const memberships = new TtlCache<Membership>(ACCESS_TTL_MS);
const employees = new TtlCache<AuthEmployee>(ACCESS_TTL_MS);
const sessionTimeouts = new TtlCache<number>(SETTINGS_TTL_MS);
const tenantSettings = new TtlCache<unknown>(SETTINGS_TTL_MS);

/* Cached rows are shared between requests; hand each request its own copy. */
const copy = <T>(value: T | null | undefined): T | null => (value == null ? null : CACHE_ON ? structuredClone(value) : value);

export async function getCachedSession(sessionId: string): Promise<Session | null> {
  // Lazy import: auth.manager pulls in modules that import this file.
  const { authManager } = await import('../../modules/auth/auth.manager');
  return copy(await sessions.getOrLoad(sessionId, async () =>
    (await authManager.getSessionById(sessionId)) as Session));
}

export async function getCachedMembership(userId: string, tenantId: string): Promise<Membership | null> {
  return copy(await memberships.getOrLoad(`${userId}|${tenantId}`, async () =>
    (await prisma.employee.findFirst({
      where: { userId, tenantId, isActive: true },
      select: { id: true, tenant: true },
    })) as Membership));
}

export async function getCachedEmployee(employeeId: string, tenantId: string, userId: string): Promise<AuthEmployee | null> {
  return copy(await employees.getOrLoad(`${employeeId}|${tenantId}|${userId}`, async () =>
    (await prisma.employee.findFirst({
      where: { id: employeeId, tenantId, userId },
      include: employeeAuthInclude,
    })) as AuthEmployee));
}

export function getCachedSessionTimeout(tenantId: string, load: () => Promise<number>): Promise<number> {
  return sessionTimeouts.getOrLoad(tenantId, load);
}

/** Workspace settings row (branding, notification + security settings) per tenant. */
export async function getCachedTenantSettings<T>(tenantId: string, load: () => Promise<T>): Promise<T> {
  return copy((await tenantSettings.getOrLoad(tenantId, load)) as T) as T;
}

/* ── Invalidation ─────────────────────────────────────────────────────────── */

const WRITE_ACTIONS = new Set(['create', 'createMany', 'update', 'updateMany', 'upsert', 'delete', 'deleteMany']);
const ACCESS_MODELS = new Set(['Employee', 'Role', 'RolePermission', 'Permission', 'User', 'Tenant']);

type CacheScope = 'session' | 'access' | 'settings' | 'all';
const remoteListeners: Array<(scope: CacheScope, key?: string) => void> = [];

/** Lets another transport (Redis pub/sub) broadcast clears to other API instances. */
export function onAuthCacheInvalidated(listener: (scope: CacheScope, key?: string) => void): void {
  remoteListeners.push(listener);
}

export function invalidateAuthCache(scope: CacheScope, key?: string, broadcast = true): void {
  if (scope === 'session' || scope === 'all') {
    if (key) sessions.delete(key);
    else sessions.clear();
  }
  if (scope === 'access' || scope === 'all') {
    memberships.clear();
    employees.clear();
  }
  // Tenant rows feed the settings record too (name, logo, storage used).
  if (scope === 'settings' || scope === 'access' || scope === 'all') {
    sessionTimeouts.clear();
    tenantSettings.clear();
  }
  if (broadcast) remoteListeners.forEach((listener) => listener(scope, key));
}

function scopeFor(model: string | undefined): CacheScope | null {
  if (!model) return null;
  if (model === 'RefreshToken') return 'session';
  if (ACCESS_MODELS.has(model)) return 'access';
  if (model === 'TenantSettings') return 'settings';
  return null;
}

// Guarded: test doubles of the Prisma client have no middleware support.
if (typeof (prisma as { $use?: unknown }).$use === 'function') prisma.$use(async (params, next) => {
  const scope = WRITE_ACTIONS.has(params.action) ? scopeFor(params.model) : null;
  const result = await next(params);
  if (scope) {
    const where = (params.args as { where?: { id?: unknown } } | undefined)?.where;
    const id = scope === 'session' && typeof where?.id === 'string' ? where.id : undefined;
    invalidateAuthCache(scope, id);
  }
  return result;
});
