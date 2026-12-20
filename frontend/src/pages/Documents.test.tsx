// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DocumentsPage from "./Documents";

const service = vi.hoisted(() => ({
  getDocuments: vi.fn(),
  getDocumentCategories: vi.fn(),
  getDocumentFolders: vi.fn(),
  getDocumentStats: vi.fn(),
  fetchDocumentPreview: vi.fn(),
  shareDocument: vi.fn(),
  revokeDocumentShare: vi.fn(),
  updateDocument: vi.fn(),
  getDocumentShareUrl: vi.fn((token: string) => `https://crm.test/public/files/${token}/download`),
}));
const toast = vi.hoisted(() => vi.fn());

vi.mock("@/features/documents", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...service,
}));
vi.mock("@/hooks/usePermissionAccess", () => ({
  useCanPerformAction: () => true,
  useHasPermission: () => true,
}));
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast }) }));

const documentFixture = {
  id: "file-1", fileId: "file-1", name: "Quarterly report", originalName: "report.pdf",
  mimeType: "application/pdf", type: "pdf", size: 128, version: 1,
  visibleToClient: false, requiresSignature: false, tags: [], isStarred: false,
  isShared: false, shareLink: null, createdAt: "2026-09-29T12:00:00.000Z",
  updatedAt: "2026-09-29T12:00:00.000Z",
};
const documentsResult = (doc = documentFixture) => ({ data: [doc], meta: { page: 1, limit: 100, total: 1, totalPages: 1 } });

