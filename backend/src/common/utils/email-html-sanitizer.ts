import { createRequire } from 'module';
import type sanitizeHtmlType from 'sanitize-html';

// sanitize-html 2.17.7 loads ESM parser dependencies. Native require supports
// that bridge on the supported Node runtime and avoids Jest's legacy resolver.
const sanitizeHtml = createRequire(__filename)('sanitize-html') as typeof sanitizeHtmlType;

const ALLOWED_TAGS = [
    'a', 'b', 'blockquote', 'br', 'caption', 'center', 'code', 'col', 'colgroup',
    'dd', 'del', 'details', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure', 'h1',
    'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'ins', 'kbd', 'li', 'ol',
    'p', 'pre', 's', 'small', 'span', 'strike', 'strong', 'sub', 'summary', 'sup',
    'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul',
];

const SAFE_LINK_SCHEMES = new Set(['http:', 'https:', 'mailto:', 'tel:']);
const EMBEDDED_RASTER_IMAGE = /^data:image\/(?:png|gif|jpe?g|webp);base64,[a-z0-9+/=\s]+$/i;
const CID_IMAGE = /^cid:[^<>"'\s]+$/i;

function sanitizeLink(value?: string): string | undefined {
    const href = value?.trim();
    if (!href) return undefined;
    if (href.startsWith('#')) return href;

    try {
        const parsed = new URL(href);
        return SAFE_LINK_SCHEMES.has(parsed.protocol) ? href : undefined;
    } catch {
        return undefined;
    }
}

function sanitizeImageSource(value?: string): string | undefined {
    const src = value?.trim();
    if (!src) return undefined;
    return CID_IMAGE.test(src) || EMBEDDED_RASTER_IMAGE.test(src) ? src : undefined;
}

function sanitizeDimension(value?: string): string | undefined {
    if (!value || !/^\d{1,4}$/.test(value)) return undefined;
    return String(Math.min(Number(value), 2000));
}

/**
 * Sanitizes attacker-controlled MIME HTML before it is persisted.
 * Remote image sources are deliberately removed to avoid automatic tracking requests.
 */
export function sanitizeIncomingEmailHtml(value: unknown): string | null {
    if (typeof value !== 'string' || !value.trim()) return null;

    return sanitizeHtml(value, {
        allowedTags: ALLOWED_TAGS,
        allowedAttributes: {
            '*': ['dir', 'lang'],
            a: ['href', 'title', 'target', 'rel'],
            img: ['src', 'alt', 'title', 'width', 'height', 'data-remote-image-blocked'],
            td: ['colspan', 'rowspan'],
            th: ['colspan', 'rowspan', 'scope'],
        },
        allowedSchemes: ['http', 'https', 'mailto', 'tel', 'cid', 'data'],
        allowedSchemesByTag: {
            a: ['http', 'https', 'mailto', 'tel'],
            img: ['cid', 'data'],
        },
        allowProtocolRelative: false,
        enforceHtmlBoundary: true,
        parseStyleAttributes: false,
        transformTags: {
            a: (_tagName, attribs) => {
                const href = sanitizeLink(attribs.href);
                return {
                    tagName: 'a',
                    attribs: {
                        ...(href ? { href } : {}),
                        ...(attribs.title ? { title: attribs.title } : {}),
                        target: '_blank',
                        rel: 'noopener noreferrer nofollow',
                    },
                };
            },
            img: (_tagName, attribs) => {
                const src = sanitizeImageSource(attribs.src);
                return {
                    tagName: 'img',
                    attribs: {
                        ...(src ? { src } : { 'data-remote-image-blocked': 'true' }),
                        ...(attribs.alt ? { alt: attribs.alt } : { alt: src ? '' : 'Remote image blocked' }),
                        ...(attribs.title ? { title: attribs.title } : {}),
                        ...(sanitizeDimension(attribs.width) ? { width: sanitizeDimension(attribs.width)! } : {}),
                        ...(sanitizeDimension(attribs.height) ? { height: sanitizeDimension(attribs.height)! } : {}),
                    },
                };
            },
        },
    });
}
