// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { uploadDocument } from "./documents-service";

const { post } = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("@/lib/axios", () => ({ default: { post } }));

describe("document upload contract", () => {
  beforeEach(() => {
    post.mockReset();
    post.mockResolvedValue({ data: { data: { id: "file-1" } } });
  });

  it("sends the linked CRM record with the multipart upload", async () => {
    const file = new File(["contents"], "brief.txt", { type: "text/plain" });
    await uploadDocument(file, { linkedEntityType: "Deal", linkedEntityId: "deal-1", documentType: "document" });

    const [path, body] = post.mock.calls[0];
    expect(path).toBe("/documents/upload");
    expect(body.get("file")).toBe(file);
    expect(body.get("linkedEntityType")).toBe("Deal");
    expect(body.get("linkedEntityId")).toBe("deal-1");
  });

  it("does not send empty link fields for a general upload", async () => {
    await uploadDocument(new File(["x"], "note.txt"), { linkedEntityType: "", linkedEntityId: "" });
    const body = post.mock.calls[0][1] as FormData;
    expect(body.has("linkedEntityType")).toBe(false);
    expect(body.has("linkedEntityId")).toBe(false);
  });
});
