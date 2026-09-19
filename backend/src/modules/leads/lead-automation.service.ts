import { prisma } from '../../config/database';
import { logger } from '../../common/utils/logger';
import { getLeadScore } from './lead-scoring';

export class LeadAutomationService {
    async scoreAndSave(tenantId: string, leadId: string): Promise<void> {
        try {
            const { score } = await getLeadScore(tenantId, leadId);
            await prisma.lead.update({
                where: { id: leadId, tenantId },
                data: { leadScore: score, leadScoreScale: 100 },
            });
            logger.info('[LeadAutomation] Lead scored', { leadId, tenantId, score });
        } catch (err) {
            logger.error('[LeadAutomation] Lead scoring failed', { leadId, tenantId, err });
        }
    }
}

export const leadAutomationService = new LeadAutomationService();
