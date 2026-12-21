// Client-side checks for the /mail compose and mailbox forms. The server validates again.

const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]{2,}$/;

export const isValidEmailAddress = (value: string) => EMAIL_RE.test(value.trim());

/** The bare address of an entry such as `Ana <ana@x.com>` or `ana@x.com`. */
const bareAddress = (entry: string) => {
  const angled = entry.match(/<([^>]*)>\s*$/);
  return (angled ? angled[1] : entry).trim();
};

/** Entries of a comma/semicolon separated recipient field that are not valid addresses. */
export const invalidAddresses = (value: string): string[] =>
  value
    .split(/[,;]/)
    .map((entry) => entry.trim())
    .filter(Boolean)
    .filter((entry) => !isValidEmailAddress(bareAddress(entry)));

/**
 * Recipients for the API from a comma/semicolon separated field (UX-531):
 * `Ana Diaz <ana@x.com>` becomes { email: "ana@x.com", name: "Ana Diaz" } and a bare
 * `ana@x.com` becomes { email: "ana@x.com" }. The API only accepts a bare address in email.
 */
export const parseRecipients = (value: string): { email: string; name?: string }[] =>
  value
    .split(/[,;]/)
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const angled = entry.match(/^(.*?)<([^>]*)>\s*$/);
      if (!angled) return { email: entry };
      const email = angled[2].trim();
      const name = angled[1].trim().replace(/^(["'])(.*)\1$/, "$2").trim();
      return name ? { email, name } : { email };
    });

export const isValidPort = (value: string | number) => {
  const text = String(value).trim();
  if (!/^\d+$/.test(text)) return false;
  const port = Number(text);
  return port >= 1 && port <= 65535;
};

export type MailboxFormFields = {
  smtpHost: string;
  smtpPort: string;
  smtpUsername: string;
  smtpPassword: string;
  senderEmail: string;
  imapHost: string;
  imapPort: string;
  imapUsername: string;
  imapPassword: string;
};

export type MailboxFormErrors = Partial<Record<keyof MailboxFormFields, string>>;

/** Field errors for the mail account form; an empty object means it can be saved. */
export function validateMailboxForm(form: MailboxFormFields, isNew: boolean): MailboxFormErrors {
  const errors: MailboxFormErrors = {};
  const imapUsed = Boolean(form.imapHost.trim() || form.imapUsername.trim());

  if (!form.smtpHost.trim()) errors.smtpHost = "SMTP host is required.";
  if (!isValidPort(form.smtpPort)) errors.smtpPort = "Enter a port from 1 to 65535.";
  if (!form.smtpUsername.trim()) errors.smtpUsername = "SMTP username is required.";
  // Saved accounts keep their stored password when the masked value is left as is.
  if (isNew && !form.smtpPassword) errors.smtpPassword = "SMTP password is required.";
  if (form.senderEmail.trim() && !isValidEmailAddress(form.senderEmail)) errors.senderEmail = "Enter a valid email address.";
  if (isNew && !form.senderEmail.trim() && !isValidEmailAddress(form.smtpUsername)) {
    errors.senderEmail = "Enter the account’s email address (the SMTP username isn’t one).";
  }

  if (imapUsed) {
    if (!form.imapHost.trim()) errors.imapHost = "Enter the IMAP host, or clear the IMAP username.";
    if (!form.imapUsername.trim()) errors.imapUsername = "Enter the IMAP username, or clear the IMAP host.";
    if (!isValidPort(form.imapPort)) errors.imapPort = "Enter a port from 1 to 65535.";
    if (isNew && !form.imapPassword) errors.imapPassword = "IMAP password is required.";
  }
  return errors;
}

/** Ensures a link typed by the user has a scheme; returns null when it can't be a link. */
export function normalizeLinkUrl(value: string): string | null {
  const text = value.trim();
  if (!text || /\s/.test(text)) return null;
  if (/^(https?:\/\/|mailto:|tel:)/i.test(text)) return text;
  if (/^[a-z][a-z0-9+.-]*:/i.test(text)) return null; // javascript:, data: and other schemes
  if (isValidEmailAddress(text)) return `mailto:${text}`;
  if (/^[^\s/]+\.[^\s/]{2,}/.test(text)) return `https://${text}`;
  return null;
}
