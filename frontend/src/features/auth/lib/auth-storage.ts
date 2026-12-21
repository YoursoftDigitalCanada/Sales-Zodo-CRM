interface AuthUser {
  firstName?: string;
  lastName?: string;
  email?: string;
  avatar?: string | null;
  [key: string]: unknown;
}

interface AuthEmployee {
  id?: string;
  avatar?: string | null;
  role?: {
    name?: string;
    isSystemRole?: boolean;
    [key: string]: unknown;
  } | null;
  roleName?: string;
  [key: string]: unknown;
}

interface AuthSessionInput {
  accessToken: string;
  /* When false ("Remember me" unticked) the tokens live in sessionStorage
     only, so closing the browser ends the session. Defaults to true. */
  persist?: boolean;
  refreshToken?: string;
  user?: AuthUser;
  employee?: unknown;
  tenant?: unknown;
  permissions?: unknown;
}

interface StoredAccessContext {
  user?: unknown;
  employee?: unknown;
  tenant?: unknown;
  permissions?: unknown;
}

export interface StoredTenant {
  id?: string;
  name?: string;
  slug?: string;
  logo?: string | null;
  [key: string]: unknown;
}

export const AUTH_STORAGE_KEYS = {
  accessToken: "accessToken",
  refreshToken: "refreshToken",
  legacyToken: "token",
  user: "user",
  employee: "employee",
  tenant: "tenant",
  permissions: "permissions",
} as const;

export const AUTH_ACCESS_UPDATED_EVENT = "zodo:auth-access-updated";

function dispatchAccessUpdated(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(AUTH_ACCESS_UPDATED_EVENT));
  }
}

/* Returns true when the stored value actually changed, so callers can skip
   announcing a no-op update (every listener refetches on that event). */
function writeStoredValue(key: string, value: unknown): boolean {
  if (value === undefined) {
    return false;
  }

  const previous = localStorage.getItem(key);
  if (value === null) {
    localStorage.removeItem(key);
    return previous !== null;
  }

  const next = typeof value === "string" ? value : JSON.stringify(value);
  if (previous === next) {
    return false;
  }
  localStorage.setItem(key, next);
  return true;
}

const TOKEN_KEYS = [
  AUTH_STORAGE_KEYS.accessToken,
  AUTH_STORAGE_KEYS.refreshToken,
  AUTH_STORAGE_KEYS.legacyToken,
] as const;

function safeSessionStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

function readToken(key: string): string | null {
  return localStorage.getItem(key) || safeSessionStorage()?.getItem(key) || null;
}

export function getAccessToken(): string | null {
  return readToken(AUTH_STORAGE_KEYS.accessToken) || readToken(AUTH_STORAGE_KEYS.legacyToken);
}

export function getRefreshToken(): string | null {
  return readToken(AUTH_STORAGE_KEYS.refreshToken);
}

/* True when the current tokens are kept across browser restarts. */
export function isAuthSessionPersistent(): boolean {
  return Boolean(localStorage.getItem(AUTH_STORAGE_KEYS.accessToken) || localStorage.getItem(AUTH_STORAGE_KEYS.legacyToken));
}

export function setAuthSession(session: AuthSessionInput): void {
  const sessionStore = safeSessionStorage();
  // Keep the choice made at sign-in when a later call (token refresh, signup)
  // does not say otherwise.
  const persist = session.persist ?? (sessionStore?.getItem(AUTH_STORAGE_KEYS.accessToken) ? false : true);
  const target: Storage = persist || !sessionStore ? localStorage : sessionStore;
  const other: Storage | null = target === localStorage ? sessionStore : localStorage;

  const previousRefresh = getRefreshToken();
  TOKEN_KEYS.forEach((key) => other?.removeItem(key));
  target.setItem(AUTH_STORAGE_KEYS.accessToken, session.accessToken);
  target.setItem(AUTH_STORAGE_KEYS.legacyToken, session.accessToken);

  const refreshToken = ("refreshToken" in session && session.refreshToken) || previousRefresh;
  if (refreshToken) {
    target.setItem(AUTH_STORAGE_KEYS.refreshToken, refreshToken);
  }
  writeStoredValue(AUTH_STORAGE_KEYS.user, session.user);
  writeStoredValue(AUTH_STORAGE_KEYS.employee, session.employee);
  writeStoredValue(AUTH_STORAGE_KEYS.tenant, session.tenant);
  writeStoredValue(AUTH_STORAGE_KEYS.permissions, session.permissions);
  dispatchAccessUpdated();
}

export function updateStoredAccessContext(context: StoredAccessContext): void {
  const changed = [
    writeStoredValue(AUTH_STORAGE_KEYS.user, context.user),
    writeStoredValue(AUTH_STORAGE_KEYS.employee, context.employee),
    writeStoredValue(AUTH_STORAGE_KEYS.tenant, context.tenant),
    writeStoredValue(AUTH_STORAGE_KEYS.permissions, context.permissions),
  ].some(Boolean);
  if (changed) {
    dispatchAccessUpdated();
  }
}

export function clearAuthSession(): void {
  Object.values(AUTH_STORAGE_KEYS).forEach((key) => localStorage.removeItem(key));
  const sessionStore = safeSessionStorage();
  TOKEN_KEYS.forEach((key) => sessionStore?.removeItem(key));
  [
    "enabledFeatures",
    "availableFeatures",
    "onboardingCompleted",
    "onboardingData",
    "workspaceBranding",
  ].forEach((key) => localStorage.removeItem(key));
  dispatchAccessUpdated();
}

export function getStoredEmployee(): AuthEmployee | null {
  const rawEmployee = localStorage.getItem(AUTH_STORAGE_KEYS.employee);
  if (!rawEmployee) {
    return null;
  }

  try {
    return JSON.parse(rawEmployee) as AuthEmployee;
  } catch {
    return null;
  }
}

export function getStoredTenant(): StoredTenant | null {
  const rawTenant = localStorage.getItem(AUTH_STORAGE_KEYS.tenant);
  if (!rawTenant) {
    return null;
  }

  try {
    return JSON.parse(rawTenant) as StoredTenant;
  } catch {
    return null;
  }
}

export function getStoredEmployeeRoleName(employee?: AuthEmployee | null): string {
  const roleValue = employee?.role?.name;
  if (typeof roleValue === "string" && roleValue.trim()) {
    return roleValue.trim();
  }

  if (typeof employee?.roleName === "string" && employee.roleName.trim()) {
    return employee.roleName.trim();
  }

  return "";
}

export function isStoredEmployeeAdmin(employee?: AuthEmployee | null): boolean {
  if (!employee) {
    return false;
  }

  const roleName = getStoredEmployeeRoleName(employee);
  return employee.role?.isSystemRole === true && /^(owner|admin)$/i.test(roleName);
}
