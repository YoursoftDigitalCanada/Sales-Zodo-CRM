// QA edge cases for the AI Sales Rep wording and form rules.
import { describe, expect, it } from "vitest";
import {
  ENROLLMENT_STATUS_LIST,
  STATUS_LABELS,
  cleanKnowledge,
  errorText,
  eventLabel,
  knowledgeMissing,
  outcomeLabel,
  parseGaps,
  statusLabel,
  statusTone,
  stepLabel,
} from "./ai-rep-format";
import type { AiRepKnowledge } from "./types";

const BACKEND_STATUSES = ["PENDING_APPROVAL", "ACTIVE", "PAUSED", "WAITING_HUMAN", "COMPLETED", "STOPPED"];
const BACKEND_OUTCOMES = ["INTERESTED", "NOT_INTERESTED", "NO_RESPONSE", "OPTED_OUT", "UNREACHABLE", "TAKEN_OVER"];
const BACKEND_EVENTS = [
  "ENROLLED", "PRODUCT_CHOSEN", "DRAFT_READY", "DRAFT_APPROVED", "EMAIL_SENT", "REPLY_RECEIVED", "AUTO_REPLIED",
  "HANDOVER", "RESCHEDULED", "PAUSED", "RESUMED", "STOPPED", "COMPLETED", "TAKEN_OVER", "SKIPPED", "ERROR",
];

describe("wording covers every backend code", () => {
  it("every status, outcome and event type has a plain label (no raw code, no fallback)", () => {
    for (const s of BACKEND_STATUSES) {
      expect(statusLabel(s)).not.toBe("Unknown");
      expect(statusLabel(s)).not.toMatch(/_|^[A-Z]+$/);
      expect(statusTone(s)).toBeTruthy();
    }
    for (const o of BACKEND_OUTCOMES) {
      expect(outcomeLabel(o)).not.toBe("");
      expect(outcomeLabel(o)).not.toMatch(/_/);
    }
    for (const e of BACKEND_EVENTS) {
      expect(eventLabel(e)).not.toBe("Update");
      expect(eventLabel(e)).not.toMatch(/_/);
    }
  });

  it("the filter list has every status exactly once", () => {
    expect([...ENROLLMENT_STATUS_LIST].sort()).toEqual([...BACKEND_STATUSES].sort());
    expect(Object.keys(STATUS_LABELS).sort()).toEqual([...BACKEND_STATUSES].sort());
  });

  it("unknown or odd inputs never leak raw codes or crash", () => {
    expect(statusLabel("")).toBe("Unknown");
    expect(statusLabel(undefined)).toBe("Unknown");
    expect(statusLabel("active")).toBe("Unknown");
    expect(statusLabel("toString")).toBe("Unknown");
    expect(statusLabel("__proto__")).toBe("Unknown");
    expect(statusTone("constructor")).toBe("muted");
    expect(outcomeLabel("SOMETHING_ELSE")).toBe("");
    expect(outcomeLabel("toString")).toBe("");
    expect(eventLabel("constructor")).toBe("Update");
  });
});

describe("stepLabel edge cases", () => {
  it("clamps negatives and overflow", () => {
    expect(stepLabel(-1, 4)).toBe("0 of 4");
    expect(stepLabel(0, 4)).toBe("0 of 4");
    expect(stepLabel(4, 4)).toBe("4 of 4");
    expect(stepLabel(1, 1)).toBe("1 of 1");
  });
});

describe("knowledgeMissing matches the server rule", () => {
  it("handles non-array products and null entries", () => {
    expect(knowledgeMissing({ pitch: "p", callToAction: "c", products: "nope" as unknown as [] })).toEqual(["at least one product"]);
    expect(knowledgeMissing({ pitch: "p", callToAction: "c", products: [null as never, { name: "A", description: "" }] })).toEqual([]);
  });
  it("whitespace-only fields count as missing (tabs, newlines, nbsp)", () => {
    expect(knowledgeMissing({ pitch: "\n\t", callToAction: " ", products: [{ name: "A", description: "" }] })).toEqual(["pitch", "call to action"]);
  });
  it("a product with only a description is not a product", () => {
    expect(knowledgeMissing({ pitch: "p", callToAction: "c", products: [{ name: "", description: "lots" }] })).toEqual(["at least one product"]);
  });
  it("huge values do not change readiness", () => {
    expect(knowledgeMissing({ pitch: "x".repeat(100_000), callToAction: "c", products: [{ name: "A", description: "" }] })).toEqual([]);
  });
});

describe("cleanKnowledge produces what the strict server schema accepts", () => {
  const base: AiRepKnowledge = { pitch: "p", callToAction: "c", products: [{ name: "A", description: "" }] };

  it("keeps a valid tone and booking link, trimmed", () => {
    const out = cleanKnowledge({ ...base, tone: "formal", bookingLink: "  https://cal.example/x  " });
    expect(out.tone).toBe("formal");
    expect(out.bookingLink).toBe("https://cal.example/x");
  });

  it("never sends unknown keys (server is .strict())", () => {
    const out = cleanKnowledge({ ...base, extra: 1, products: [{ name: "A", description: "", junk: true } as never] } as never);
    expect(Object.keys(out).sort()).toEqual(["callToAction", "faqs", "neverSay", "objections", "offers", "pitch", "products"]);
    expect(Object.keys(out.products[0]).sort()).toEqual(["description", "name"]);
  });

  it("copes with missing optional arrays", () => {
    const out = cleanKnowledge({ pitch: " ", callToAction: " ", products: undefined as never });
    expect(out.products).toEqual([]);
    expect(out.offers).toEqual([]);
  });
});

describe("parseGaps edge cases", () => {
  it("rejects decimals, signs, exponents and words", () => {
    for (const t of ["0, 1.5", "+1", "1e2", "0x10", "zero", "0 3", "0;3"]) expect(parseGaps(t)).toBeNull();
  });
  it("ignores empty items between commas and surrounding spaces", () => {
    expect(parseGaps(" 0 , , 3 ,")).toEqual([0, 3]);
    expect(parseGaps(",,,")).toBeNull();
  });
});

describe("errorText", () => {
  it("prefers the server message, then nested error, then the JS message, then a default", () => {
    expect(errorText({ response: { data: { message: "A" } } })).toBe("A");
    expect(errorText({ response: { data: { error: { message: "B" } } } })).toBe("B");
    expect(errorText(new Error("C"))).toBe("C");
    expect(errorText(null)).toBe("Something went wrong. Try again.");
    expect(errorText(undefined)).toBe("Something went wrong. Try again.");
  });
});
