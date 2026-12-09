// Text that goes into a prompt inside a tagged data block (<reply>, <business_knowledge>, <call_history> ...).
// A value that contains the closing tag, or a new opening tag, could end the block and pose as instructions, so
// every "<" and ">" in a value is replaced by an entity before it is placed in a block.

export function tagSafe(value: unknown): string {
  return String(value ?? '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Control characters (including NUL) are removed; tab, newline and carriage return are kept. */
export function stripControl(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}

/**
 * Text that came from a provider or an error and is shown to a person or stored for them: one line, at most `max`
 * characters, control characters removed, and anything that looks like a token, key or SID masked. `secrets` are
 * values known to be secret (the account's own token) that are masked wherever they appear.
 */
export function cleanProviderText(value: unknown, max = 200, secrets: string[] = []): string {
  let text = stripControl(String(value ?? '')).replace(/\s+/g, ' ').trim();
  for (const secret of secrets) if (secret && secret.length >= 4) text = text.split(secret).join('***');
  text = text
    .replace(/Bearer\s+[^\s,;"']+/gi, 'Bearer ***')
    .replace(/\b(AC|SK)(?=[0-9A-Za-z]*\d)[0-9A-Za-z]{8,}\b/g, '$1***')
    .replace(/[A-Za-z0-9_-]{24,}/g, (m) => (/\d/.test(m) ? '***' : m));
  return text.length > max ? `${text.slice(0, Math.max(0, max - 1))}…` : text;
}
