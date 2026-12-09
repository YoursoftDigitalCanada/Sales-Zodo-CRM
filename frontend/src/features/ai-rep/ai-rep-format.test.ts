import { describe, expect, it } from "vitest";
import { enrollSummary, isLiveStatus, isValidTimeZone, cleanKnowledge, extendGaps, gapsValid, parseGaps, eventLabel, knowledgeIncomplete, knowledgeMissing, missingText, outcomeLabel, statusLabel, stepLabel } from "./ai-rep-format";
import type { AiRepKnowledge } from "./types";

describe("statusLabel", () => {
  it("maps every status to the agreed wording", () => {
    expect(statusLabel("PENDING_APPROVAL")).toBe("Waiting for your approval");
    expect(statusLabel("ACTIVE")).toBe("Working");
    expect(statusLabel("PAUSED")).toBe("Paused");
    expect(statusLabel("WAITING_HUMAN")).toBe("Needs you");
    expect(statusLabel("COMPLETED")).toBe("Finished");
    expect(statusLabel("STOPPED")).toBe("Stopped");
  });
  it("never shows a raw code", () => {
    expect(statusLabel("SOMETHING_NEW")).toBe("Unknown");
    expect(statusLabel(null)).toBe("Unknown");
    expect(eventLabel("NOPE")).toBe("Update");
    expect(outcomeLabel("OPTED_OUT")).toBe("Opted out");
    expect(outcomeLabel(null)).toBe("");
  });
  it("formats the step", () => {
    expect(stepLabel(2, 4)).toBe("2 of 4");
    expect(stepLabel(9, 4)).toBe("4 of 4");
  });
});

describe("knowledgeMissing", () => {
  const ready: AiRepKnowledge = {
    pitch: "We help.",
    callToAction: "a 15-minute call",
    products: [{ name: "Roofing", description: "" }],
  };
  it("lists everything for an empty form", () => {
    expect(knowledgeMissing({})).toEqual(["pitch", "call to action", "at least one product"]);
    expect(knowledgeMissing(null)).toHaveLength(3);
  });
  it("is empty when pitch, call to action and a product are filled in", () => {
    expect(knowledgeMissing(ready)).toEqual([]);
  });
  it("treats blanks and nameless products as missing", () => {
    expect(knowledgeMissing({ ...ready, pitch: "   " })).toEqual(["pitch"]);
    expect(knowledgeMissing({ ...ready, products: [{ name: " ", description: "x" }] })).toEqual(["at least one product"]);
  });
  it("words the message", () => {
    expect(missingText([])).toBe("");
    expect(missingText(["pitch", "call to action"])).toBe("Still missing: pitch, call to action.");
  });
});

describe("cleanKnowledge", () => {
  it("drops empty rows and blank optional values", () => {
    const cleaned = cleanKnowledge({
      pitch: " Hi ",
      callToAction: "call",
      products: [
        { name: "A", description: " d ", price: " ", benefits: ["", " b "] },
        { name: " ", description: "ignored" },
      ],
      offers: ["", "10% off"],
      faqs: [{ question: "q", answer: "" }, { question: "q2", answer: "a2" }],
      objections: [{ objection: "", answer: "x" }],
      bookingLink: " ",
      neverSay: [" "],
    });
    expect(cleaned.pitch).toBe("Hi");
    expect(cleaned.products).toEqual([{ name: "A", description: "d", benefits: ["b"] }]);
    expect(cleaned.offers).toEqual(["10% off"]);
    expect(cleaned.faqs).toEqual([{ question: "q2", answer: "a2" }]);
    expect(cleaned.objections).toEqual([]);
    expect(cleaned.bookingLink).toBeUndefined();
    expect(cleaned.neverSay).toEqual([]);
  });
});

describe("parseGaps", () => {
  it("reads a comma list of whole numbers", () => {
    expect(parseGaps("0, 3,7")).toEqual([0, 3, 7]);
  });
  it("rejects anything else", () => {
    expect(parseGaps("")).toBeNull();
    expect(parseGaps("0, x")).toBeNull();
    expect(parseGaps("0, -3")).toBeNull();
  });
});

describe("enrollSummary", () => {
  it("counts added and explains skipped leads", () => {
    expect(enrollSummary([{ enrolled: true }, { enrolled: true }])).toEqual({ title: "2 leads added to the AI Sales Rep" });
    expect(enrollSummary([{ enrolled: true }, { enrolled: false, reason: "Lead has no email" }, { enrolled: false, reason: "Lead has no email" }])).toEqual({
      title: "1 lead added to the AI Sales Rep",
      description: "2 skipped: Lead has no email",
    });
    expect(enrollSummary([{ enrolled: false }]).title).toBe("No leads were added");
  });
});

describe("isLiveStatus", () => {
  it("is true only while the enrollment is being worked", () => {
    expect(isLiveStatus("ACTIVE")).toBe(true);
    expect(isLiveStatus("PENDING_APPROVAL")).toBe(true);
    expect(isLiveStatus("STOPPED")).toBe(false);
    expect(isLiveStatus("COMPLETED")).toBe(false);
    expect(isLiveStatus(null)).toBe(false);
  });
});

describe("isValidTimeZone", () => {
  it("accepts IANA names and rejects anything else", () => {
    expect(isValidTimeZone("America/Toronto")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
    expect(isValidTimeZone("")).toBe(false);
  });
});

describe("gapsValid", () => {
  it("matches the server rule: one per email, starts at 0, increasing, at most 60", () => {
    expect(gapsValid([0, 3, 7, 12], 4)).toBe(true);
    expect(gapsValid([0, 3, 7], 4)).toBe(false);
    expect(gapsValid([5, 3, 1, 0], 4)).toBe(false);
    expect(gapsValid([0, 3, 3, 12], 4)).toBe(false);
    expect(gapsValid([0, 61], 2)).toBe(false);
    expect(gapsValid(null, 1)).toBe(false);
  });
});

describe("extendGaps", () => {
  it("keeps existing values and adds 4 days per extra email, capped at 60", () => {
    expect(extendGaps([0, 3, 7, 12], 6)).toEqual([0, 3, 7, 12, 16, 20]);
    expect(extendGaps([0, 3, 7, 12], 2)).toEqual([0, 3]);
    expect(extendGaps([], 3)).toEqual([0, 4, 8]);
    expect(extendGaps([0, 58], 3)).toEqual([0, 58, 60]);
  });
});

describe("knowledgeIncomplete", () => {
  it("names half-filled rows that would otherwise be dropped on save", () => {
    expect(knowledgeIncomplete({ faqs: [{ question: "Weekends?", answer: " " }] })).toEqual(["Question 1 needs an answer"]);
    expect(knowledgeIncomplete({ objections: [{ objection: "", answer: "We are worth it" }] })).toEqual(["Objection 1 needs the objection"]);
    expect(knowledgeIncomplete({ products: [{ name: "", description: "Roof repair" }] })).toEqual(["Product 1 needs a name"]);
  });
  it("ignores fully empty and fully filled rows", () => {
    expect(knowledgeIncomplete({ faqs: [{ question: "", answer: "" }, { question: "Q", answer: "A" }], products: [{ name: "", description: "" }] })).toEqual([]);
    expect(knowledgeIncomplete(null)).toEqual([]);
  });
});
