import { describe, expect, it } from "vitest";
import { resolveNotificationTarget } from "./notification-navigation";

describe("resolveNotificationTarget proposal routes", () => {
  it("uses the quoteId query key for proposal metadata", () => {
    expect(resolveNotificationTarget({ metadata: { proposalId: "proposal-123" } }))
      .toBe("/proposals?quoteId=proposal-123");
  });

  it("normalizes proposal detail paths to the proposal workspace query", () => {
    expect(resolveNotificationTarget({ actionUrl: "/proposals/proposal-123" }))
      .toBe("/proposals?quoteId=proposal-123");
  });

  it("rewrites legacy proposalId queries and preserves other filters", () => {
    const target = resolveNotificationTarget({
      actionUrl: "/proposals?proposalId=proposal-123&status=SENT",
    });
    const url = new URL(target!, "https://sales.zodo.ca");

    expect(url.pathname).toBe("/proposals");
    expect(url.searchParams.get("quoteId")).toBe("proposal-123");
    expect(url.searchParams.get("proposalId")).toBeNull();
    expect(url.searchParams.get("status")).toBe("SENT");
  });

  it("keeps canonical quote links canonical", () => {
    expect(resolveNotificationTarget({ actionUrl: "/quotes/quote-456" }))
      .toBe("/proposals?quoteId=quote-456");
  });

  it("normalizes legacy proposal queries on quote workspace links", () => {
    expect(resolveNotificationTarget({ actionUrl: "/quotes?proposalId=proposal-789" }))
      .toBe("/proposals?quoteId=proposal-789");
  });
});
