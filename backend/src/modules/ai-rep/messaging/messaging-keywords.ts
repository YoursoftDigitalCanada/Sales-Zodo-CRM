// Opt-out and opt-in words for WhatsApp and SMS. Checked on EVERY inbound message before anything else.
// A message is a keyword only when the whole text, after removing surrounding spaces, punctuation, emoji and
// invisible characters, ignoring case, accents and full-width letters, is one of the words. A sentence that merely
// contains "stop" ("please don't stop the delivery") is not a keyword: free text is classified by the model.

const STOP_WORDS = new Set(['stop', 'stopall', 'stop all', 'unsubscribe', 'cancel', 'end', 'quit', 'arret']);
const START_WORDS = new Set(['start', 'unstop']);

/** Lower-case letters and digits and single inner spaces only; accents removed (ARRÊT -> arret). */
export function normaliseKeyword(text: string): string {
  return String(text ?? '')
    .normalize('NFKD') // full-width letters become plain ones; accented letters split into letter + accent
    .replace(/\p{M}+/gu, '') // accents
    .replace(/[\p{Cf}\p{Cc}]/gu, (c) => (/\s/.test(c) ? ' ' : '')) // zero-width and other invisible characters (a line break stays a space)
    .toLowerCase()
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '') // surrounding spaces, punctuation, emoji
    .replace(/\s+/g, ' ');
}

export type MessageKeyword = 'STOP' | 'START' | null;

export function messageKeyword(text: string): MessageKeyword {
  const word = normaliseKeyword(text);
  if (!word || word.length > 20) return null;
  if (STOP_WORDS.has(word)) return 'STOP';
  if (START_WORDS.has(word)) return 'START';
  return null;
}

export const OPT_OUT_CONFIRMATION = "You're unsubscribed and won't get more messages from us.";
/** First-contact SMS bodies end with this. */
export const SMS_OPT_OUT_LINE = 'Reply STOP to opt out.';
