import { useState } from "react";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { aiRepApi } from "../services/ai-rep-service";
import { PURPOSE_LABELS } from "../ai-rep-format";
import type { AiRepTemplatePurpose, WhatsAppTemplate } from "../types";
import { useAiRepAction } from "./useAiRep";
import { hasPurpose, isUnapprovedMeta, KNOWN_PURPOSES } from "./template-purpose";

/**
 * What the owner can do with one template: a synced Meta template arrives with no purpose and switched off, so it needs
 * "what it is for" first, then Switch on (one request: purpose and active together). A template Meta has not approved can not be switched on.
 */
export function TemplateUse({ template, all = [], disabled, onDone }: { template: WhatsAppTemplate; all?: WhatsAppTemplate[]; disabled?: boolean; onDone?: () => void }) {
  const [purpose, setPurpose] = useState<string>("");
  const act = useAiRepAction((patch: { purpose?: AiRepTemplatePurpose; active: boolean }) => aiRepApi.updateTemplate(template.id, patch), "Template updated");
  // Only one template is on for a purpose and language: say which one this turns off, before it does.
  const switchOn = async (patch: { purpose?: AiRepTemplatePurpose; active: boolean }) => {
    const purposeNow = patch.purpose ?? template.purpose;
    const other = patch.active ? all.find((o) => o.id !== template.id && o.active && (o.provider ?? "TWILIO") === (template.provider ?? "TWILIO") && o.language === template.language && o.purpose === purposeNow) : undefined;
    if (other && !(await confirmDialog(`Switching on "${template.name}" switches off "${other.name}", which is on for the same purpose and language. Only one template is used for each purpose.`, { title: "Switch the other template off", confirmLabel: "Switch on" }))) return;
    act.mutate(patch, { onSuccess: onDone });
  };
  if (isUnapprovedMeta(template)) return <small>Not approved by Meta yet</small>;
  if (!hasPurpose(template)) {
    return (
      <>
        <select aria-label={`What "${template.name}" is for`} value={purpose} disabled={disabled || act.isPending} onChange={(e) => setPurpose(e.target.value)}>
          <option value="">What it is for…</option>
          {KNOWN_PURPOSES.map((p) => <option key={p} value={p}>{PURPOSE_LABELS[p]}</option>)}
        </select>
        <button type="button" className="btn accent sm" disabled={disabled || !purpose || act.isPending} onClick={() => void switchOn({ purpose: purpose as AiRepTemplatePurpose, active: true })}>
          {act.isPending ? "Saving…" : "Switch on"}
        </button>
      </>
    );
  }
  return (
    <button type="button" className="btn outline sm" disabled={disabled || act.isPending} onClick={() => void switchOn({ active: !template.active })}>
      {template.active ? "Switch off" : "Switch on"}
    </button>
  );
}
