import { Router } from 'express';
import { contractsService } from './contracts.service';
import { publicContractSignatureSchema } from './contract-signature.schema';
import { strictRateLimiter } from '../../common/middleware/rateLimiter.middleware';
import { getRequestIp } from '../../common/utils/request-ip';
import { z } from 'zod';

const router = Router();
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
        const input = publicContractSignatureSchema.safeParse(req.body);
        if (!input.success) {
            res.status(422).json({ message: 'Enter your legal name, add a signature, place it on the document, and confirm your agreement.' });
            return;
        }
        res.json(await contractsService.signPublicContract(req.params.token, input.data.signerName, getRequestIp(req), req.get('user-agent'), {
            ...input.data.signature,
            placement: input.data.placement,
            dateStamp: input.data.dateStamp,
        }));
    } catch (error) { next(error); }
});

router.post('/contracts/:token/decline', strictRateLimiter, async (req, res, next) => {
    try {
        const input = z.object({ reason: z.string().trim().max(1000).optional() }).safeParse(req.body ?? {});
        if (!input.success) {
            res.status(422).json({ message: 'Decline reason must be 1000 characters or fewer.' });
            return;
        }
        res.json(await contractsService.declinePublicContract(req.params.token, input.data.reason));
    } catch (error) { next(error); }
});

export default router;
