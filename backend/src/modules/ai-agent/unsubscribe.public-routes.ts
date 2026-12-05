// src/modules/ai-agent/unsubscribe.public-routes.ts
// Public unsubscribe link from AI outreach emails (CASL). Opening the link shows
// a confirm button (mail scanners that pre-open links do not unsubscribe anyone);
// pressing it adds the address to the workspace's do-not-email list.
import { Router } from 'express';
import { prisma } from '../../config/database';
import { logger } from '../../common/utils/logger';
import { outreachService, readUnsubscribeToken } from './outreach.service';

const page = (title: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title>
<style>body{font-family:system-ui,-apple-system,Segoe UI,sans-serif;background:#f6f7f9;color:#1d2330;margin:0;display:grid;place-items:center;min-height:100vh}main{background:#fff;border-radius:14px;box-shadow:0 2px 16px rgba(0,0,0,.07);padding:32px;max-width:420px;margin:16px}h1{font-size:20px;margin:0 0 10px}p{line-height:1.5;color:#4a5263}button{background:#1d2330;color:#fff;border:0;border-radius:9px;padding:12px 18px;font-size:15px;cursor:pointer}</style></head><body><main>${body}</main></body></html>`;

const escape = (v: string) => v.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

async function workspaceName(tenantId: string) {
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }).catch(() => null);
    return tenant?.name || 'this sender';
}

export const unsubscribePublicRoutes = Router();

unsubscribePublicRoutes.get('/unsubscribe/:token', async (req, res) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
    const data = readUnsubscribeToken(String(req.params.token || ''));
    if (!data) return res.status(400).type('html').send(page('Link not valid', '<h1>This link is not valid</h1><p>Reply to the email and ask to be removed instead.</p>'));
    const name = escape(await workspaceName(data.tenantId));
    return res.type('html').send(page('Unsubscribe', `<h1>Stop emails from ${name}?</h1><p>${escape(data.email)} will not get more sales emails from ${name}.</p><form method="post"><button type="submit">Unsubscribe</button></form>`));
});

unsubscribePublicRoutes.post('/unsubscribe/:token', async (req, res) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
    const data = readUnsubscribeToken(String(req.params.token || ''));
    if (!data) return res.status(400).type('html').send(page('Link not valid', '<h1>This link is not valid</h1><p>Reply to the email and ask to be removed instead.</p>'));
    try {
        await outreachService.suppress(data.tenantId, data.email, 'UNSUBSCRIBED', 'unsubscribe link');
    } catch (error) {
        logger.error('[Unsubscribe] could not record', { error: (error as Error).message });
        return res.status(500).type('html').send(page('Try again', '<h1>Something went wrong</h1><p>Please try again, or reply to the email and ask to be removed.</p>'));
    }
    const name = escape(await workspaceName(data.tenantId));
    return res.type('html').send(page('Unsubscribed', `<h1>You're unsubscribed</h1><p>${escape(data.email)} will not get more sales emails from ${name}.</p>`));
});
