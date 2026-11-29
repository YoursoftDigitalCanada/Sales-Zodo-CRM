import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database';
import { loadEmployee } from '../../common/middleware/auth.middleware';
import { requireTenantModules } from '../../common/middleware/module.middleware';
import { requirePermission } from '../../common/middleware/permission.middleware';
import { PERMISSIONS } from '../../common/constants/permissions';
import { BadRequestError, NotFoundError, ServiceUnavailableError, TooManyRequestsError } from '../../common/errors/HttpErrors';
import { sendSuccess } from '../../common/utils/responseFormatter';
import { discoveryInput, DiscoverySourceError, searchBusinesses } from './business-discovery.service';

const router = Router();
router.use(loadEmployee, requireTenantModules('automation', 'ai-assistant'));
const recent = new Map<string, number>();
const WINDOW_MS = 60_000;

router.post('/campaigns/:id/discovery/preview', requirePermission(PERMISSIONS.AUTOMATION_RUN), async (req, res, next) => {
  try {
    if (!z.string().uuid().safeParse(req.params.id).success) throw new BadRequestError('Invalid campaign ID');
    const parsed = discoveryInput.safeParse(req.body);
    if (!parsed.success) throw new BadRequestError(parsed.error.issues.map(issue => issue.message).join('; '));
    const input = parsed.data;
    const campaign = await prisma.prospectingCampaign.findFirst({ where: { id: req.params.id, tenantId: req.context.tenantId, status: 'DRAFT' }, select: { id: true, criteria: true, maxCandidates: true } });
    if (!campaign) throw new NotFoundError('Active campaign not found');
    const criteria = campaign.criteria as { industries?: string[]; regions?: string[] };
    const industries = criteria.industries || [];
    const regions = criteria.regions || [];
    if (industries.length && !industries.some(value => value.trim().toLowerCase() === input.industry)) throw new BadRequestError('Industry does not match campaign');
    if (!regions.some(value => [input.region, `${input.city}, ${input.region}`].some(search => value.trim().toLowerCase() === search.toLowerCase()))) throw new BadRequestError('Region does not match campaign');
    const used = await prisma.prospectingCandidate.count({ where: { tenantId: req.context.tenantId, campaignId: campaign.id } });
    const capacityLeft = Math.max(0, campaign.maxCandidates - used);
    if (!capacityLeft) throw new BadRequestError('Campaign candidate limit reached');
    const key = `${req.context.tenantId}:${req.employee!.id}`;
    const now = Date.now();
    for (const [entry, at] of recent) if (now - at >= WINDOW_MS) recent.delete(entry);
    if (now - (recent.get(key) || 0) < WINDOW_MS) throw new TooManyRequestsError('Wait one minute before another discovery preview');
    recent.set(key, now);
    const businesses = await searchBusinesses({ ...input, limit: Math.min(input.limit, capacityLeft) });
    sendSuccess(res, { businesses, count: businesses.length, capacityLeft, source: 'OPENSTREETMAP', costCredits: 0,
      attribution: '© OpenStreetMap contributors', attributionUrl: 'https://www.openstreetmap.org/copyright',
      previewOnly: true });
  } catch (error) {
    if (error instanceof DiscoverySourceError) return next(new ServiceUnavailableError(error.message));
    next(error);
  }
});

export default router;
