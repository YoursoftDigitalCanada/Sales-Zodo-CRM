// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchDocumentPreview, fetchDocumentPreviewBlob, getDocumentStats, uploadDocument } from "./documents-service";

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/axios", () => ({ default: { get, post } }));

describe("document upload contract", () => {
  beforeEach(() => {
    get.mockReset();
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

describe("document totals", () => {
  beforeEach(() => get.mockReset());

  it("asks the server for totals across every matching document", async () => {
    get.mockResolvedValue({ data: { data: { count: 250, size: "5000000", shared: 12, starred: 3 } } });
    const stats = await getDocumentStats({ folderId: "root", search: "q" });
    expect(get).toHaveBeenCalledWith("/documents/stats", { params: { folderId: "root", search: "q" } });
    expect(stats).toEqual({ count: 250, size: 5000000, shared: 12, starred: 3 });
  });
});

describe("document upload cancel", () => {
  it("passes the abort signal to the upload request", async () => {
    post.mockReset();
    post.mockResolvedValue({ data: { data: { id: "file-1" } } });
    const controller = new AbortController();
    await uploadDocument(new File(["x"], "note.txt"), {}, undefined, controller.signal);
    expect(post.mock.calls[0][2].signal).toBe(controller.signal);
  });
});

describe("document preview MIME boundary", () => {
  const createObjectURL = vi.fn((_blob: Blob) => "blob:preview");

  beforeEach(() => {
    get.mockReset();
    createObjectURL.mockClear();
    Object.defineProperty(window.URL, "createObjectURL", { configurable: true, value: createObjectURL });
  });

  afterEach(() => {
    Reflect.deleteProperty(window.URL, "createObjectURL");
  });

  it.each(["text/html", "image/svg+xml", "application/xhtml+xml", "application/javascript", "application/octet-stream"])(
    "blocks %s without creating an object URL",
    async (mimeType) => {
      get.mockResolvedValue({ data: new Blob(["<script>window.pwned=1</script>"]), headers: { "content-type": mimeType } });

      expect(await fetchDocumentPreview("file-1")).toBeNull();
      expect(get).toHaveBeenCalledWith("/documents/file-1/preview", { responseType: "blob" });
      expect(createObjectURL).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["image/png; charset=binary", "image", "image/png", [137, 80, 78, 71, 13, 10, 26, 10]],
    ["application/pdf", "pdf", "application/pdf", [37, 80, 68, 70, 45]],
  ] as Array<[string, "image" | "pdf", string, number[]]>)('allows %s as a %s preview', async (contentType, kind, mimeType, signature) => {
    get.mockResolvedValue({ data: new Blob([new Uint8Array(signature)]), headers: { "content-type": contentType } });

    expect(await fetchDocumentPreview("file-1")).toEqual({ url: "blob:preview", kind });
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect((createObjectURL.mock.calls[0][0] as Blob).type).toBe(mimeType);
  });

  it.each(["application/pdf", "image/png"])("blocks HTML bytes mislabeled as %s", async (mimeType) => {
    get.mockResolvedValue({ data: new Blob(["<html><script>window.pwned=1</script></html>"]), headers: { "content-type": mimeType } });

    expect(await fetchDocumentPreview("file-1")).toBeNull();
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it("rejects active content through the legacy URL-only preview API", async () => {
    get.mockResolvedValue({ data: new Blob(["<script>window.pwned=1</script>"]), headers: { "content-type": "text/html" } });

    await expect(fetchDocumentPreviewBlob("file-1")).rejects.toThrow("Preview is unavailable");
    expect(createObjectURL).not.toHaveBeenCalled();
  });
});
