import { useRef, type PointerEvent } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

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
    context.fillStyle = "hsl(var(--foreground))";
    context.beginPath();
    context.arc(point.x, point.y, 3, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = "hsl(var(--foreground))";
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
    <canvas ref={canvasRef} width={640} height={180} aria-label="Draw your signature" role="img"
      onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish}
      className="block aspect-[32/9] w-full touch-none rounded-sm border border-border bg-card" />
    <div className="mt-2 flex justify-end"><Button type="button" variant="ghost" size="sm" onClick={clear}><RotateCcw className="mr-2 h-4 w-4" />Clear signature</Button></div>
  </div>;
}
