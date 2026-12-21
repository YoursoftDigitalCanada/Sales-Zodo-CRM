// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FileManagerPage from "./FileManager";

const service = vi.hoisted(() => ({
  getFiles: vi.fn(),
  getFolders: vi.fn(),
  getRecentFiles: vi.fn(),
  getStarredFiles: vi.fn(),
  getTrashedFiles: vi.fn(),
  getTrashedFolders: vi.fn(),
  getStorageAnalytics: vi.fn(),
}));
const toast = vi.hoisted(() => vi.fn());

vi.mock("@/features/files/services/files-service", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...service,
}));
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast }) }));

const fileFixture = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, name, originalName: name, mimeType: "application/pdf", size: 1024, extension: ".pdf",
  folderId: null, folder: null, isShared: false, isStarred: false, shareLink: null, shareExpiresAt: null,
  checksum: null, uploadedById: null, tags: [], createdAt: "2026-09-29T12:00:00.000Z",
  updatedAt: "2026-09-29T12:00:00.000Z", deletedAt: null, ...extra,
});

describe("File Manager", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.clearAllMocks();
    service.getFiles.mockResolvedValue([fileFixture("f-1", "Contract.pdf")]);
    service.getFolders.mockResolvedValue([]);
    service.getRecentFiles.mockResolvedValue([]);
    service.getStarredFiles.mockResolvedValue([]);
    service.getTrashedFiles.mockResolvedValue([]);
    service.getTrashedFolders.mockResolvedValue([]);
    service.getStorageAnalytics.mockResolvedValue({
      totalUsed: 1024, totalLimit: 0, fileCount: 7,
      breakdown: { documents: 100, images: 0, videos: 0, audio: 0, other: 0 },
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  async function renderPage() {
    await act(async () => root.render(
      <MemoryRouter initialEntries={["/filemanager"]}><FileManagerPage /></MemoryRouter>,
    ));
  }

  const buttonWithText = (text: string) =>
    [...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === text) as HTMLButtonElement | undefined;

  it("shows a load error with Retry instead of an empty folder", async () => {
    service.getFiles.mockRejectedValueOnce(new Error("network down"));
    await renderPage();
    await vi.waitFor(() => expect(container.textContent).toContain("Files could not be loaded"));
    expect(container.textContent).not.toContain("This folder is empty");

    await act(async () => buttonWithText("Retry")!.click());
    await vi.waitFor(() => expect(container.textContent).toContain("Contract.pdf"));
    expect(container.textContent).not.toContain("Files could not be loaded");
  });

  it("asks the API for shared files only on the Shared tab", async () => {
    await renderPage();
    await vi.waitFor(() => expect(container.textContent).toContain("Contract.pdf"));
    service.getFiles.mockResolvedValue([
      fileFixture("f-2", "Shared plan.pdf", { isShared: true, shareLink: "token" }),
      fileFixture("f-3", "Private notes.pdf"),
    ]);

    // The mobile tab strip and the sidebar both have a "Shared" button; either works.
    await act(async () => buttonWithText("Shared")!.click());
    await vi.waitFor(() => expect(container.textContent).toContain("Shared plan.pdf"));
    expect(service.getFiles).toHaveBeenLastCalledWith(expect.objectContaining({ shared: true }));
    expect(container.textContent).not.toContain("Private notes.pdf");
  });

  it("does not invent a storage limit when the server has none", async () => {
    await renderPage();
    await vi.waitFor(() => expect(container.textContent).toContain("No storage limit set"));
    expect(container.textContent).not.toContain("10 GB");
  });
});
