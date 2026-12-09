import { Chip } from "@/components/planora/tpl/ui";
import { isLiveStatus, statusLabel, statusTone } from "../ai-rep-format";

/** Small chip on the leads list for a lead that the AI Sales Rep is working. */
export function AiRepLeadChip({ status }: { status?: string | null }) {
  if (!isLiveStatus(status)) return null;
  return (
    <Chip tone={statusTone(status)} className="sm" title={`AI Sales Rep: ${statusLabel(status)}`}>
      AI Rep · {statusLabel(status)}
    </Chip>
  );
}
