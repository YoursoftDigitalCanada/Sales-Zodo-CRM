import { describe, expect, it } from "vitest";
import { contractSaveFailureMessage, designSendError, normalizeContractDesign, prepareDesignForSave } from "./contract-design";

const theme = { accentColor: "hsl(var(--brand-active))", fontFamily: "helvetica", pageSize: "LETTER", showLogo: true } as const;

describe("imported contract draft cleanup", () => {
  it("removes empty generated paragraphs while preserving agreement text", () => {
    const design = normalizeContractDesign({ version: 1, theme, sections: [
      { id: "import-page-1-block-1", type: "PARAGRAPH" },
      { id: "import-page-1-block-2", type: "HEADING", title: "Agreement" },
      { id: "import-page-1-block-3", type: "PARAGRAPH", body: "The agreed terms remain unchanged." },
    ] });

    expect(design.sections.map((section) => section.id)).toEqual(["import-page-1-block-2", "import-page-1-block-3"]);
    expect(designSendError(design)).toBeNull();
    expect(prepareDesignForSave(design).sections[1].body).toBe("The agreed terms remain unchanged.");
  });

  it("continues to require completion of user-written sections", () => {
    const design = normalizeContractDesign({ version: 1, theme, sections: [
      { id: "user-written", type: "PARAGRAPH" },
      { id: "scope", type: "CLAUSE", body: "Agreed scope." },
    ] });
    expect(designSendError(design)).toContain("Complete each document section");
  });

  it("shows the failing document section from API validation errors", () => {
    expect(contractSaveFailureMessage({ response: { data: { message: "Validation failed", details: {
      errors: { "design.sections.2.richText": ["Use supported text formatting and safe links only"] },
    } } } })).toBe("Document section 3: Use supported text formatting and safe links only");
  });
});
