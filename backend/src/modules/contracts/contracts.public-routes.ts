import { Router } from 'express';
import { z } from 'zod';
import { contractsService } from './contracts.service';
import { strictRateLimiter } from '../../common/middleware/rateLimiter.middleware';
import { getRequestIp } from '../../common/utils/request-ip';

const router = Router();
const signatureSchema = z.object({
    signerName: z.string().trim().min(2).max(120).regex(/^[^\x00-\x1f\x7f]+$/, 'Name contains invalid characters'),
    agreed: z.literal(true),
}).strict();

router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    next();
});

router.get('/contracts/:token', async (req, res, next) => {
    try {
        res.json(await contractsService.getPublicSigning(req.params.token));
    } catch (error) { next(error); }
});

router.get('/contracts/:token/pdf', async (req, res, next) => {
    try {
        const { buffer, fileName } = await contractsService.getPublicSigningPdf(req.params.token);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
        res.send(buffer);
    } catch (error) { next(error); }
});

router.post('/contracts/:token/sign', strictRateLimiter, async (req, res, next) => {
    try {
        const input = signatureSchema.safeParse(req.body);
        if (!input.success) {
            res.status(422).json({ message: 'Enter your name and confirm that you agree to this contract.' });
            return;
        }
        res.json(await contractsService.signPublicContract(req.params.token, input.data.signerName, getRequestIp(req), req.get('user-agent')));
    } catch (error) { next(error); }
});

export default router;
