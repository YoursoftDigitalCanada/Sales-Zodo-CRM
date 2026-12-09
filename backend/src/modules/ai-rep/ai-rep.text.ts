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
