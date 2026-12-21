import { describe, expect, it } from "vitest";
import type { Message } from "@/components/chat";
import { buildReplyContent, mergeLatestMessages, parseReplyContent } from "./message-utils";

const msg = (id: string, minute: number): Message => ({
  id,
  senderId: "u1",
  content: id,
  timestamp: new Date(Date.UTC(2026, 0, 1, 10, minute)),
  status: "sent",
});

describe("reply content", () => {
  it("round-trips a quoted reply", () => {
    const content = buildReplyContent("Sounds good", "Sam Lee", "Can you review\nthe proposal?");
    expect(content).toBe("> Sam Lee: Can you review the proposal?\nSounds good");
    expect(parseReplyContent(content)).toEqual({ quote: { name: "Sam Lee", text: "Can you review the proposal?" }, body: "Sounds good" });
  });

  it("shortens long quotes and falls back for attachments", () => {
    const long = "x".repeat(400);
    const content = buildReplyContent("ok", "Sam", long);
    expect(parseReplyContent(content).quote?.text.length).toBe(140);
    expect(buildReplyContent("ok", "Sam", "")).toBe("> Sam: Attachment\nok");
  });

  it("leaves ordinary messages alone", () => {
    expect(parseReplyContent("hello\nworld")).toEqual({ quote: null, body: "hello\nworld" });
    expect(parseReplyContent("> just a quote line")).toEqual({ quote: null, body: "> just a quote line" });
  });
});

describe("mergeLatestMessages", () => {
  it("keeps pending messages that the poll does not know yet", () => {
    const prev = [msg("a", 1), msg("temp-1", 9)];
    expect(mergeLatestMessages(prev, [msg("a", 1), msg("b", 2)], 100).map((m) => m.id)).toEqual(["a", "b", "temp-1"]);
  });

  it("keeps older loaded pages when the latest page is full", () => {
    const prev = [msg("old", 0), msg("a", 1), msg("b", 2)];
    expect(mergeLatestMessages(prev, [msg("a", 1), msg("b", 2)], 2).map((m) => m.id)).toEqual(["old", "a", "b"]);
  });

  it("drops messages deleted elsewhere when the whole history fits in one page", () => {
    const prev = [msg("a", 1), msg("b", 2)];
    expect(mergeLatestMessages(prev, [msg("b", 2)], 100).map((m) => m.id)).toEqual(["b"]);
  });
});
