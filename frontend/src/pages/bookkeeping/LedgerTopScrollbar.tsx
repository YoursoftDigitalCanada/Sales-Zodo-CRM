import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject, type WheelEvent } from "react";

/** Thumb size and position for a horizontal scroller, in track pixels. */
export function thumbGeometry(scrollLeft: number, scrollWidth: number, clientWidth: number, trackWidth: number) {
  if (scrollWidth <= clientWidth || trackWidth <= 0) return { size: trackWidth, offset: 0, scrollable: false };
  const size = Math.max(40, Math.round((clientWidth / scrollWidth) * trackWidth));
  const travel = Math.max(1, trackWidth - size);
  const maxScroll = scrollWidth - clientWidth;
  const offset = Math.round((Math.min(maxScroll, Math.max(0, scrollLeft)) / maxScroll) * travel);
  return { size, offset, scrollable: true };
}

/**
 * Drawn scrollbar above the ledger table (UX-445). A native mirror scrollbar takes no space and
 * cannot be dragged with macOS overlay scrollbars, so this one is a real 12px track with a thumb
 * that can be dragged, clicked, wheeled over or moved with the arrow keys.
 */
export function LedgerTopScrollbar({ target, className }: { target: RefObject<HTMLDivElement>; className?: string }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ startX: number; startScroll: number } | null>(null);
  const [geometry, setGeometry] = useState({ size: 0, offset: 0, scrollable: false, percent: 0 });

  const update = useCallback(() => {
    const el = target.current;
    const track = trackRef.current;
    if (!el || !track) return;
    const next = thumbGeometry(el.scrollLeft, el.scrollWidth, el.clientWidth, track.clientWidth);
    const maxScroll = Math.max(1, el.scrollWidth - el.clientWidth);
    setGeometry({ ...next, percent: Math.round((el.scrollLeft / maxScroll) * 100) });
  }, [target]);

  useEffect(() => {
    const el = target.current;
    if (!el) return undefined;
    update();
    el.addEventListener("scroll", update, { passive: true });
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(update);
      observer.observe(el);
      if (el.firstElementChild) observer.observe(el.firstElementChild);
      if (trackRef.current) observer.observe(trackRef.current);
    } else {
      window.addEventListener("resize", update);
    }
    return () => {
      el.removeEventListener("scroll", update);
      observer?.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [target, update]);

  // Track pixels to scroll pixels.
  const ratio = () => {
    const el = target.current;
    const track = trackRef.current;
    if (!el || !track) return 0;
    const travel = Math.max(1, track.clientWidth - geometry.size);
    return (el.scrollWidth - el.clientWidth) / travel;
  };

  const onThumbDown = (event: PointerEvent<HTMLDivElement>) => {
    const el = target.current;
    if (!el) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = { startX: event.clientX, startScroll: el.scrollLeft };
  };
  const onThumbMove = (event: PointerEvent<HTMLDivElement>) => {
    const el = target.current;
    if (!el || !drag.current) return;
    el.scrollLeft = drag.current.startScroll + (event.clientX - drag.current.startX) * ratio();
  };
  const onThumbUp = (event: PointerEvent<HTMLDivElement>) => {
    drag.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
  };

  // Clicking the track jumps the thumb's centre to that point.
  const onTrackDown = (event: PointerEvent<HTMLDivElement>) => {
    const el = target.current;
    const track = trackRef.current;
    if (!el || !track) return;
    const x = event.clientX - track.getBoundingClientRect().left - geometry.size / 2;
    el.scrollLeft = x * ratio();
  };

  const onWheel = (event: WheelEvent<HTMLDivElement>) => {
    const el = target.current;
    if (!el) return;
    el.scrollLeft += Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const el = target.current;
    if (!el) return;
    const step = event.key === "ArrowRight" ? 80 : event.key === "ArrowLeft" ? -80
      : event.key === "PageDown" ? el.clientWidth : event.key === "PageUp" ? -el.clientWidth : null;
    if (event.key === "Home") el.scrollLeft = 0;
    else if (event.key === "End") el.scrollLeft = el.scrollWidth;
    else if (step !== null) el.scrollLeft += step;
    else return;
    event.preventDefault();
  };

  if (!geometry.scrollable) return <div ref={trackRef} className={className} style={{ height: 0 }} aria-hidden />;

  return (
    <div className={className}>
      <div
        ref={trackRef}
        role="scrollbar"
        aria-label="Scroll the ledger sideways"
        aria-orientation="horizontal"
        aria-controls={target.current?.id || undefined}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={geometry.percent}
        tabIndex={0}
        data-testid="ledger-top-scrollbar"
        className="relative h-3 w-full cursor-pointer rounded-full bg-foreground/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
        onPointerDown={onTrackDown}
        onWheel={onWheel}
        onKeyDown={onKeyDown}
      >
        <div
          data-testid="ledger-top-scrollbar-thumb"
          className="absolute top-0.5 bottom-0.5 cursor-grab rounded-full bg-primary/50 hover:bg-primary/70 active:cursor-grabbing"
          style={{ width: geometry.size, transform: `translateX(${geometry.offset}px)` }}
          onPointerDown={onThumbDown}
          onPointerMove={onThumbMove}
          onPointerUp={onThumbUp}
          onPointerCancel={onThumbUp}
        />
      </div>
    </div>
  );
}
