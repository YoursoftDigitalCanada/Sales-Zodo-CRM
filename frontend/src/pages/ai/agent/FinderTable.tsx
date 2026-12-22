import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Chip } from "@/components/planora/tpl/ui";
import Icon from "@/components/planora/tpl/Icon";
import { agentApi, type FinderSearch } from "@/features/ai-agent";

const VERDICT: Record<string, { tone: string; label: string }> = {
  valid: { tone: "green", label: "Verified" },
  risky: { tone: "amber", label: "Catch-all" },
  invalid: { tone: "red", label: "Bad email" },
  unknown: { tone: "muted", label: "Not checked" },
};

/** Review table for found businesses: the user ticks which to import. */
export function FinderTable({ search, onImported, conversationId, imported: importedBefore = [] }: {
  search: FinderSearch;
  onImported: (text: string) => void;
  /** The chat this table belongs to: lets an old table import after the live results expire. */
  conversationId?: string;
  /** Rows already imported from this table. */
  imported?: string[];
}) {
  const [imported, setImported] = useState<Set<string>>(() => new Set(importedBefore));
  const importable = useMemo(() => search.candidates.filter((c) => !c.duplicateLeadIds.length && !imported.has(c.id)), [search, imported]);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [assignToMe, setAssignToMe] = useState(true);
  const [result, setResult] = useState<{ text: string; error: boolean } | null>(null);
  const ids = Object.keys(picked).filter((id) => picked[id]);
  const mutation = useMutation({
    mutationFn: () => agentApi.importFound({ searchId: search.id, ids, assignToMe, conversationId }),
    onSuccess: (data) => {
      const createdNames = new Set(data.created.map((c) => c.name));
      setImported((prev) => new Set([...prev, ...ids.filter((id) => createdNames.has(search.candidates.find((c) => c.id === id)?.name || ""))]));
      const text = `Imported ${data.created.length} lead${data.created.length === 1 ? "" : "s"}${data.skipped.length ? `; skipped ${data.skipped.length} (${data.skipped.slice(0, 3).map((s) => `${s.name}: ${s.reason}`).join("; ")})` : ""}.`;
      setResult({ text, error: false });
      setPicked({});
      onImported(text);
    },
    onError: (error: any) => setResult({ text: `Import failed: ${error?.response?.data?.message || error?.message || "please try again."}`, error: true }),
  });

  return (
    <div className="agx-finder">
      <p className="wtp-ai-p">
        <strong>{search.candidates.length}</strong> businesses for “{search.query}” in {search.location}.
        {" "}Tick the ones to add as leads. Emails come from each business's own website.
      </p>
      <div className="table-wrap">
        <table className="table wtp-ai-table agx-table">
          <thead>
            <tr>
              <th>
                <input type="checkbox" aria-label="Select all new businesses"
                  checked={importable.length > 0 && importable.every((c) => picked[c.id])}
                  onChange={(e) => setPicked(Object.fromEntries(importable.map((c) => [c.id, e.target.checked])))} />
              </th>
              <th>Business</th><th>Email</th><th>Phone</th><th>Website</th><th>Score</th>
            </tr>
          </thead>
          <tbody>
            {search.candidates.map((c) => {
              const added = imported.has(c.id);
              const dup = c.duplicateLeadIds.length > 0 || added;
              const verdict = c.emailCheck ? VERDICT[c.emailCheck.verdict] : null;
              return (
                <tr key={c.id} className={dup ? "agx-dup" : undefined}>
                  <td>
                    <input type="checkbox" aria-label={`Select ${c.name}`} disabled={dup}
                      checked={Boolean(picked[c.id])} onChange={(e) => setPicked((p) => ({ ...p, [c.id]: e.target.checked }))} />
                  </td>
                  <td>
                    <strong title={c.name}>{c.name}</strong>
                    <small className="agx-sub">{[c.category, c.city, c.rating ? `★ ${c.rating} (${c.reviewCount || 0})` : ""].filter(Boolean).join(" · ")}</small>
                    {added ? <Chip tone="green" className="agx-chip">Added</Chip> : dup ? <Chip tone="amber" className="agx-chip">In CRM</Chip> : null}
                    {c.notes.filter((n) => !n.startsWith("Personal")).slice(0, 1).map((n) => <small key={n} className="agx-sub muted">{n}</small>)}
                  </td>
                  <td>
                    {c.email ? (
                      <>
                        <span className="agx-mail">{c.email}</span>
                        {verdict ? <Chip tone={verdict.tone} className="agx-chip" title={c.emailCheck?.reason}>{verdict.label}</Chip> : null}
                        {c.personalEmail ? <Chip tone="amber" className="agx-chip" title="No cold sequences to personal addresses">Personal</Chip> : null}
                        {c.suppressed ? <Chip tone="red" className="agx-chip">Do not email</Chip> : null}
                      </>
                    ) : "—"}
                  </td>
                  <td>{c.phone || "—"}</td>
                  <td>{c.website ? <a href={c.website} target="_blank" rel="noopener noreferrer nofollow">{c.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "").slice(0, 32)}</a> : "—"}</td>
                  <td><span className="agx-score" style={{ "--s": c.score } as React.CSSProperties}>{c.score}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="agx-decide">
        <button type="button" className="btn accent sm" disabled={!ids.length || mutation.isPending} onClick={() => mutation.mutate()}>
          <Icon name="userPlus" size={14} /> {mutation.isPending ? "Importing…" : `Import ${ids.length || ""} as leads`}
        </button>
        <label className="agx-inline">
          <input type="checkbox" checked={assignToMe} onChange={(e) => setAssignToMe(e.target.checked)} /> Assign to me
        </label>
        {result ? (
          <span className={result.error ? "agx-result agx-result-error" : "agx-result"} role={result.error ? "alert" : "status"}>
            {result.error ? <Icon name="info" size={13} /> : null} {result.text}
          </span>
        ) : null}
      </div>
    </div>
  );
}
