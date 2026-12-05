import { Router, type Request, type Response, type NextFunction } from 'express';
import { authenticate, loadEmployee } from '../../common/middleware/auth.middleware';
import { loadDataAccess } from '../../common/middleware/data-access.middleware';
import { sendSuccess } from '../../common/utils/responseFormatter';
import { getNavBadges, NAV_BADGE_SOURCES, type NavBadgeSource } from './nav.service';

const router = Router();

router.use(authenticate);
router.use(loadEmployee);
router.use(loadDataAccess);

/** GET /nav/badges?sources=tasks,leads,... — every workspace-menu count in one call. */
router.get('/badges', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const raw = String(req.query.sources || '');
        const requested = (raw ? raw.split(',') : NAV_BADGE_SOURCES)
            .map((source) => source.trim())
            .filter((source): source is NavBadgeSource => (NAV_BADGE_SOURCES as string[]).includes(source));
        res.setHeader('Cache-Control', 'private, no-store');
        sendSuccess(res, await getNavBadges(req, requested));
    } catch (error) {
        next(error);
    }
});

export default router;
