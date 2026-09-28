import { describe, expect, it } from "vitest";
import {
  buildQuoteMutationPayload,
  countRejectedOperations,
  getAiInsights,
  getQuoteTaxRate,
  type Quote,
} from "./quotes-data";

const proposal = {
  title: "Implementation proposal",
  description: "Scope and deliverables",
  linkedProjectId: "QA-20260928-agent4-deal",
  clientId: "QA-20260928-agent4-client",
  leadId: "QA-20260928-agent4-lead",
  currency: "CAD",
  subtotal: 1_000,
  taxRate: 5,
  tax: 50,
  discount: 25,
  notes: "QA-20260928-agent4-notes",
  terms: "Generic Sales CRM terms",
  validUntil: "2026-10-31T00:00:00.000Z",
  items: [{
    id: "QA-20260928-agent4-item",
    description: "Implementation services",
    quantity: 2,
    rate: 500,
    amount: 1_000,
  }],
} satisfies Partial<Quote>;

describe("proposal mutation data", () => {
  it("uses the explicit tax percentage instead of treating the tax amount as a rate", () => {
    expect(getQuoteTaxRate(proposal as Quote)).toBe(5);
    expect(getQuoteTaxRate({ subtotal: 1_000, tax: 130 })).toBe(13);
  });

  it("preserves account, lead, tax, discount, and line-item data when duplicating", () => {
    expect(buildQuoteMutationPayload(proposal)).toEqual(expect.objectContaining({
      clientId: "QA-20260928-agent4-client",
      leadId: "QA-20260928-agent4-lead",
      dealId: "QA-20260928-agent4-deal",
      title: "Implementation proposal",
      description: "Scope and deliverables",
      currency: "CAD",
      taxRate: 5,
      discountAmount: 25,
      validUntil: "2026-10-31T00:00:00.000Z",
      items: [{
        description: "Implementation services",
        quantity: 2,
        unitPrice: 500,
        total: 1_000,
        sortOrder: 0,
      }],
    }));
  });

  it("reports partial bulk failures without treating every operation as successful", async () => {
    const results = await Promise.allSettled([
      Promise.resolve("sent"),
      Promise.reject(new Error("QA-20260928-agent4-delivery-failed")),
    ]);

    expect(countRejectedOperations(results)).toBe(1);
  });

  it("does not claim an accepted proposal needs conversion when invoice linkage is unavailable", () => {
    const insights = getAiInsights([{
      ...proposal,
      id: "QA-20260928-agent4-proposal",
      quoteNumber: "PR-QA-4",
      clientName: "QA Agent Four Account",
      title: "Implementation proposal",
      total: 1_025,
      status: "accepted",
      priority: "medium",
      createdAt: "2026-09-28T00:00:00.000Z",
      updatedAt: "2026-09-28T00:00:00.000Z",
      createdBy: "QA Agent Four",
    } as Quote]);

    expect(insights.some((insight) => insight.id === "convert")).toBe(false);
  });
});
