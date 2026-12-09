// src/common/constants/modules.guard.ts
// ============================================================================
// TENANT MODULE CONFIGURATION — Route → Module Mapping
//
// Maps API route prefixes to logical CRM modules. The moduleGuard middleware
// uses this to check if a module is enabled for the tenant before allowing
// access. Core modules (always enabled) are NOT listed here.
// ============================================================================

/**
 * Modules that are ALWAYS enabled for every tenant — cannot be disabled.
 * These are foundational to CRM operation.
 */
export const CORE_MODULES = [
    'dashboard',
    'auth',
    'tenants',
    'settings',
    'address',
    'notifications',
    'tags',
    'nav', // workspace-menu badge counts; each source re-checks its own module
    'live', // change signals (topic only, no record data) for the signed-in workspace
] as const;

/**
 * Optional modules that tenants can enable/disable.
 * Maps route prefix (without leading /) to the module slug.
 */
export const ROUTE_MODULE_MAP: Record<string, readonly string[]> = {
    // CRM
    'leads': ['leads'],
    'lead-sources': ['leads'],        // sub-feature of leads
    'forms': ['leads'],               // lead capture form builder
    'pipeline': ['leads', 'projects'],
    'clients': ['clients'],
    'organizations': ['clients'],
    'contacts': ['clients'],      // sub-feature of clients
    'groups': ['clients'],      // sub-feature of clients

    // Operations
    'projects': ['projects'],
    'inspections': ['roofing-automation'],
    'tasks': ['tasks'],
    'calendar': ['calendar'],
    'meetings': ['calendar'],
    'timeline': ['leads', 'clients', 'projects', 'tasks', 'finance', 'team'],

    // Finance
    'invoices': ['invoices'],
    'billing': ['finance', 'invoices', 'payments', 'subscriptions', 'pricing-plans'],
    'quotes': ['finance', 'quotes', 'proposals'],
    'contracts': ['finance'],
    'proposals': ['finance', 'quotes', 'proposals'],
    'services': ['finance'],
    'expenses': ['finance'],
    'bookkeeping': ['bookkeeping'],
    'bookings': ['finance'],

    // File Management
    'files': ['files'],
    'folders': ['files', 'documents'],        // sub-feature of files/documents
    'documents': ['files', 'documents'],

    // Communication
    'emails': ['letterbox', 'communication'],
    'engagement': ['letterbox', 'communication'],
    'chat': ['chat', 'communication'],
    'support-tickets': ['support'],
    'tickets': ['support'],

    // Team
    'users': ['team'],
    'employees': ['team'],
    'roles': ['team'],
    'permissions': ['team'],
    'crew': ['team', 'time-tracking'],

    // Analytics
    'analytics': ['analytics'],
    'website-analytics': ['analytics'],
    'reports': ['reports'],
    'automation': ['automation'],

    // Administration and account security
    'audit-logs': ['team'],
    'sessions': ['team'],

    // Applications
    'applications': ['projects'],

    // E-commerce
    'ecommerce': ['finance'],

    // AI
    'roof-estimator': ['roof-estimator'],
    'construction-estimator': ['roof-estimator'],
    'copilot': ['ai-assistant'],
    'ai': ['ai-assistant'],
    'ai-agent': ['ai-assistant'],
    'ai-rep': ['ai-assistant'],
    'eagleview': ['roof-estimator'],
    'roofing-automation': ['roofing-automation'],

    // Tenant finance
    'wallet': ['roofing-automation'],

    // Compatibility mount for /api/v1/v1/bookkeeping
    'v1': ['bookkeeping'],
};

/**
 * All optional module slugs (unique values from ROUTE_MODULE_MAP).
 */
export const ALL_OPTIONAL_MODULES = [
    ...new Set(Object.values(ROUTE_MODULE_MAP).flat()),
] as const;

/**
 * Default enabled modules for new tenants.
 * Includes all modules — tenants can disable them later.
 */
export const DEFAULT_ENABLED_MODULES: string[] = [
    'leads',
    'clients',
    'projects',
    'tasks',
    'calendar',
    'finance',
    'invoices',
    'payments',
    'subscriptions',
    'pricing-plans',
    'bookkeeping',
    'files',
    'letterbox',
    'chat',
    'support',
    'analytics',
    'reports',
    'automation',
    'team',
    'time-tracking',
    'ai-assistant',
];
