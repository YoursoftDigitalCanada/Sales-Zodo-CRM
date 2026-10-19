import { beforeEach, describe, expect, it, vi } from "vitest";

const { post } = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("@/lib/axios", () => ({ default: { post } }));

import { sendContract } from "./contracts-service";

describe("contract email requests", () => {
  beforeEach(() => post.mockReset());

  it("passes the same request ID to the resend API for idempotent retries", async () => {
    const contract = { id: "contract-1", status: "SENT" };
    post.mockResolvedValue({ data: { data: contract } });

    await sendContract("contract-1", "buyer@example.com", "owner@example.com", "7258d396-afdb-4abd-9ecb-84951d49304c");

    expect(post).toHaveBeenCalledWith("/contracts/contract-1/send", {
      recipientEmail: "buyer@example.com",
      ownerEmail: "owner@example.com",
      requestId: "7258d396-afdb-4abd-9ecb-84951d49304c",
    });
  });
});
