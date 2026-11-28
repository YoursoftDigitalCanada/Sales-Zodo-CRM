import { Router } from 'express';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { AuditAction, Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { loadEmployee } from '../../common/middleware/auth.middleware';
import { requireTenantModules } from '../../common/middleware/module.middleware';
import { requirePermission } from '../../common/middleware/permission.middleware';
import { PERMISSIONS } from '../../common/constants/permissions';
import { sendSuccess } from '../../common/utils/responseFormatter';
import { BadRequestError, ConflictError, NotFoundError, ServiceUnavailableError } from '../../common/errors/HttpErrors';
import { encryptSecret, decryptSecret } from '../../common/utils/secret-crypto';
import { checkBetterContactAccount } from './provider-client';
import { auditService } from '../audit/audit.service';

const router = Router();
router.use(loadEmployee);
router.use(requireTenantModules('automation', 'ai-assistant'));

const criteriaSchema = z.object({
  industries: z.array(z.string().trim().min(1).max(100)).max(30).default([]),
  jobTitles: z.array(z.string().trim().min(1).max(100)).max(30).default([]),
  regions: z.array(z.string().trim().min(1).max(100)).min(1).max(30),
  companySizes: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
  exclusions: z.array(z.string().trim().min(1).max(160)).max(50).default([]),
  language: z.string().trim().min(2).max(100).default('English'),
}).strict();
const draftSchema = z.object({
  name: z.string().trim().min(3).max(160),
  criteria: criteriaSchema,
  maxCandidates: z.number().int().min(1).max(200),
  maxPaidLookups: z.number().int().min(0).max(200),
  maxCredits: z.number().min(0).max(10000).multipleOf(0.1),
  idempotencyKey: z.string().uuid(),
}).strict().refine(value => value.maxPaidLookups <= value.maxCandidates, { message: 'Paid lookup limit exceeds candidate limit' });
const editSchema = draftSchema.innerType().omit({ idempotencyKey: true }).refine(value => value.maxPaidLookups <= value.maxCandidates, { message: 'Paid lookup limit exceeds candidate limit' });
const uuid = z.string().uuid();
function campaignId(value: string): string {
  const parsed = uuid.safeParse(value);
  if (!parsed.success) throw new BadRequestError('Invalid identifier');
  return parsed.data;
}
const providerSchema = z.object({ provider: z.enum(['apollo', 'bettercontact']).default('bettercontact'), apiKey: z.string().trim().min(8).max(2000) }).strict();
const reviewSchema = z.object({ status: z.enum(['APPROVED', 'REJECTED', 'DUPLICATE']) }).strict();
const blocked = (_req: any, res: any) => res.status(403).json({ success: false, message: 'Discovery and sending are disabled in the foundation release' });
function sameDraft(existing: { name: string; maxCandidates: number; maxPaidLookups: number; maxCredits: unknown; criteria: unknown }, input: z.infer<typeof draftSchema>) {
  return existing.name === input.name && existing.maxCandidates === input.maxCandidates
    && existing.maxPaidLookups === input.maxPaidLookups && Number(existing.maxCredits) === input.maxCredits
    && isDeepStrictEqual(existing.criteria, input.criteria);
}
function publicCampaign<T extends { contextSnapshot: unknown }>(campaign: T): Omit<T, 'contextSnapshot'> {
  const visible = { ...campaign };
  delete (visible as Partial<T>).contextSnapshot;
  return visible;
}

function contextFrom(settings: unknown) {
  const value = settings && typeof settings === 'object' && !Array.isArray(settings)
    ? (settings as Record<string, unknown>).businessAiContext : null;
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function requireReady(context: Record<string, unknown>) {
  if (!context.services || !context.idealCustomer || !context.serviceArea) {
    throw new BadRequestError('Complete services, ideal customer and service area before creating a campaign');
  }
}

router.get('/status', requirePermission(PERMISSIONS.AUTOMATION_VIEW), async (req, res, next) => {
  try {
    const [tenant, provider] = await Promise.all([
      prisma.tenant.findUniqueOrThrow({ where: { id: req.context.tenantId }, select: { settings: true } }),
      prisma.prospectingProviderCredential.findUnique({ where: { tenantId: req.context.tenantId }, select: { provider: true, verifiedAt: true } }),
    ]);
    const context = contextFrom(tenant.settings);
    sendSuccess(res, {
      contextReady: Boolean(context.services && context.idealCustomer && context.serviceArea),
      providerConfigured: Boolean(provider),
      providerType: provider?.provider || null,
      providerVerified: Boolean(provider?.verifiedAt),
      discoveryEnabled: provider?.provider === 'apollo',
      sendingEnabled: false,
    });
  } catch (error) { next(error); }
});

// Store a credential for Release 2. Never return it to the browser or call a paid endpoint here.
router.put('/provider', requirePermission(PERMISSIONS.SETTINGS_UPDATE), async (req, res, next) => {
  try {
    const parsed = providerSchema.safeParse(req.body);
    if (!parsed.success) throw new BadRequestError('Invalid provider key');
    await prisma.prospectingProviderCredential.upsert({
      where: { tenantId: req.context.tenantId },
      create: { tenantId: req.context.tenantId, provider: parsed.data.provider, apiKeyEncrypted: encryptSecret(parsed.data.apiKey) },
      update: { provider: parsed.data.provider, apiKeyEncrypted: encryptSecret(parsed.data.apiKey), verifiedAt: null },
    });
    await auditService.logWithContext(req, AuditAction.UPDATE, 'prospecting', 'Updated prospecting provider credential');
    sendSuccess(res, { providerConfigured: true, connectionVerified: false });
  } catch (error) { next(error); }
});

router.post('/provider/test', requirePermission(PERMISSIONS.SETTINGS_UPDATE), async (req, res, next) => {
  try {
    const tenantId = req.context.tenantId;
    const provider = await prisma.prospectingProviderCredential.findUnique({ where: { tenantId } });
    const key = decryptSecret(provider?.apiKeyEncrypted);
    if (!key) throw new BadRequestError('Configure a provider key first');
    let account: { creditsLeft: number | null };
    if (provider?.provider === 'apollo') throw new BadRequestError('Use discovery preview to check Apollo People Search access');
    try { account = await checkBetterContactAccount(key); }
    catch (error) {
      if (error instanceof Error && error.message === 'Provider rejected the API key') throw new BadRequestError(error.message);
      throw new ServiceUnavailableError('Provider account check is unavailable');
    }
    await prisma.prospectingProviderCredential.update({ where: { tenantId }, data: { verifiedAt: new Date() } });
    await auditService.logWithContext(req, AuditAction.UPDATE, 'prospecting', 'Verified prospecting provider connection');
    sendSuccess(res, { verified: true, creditsLeft: account.creditsLeft });
  } catch (error) { next(error); }
});

router.get('/campaigns', requirePermission(PERMISSIONS.AUTOMATION_VIEW), async (req, res, next) => {
  try {
    const campaigns = await prisma.prospectingCampaign.findMany({ where: { tenantId: req.context.tenantId }, orderBy: { createdAt: 'desc' }, take: 100 });
    sendSuccess(res, campaigns.map(publicCampaign));
  } catch (error) { next(error); }
});
router.post('/campaigns', requirePermission(PERMISSIONS.AUTOMATION_CREATE), async (req, res, next) => {
  try {
    const parsed = draftSchema.safeParse(req.body);
    if (!parsed.success) throw new BadRequestError(parsed.error.issues.map(issue => issue.message).join('; '));
    const tenantId = req.context.tenantId;
    const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
    const context = contextFrom(tenant.settings);
    requireReady(context);
    const input = parsed.data;
    const existing = await prisma.prospectingCampaign.findUnique({ where: { tenantId_idempotencyKey: { tenantId, idempotencyKey: input.idempotencyKey } } });
    if (existing) {
      if (!sameDraft(existing, input)) {
        throw new ConflictError('This request key was already used for another campaign');
      }
      sendSuccess(res, publicCampaign(existing));
      return;
    }
    let campaign;
    try {
      campaign = await prisma.prospectingCampaign.create({ data: {
        tenantId, name: input.name, ownerEmployeeId: req.employee!.id, criteria: input.criteria,
        contextSnapshot: context as Prisma.InputJsonObject, maxCandidates: input.maxCandidates,
        maxPaidLookups: input.maxPaidLookups, maxCredits: input.maxCredits, idempotencyKey: input.idempotencyKey,
      } });
    } catch (error) {
      if ((error as { code?: string }).code !== 'P2002') throw error;
      const concurrent = await prisma.prospectingCampaign.findUnique({ where: { tenantId_idempotencyKey: { tenantId, idempotencyKey: input.idempotencyKey } } });
      if (!concurrent) throw error;
      if (!sameDraft(concurrent, input)) throw new ConflictError('This request key was already used for another campaign');
      sendSuccess(res, publicCampaign(concurrent));
      return;
    }
    await auditService.logWithContext(req, AuditAction.CREATE, 'prospecting', 'Created prospecting campaign draft', { entityType: 'ProspectingCampaign', entityId: campaign.id });
    sendSuccess(res, publicCampaign(campaign));
  } catch (error) { next(error); }
});
router.get('/campaigns/:id', requirePermission(PERMISSIONS.AUTOMATION_VIEW), async (req, res, next) => {
  try {
    const id = campaignId(req.params.id);
    const campaign = await prisma.prospectingCampaign.findFirst({ where: { id, tenantId: req.context.tenantId } });
    if (!campaign) throw new NotFoundError('Campaign not found');
    sendSuccess(res, publicCampaign(campaign));
  } catch (error) { next(error); }
});
router.patch('/campaigns/:id', requirePermission(PERMISSIONS.AUTOMATION_UPDATE), async (req, res, next) => {
  try {
    const id = campaignId(req.params.id);
    const parsed = editSchema.safeParse(req.body);
    if (!parsed.success) throw new BadRequestError(parsed.error.issues.map(issue => issue.message).join('; '));
    const tenantId = req.context.tenantId;
    const updated = await prisma.prospectingCampaign.updateMany({ where: { id, tenantId, status: 'DRAFT' }, data: {
      name: parsed.data.name, criteria: parsed.data.criteria, maxCandidates: parsed.data.maxCandidates,
      maxPaidLookups: parsed.data.maxPaidLookups, maxCredits: parsed.data.maxCredits,
    } });
    if (updated.count !== 1) throw new NotFoundError('Editable campaign not found');
    const campaign = await prisma.prospectingCampaign.findFirstOrThrow({ where: { id, tenantId } });
    await auditService.logWithContext(req, AuditAction.UPDATE, 'prospecting', 'Updated prospecting campaign draft', { entityType: 'ProspectingCampaign', entityId: id });
    sendSuccess(res, publicCampaign(campaign));
  } catch (error) { next(error); }
});
router.post('/campaigns/:id/archive', requirePermission(PERMISSIONS.AUTOMATION_UPDATE), async (req, res, next) => {
  try {
    const id = campaignId(req.params.id);
    const tenantId = req.context.tenantId;
    const updated = await prisma.prospectingCampaign.updateMany({ where: { id, tenantId, status: 'DRAFT' }, data: { status: 'ARCHIVED' } });
    if (updated.count !== 1) throw new NotFoundError('Active draft not found');
    await auditService.logWithContext(req, AuditAction.STATUS_CHANGE, 'prospecting', 'Archived prospecting campaign draft', { entityType: 'ProspectingCampaign', entityId: id });
    sendSuccess(res, { id, status: 'ARCHIVED' });
  } catch (error) { next(error); }
});
router.post('/campaigns/:id/candidates/:candidateId/review', requirePermission(PERMISSIONS.LEADS_IMPORT), async (req, res, next) => {
  try {
    const id = campaignId(req.params.id);
    const candidateId = campaignId(req.params.candidateId);
    const parsed = reviewSchema.safeParse(req.body);
    if (!parsed.success) throw new BadRequestError('Invalid review status');
    const tenantId = req.context.tenantId;
    const campaign = await prisma.prospectingCampaign.findFirst({ where: { id, tenantId, status: 'DRAFT' }, select: { id: true } });
    if (!campaign) throw new NotFoundError('Campaign not found');
    const result = await prisma.prospectingCandidate.updateMany({ where: { id: candidateId, campaignId: id, tenantId, status: 'PENDING' }, data: {
      status: parsed.data.status, reviewedById: req.employee!.id, reviewedAt: new Date(),
    } });
    if (result.count !== 1) throw new ConflictError('Candidate was already reviewed or does not exist');
    await auditService.logWithContext(req, AuditAction.STATUS_CHANGE, 'prospecting', 'Reviewed prospecting candidate', { entityType: 'ProspectingCandidate', entityId: candidateId, newValues: { status: parsed.data.status } });
    sendSuccess(res, { candidateId, status: parsed.data.status, leadCreated: false });
  } catch (error) { next(error); }
});
router.post('/campaigns/:id/discover', requirePermission(PERMISSIONS.AUTOMATION_RUN), blocked);
router.post('/campaigns/:id/send', requirePermission(PERMISSIONS.EMAILS_CREATE), blocked);

export default router;
