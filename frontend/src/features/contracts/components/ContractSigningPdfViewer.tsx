import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { ChevronLeft, ChevronRight, Loader2, Move } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { Button } from "@/components/ui/button";

export type SignaturePlacement = { page: number; x: number; y: number };
export type SignaturePreview = { kind: "TYPED"; text: string } | { kind: "DRAWN"; dataUrl: string };

const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value));

export function ContractSigningPdfViewer({ url, placement, signaturePreview, onPlace, onReady, version }: {
  url: string;
  placement: SignaturePlacement | null;
  signaturePreview: SignaturePreview | null;
  onPlace: (placement: SignaturePlacement) => void;
  onReady: (ready: boolean) => void;
  version: number;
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
  const dragRef = useRef(false);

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
    onPlace({ page: pageNumber, x: clamp((clientX - rect.left) / rect.width - 0.16, 0.68), y: clamp((clientY - rect.top) / rect.height - 0.04, 0.92) });
  };

  const onPageKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onPlace({ page: pageNumber, x: 0.34, y: 0.74 });
    }
  };

  const moveSignature = (event: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current) placeAt(event.clientX, event.clientY);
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
      <div ref={pageRef} role="button" tabIndex={pdf && !loading ? 0 : -1} aria-label={`Place signature on document page ${pageNumber}`} onKeyDown={onPageKeyDown}
        onClick={(event) => { if (!dragRef.current && pdf) placeAt(event.clientX, event.clientY); }}
        onPointerMove={moveSignature} onPointerUp={() => { dragRef.current = false; }}
        className={`relative mx-auto block shrink-0 bg-white shadow-[0_5px_28px_rgba(25,42,51,.14)] ${pdf ? "cursor-crosshair" : "hidden"}`}
        style={{ width: pageWidth, height: pageHeight || undefined }}>
        <canvas ref={canvasRef} className="block" />
        {placement?.page === pageNumber && signaturePreview && <div role="img" aria-label="Placed signature. Drag to move it." onPointerDown={(event) => { event.stopPropagation(); dragRef.current = true; event.currentTarget.setPointerCapture(event.pointerId); }}
          onPointerUp={(event) => { event.stopPropagation(); dragRef.current = false; }} onClick={(event) => event.stopPropagation()}
          className="absolute flex cursor-move items-center justify-center border-2 border-[#377fa8] bg-white/80 shadow-sm touch-none"
          style={{ left: `${placement.x * 100}%`, top: `${placement.y * 100}%`, width: "32%", height: "8%" }}>
          {signaturePreview.kind === "DRAWN"
            ? <img src={signaturePreview.dataUrl} alt="" className="h-full max-w-full object-contain" />
            : <span className="truncate px-2 font-serif text-[clamp(12px,2vw,28px)] italic text-[#192a33]">{signaturePreview.text}</span>}
          <Move aria-hidden="true" className="absolute -right-2 -top-2 h-4 w-4 rounded-sm bg-[#377fa8] p-0.5 text-white" />
        </div>}
      </div>
      {pdf && <p className="mt-4 text-center text-xs text-[#52646f]">Select a page, then click where your signature should appear. Drag it to adjust.</p>}
    </div>
  </div>;
}
