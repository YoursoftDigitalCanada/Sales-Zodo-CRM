// The words of a received email. Many mail programs send a formatted (HTML) body with no plain-text copy; the stored
// bodyText is then empty, and the AI would see only the subject line.

import { prisma } from '../../config/database';

const MAX_HTML_CHARS = 200_000;

const NAMED: Record<string, string> = { nbsp: ' ', lt: '<', gt: '>', quot: '"', apos: "'", rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', ndash: '-', mdash: '-', hellip: '...', amp: '&' };

function decodeEntities(text: string): string {
  return text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/gi, (all, dec, hex, name) => {
    if (name) return NAMED[String(name).toLowerCase()] ?? all;
    const code = dec ? parseInt(dec, 10) : parseInt(hex, 16);
    if (code === 160) return ' ';
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

/** HTML to plain text with its line breaks. A quoted message starts with "> ", as in a plain-text reply. */
export function emailHtmlToText(html: string): string {
  const text = html
    .slice(0, MAX_HTML_CHARS)
    .replace(/<(style|script|head|title)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/<blockquote\b[^>]*>/gi, '\n> ')
    .replace(/<br\b[^>]*>|<\/?(?:p|div|li|tr|table|ul|ol|h[1-6]|hr|blockquote)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(text)
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function receivedText(email: { bodyText?: string | null; bodyHtml?: string | null }): string {
  if (email.bodyText?.trim()) return email.bodyText;
  return email.bodyHtml ? emailHtmlToText(email.bodyHtml) : '';
}

/** Replies whose plain text is empty get the words of their HTML body (large, so it is read only for these). */
export async function fillEmptyBodies(tenantId: string, replies: Array<{ id: string; bodyText: string }>): Promise<void> {
  const empty = replies.filter((r) => !r.bodyText?.trim());
  if (!empty.length) return;
  const rows = await prisma.email.findMany({ where: { tenantId, id: { in: empty.map((r) => r.id) } }, select: { id: true, bodyHtml: true } });
  for (const r of empty) r.bodyText = receivedText({ bodyHtml: rows.find((row) => row.id === r.id)?.bodyHtml });
}
