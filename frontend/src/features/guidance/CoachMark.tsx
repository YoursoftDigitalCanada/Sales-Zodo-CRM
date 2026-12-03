import { CircleHelp } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export function CoachMark({ label, children }: { label: string; children: React.ReactNode }) {
  return <Tooltip delayDuration={150}><TooltipTrigger asChild><button type="button" aria-label={label} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#64748B] hover:bg-[#F1F5F9] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#6637F4]"><CircleHelp size={16} aria-hidden="true" /></button></TooltipTrigger><TooltipContent side="bottom" className="max-w-[min(300px,calc(100vw-32px))] text-xs leading-5">{children}</TooltipContent></Tooltip>;
}
