import { Router } from 'express';
import { prisma } from '../../config/database';

const PIXEL = Buffer.from('R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=', 'base64');

export async function recordEmailOpen(token: string): Promise<void> {
    if (!/^[A-Za-z0-9_-]{32}$/.test(token)) return;
    await prisma.email.updateMany({
        where: { openTrackingToken: token, status: 'SENT', firstOpenedAt: null },
        data: { firstOpenedAt: new Date() },
    });
}

export const emailOpenTrackingRoutes = Router();
emailOpenTrackingRoutes.get('/emails/open/:token', async (req, res) => {
    res.set({ 'Cache-Control': 'no-store, max-age=0', 'Content-Type': 'image/gif', 'X-Robots-Tag': 'noindex, nofollow' });
    const token = req.params.token;
    if (typeof token === 'string') {
        try {
            await recordEmailOpen(token);
        } catch (error) {
            console.error('[EmailOpenTracking] Could not record open', error);
        }
    }
    res.status(200).end(PIXEL);
});
