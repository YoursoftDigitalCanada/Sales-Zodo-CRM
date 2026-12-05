import { Router, type Request, type Response, type NextFunction } from 'express';
import { authenticate } from '../../common/middleware/auth.middleware';
import { subscribeLive } from '../../common/realtime/live-events';

const router = Router();

router.use(authenticate);

/** GET /live/stream — one Server-Sent Events stream per signed-in tab. */
router.get('/stream', (req: Request, res: Response, next: NextFunction) => {
    try {
        const disconnect = subscribeLive(res, { tenantId: req.context.tenantId, userId: req.user!.userId });
        req.on('close', disconnect);
    } catch (error) {
        next(error);
    }
});

export default router;
