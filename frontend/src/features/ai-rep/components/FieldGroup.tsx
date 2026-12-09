import { useId, type ReactNode } from "react";

/**
 * Same look as the template's Field, but a <div role="group"> instead of a <label>.
 * Use it around buttons, segmented controls and lists: a <label> forwards clicks on
 * its text to the first control inside it, which would press a button by accident.
 */
export function FieldGroup({ label, hint, children, className }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  const id = useId();
  return (
    <div className={className ? `field ${className}` : "field"} role="group" aria-labelledby={`${id}-label`}>
      <span className="field-label" id={`${id}-label`}>{label}</span>
      {children}
      {hint ? <small className="field-hint">{hint}</small> : null}
    </div>
  );
}
