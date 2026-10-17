import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { CheckCircle2, Download, FileSignature, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { API_ORIGIN, buildApiUrl } from "@/services/api";

type ContractView = {
  contract: {
    contractNumber: string;
    title: string;
    description?: string | null;
    clientName: string;
    value: number;
    currency: string;
    startDate: string;
    endDate: string;
    terms?: string | null;
    notes?: string | null;
    design?: {
      version: 1;
      theme: { accentColor: string; fontFamily: "helvetica" | "times" | "courier"; pageSize: "A4" | "LETTER"; showLogo: boolean };
      sections: Array<{ id: string; type: "HEADING" | "PARAGRAPH" | "CLAUSE" | "BULLETS" | "PAGE_BREAK"; title?: string; body?: string; items?: string[] }>;
    } | null;
  };
  company: { name: string; logoUrl?: string | null };
  expiresAt: string;
  signedAt?: string | null;
  signerName?: string | null;
  canSign: boolean;
};

export default function PublicContractSign() {
  const { token = "" } = useParams();
  const [view, setView] = useState<ContractView | null>(null);
  const [name, setName] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const baseUrl = buildApiUrl(`/public/contracts/${encodeURIComponent(token)}`);

  useEffect(() => {
    let active = true;
    document.title = "Review and sign contract | Zodo";
    fetch(baseUrl, { cache: "no-store", referrerPolicy: "no-referrer" })
      .then(async (response) => {
        if (!response.ok) throw new Error("This signing link is invalid or has expired. Please ask the sender for a new link.");
        return response.json() as Promise<ContractView>;
      })
      .then((data) => { if (active) setView(data); })
      .catch((cause) => { if (active) setError(cause.message || "Could not load the contract."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [baseUrl]);

  const sign = async () => {
    if (!name.trim() || !agreed || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      const response = await fetch(`${baseUrl}/sign`, {
        method: "POST",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signerName: name.trim(), agreed: true }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result?.message || "Could not sign the contract. Please try again.");
      setView((current) => current && ({ ...current, canSign: false, signerName: name.trim(), signedAt: result.signedAt }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not sign the contract.");
    } finally {
      setSubmitting(false);
    }
  };

  const money = view && new Intl.NumberFormat("en-CA", { style: "currency", currency: view.contract.currency || "CAD" }).format(view.contract.value);
  const date = (value: string) => new Date(value).toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" });
  const logoUrl = view?.company.logoUrl && /^https?:\/\//i.test(view.company.logoUrl)
    ? view.company.logoUrl
    : view?.company.logoUrl?.startsWith("/uploads/")
      ? `${API_ORIGIN}${view.company.logoUrl}`
      : "/assets/zodo-logo-dark.svg";
  const design = view?.contract.design?.version === 1 && view.contract.design.theme && Array.isArray(view.contract.design.sections)
    ? view.contract.design : null;
  const accentColor = design && /^#[0-9a-fA-F]{6}$/.test(design.theme.accentColor)
    ? design.theme.accentColor : "#377fa8";
  const fontFamily = design?.theme.fontFamily === "times" ? "Georgia, serif"
    : design?.theme.fontFamily === "courier" ? "'Courier New', monospace" : "Arial, sans-serif";
  const fields: Record<string, string> = view ? {
    "contract.title": view.contract.title,
    "contract.number": view.contract.contractNumber,
    "contract.value": money || "",
    "contract.startDate": date(view.contract.startDate),
    "contract.endDate": date(view.contract.endDate),
    "counterparty.name": view.contract.clientName,
    "company.name": view.company.name,
  } : {};
  const resolve = (value?: string) => String(value || "").replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (token, key: string) => fields[key] ?? token);

  return (
    <main className="min-h-screen bg-[#f1f6f9] px-4 py-8 text-[#192a33] sm:py-12">
      <div className="mx-auto max-w-3xl">
        <header className="mb-6 flex items-center gap-4 border-b border-[#dce5e7] pb-5">
          {(!design || design.theme.showLogo) && <img src={logoUrl} alt={`${view?.company.name || "Zodo"} logo`} className="max-h-12 max-w-44 object-contain" onError={(event) => { event.currentTarget.src = "/assets/zodo-logo-dark.svg"; }} />}
          {view?.company.logoUrl && <span className="text-base font-semibold">{view.company.name}</span>}
        </header>

        {loading ? <div className="flex items-center gap-2 py-16 text-sm text-slate-600"><Loader2 className="h-4 w-4 animate-spin" /> Loading contract...</div> : null}
        {error && !view ? <div role="alert" className="rounded-md border border-red-200 bg-white p-6 text-red-700">{error}</div> : null}
        {view ? <>
          {design ? <div className="h-1.5" style={{ backgroundColor: accentColor }} /> : <div className="flex h-1.5 overflow-hidden"><span className="w-1/4 bg-[#50abd7]" /><span className="w-1/4 bg-[#7cb447]" /><span className="w-1/4 bg-[#ed862f]" /><span className="w-1/4 bg-[#f5c444]" /></div>}
          <div className="border border-[#dce5e7] bg-white p-5 sm:p-8" style={design ? { fontFamily } : undefined}>
            <p className="text-sm text-slate-500">{view.contract.contractNumber}</p>
            <h1 className="mt-1 text-2xl font-semibold sm:text-3xl">{view.contract.title}</h1>
            <p className="mt-2 text-sm text-slate-600">Prepared for {view.contract.clientName}</p>

            <dl className="mt-7 grid gap-4 border-y border-[#e6ecee] py-5 text-sm sm:grid-cols-3">
              <div><dt className="text-slate-500">Contract value</dt><dd className="mt-1 font-semibold">{money}</dd></div>
              <div><dt className="text-slate-500">Start date</dt><dd className="mt-1 font-semibold">{date(view.contract.startDate)}</dd></div>
              <div><dt className="text-slate-500">End date</dt><dd className="mt-1 font-semibold">{date(view.contract.endDate)}</dd></div>
            </dl>

            {design ? <div className="mt-7 space-y-6">
              {design.sections.map((section) => section.type === "PAGE_BREAK"
                ? <hr key={section.id} className="border-[#e6ecee]" />
                : <section key={section.id}>
                  {section.title && <h2 className={section.type === "HEADING" ? "text-lg font-semibold" : "font-semibold"} style={{ color: accentColor }}>{resolve(section.title)}</h2>}
                  {section.body && <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{resolve(section.body)}</p>}
                  {section.type === "BULLETS" && !!section.items?.length && <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-slate-700">{section.items.map((item, index) => <li key={`${section.id}-${index}`}>{resolve(item)}</li>)}</ul>}
                </section>)}
            </div> : <>
              {view.contract.description && <section className="mt-6"><h2 className="font-semibold">Scope</h2><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{view.contract.description}</p></section>}
              {view.contract.terms && <section className="mt-6"><h2 className="font-semibold">Terms</h2><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{view.contract.terms}</p></section>}
              {view.contract.notes && <section className="mt-6"><h2 className="font-semibold">Notes</h2><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{view.contract.notes}</p></section>}
            </>}

            <Button variant="outline" className="mt-7" asChild><a href={`${baseUrl}/pdf`} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"><Download className="mr-2 h-4 w-4" />Review PDF</a></Button>
          </div>

          <section className="mt-5 border border-[#dce5e7] bg-white p-5 sm:p-8">
            {view.signedAt ? <div className="flex items-start gap-3 text-[#4f7f23]"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" /><div><h2 className="font-semibold">Contract signed</h2><p className="mt-1 text-sm">Signed by {view.signerName} on {new Date(view.signedAt).toLocaleString("en-CA")}. The signed PDF is available above.</p></div></div> : view.canSign ? <>
              <h2 className="text-lg font-semibold">Sign this contract</h2>
              <p className="mt-1 text-sm text-slate-600">Review the terms and PDF before signing. This link expires {date(view.expiresAt)}.</p>
              <label htmlFor="signer-name" className="mt-5 block text-sm font-medium">Your full legal name</label>
              <Input id="signer-name" autoComplete="name" maxLength={120} value={name} onChange={(event) => setName(event.target.value)} className="mt-2" />
              <label className="mt-5 flex items-start gap-3 text-sm leading-6"><input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} className="mt-1.5 h-4 w-4 accent-[#377fa8]" />I have reviewed this contract and agree to sign it electronically.</label>
              {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
              <Button onClick={sign} disabled={submitting || !agreed || name.trim().length < 2} className="mt-5 bg-[#377fa8] hover:bg-[#2a688c]">{submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileSignature className="mr-2 h-4 w-4" />}Sign contract</Button>
            </> : <p className="text-sm text-slate-600">This contract is being processed. Please refresh in a moment.</p>}
          </section>
        </> : null}
      </div>
    </main>
  );
}
