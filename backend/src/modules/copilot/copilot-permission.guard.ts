import { Request } from 'express';
import { ForbiddenError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';
import { PERMISSIONS } from '../../common/constants/permissions';
import { ROUTE_MODULE_MAP } from '../../common/constants/modules.guard';
import { hasPermissionWithAliases } from '../../common/constants/permission-aliases';
import {
    DataAccessContext, buildClientAccessWhere, buildContactAccessWhere,
    buildLeadAccessWhere, buildProjectAccessWhere,
} from '../../common/access/data-access';
import { Prisma } from '@prisma/client';

export type CopilotResource =
    | 'leads' | 'clients' | 'contacts' | 'projects' | 'tasks'
    | 'invoices' | 'quotes' | 'payments' | 'expenses' | 'bookings'
    | 'analytics';

type CopilotAction = 'view' | 'create' | 'update';

const RESOURCE_PERMISSIONS: Record<CopilotResource, Partial<Record<CopilotAction, string>>> = {
    leads: { view: PERMISSIONS.LEADS_VIEW, create: PERMISSIONS.LEADS_CREATE, update: PERMISSIONS.LEADS_UPDATE },
    clients: { view: PERMISSIONS.CLIENTS_VIEW, create: PERMISSIONS.CLIENTS_CREATE, update: PERMISSIONS.CLIENTS_UPDATE },
    contacts: { view: PERMISSIONS.CONTACTS_VIEW, create: PERMISSIONS.CONTACTS_CREATE, update: PERMISSIONS.CONTACTS_UPDATE },
    projects: { view: PERMISSIONS.PROJECTS_VIEW },
    tasks: { view: PERMISSIONS.TASKS_VIEW, create: PERMISSIONS.TASKS_CREATE, update: PERMISSIONS.TASKS_UPDATE },
    invoices: { view: PERMISSIONS.INVOICES_VIEW },
    quotes: { view: PERMISSIONS.QUOTES_VIEW },
    payments: { view: PERMISSIONS.PAYMENTS_VIEW },
    expenses: { view: PERMISSIONS.EXPENSES_VIEW },
    bookings: { view: PERMISSIONS.BOOKINGS_VIEW },
    analytics: { view: PERMISSIONS.ANALYTICS_VIEW },
};

const RESOURCE_MODULES: Record<CopilotResource, readonly string[]> = {
    leads: ['leads'],
    clients: ['clients'],
    contacts: ['clients'],
    projects: ['projects'],
    tasks: ['tasks'],
    invoices: ROUTE_MODULE_MAP.invoices,
    quotes: ROUTE_MODULE_MAP.quotes,
    payments: ['finance', 'payments'],
    expenses: ROUTE_MODULE_MAP.expenses,
    bookings: ROUTE_MODULE_MAP.bookings,
    analytics: ['analytics'],
};

const AGGREGATE_RESOURCES: CopilotResource[] = [
    'analytics', 'leads', 'clients', 'projects', 'tasks',
    'invoices', 'payments', 'expenses', 'bookings',
];

export class CopilotAccess {
    readonly tenantId: string;
    private readonly permissions: string[];
    private readonly enabledModules: Set<string>;
    private readonly systemAdmin: boolean;
    readonly dataAccess: DataAccessContext;

    constructor(req: Request) {
        const tenantId = req.context?.tenantId;
        const settings = req.tenant?.settings as { enabledModules?: unknown } | null | undefined;
        const enabled = settings?.enabledModules;
        if (!tenantId || req.tenant?.id !== tenantId || !Array.isArray(enabled)
            || !enabled.every((value) => typeof value === 'string')) {
            throw new ForbiddenError('Tenant module context is unavailable.', ErrorCodes.MODULE_DISABLED);
        }

        this.tenantId = tenantId;
        if (!req.dataAccess) {
            throw new ForbiddenError('Record access context is unavailable.', ErrorCodes.AUTHZ_INSUFFICIENT_PERMISSIONS);
        }
        this.dataAccess = req.dataAccess;
        this.permissions = req.permissions || [];
        this.enabledModules = new Set(enabled);
        const role = req.employee?.role;
        this.systemAdmin = Boolean(role?.isSystemRole && (role.name === 'Owner' || role.name === 'Admin'));

        if (!this.enabledModules.has('ai-assistant')) {
            throw new ForbiddenError('The AI assistant module is not enabled.', ErrorCodes.MODULE_DISABLED);
        }
        if (!this.hasGrant(PERMISSIONS.SALES_ASSISTANT_VIEW)) {
            throw new ForbiddenError('Required: sales_assistant.view', ErrorCodes.AUTHZ_INSUFFICIENT_PERMISSIONS);
        }
    }

    private hasGrant(permission: string): boolean {
        return this.systemAdmin || hasPermissionWithAliases(this.permissions, permission);
    }

    can(resource: CopilotResource, action: CopilotAction = 'view'): boolean {
        // Finance documents have no shared record-level visibility policy yet.
        if (!this.dataAccess.hasFullAccess && ['invoices', 'quotes', 'payments', 'expenses'].includes(resource)) return false;
        const permission = RESOURCE_PERMISSIONS[resource]?.[action];
        return Boolean(permission && this.hasGrant(permission)
            && RESOURCE_MODULES[resource]?.some((module) => this.enabledModules.has(module)));
    }

    require(resource: CopilotResource, action: CopilotAction = 'view'): void {
        if (this.can(resource, action)) return;
        const permission = RESOURCE_PERMISSIONS[resource]?.[action];
        throw new ForbiddenError(
            `Access to ${resource} requires its enabled tenant module and ${permission || `${resource}.${action}`}.`,
            permission && !this.hasGrant(permission)
                ? ErrorCodes.AUTHZ_INSUFFICIENT_PERMISSIONS
                : ErrorCodes.MODULE_DISABLED,
        );
    }

    requireTaskAssign(): void {
        if (this.enabledModules.has('tasks') && this.hasGrant(PERMISSIONS.TASKS_ASSIGN)) return;
        throw new ForbiddenError('Assigning a task requires the tasks module and tasks.assign permission.',
            this.hasGrant(PERMISSIONS.TASKS_ASSIGN) ? ErrorCodes.MODULE_DISABLED : ErrorCodes.AUTHZ_INSUFFICIENT_PERMISSIONS);
    }

    requireContext(module?: string, page?: string): void {
        switch (module) {
            case undefined:
            case 'general':
            case 'dashboard':
                return;
            case 'leads':
                return this.require('leads');
            case 'clients':
            case 'accounts':
                return this.require('clients');
            case 'contacts':
                return this.require('contacts');
            case 'projects':
            case 'deals':
                return this.require('projects');
            case 'tasks':
                return this.require('tasks');
            case 'invoices':
                return this.require('invoices');
            case 'quotes':
                return this.require('quotes');
            case 'finance': {
                if (page?.includes('invoice')) return this.require('invoices');
                if (page === 'proposals') return this.require('quotes');
                if (page === 'bookkeeping') return this.require('expenses');
                if (this.can('invoices') || this.can('quotes') || this.can('expenses')) return;
                return this.require('invoices');
            }
            case 'bookings':
                return this.require('bookings');
            case 'analytics':
                return this.require('analytics');
            default:
                // Other UI contexts have no copilot data loader. They remain data-free.
                return;
        }
    }

    canBuildAggregate(): boolean {
        return this.dataAccess.hasFullAccess && AGGREGATE_RESOURCES.every((resource) => this.can(resource));
    }

    leadWhere(): Prisma.LeadWhereInput { return buildLeadAccessWhere(this.dataAccess); }
    clientWhere(): Prisma.ClientWhereInput { return buildClientAccessWhere(this.dataAccess); }
    contactWhere(): Prisma.ContactWhereInput { return buildContactAccessWhere(this.dataAccess); }
    projectWhere(): Prisma.ProjectWhereInput { return buildProjectAccessWhere(this.dataAccess); }
}

export const copilotPermissionGuard = {
    forRequest(req: Request): CopilotAccess {
        return new CopilotAccess(req);
    },
};
