import { useRef, type PointerEvent } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

// Canvas cannot resolve CSS variables, and the PNG is stamped onto a white PDF page,
// so the pad is always a white "paper" surface with dark ink in both themes. It uses
// bg-[#FFFFFF] rather than bg-white because the shared dark-mode rule for [class~="bg-white"]
// repaints bg-white elements with the dark card colour. The exported PNG stays transparent
// so it never covers PDF content when stamped.
const SIGNATURE_INK = "#0F172A";

export function ContractSignaturePad({ onChange }: { onChange: (dataUrl: string | null) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lastPoint = useRef<{ x: number; y: number } | null>(null);

  const pointFromEvent = (event: PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * event.currentTarget.width / rect.width,
      y: (event.clientY - rect.top) * event.currentTarget.height / rect.height,
    };
  };

  const start = (event: PointerEvent<HTMLCanvasElement>) => {
    const context = canvasRef.current?.getContext("2d");
    if (!context) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = pointFromEvent(event);
    context.fillStyle = SIGNATURE_INK;
    context.beginPath();
    context.arc(point.x, point.y, 3, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = SIGNATURE_INK;
    context.lineWidth = 5;
    context.lineCap = "round";
    context.lineJoin = "round";
    lastPoint.current = point;
  };

  const move = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!lastPoint.current) return;
    const context = canvasRef.current?.getContext("2d");
    if (!context) return;
    const point = pointFromEvent(event);
    context.beginPath();
    context.moveTo(lastPoint.current.x, lastPoint.current.y);
    context.lineTo(point.x, point.y);
    context.stroke();
    lastPoint.current = point;
  };

  const finish = () => {
    if (lastPoint.current && canvasRef.current) onChange(canvasRef.current.toDataURL("image/png"));
    lastPoint.current = null;
  };

  const clear = () => {
    const canvas = canvasRef.current;
    canvas?.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    lastPoint.current = null;
    onChange(null);
  };

  return <div>
    <canvas ref={canvasRef} width={640} height={180} aria-label="Signature drawing area" aria-describedby="contract-signature-pad-hint"
      onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish}
      className="block aspect-[32/9] w-full touch-none rounded-sm border border-border bg-[#FFFFFF]" />
    <p id="contract-signature-pad-hint" className="sr-only">Draw your signature with a mouse, finger or stylus. If you cannot draw, choose Type to use your typed name instead.</p>
    <div className="mt-2 flex justify-end"><Button type="button" variant="ghost" size="sm" onClick={clear}><RotateCcw className="mr-2 h-4 w-4" />Clear signature</Button></div>
  </div>;
}