describe("Documents preview and one-time share link", () => {
  let root: Root;
  let container: HTMLDivElement;
  const writeText = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.clearAllMocks();
    service.getDocuments.mockResolvedValue(documentsResult());
    service.getDocumentCategories.mockResolvedValue([]);
    service.getDocumentFolders.mockResolvedValue([]);
    service.getDocumentStats.mockResolvedValue({ count: 1, size: 128, shared: 0, starred: 0 });
    writeText.mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    Object.defineProperty(window.URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    Reflect.deleteProperty(navigator, "clipboard");
    Reflect.deleteProperty(window.URL, "revokeObjectURL");
    vi.unstubAllGlobals();
  });

  async function renderPage() {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => root.render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/documents"]}><DocumentsPage /></MemoryRouter>
      </QueryClientProvider>,
    ));
    await vi.waitFor(() => expect(container.textContent).toContain("Quarterly report"));
  }

  async function openPreview() {
    const nameButton = [...container.querySelectorAll("tbody button")].find((button) => button.textContent?.includes("Quarterly report")) as HTMLButtonElement;
    await act(async () => nameButton.click());
    await vi.waitFor(() => expect(service.fetchDocumentPreview).toHaveBeenCalledWith("file-1"));
  }

  it("renders PDFs in a typed PDF object (Chrome blocks its viewer in sandboxed iframes)", async () => {
    service.fetchDocumentPreview.mockResolvedValue({ url: "blob:pdf-preview", kind: "pdf" });
    await renderPage();
    await openPreview();

    await vi.waitFor(() => expect(document.body.querySelector('[role="dialog"] object')).not.toBeNull());
    const frame = document.body.querySelector('[role="dialog"] object')!;
    expect(frame.getAttribute("type")).toBe("application/pdf");
    expect(frame.getAttribute("data")).toBe("blob:pdf-preview");
    expect(document.body.querySelector('[role="dialog"] iframe')).toBeNull();
  });

  it("shows KPI totals from the server, not just the loaded page", async () => {
    service.getDocumentStats.mockResolvedValue({ count: 250, size: 2048, shared: 7, starred: 9 });
    await renderPage();

    await vi.waitFor(() => expect(container.textContent).toContain("2.0 KB"));
    expect(service.getDocumentStats).toHaveBeenCalledWith(expect.not.objectContaining({ limit: expect.anything() }));
  });

  it("forgets the chosen file when the upload dialog is closed", async () => {
    await renderPage();
    const uploadButton = [...container.querySelectorAll("button")].find((button) => button.textContent?.includes("Upload Document")) as HTMLButtonElement;
    await act(async () => uploadButton.click());
    const fileInput = document.body.querySelector('[role="dialog"] input[type="file"]') as HTMLInputElement;
    const file = new File(["x"], "old.pdf", { type: "application/pdf" });
    Object.defineProperty(fileInput, "files", { configurable: true, value: [file] });
    await act(async () => fileInput.dispatchEvent(new Event("change", { bubbles: true })));
    await vi.waitFor(() => expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain("Detected as"));

    const cancel = [...document.body.querySelectorAll('[role="dialog"] button')].find((button) => button.textContent === "Cancel") as HTMLButtonElement;
    await act(async () => cancel.click());
    await act(async () => uploadButton.click());

    const dialog = document.body.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).not.toContain("Detected as");
    const submit = [...dialog.querySelectorAll("button")].find((button) => button.textContent === "Upload") as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
  });

  it("uses an image element for raster previews", async () => {
    service.fetchDocumentPreview.mockResolvedValue({ url: "blob:image-preview", kind: "image" });
    await renderPage();
    await openPreview();

    await vi.waitFor(() => expect(document.body.querySelector('[role="dialog"] img')).not.toBeNull());
    expect(document.body.querySelector('[role="dialog"] iframe')).toBeNull();
  });

  it("blocks unsupported previews while retaining download", async () => {
    service.fetchDocumentPreview.mockResolvedValue(null);
    await renderPage();
    await openPreview();

    await vi.waitFor(() => expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain("Preview is unavailable"));
    expect(document.body.querySelector('[role="dialog"] iframe')).toBeNull();
    expect([...document.body.querySelectorAll('[role="dialog"] button')].some((button) => button.textContent?.includes("Download"))).toBe(true);
  });

  it("says Starred instead of a generic update toast", async () => {
    service.updateDocument.mockResolvedValue({ ...documentFixture, isStarred: true });
    await renderPage();
    const menuTrigger = container.querySelector('[aria-haspopup="menu"]') as HTMLButtonElement;
    await act(async () => menuTrigger.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 })));
    const starAction = [...document.body.querySelectorAll('[role="menuitem"]')].find((item) => item.textContent === "Star") as HTMLElement;
    await act(async () => starAction.click());

    await vi.waitFor(() => expect(service.updateDocument).toHaveBeenCalledWith("file-1", { isStarred: true }));
    await vi.waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Starred" })));
    expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: "Document updated" }));
  });

  it("clears a list selection when switching to grid view", async () => {
    await renderPage();
    const rowCheckbox = container.querySelector('[aria-label="Select Quarterly report"]') as HTMLButtonElement;
    await act(async () => rowCheckbox.click());
    await vi.waitFor(() => expect(container.textContent).toContain("1 selected"));

    const gridButton = container.querySelector('[aria-label="Grid view"]') as HTMLButtonElement;
    await act(async () => gridButton.click());
    expect(container.textContent).not.toContain("1 selected");
    expect(container.textContent).not.toContain("Delete selected");
  });

  it("does not show Select all as checked when there are no documents", async () => {
    service.getDocuments.mockResolvedValue({ data: [], meta: { page: 1, limit: 100, total: 0, totalPages: 0 } });
    service.getDocumentFolders.mockResolvedValue([{ id: "folder-1", name: "Contracts", parentId: null }]);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => root.render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/documents"]}><DocumentsPage /></MemoryRouter>
      </QueryClientProvider>,
    ));
    await vi.waitFor(() => expect(container.textContent).toContain("Contracts"));
    const selectAll = container.querySelector('[aria-label="Select all documents"]')!;
    expect(selectAll.getAttribute("data-state")).toBe("unchecked");
  });

  it("keeps a newly created share URL copyable after the list refetch omits its token", async () => {
    service.getDocuments.mockResolvedValueOnce(documentsResult()).mockResolvedValue(documentsResult({
      ...documentFixture, isShared: true, shareLink: null,
    }));
    service.shareDocument.mockResolvedValue({ ...documentFixture, isShared: true, shareLink: "one-time-token" });
    service.revokeDocumentShare.mockResolvedValue({ ...documentFixture, isShared: false, shareLink: null });
    await renderPage();

    const menuTrigger = container.querySelector('[aria-haspopup="menu"]') as HTMLButtonElement;
    await act(async () => menuTrigger.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 })));
    const shareAction = [...document.body.querySelectorAll('[role="menuitem"]')].find((item) => item.textContent?.includes("Create share link")) as HTMLElement;
    expect(shareAction).toBeTruthy();
    await act(async () => shareAction.click());

    await vi.waitFor(() => expect(service.getDocuments).toHaveBeenCalledTimes(2));
    const shareInput = container.querySelector('input[aria-label="New share URL"]') as HTMLInputElement;
    expect(shareInput.value).toBe("https://crm.test/public/files/one-time-token/download");
    expect(container.textContent).not.toContain("one-time-token");
    const copyButton = [...container.querySelectorAll("button")].find((button) => button.textContent === "Copy")!;
    await act(async () => copyButton.click());
    expect(writeText).toHaveBeenCalledWith(shareInput.value);

    const revokeTrigger = container.querySelector('[aria-haspopup="menu"]') as HTMLButtonElement;
    await act(async () => revokeTrigger.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 })));
    const revokeAction = [...document.body.querySelectorAll('[role="menuitem"]')].find((item) => item.textContent?.includes("Revoke share")) as HTMLElement;
    expect(revokeAction).toBeTruthy();
    await act(async () => revokeAction.click());
    await vi.waitFor(() => expect(document.body.querySelector('[role="alertdialog"]')?.textContent).toContain("Revoke share link?"));
    expect(service.revokeDocumentShare).not.toHaveBeenCalled();
    const confirmRevoke = [...document.body.querySelectorAll('[role="alertdialog"] button')].find((button) => button.textContent === "Revoke link") as HTMLButtonElement;
    await act(async () => confirmRevoke.click());
    await vi.waitFor(() => expect(service.revokeDocumentShare).toHaveBeenCalledWith("file-1"));
    await vi.waitFor(() => expect(container.querySelector('input[aria-label="New share URL"]')).toBeNull());
  }, 20000);
});
