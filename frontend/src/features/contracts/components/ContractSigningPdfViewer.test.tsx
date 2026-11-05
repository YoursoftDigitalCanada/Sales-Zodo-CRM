// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ContractSigningPdfViewer } from "./ContractSigningPdfViewer";

const mocks = vi.hoisted(() => ({
  getDocument: vi.fn(),
  workerOptions: { workerSrc: "" },
}));

vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: mocks.workerOptions,
  getDocument: mocks.getDocument,
}));
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({ default: "/assets/pdf.worker.min-test.js" }));

describe("contract signing PDF viewer", () => {
  let container: HTMLDivElement;
  let root: Root;
  let viewportWidth = 1000;
  const onPlace = vi.fn();
  const onReady = vi.fn();

  beforeEach(() => {
    viewportWidth = 1000;
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("ResizeObserver", class {
      observe() {}
      disconnect() {}
    });
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => viewportWidth);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as CanvasRenderingContext2D);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }));
    mocks.getDocument.mockReturnValue({
      promise: Promise.resolve({
        numPages: 1,
        getPage: async () => ({
          getViewport: ({ scale }: { scale: number }) => ({ width: 612 * scale, height: 792 * scale }),
          render: () => ({ promise: Promise.resolve(), cancel() {} }),
        }),
      }),
      destroy: async () => {},
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    mocks.getDocument.mockReset();
    mocks.workerOptions.workerSrc = "";
    onPlace.mockReset();
    onReady.mockReset();
  });

  it("uses the JavaScript worker and centers the PDF at its measured page size", async () => {
    await act(async () => root.render(<ContractSigningPdfViewer url="/contract.pdf" placement={null} signaturePreview={null} onPlace={onPlace} onReady={onReady} version={0} />));
    await vi.waitFor(() => expect(onReady).toHaveBeenLastCalledWith(true));
    expect(mocks.workerOptions.workerSrc).toBe("/assets/pdf.worker.min-test.js");
    const page = container.querySelector<HTMLElement>('[aria-label="Place signature on document page 1"]')!;
    const canvas = page.querySelector("canvas")!;
    expect(page.className).toContain("mx-auto");
    expect(page.style.width).toBe("780px");
    expect(canvas.style.width).toBe("780px");
    expect(page.style.height).toBe(canvas.style.height);
    expect(onPlace).not.toHaveBeenCalled();
  });

  it("places a locked date independently from the signature", async () => {
    const onPlaceDate = vi.fn();
    const signature = { page: 1, x: 0.2, y: 0.4, width: 0.32, height: 0.08 };
    await act(async () => root.render(<ContractSigningPdfViewer url="/contract.pdf" placement={signature} signaturePreview={{ kind: "TYPED", text: "Buyer Person" }} onPlace={onPlace} onReady={onReady} version={0}
      activeTool="date" datePlacement={null} datePreview="May 2, 2026" onPlaceDate={onPlaceDate} />));
    await vi.waitFor(() => expect(onReady).toHaveBeenLastCalledWith(true));
    const page = container.querySelector<HTMLElement>('[aria-label="Place date on document page 1"]')!;
    vi.spyOn(page, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 780, height: 1000 } as DOMRect);
    await act(async () => page.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 390, clientY: 700 })));
    expect(onPlaceDate.mock.lastCall?.[0]).toEqual(expect.objectContaining({ page: 1, width: 0.32, height: 0.08 }));
    expect(onPlaceDate.mock.lastCall?.[0].x).toBeCloseTo(0.34);
    expect(onPlaceDate.mock.lastCall?.[0].y).toBeCloseTo(0.66);
    expect(onPlace).not.toHaveBeenCalled();
  });

  it("hides both placement boxes and handles until hovered or focused", async () => {
    const signature = { page: 1, x: 0.2, y: 0.4, width: 0.32, height: 0.08 };
    const date = { page: 1, x: 0.2, y: 0.6, width: 0.32, height: 0.08 };
    await act(async () => root.render(<ContractSigningPdfViewer url="/contract.pdf" placement={signature} signaturePreview={{ kind: "TYPED", text: "Buyer Person" }}
      datePlacement={date} datePreview="November 6, 2026" onPlaceDate={vi.fn()} onPlace={onPlace} onReady={onReady} version={0} />));
    await vi.waitFor(() => expect(onReady).toHaveBeenLastCalledWith(true));
    const signatureOverlay = container.querySelector<HTMLElement>('[aria-label^="Placed signature"]')!;
    const dateOverlay = container.querySelector<HTMLElement>('[aria-label^="Placed date"]')!;
    expect(signatureOverlay.className).toContain("border-transparent");
    expect(dateOverlay.className).toContain("border-transparent");
    expect(signatureOverlay.querySelector<HTMLElement>('button[aria-label="Drag to resize signature"]')?.className).toContain("opacity-0");
    expect(signatureOverlay.querySelector<HTMLElement>('button[aria-label="Drag to resize signature"]')?.className).toContain("group-hover:opacity-100");
    expect(dateOverlay.querySelector<HTMLElement>('svg')?.getAttribute("class")).toContain("opacity-0");
    expect(signatureOverlay.textContent).toContain("Buyer Person");
    expect(dateOverlay.textContent).toContain("November 6, 2026");
  });

  it("offers the original PDF when browser preview startup fails", async () => {
    mocks.getDocument.mockReturnValue({ promise: Promise.reject(new Error("Setting up fake worker failed")), destroy: async () => {} });
    await act(async () => root.render(<ContractSigningPdfViewer url="/contract.pdf" placement={null} signaturePreview={null} onPlace={onPlace} onReady={onReady} version={0} />));
    await vi.waitFor(() => expect(container.querySelector('[role="alert"]')).not.toBeNull());
    expect(container.textContent).toContain("The contract preview could not start");
    expect(container.querySelector('a[href="/contract.pdf"]')?.textContent).toContain("Open the PDF");
    expect(onReady).not.toHaveBeenCalledWith(true);
  });

  it("keeps the PDF and signature page within a narrow signing pane", async () => {
    viewportWidth = 360;
    await act(async () => root.render(<ContractSigningPdfViewer url="/contract.pdf" placement={null} signaturePreview={null} onPlace={onPlace} onReady={onReady} version={0} />));
    await vi.waitFor(() => expect(onReady).toHaveBeenLastCalledWith(true));
    const page = container.querySelector<HTMLElement>('[aria-label="Place signature on document page 1"]')!;
    expect(page.style.width).toBe("320px");
    expect(page.querySelector("canvas")?.style.width).toBe("320px");
  });

  it("resizes both signature dimensions by dragging the corner handle", async () => {
    const placement = { page: 1, x: 0.3, y: 0.5, width: 0.32, height: 0.08 };
    await act(async () => root.render(<ContractSigningPdfViewer url="/contract.pdf" placement={placement} signaturePreview={{ kind: "TYPED", text: "Buyer Person" }} onPlace={onPlace} onReady={onReady} version={0} />));
    await vi.waitFor(() => expect(onReady).toHaveBeenLastCalledWith(true));
    const page = container.querySelector<HTMLElement>('[aria-label="Place signature on document page 1"]')!;
    vi.spyOn(page, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 780, height: 1000 } as DOMRect);
    const handle = container.querySelector<HTMLButtonElement>('[aria-label="Drag to resize signature"]')!;
    handle.setPointerCapture = vi.fn();
    const pointer = (type: string, x: number, y: number) => {
      const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
      Object.defineProperty(event, "pointerId", { value: 1 });
      return event;
    };

    await act(async () => {
      handle.dispatchEvent(pointer("pointerdown", 300, 500));
      handle.dispatchEvent(pointer("pointermove", 456, 600));
    });

    expect(handle.setPointerCapture).toHaveBeenCalledWith(1);
    expect(onPlace).toHaveBeenLastCalledWith({ ...placement, width: 0.52, height: 0.18 });
    await act(async () => handle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
    expect(onPlace).toHaveBeenLastCalledWith({ ...placement, width: 0.34 });
  });

  it("does not resize a signature beyond the PDF page edge", async () => {
    const placement = { page: 1, x: 0.7, y: 0.8, width: 0.2, height: 0.08 };
    await act(async () => root.render(<ContractSigningPdfViewer url="/contract.pdf" placement={placement} signaturePreview={{ kind: "TYPED", text: "Buyer Person" }} onPlace={onPlace} onReady={onReady} version={0} />));
    await vi.waitFor(() => expect(onReady).toHaveBeenLastCalledWith(true));
    const page = container.querySelector<HTMLElement>('[aria-label="Place signature on document page 1"]')!;
    vi.spyOn(page, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 780, height: 1000 } as DOMRect);
    const handle = container.querySelector<HTMLButtonElement>('[aria-label="Drag to resize signature"]')!;
    handle.setPointerCapture = vi.fn();
    const pointer = (type: string, x: number, y: number) => {
      const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
      Object.defineProperty(event, "pointerId", { value: 1 });
      return event;
    };

    await act(async () => {
      handle.dispatchEvent(pointer("pointerdown", 300, 500));
      handle.dispatchEvent(pointer("pointermove", 1080, 1500));
    });
    const resized = onPlace.mock.lastCall?.[0];
    expect(resized.width).toBeCloseTo(0.3);
    expect(resized.height).toBeCloseTo(0.2);
    expect(resized.x + resized.width).toBeCloseTo(1);
    expect(resized.y + resized.height).toBeCloseTo(1);
  });
});
