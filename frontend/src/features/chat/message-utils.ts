// Helpers for the Chats page that are worth testing on their own.
import type { Message } from "@/components/chat";

/* Attachments travel inside the message JSON (the API body limit is 10 MB, and
   base64 adds about a third), so keep each file and each message small. The
   backend enforces the same limits (backend/src/modules/chat/chat.validators.ts). */
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const MAX_MESSAGE_ATTACHMENT_BYTES = 7 * 1024 * 1024;

const QUOTE_SNIPPET_LENGTH = 140;

/* ============================================================
   Replies: the API has no reply field, so the quoted message travels as the
   first line of the content ("> Name: snippet"). Everyone in the chat sees the
   quote, and other clients still show readable text.
   ============================================================ */
export function buildReplyContent(text: string, quotedName: string, quotedText: string): string {
  const flat = quotedText.replace(/\s+/g, " ").trim();
  const snippet = flat.length > QUOTE_SNIPPET_LENGTH ? `${flat.slice(0, QUOTE_SNIPPET_LENGTH - 1)}…` : flat;
  return `> ${quotedName.replace(/[:\n]/g, " ").trim() || "Message"}: ${snippet || "Attachment"}\n${text}`;
}

export function parseReplyContent(content: string): { quote: { name: string; text: string } | null; body: string } {
  const match = /^> ([^:\n]+): ([^\n]*)\n([\s\S]*)$/.exec(content || "");
  if (!match) return { quote: null, body: content };
  return { quote: { name: match[1].trim(), text: match[2].trim() }, body: match[3] };
}

/** Merge a fresh page of the newest messages into what is already on screen:
    keep older pages the user loaded, and keep messages still being sent. */
export function mergeLatestMessages(prev: Message[], latest: Message[], pageSize: number): Message[] {
  const pending = prev.filter((m) => m.id.startsWith("temp-"));
  const oldest = latest[0]?.timestamp.getTime();
  const older =
    latest.length >= pageSize && oldest !== undefined
      ? prev.filter((m) => !m.id.startsWith("temp-") && m.timestamp.getTime() < oldest)
      : [];
  return [...older, ...latest, ...pending];
}

