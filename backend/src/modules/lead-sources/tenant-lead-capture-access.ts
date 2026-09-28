import { TenantStatus } from '@prisma/client';
import { prisma } from '../../config/database';
import { ForbiddenError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';

interface TenantLeadCaptureState {
  status: TenantStatus | string;
  settings: unknown;
}

const ACTIVE_TENANT_STATUSES = new Set<string>(['ACTIVE', 'TRIAL']);

export function tenantCanCaptureLeads(tenant: TenantLeadCaptureState | null | undefined): boolean {
  if (!tenant || !ACTIVE_TENANT_STATUSES.has(String(tenant.status).toUpperCase())) return false;
  if (!tenant.settings || typeof tenant.settings !== 'object' || Array.isArray(tenant.settings)) return false;

  const enabledModules = (tenant.settings as { enabledModules?: unknown }).enabledModules;
  return Array.isArray(enabledModules)
    && enabledModules.some((module) => typeof module === 'string' && module.toLowerCase() === 'leads');
}

export async function getTenantLeadCaptureState(tenantId: string): Promise<TenantLeadCaptureState | null> {
  return prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { status: true, settings: true },
  });
}

export async function assertTenantCanCaptureLeads(tenantId: string): Promise<void> {
  const tenant = await getTenantLeadCaptureState(tenantId);
  if (!tenantCanCaptureLeads(tenant)) {
    throw new ForbiddenError(
      'Lead capture is not available for this organization.',
      ErrorCodes.MODULE_DISABLED,
    );
  }
}
