// QA round 2: the helpers added by the task 11 fixes (gap rules, gap extension,
// half-filled rows) and the own-property label lookups.
import { describe, expect, it } from "vitest";
import { eventLabel, extendGaps, gapsValid, knowledgeIncomplete, outcomeLabel, statusLabel, statusTone } from "./ai-rep-format";
import type { AiRepKnowledge } from "./types";

describe("gapsValid matches the server's crossChecks", () => {
  it("accepts 0-first strictly increasing lists up to 60 with one value per email", () => {
    expect(gapsValid([0], 1)).toBe(true);
    expect(gapsValid([0, 3, 7, 12], 4)).toBe(true);
    expect(gapsValid([0, 1, 2, 3, 4, 60], 6)).toBe(true);
  });
  it("rejects null, wrong count, non-zero start, equal or falling values and values over 60", () => {
    expect(gapsValid(null, 1)).toBe(false);
    expect(gapsValid([], 0)).toBe(false);
    expect(gapsValid([0, 3], 3)).toBe(false);
    expect(gapsValid([1, 3, 7, 12], 4)).toBe(false);
    expect(gapsValid([0, 3, 3, 12], 4)).toBe(false);
    expect(gapsValid([0, 7, 3, 12], 4)).toBe(false);
    expect(gapsValid([0, 3, 7, 61], 4)).toBe(false);
  });
});

describe("extendGaps", () => {
  it("keeps existing values, adds 4 days per new email from the list being built", () => {
    expect(extendGaps([0, 3, 7, 12], 6)).toEqual([0, 3, 7, 12, 16, 20]);
    expect(extendGaps([0], 3)).toEqual([0, 4, 8]);
    expect(extendGaps([], 2)).toEqual([0, 4]);
  });
  it("shrinks by cutting the list", () => {
    expect(extendGaps([0, 3, 7, 12], 2)).toEqual([0, 3]);
  });
  it("never goes over 60", () => {
    expect(extendGaps([0, 50], 6).every((g) => g <= 60)).toBe(true);
  });
  it("extended lists are valid whenever there is room under 60", () => {
    for (const base of [[0], [0, 3], [0, 3, 7, 12], [0, 30, 55], [0, 10, 20, 30, 40]]) {
      for (let n = base.length; n <= 6; n++) {
        const last = base[base.length - 1];
        if (last + 4 * (n - base.length) <= 60) expect(gapsValid(extendGaps(base, n), n)).toBe(true);
      }
    }
  });
});

describe("knowledgeIncomplete", () => {
  it("nothing to report for null, empty, or fully filled rows", () => {
    expect(knowledgeIncomplete(null)).toEqual([]);
    expect(knowledgeIncomplete(undefined)).toEqual([]);
    expect(knowledgeIncomplete({})).toEqual([]);
    expect(
      knowledgeIncomplete({
        products: [{ name: "A", description: "" }],
        faqs: [{ question: "q", answer: "a" }],
        objections: [{ objection: "o", answer: "a" }],
      }),
    ).toEqual([]);
  });
  it("blank and whitespace-only rows are fine (they are dropped on save)", () => {
    expect(
      knowledgeIncomplete({
        products: [{ name: "  ", description: " " }],
        faqs: [{ question: " ", answer: "" }],
        objections: [{ objection: "", answer: "\n" }],
      }),
    ).toEqual([]);
  });
  it("names each half-filled row by its 1-based position", () => {
    const k: Partial<AiRepKnowledge> = {
      products: [{ name: "Ok", description: "" }, { name: " ", description: "", benefits: ["fast"] }],
      faqs: [{ question: "q", answer: "a" }, { question: "Weekends?", answer: " " }, { question: "", answer: "Yes" }],
      objections: [{ objection: "Too pricey", answer: "" }, { objection: "", answer: "We match" }],
    };
    expect(knowledgeIncomplete(k)).toEqual([
      "Product 2 needs a name",
      "Question 2 needs an answer",
      "Question 3 needs the question",
      "Objection 1 needs an answer",
      "Objection 2 needs the objection",
    ]);
  });
  it("tolerates odd shapes from the server without crashing", () => {
    const odd = { products: "x", faqs: [null, { question: null, answer: undefined }], objections: {} } as unknown as AiRepKnowledge;
    expect(() => knowledgeIncomplete(odd)).not.toThrow();
  });
});

describe("label lookups only read own keys", () => {
  it("__proto__, hasOwnProperty, valueOf fall back to the default wording", () => {
    for (const code of ["__proto__", "hasOwnProperty", "valueOf", "constructor", "toString"]) {
      expect(statusLabel(code)).toBe("Unknown");
      expect(statusTone(code)).toBe("muted");
      expect(outcomeLabel(code)).toBe("");
      expect(eventLabel(code)).toBe("Update");
    }
  });
});
