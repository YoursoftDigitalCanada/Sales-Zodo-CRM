import { randomBytes } from 'crypto';
import { config } from '../../config';

export function createOpenTrackingToken(): string {
    return randomBytes(24).toString('base64url');
}

/** Where public links in emails point (open tracking, unsubscribe). */
export function publicApiOrigin(): string {
    return String(process.env.PUBLIC_API_URL || process.env.API_BASE_URL || (
        config.app.isProduction ? 'https://salesapi.zodo.ca' : `http://localhost:${config.app.port}`
    )).replace(/\/+$/, '');
}

export function appendOpenTrackingPixel(html: string, token: string): string {
    const origin = publicApiOrigin();
    const url = new URL(`/api/v1/public/emails/open/${encodeURIComponent(token)}`, origin);
    const pixel = `<img src="${url.toString()}" width="1" height="1" alt="" style="display:none" />`;
    return /<\/body\s*>/i.test(html)
        ? html.replace(/<\/body\s*>/i, `${pixel}</body>`)
        : `${html}${pixel}`;
}
