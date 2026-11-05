import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { ChevronLeft, ChevronRight, Loader2, Move, MoveDiagonal2 } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { Button } from "@/components/ui/button";

export type SignaturePlacement = { page: number; x: number; y: number; width: number; height: number };
export type SignaturePreview = { kind: "TYPED"; text: string } | { kind: "DRAWN"; dataUrl: string };

const DEFAULT_WIDTH = 0.32;
const DEFAULT_HEIGHT = 0.08;
const MIN_WIDTH = 0.12;
const MIN_HEIGHT = 0.04;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
type Interaction = { mode: "move" | "resize"; target: "signature" | "date"; pointerId: number; clientX: number; clientY: number; placement: SignaturePlacement };

export function ContractSigningPdfViewer({ url, placement, signaturePreview, onPlace, onReady, version, activeTool = "signature", datePlacement = null, datePreview = null, onPlaceDate }: {
  url: string;
  placement: SignaturePlacement | null;
  signaturePreview: SignaturePreview | null;
  onPlace: (placement: SignaturePlacement) => void;
  onReady: (ready: boolean) => void;
  version: number;
  activeTool?: "signature" | "date";
  datePlacement?: SignaturePlacement | null;
  datePreview?: string | null;
  onPlaceDate?: (placement: SignaturePlacement) => void;
}) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pageWidth, setPageWidth] = useState(720);
  const [pageHeight, setPageHeight] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const pageContainerRef = useRef<HTMLDivElement>(null);
  const interactionRef = useRef<Interaction | null>(null);

  useEffect(() => {
    let cancelled = false;
    let loadingTask: { destroy: () => Promise<void> } | null = null;
    const controller = new AbortController();
    setPdf(null);
    setLoading(true);
    setError("");
    onReady(false);
    void (async () => {
      const [pdfjs, worker] = await Promise.all([
        import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
      ]);
      if (cancelled) return;
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      const response = await fetch(url, { cache: "no-store", referrerPolicy: "no-referrer", signal: controller.signal });
      if (!response.ok) throw new Error("The contract PDF could not be loaded. Ask the sender to resend it.");
      const bytes = await response.arrayBuffer();
      if (cancelled) return;
      const task = pdfjs.getDocument({ data: new Uint8Array(bytes) });
      loadingTask = task;
      const loaded = await task.promise;
      if (cancelled) return;
      setPageNumber(1);
      setPdf(loaded);
      setLoading(false);
    })().catch((cause) => {
      if (!cancelled) {
        const message = cause instanceof Error ? cause.message : "";
        setError(message.includes("contract PDF could not be loaded")
          ? message
          : "The contract preview could not start. Refresh this page or open the PDF in your browser.");
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
      controller.abort();
      if (loadingTask) void loadingTask.destroy();
    };
  }, [url, version, onReady]);

  useEffect(() => {
    const container = pageContainerRef.current;
    if (!container) return;
    const measure = () => setPageWidth(Math.min(780, Math.max(1, container.clientWidth - 40)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!pdf || !canvasRef.current) return;
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<unknown> } | null = null;
    onReady(false);
    void (async () => {
      const page = await pdf.getPage(pageNumber);
      if (cancelled || !canvasRef.current) return;
      const natural = page.getViewport({ scale: 1 });
      const cssScale = pageWidth / natural.width;
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale: cssScale * pixelRatio });
      const canvas = canvasRef.current;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("This browser cannot display the contract PDF.");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      canvas.style.width = `${Math.ceil(viewport.width / pixelRatio)}px`;
      canvas.style.height = `${Math.ceil(viewport.height / pixelRatio)}px`;
      renderTask = page.render({ canvas, canvasContext: context, viewport });
      await renderTask.promise;
      if (!cancelled) {
        setPageHeight(Math.ceil(viewport.height / pixelRatio));
        onReady(true);
      }
    })().catch((cause) => {
      if (!cancelled && cause?.name !== "RenderingCancelledException") {
        setError("The contract page could not be displayed. Please refresh or ask the sender for help.");
      }
    });
    return () => { cancelled = true; renderTask?.cancel(); };
  }, [pdf, pageNumber, pageWidth, onReady]);

  const placeAt = (clientX: number, clientY: number) => {
    const rect = pageRef.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return;
    const targetPlacement = activeTool === "date" ? datePlacement : placement;
    const width = targetPlacement?.width ?? DEFAULT_WIDTH;
    const height = targetPlacement?.height ?? DEFAULT_HEIGHT;
    (activeTool === "date" ? onPlaceDate : onPlace)?.({ page: pageNumber, x: clamp((clientX - rect.left) / rect.width - width / 2, 0, 1 - width), y: clamp((clientY - rect.top) / rect.height - height / 2, 0, 1 - height), width, height });
  };

  const onPageKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      (activeTool === "date" ? onPlaceDate : onPlace)?.({ page: pageNumber, x: 0.34, y: 0.74, width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT });
    }
  };

  const startInteraction = (event: PointerEvent<HTMLDivElement | HTMLButtonElement>, mode: Interaction["mode"], target: Interaction["target"] = "signature") => {
    event.preventDefault();
    event.stopPropagation();
    const targetPlacement = target === "date" ? datePlacement : placement;
    if (!targetPlacement || targetPlacement.page !== pageNumber) return;
    interactionRef.current = { mode, target, pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, placement: targetPlacement };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const updateInteraction = (event: PointerEvent<HTMLDivElement>) => {
    const active = interactionRef.current;
    const rect = pageRef.current?.getBoundingClientRect();
    if (!active || active.pointerId !== event.pointerId || !rect?.width || !rect.height) return;
    event.preventDefault();
    const dx = (event.clientX - active.clientX) / rect.width;
    const dy = (event.clientY - active.clientY) / rect.height;
    const { placement: start } = active;
    (active.target === "date" ? onPlaceDate : onPlace)?.(active.mode === "resize"
      ? { ...start, width: clamp(start.width + dx, MIN_WIDTH, Math.min(0.8, 1 - start.x)), height: clamp(start.height + dy, MIN_HEIGHT, Math.min(0.4, 1 - start.y)) }
      : { ...start, x: clamp(start.x + dx, 0, 1 - start.width), y: clamp(start.y + dy, 0, 1 - start.height) });
  };

  return <div className="flex w-full min-w-0 flex-col bg-[#e9eef1]" ref={pageContainerRef}>
    <div className="flex min-h-14 items-center justify-between gap-2 border-b border-[#d5e0e4] bg-white px-3 sm:px-5">
      <div className="text-xs font-semibold uppercase text-[#52646f]">Document preview</div>
      {pdf && <div className="flex items-center gap-1 text-sm text-[#243842]">
        <Button type="button" variant="ghost" size="icon" aria-label="Previous page" title="Previous page" disabled={pageNumber <= 1} onClick={() => setPageNumber((value) => value - 1)}><ChevronLeft className="h-4 w-4" /></Button>
        <span className="w-24 text-center tabular-nums">{pageNumber} / {pdf.numPages}</span>
        <Button type="button" variant="ghost" size="icon" aria-label="Next page" title="Next page" disabled={pageNumber >= pdf.numPages} onClick={() => setPageNumber((value) => value + 1)}><ChevronRight className="h-4 w-4" /></Button>
      </div>}
    </div>
    <div className="flex min-h-[440px] min-w-0 flex-1 flex-col items-center overflow-auto px-3 py-5 sm:px-5 sm:py-7">
      {loading && <div className="flex items-center gap-2 py-20 text-sm text-[#52646f]"><Loader2 className="h-4 w-4 animate-spin" />Loading the contract PDF...</div>}
      {error && <div role="alert" className="max-w-md border border-red-200 bg-white p-5 text-sm text-red-700">
        <p>{error}</p>
        <a href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="mt-3 inline-block font-medium underline">Open the PDF in your browser</a>
      </div>}
      <div ref={pageRef} role="group" tabIndex={pdf && !loading ? 0 : -1} aria-label={`Place ${activeTool} on document page ${pageNumber}`} onKeyDown={onPageKeyDown}
        onClick={(event) => { if (pdf && (event.target === event.currentTarget || event.target === canvasRef.current)) placeAt(event.clientX, event.clientY); }}
        onPointerMove={updateInteraction} onPointerUp={() => { interactionRef.current = null; }} onPointerCancel={() => { interactionRef.current = null; }}
        className={`relative mx-auto block shrink-0 bg-white shadow-[0_5px_28px_rgba(25,42,51,.14)] ${pdf ? "cursor-crosshair" : "hidden"}`}
        style={{ width: pageWidth, height: pageHeight || undefined }}>
        <canvas ref={canvasRef} className="block" />
        {placement?.page === pageNumber && signaturePreview && <div role="group" aria-label="Placed signature. Drag to move it or use the corner handle to resize it." onPointerDown={(event) => startInteraction(event, "move")}
          onClick={(event) => event.stopPropagation()}
          className="group absolute flex cursor-move items-center justify-center border-2 border-transparent bg-transparent shadow-none touch-none hover:border-[#377fa8] hover:bg-white/80 hover:shadow-sm focus-within:border-[#377fa8] focus-within:bg-white/80 focus-within:shadow-sm"
          style={{ left: `${placement.x * 100}%`, top: `${placement.y * 100}%`, width: `${placement.width * 100}%`, height: `${placement.height * 100}%` }}>
          {signaturePreview.kind === "DRAWN"
            ? <img src={signaturePreview.dataUrl} alt="" className="h-full w-full object-contain" />
            : <span className="max-w-full truncate px-2 font-serif italic text-[#192a33]"
                style={{ fontSize: `${Math.max(10, Math.min(52, pageWidth * placement.width * 0.085, pageHeight * placement.height * 0.45))}px` }}>{signaturePreview.text}</span>}
          <Move aria-hidden="true" className="absolute -right-2 -top-2 h-4 w-4 rounded-sm bg-[#377fa8] p-0.5 text-white opacity-0 group-hover:opacity-100 group-focus-within:opacity-100" />
          <button type="button" aria-label="Drag to resize signature" title="Drag to resize signature" onPointerDown={(event) => startInteraction(event, "resize")}
            onKeyDown={(event) => {
              const arrows: Record<string, [number, number]> = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] };
              const delta = arrows[event.key];
              if (!delta) return;
              event.preventDefault();
              event.stopPropagation();
              onPlace({ ...placement, width: clamp(placement.width + delta[0], MIN_WIDTH, Math.min(0.8, 1 - placement.x)), height: clamp(placement.height + delta[1], MIN_HEIGHT, Math.min(0.4, 1 - placement.y)) });
            }}
            onClick={(event) => event.stopPropagation()} className="absolute -bottom-3 -right-3 flex h-7 w-7 touch-none items-center justify-center rounded-sm bg-[#377fa8] text-white shadow-sm cursor-nwse-resize opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus:opacity-100">
            <MoveDiagonal2 aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>}
        {datePlacement?.page === pageNumber && datePreview && <div role="group" aria-label="Placed date. Drag to move it." onPointerDown={(event) => startInteraction(event, "move", "date")}
          onClick={(event) => event.stopPropagation()}
          className="group absolute flex cursor-move items-center justify-center border-2 border-transparent bg-transparent px-1 text-[#192a33] shadow-none touch-none hover:border-[#4f8b38] hover:bg-white/90 hover:shadow-sm"
          style={{ left: `${datePlacement.x * 100}%`, top: `${datePlacement.y * 100}%`, width: `${datePlacement.width * 100}%`, height: `${datePlacement.height * 100}%` }}>
          <span className="max-w-full truncate text-center text-xs font-medium">{datePreview}</span>
          <Move aria-hidden="true" className="absolute -right-2 -top-2 h-4 w-4 rounded-sm bg-[#4f8b38] p-0.5 text-white opacity-0 group-hover:opacity-100" />
        </div>}
      </div>
      {pdf && <p className="mt-4 text-center text-xs text-[#52646f]">Select a page to place your {activeTool}. Drag to move it{activeTool === "signature" ? "; drag the corner to resize it" : ""}.</p>}
    </div>
  </div>;
}
