import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { CalendarDays, Check, CheckCircle2, Download, FileSignature, Loader2, LockKeyhole, Move, PenLine, Type, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { API_ORIGIN, buildApiUrl } from "@/services/api";
import { ContractSignaturePad } from "@/features/contracts/components/ContractSignaturePad";
import { ContractSigningPdfViewer, type SignaturePlacement, type SignaturePreview } from "@/features/contracts/components/ContractSigningPdfViewer";

type ContractView = {
  contract: {
    contractNumber: string;
    title: string;
    clientName: string;
    value: number;
    showValue?: boolean;
    currency: string;
  };
  company: { name: string; logoUrl?: string | null };
  role: "customer" | "owner";
  expiresAt: string;
  customerSignedAt?: string | null;
  signedAt?: string | null;
  signerName?: string | null;
  canSign: boolean;
  canDecline?: boolean;
  declinedAt?: string | null;
  declinedByRole?: string | null;
  declineReason?: string | null;
  serverNow: string;
};

const formatDate = (value: string) => new Date(value).toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" });
const formatSigningDate = (value: string, timeZone: string, includeTime: boolean) => new Intl.DateTimeFormat("en-CA", {
  timeZone, year: "numeric", month: "long", day: "numeric",
  ...(includeTime ? { hour: "numeric", minute: "2-digit", timeZoneName: "short" } : {}),
}).format(new Date(value));

export default function PublicContractSign() {
  const { token = "" } = useParams();
  const [view, setView] = useState<ContractView | null>(null);
  const [name, setName] = useState("");
  const [signatureMode, setSignatureMode] = useState<"DRAWN" | "TYPED">("DRAWN");
  const [drawnSignature, setDrawnSignature] = useState<string | null>(null);
  const [placement, setPlacement] = useState<SignaturePlacement | null>(null);
  const [datePreviewAt, setDatePreviewAt] = useState<string | null>(null);
  const [datePlacement, setDatePlacement] = useState<SignaturePlacement | null>(null);
  const [includeTime, setIncludeTime] = useState(false);
  const [activeTool, setActiveTool] = useState<"signature" | "date">("signature");
  const [dateBusy, setDateBusy] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [pdfReady, setPdfReady] = useState(false);
  const [pdfVersion, setPdfVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [declineOpen, setDeclineOpen] = useState(false);
  const [declineReason, setDeclineReason] = useState("");
  const [error, setError] = useState("");
  const [submittedPending, setSubmittedPending] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const baseUrl = buildApiUrl(`/public/contracts/${encodeURIComponent(token)}`);
  const onPdfReady = useCallback((ready: boolean) => setPdfReady(ready), []);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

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

  const signaturePreview: SignaturePreview | null = signatureMode === "TYPED"
    ? name.trim().length >= 2 ? { kind: "TYPED", text: name.trim() } : null
    : drawnSignature ? { kind: "DRAWN", dataUrl: drawnSignature } : null;
  const datePreview = datePreviewAt ? formatSigningDate(datePreviewAt, timeZone, includeTime) : null;
  const missingSteps = [
    !pdfReady && "wait for the PDF to finish loading",
    name.trim().length < 2 && "enter your full legal name",
    !signaturePreview && (signatureMode === "DRAWN" ? "draw your signature" : "type your name to create a signature"),
    signaturePreview && !placement && "place your signature on the PDF",
    datePreviewAt && !datePlacement && "place the date on the PDF (or remove it)",
    !agreed && "tick the agreement box",
  ].filter(Boolean) as string[];
  const canSubmit = Boolean(view?.canSign && pdfReady && name.trim().length >= 2 && signaturePreview && placement && agreed && (!datePreviewAt || datePlacement) && !submitting && !dateBusy);

  const addCurrentDate = async () => {
    setDateBusy(true);
    setError("");
    try {
      const response = await fetch(baseUrl, { cache: "no-store", referrerPolicy: "no-referrer" });
      if (!response.ok) throw new Error("Could not get the current date. Please try again.");
      const data = await response.json() as ContractView;
      if (!data.canSign || !data.serverNow) throw new Error("This signing link is no longer available. Refresh the page.");
      setDatePreviewAt(data.serverNow);
      setActiveTool("date");
      document.getElementById("contract-pdf")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not get the current date.");
    } finally {
      setDateBusy(false);
    }
  };

  const sign = async () => {
    if (!view?.canSign || !placement || !signaturePreview || !canSubmit) return;
    setSubmitting(true);
    setError("");
    try {
      if (datePreviewAt) {
        const check = await fetch(baseUrl, { cache: "no-store", referrerPolicy: "no-referrer" });
        if (!check.ok) throw new Error("Could not verify the current date. Please try again.");
        const data = await check.json() as ContractView;
        if (!data.canSign || !data.serverNow) throw new Error("This signing link is no longer available. Refresh the page.");
        if (formatSigningDate(data.serverNow, timeZone, false) !== formatSigningDate(datePreviewAt, timeZone, false)) {
          setDatePreviewAt(data.serverNow);
          throw new Error("The date changed while this page was open. Review the updated date, then sign again.");
        }
      }
      const response = await fetch(`${baseUrl}/sign`, {
        method: "POST",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          signerName: name.trim(), agreed: true, placement,
          signature: signatureMode === "DRAWN" ? { kind: "DRAWN", dataUrl: drawnSignature } : { kind: "TYPED" },
          ...(datePreviewAt && datePlacement ? { dateStamp: { placement: datePlacement, includeTime, timeZone } } : {}),
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.message || "Could not sign the contract. Please try again.");
      const confirmed = view.role === "customer" ? Boolean(result?.customerSignedAt || result?.signedAt) : Boolean(result?.signedAt);
      // The server accepted the signature; if it did not echo timestamps yet, still lock the form so it is not signed twice.
      if (!confirmed) setSubmittedPending(true);
      setView((current) => current && ({
        ...current,
        canSign: false,
        signerName: name.trim(),
        customerSignedAt: result?.customerSignedAt || current.customerSignedAt,
        signedAt: result?.signedAt || current.signedAt,
      }));
      setPlacement(null);
      setDatePlacement(null);
      setPdfVersion((current) => current + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not sign the contract.");
    } finally {
      setSubmitting(false);
    }
  };

  const decline = async () => {
    if (!view?.canDecline || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      const response = await fetch(`${baseUrl}/decline`, {
        method: "POST", cache: "no-store", referrerPolicy: "no-referrer",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: declineReason.trim() }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.message || "Could not decline the contract. Refresh and try again.");
      setView((current) => current && ({ ...current, canSign: false, canDecline: false,
        declinedAt: result.declinedAt, declinedByRole: result.declinedByRole, declineReason: result.declineReason }));
      setDeclineOpen(false);
      setPlacement(null);
      setDatePlacement(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not decline the contract.");
    } finally {
      setSubmitting(false);
    }
  };

  const tenantLogoUrl = view?.company.logoUrl && /^https?:\/\//i.test(view.company.logoUrl)
    ? view.company.logoUrl
    : view?.company.logoUrl?.startsWith("/uploads/")
      ? `${API_ORIGIN}${view.company.logoUrl}`
      : null;
  const logoAlt = `${view?.company.name || "Zodo"} logo`;
  const isExpired = Boolean(view && view.expiresAt && view.serverNow && new Date(view.expiresAt).getTime() < new Date(view.serverNow).getTime());
  const closedMessage = submittedPending
    ? "Your signature was submitted and is being processed. Refresh this page in a moment to see the final status."
    : view?.role === "owner" && !view.customerSignedAt
      ? "Waiting for the customer to sign. You can add the company signature after they sign."
      : isExpired
        ? "This signing link has expired. Please ask the sender for a new link."
        : "This contract is being processed. Please refresh in a moment.";
  const money = view?.contract.showValue !== false && view && new Intl.NumberFormat("en-CA", { style: "currency", currency: view.contract.currency || "CAD" }).format(view.contract.value);

  return <main className="min-h-screen bg-sunken text-foreground">
    <div className="h-1.5 w-full bg-[linear-gradient(to_right,#50abd7_0_25%,#7cb447_25%_50%,#ed862f_50%_75%,#f5c444_75%_100%)]" />
    <header className="border-b border-border bg-card">
      <div className="mx-auto flex min-h-20 max-w-[1500px] flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-7">
        <div className="flex min-w-0 items-center gap-4">
          {tenantLogoUrl && !logoFailed
            ? <img src={tenantLogoUrl} alt={logoAlt} className="max-h-11 max-w-36 object-contain" onError={() => setLogoFailed(true)} />
            : <>
              <img src="/assets/zodo-logo-light.svg" alt={logoAlt} className="max-h-11 max-w-36 object-contain dark:hidden" />
              <img src="/assets/zodo-logo-dark.svg" alt={logoAlt} className="hidden max-h-11 max-w-36 object-contain dark:block" />
            </>}
          <div className="min-w-0 border-l border-border pl-4"><p className="truncate text-sm font-semibold">{view?.company.name || "Contract signing"}</p><p className="text-xs text-muted-foreground">Secure document review</p></div>
        </div>
        <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><LockKeyhole className="h-4 w-4 text-[#096748] dark:text-success" />Private signing link</div>
      </div>
    </header>

    {loading && <div className="mx-auto flex max-w-5xl items-center gap-2 px-5 py-20 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading contract...</div>}
    {error && !view && <div role="alert" className="mx-auto mt-8 max-w-2xl border border-destructive bg-card p-6 text-[#af1d35] dark:text-destructive">{error}</div>}
    {view && <div className="mx-auto max-w-[1500px] px-0 pb-12 sm:px-5 sm:pt-5">
      <div className="grid min-h-[calc(100vh-132px)] gap-0 border-y border-border bg-card sm:border xl:grid-cols-[340px_minmax(0,1fr)_340px]">
        <section className="min-w-0 border-b border-border bg-card px-4 py-4 sm:px-6 xl:border-b-0 xl:border-r xl:py-6">
            <p className="text-xs font-semibold uppercase text-[#1147bb] dark:text-info">{view.contract.contractNumber}</p>
            <h1 className="mt-1 break-words text-xl font-semibold sm:text-2xl">{view.contract.title}</h1>
            <p className="mt-1 text-sm text-muted-foreground">Prepared for {view.contract.clientName}{money ? ` · ${money}` : ""}</p>
        </section>
        <div id="contract-pdf" className="min-w-0">{view.declinedAt ? <div className="flex min-h-72 items-center justify-center bg-subtle px-6 text-center text-sm text-muted-foreground">This signing request has ended. The document remains in the contract record.</div> : <ContractSigningPdfViewer url={`${baseUrl}/pdf`} placement={view.canSign ? placement : null} signaturePreview={view.canSign ? signaturePreview : null}
            onPlace={view.canSign ? setPlacement : () => {}} activeTool={activeTool} datePlacement={view.canSign ? datePlacement : null} datePreview={view.canSign ? datePreview : null}
            onPlaceDate={view.canSign ? setDatePlacement : () => {}} onReady={onPdfReady} version={pdfVersion} />}</div>

        <aside className="min-w-0 border-t border-border bg-card xl:border-l xl:border-t-0">
          <div className="p-5 sm:p-6 xl:sticky xl:top-0 xl:max-h-screen xl:overflow-y-auto">
            <div aria-label="Signing progress" className="mb-6 grid grid-cols-2 gap-2 border-b border-border pb-5 text-xs font-medium">
              <div className={view.customerSignedAt ? "text-[#096748] dark:text-success" : "text-muted-foreground"}>{view.customerSignedAt ? <Check className="mb-1 h-4 w-4" /> : <span className="mb-1 block">1</span>}Customer signature</div>
              <div className={view.signedAt ? "text-[#096748] dark:text-success" : "text-muted-foreground"}>{view.signedAt ? <Check className="mb-1 h-4 w-4" /> : <span className="mb-1 block">2</span>}Company signature</div>
            </div>
            {view.declinedAt ? <div className="py-6 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-md bg-destructive/10 text-[#af1d35] dark:text-destructive"><X className="h-7 w-7" /></div>
              <h2 className="mt-5 text-xl font-semibold">Contract declined</h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">This signing request ended on {new Date(view.declinedAt).toLocaleString("en-CA")}. No more signatures can be added.</p>
              {view.declineReason && <p className="mt-3 break-words text-sm text-muted-foreground">Reason: {view.declineReason}</p>}
            </div> : view.signedAt ? <div className="py-6 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-success/10 text-[#096748] dark:text-success"><CheckCircle2 className="h-7 w-7" /></div>
              <h2 className="mt-5 text-xl font-semibold">Contract fully signed</h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">Both parties have signed. Completed on {new Date(view.signedAt).toLocaleString("en-CA")}. The final PDF is ready.</p>
              <Button variant="outline" className="mt-6 w-full" asChild><a href={`${baseUrl}/pdf`} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"><Download className="mr-2 h-4 w-4" />Download signed PDF</a></Button>
            </div> : view.role === "customer" && view.customerSignedAt ? <div className="py-6 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-success/10 text-[#096748] dark:text-success"><CheckCircle2 className="h-7 w-7" /></div>
              <h2 className="mt-5 text-xl font-semibold">You have signed</h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">Your signature was recorded on {new Date(view.customerSignedAt).toLocaleString("en-CA")}. Waiting for {view.company.name} to sign. The final PDF will be available after both parties sign.</p>
            </div> : view.canSign ? <>
              <div className="flex items-start gap-3"><FileSignature className="mt-0.5 h-5 w-5 shrink-0 text-[#1147bb] dark:text-info" /><div><h2 className="text-lg font-semibold">{view.role === "owner" ? "Company signature" : "Review and sign"}</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">{view.role === "owner" ? "The customer has signed. Review their signed PDF, then add your signature." : "Review the PDF, create your signature, then choose where it belongs."}</p></div></div>
              <p className="mt-3 text-xs text-muted-foreground">This link expires {formatDate(view.expiresAt)}.</p>
              <div className="mt-6 space-y-2"><label htmlFor="signer-name" className="text-sm font-medium">Full legal name</label><Input id="signer-name" autoComplete="name" maxLength={120} value={name} onChange={(event) => setName(event.target.value)} placeholder="Your name as it appears on the agreement" /></div>
              <div className="mt-6 border-t border-border pt-5"><p className="text-sm font-medium">Your signature</p>
                <div className="mt-3 grid grid-cols-2 gap-2" role="group" aria-label="Signature method">
                  <Button type="button" variant={signatureMode === "DRAWN" ? "default" : "outline"} className={signatureMode === "DRAWN" ? "bg-[#1147bb] text-white hover:bg-[#0e3c9e] dark:bg-info dark:text-info-foreground dark:hover:bg-info" : ""} onClick={() => { setSignatureMode("DRAWN"); setPlacement(null); }}><PenLine className="mr-2 h-4 w-4" />Draw</Button>
                  <Button type="button" variant={signatureMode === "TYPED" ? "default" : "outline"} className={signatureMode === "TYPED" ? "bg-[#1147bb] text-white hover:bg-[#0e3c9e] dark:bg-info dark:text-info-foreground dark:hover:bg-info" : ""} onClick={() => { setSignatureMode("TYPED"); setPlacement(null); }}><Type className="mr-2 h-4 w-4" />Type</Button>
                </div>
                {signatureMode === "DRAWN" ? <div className="mt-4"><ContractSignaturePad onChange={(dataUrl) => { setDrawnSignature(dataUrl); setPlacement(null); }} /></div>
                  : <div className="mt-4 flex min-h-28 items-center justify-center border border-border bg-subtle px-3 font-serif text-2xl italic text-foreground">{name.trim() || "Your name appears here"}</div>}
              </div>
              <div className="mt-6 border-t border-border pt-5"><p className="text-sm font-medium">Place on document</p>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">{placement ? `Placed on page ${placement.page}. Drag to move it or use the corner handle to resize it.` : "Click a location on any PDF page to place your signature."}</p>
                {signaturePreview && <Button type="button" variant="outline" className="mt-3 w-full" onClick={() => { setActiveTool("signature"); document.getElementById("contract-pdf")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}><Move className="mr-2 h-4 w-4" />{placement ? `Move signature on page ${placement.page}` : "Choose position"}</Button>}
                {placement && <div className="mt-3 flex items-center gap-2 text-sm font-medium text-[#096748] dark:text-success"><Check className="h-4 w-4" />Signature position selected</div>}
                {placement && <div className="mt-4 space-y-3">
                  <label className="block text-xs font-medium text-muted-foreground" htmlFor="signature-width">Width <span className="float-right tabular-nums">{Math.round(placement.width * 100)}%</span></label>
                  <input id="signature-width" type="range" min="12" max={Math.max(12, Math.floor(Math.min(0.8, 1 - placement.x) * 100))} step="1" value={Math.round(placement.width * 100)}
                    onChange={(event) => setPlacement((current) => current && { ...current, width: Math.min(Number(event.target.value) / 100, 1 - current.x) })}
                    className="w-full accent-info" />
                  <label className="block text-xs font-medium text-muted-foreground" htmlFor="signature-height">Height <span className="float-right tabular-nums">{Math.round(placement.height * 100)}%</span></label>
                  <input id="signature-height" type="range" min="4" max={Math.max(4, Math.floor(Math.min(0.4, 1 - placement.y) * 100))} step="1" value={Math.round(placement.height * 100)}
                    onChange={(event) => setPlacement((current) => current && { ...current, height: Math.min(Number(event.target.value) / 100, 1 - current.y) })}
                    className="w-full accent-info" />
                </div>}
              </div>
              <div className="mt-6 border-t border-border pt-5">
                <p className="text-sm font-medium">Date on document</p>
                {datePreview ? <>
                  <output aria-label="Current signing date" className="mt-3 block border border-border bg-subtle px-3 py-2 text-sm font-medium">{datePreview}</output>
                  <button type="button" role="switch" aria-checked={includeTime} onClick={() => setIncludeTime((current) => !current)} className="mt-3 flex w-full items-center justify-between text-left text-sm">
                    <span>Include time</span><span aria-hidden="true" className={`flex h-5 w-9 items-center rounded-full p-0.5 ${includeTime ? "bg-info" : "bg-muted-foreground"}`}><span className={`h-4 w-4 rounded-full bg-card transition-transform ${includeTime ? "translate-x-4" : ""}`} /></span>
                  </button>
                  <p className="mt-2 text-xs text-muted-foreground">The final date and time are recorded when you sign.</p>
                  <Button type="button" variant="outline" className="mt-3 w-full" onClick={() => { setActiveTool("date"); document.getElementById("contract-pdf")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}><Move className="mr-2 h-4 w-4" />{datePlacement ? `Move date on page ${datePlacement.page}` : "Place date on PDF"}</Button>
                  <Button type="button" variant="ghost" className="mt-2 w-full" onClick={() => { setDatePreviewAt(null); setDatePlacement(null); setActiveTool("signature"); }}><X className="mr-2 h-4 w-4" />Remove date</Button>
                </> : <Button type="button" variant="outline" disabled={dateBusy} className="mt-3 w-full" onClick={addCurrentDate}>{dateBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CalendarDays className="mr-2 h-4 w-4" />}Add current date</Button>}
              </div>
              <label className="mt-6 flex items-start gap-3 border-t border-border pt-5 text-sm leading-6"><input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} className="mt-1.5 h-4 w-4 shrink-0 accent-info" />I have reviewed the complete PDF and agree to sign this contract electronically.</label>
              {error && <p role="alert" className="mt-4 text-sm text-[#af1d35] dark:text-destructive">{error}</p>}
              <Button type="button" onClick={sign} disabled={!canSubmit} aria-describedby={missingSteps.length ? "sign-missing-steps" : undefined} className="mt-5 h-11 w-full bg-[#1147bb] text-white hover:bg-[#0e3c9e] dark:bg-info dark:text-info-foreground dark:hover:bg-info">{submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileSignature className="mr-2 h-4 w-4" />}Agree and sign</Button>
              {missingSteps.length > 0 && !submitting && <p id="sign-missing-steps" className="mt-2 text-xs leading-5 text-muted-foreground">To sign, {missingSteps.join(", ")}.</p>}
              <Button variant="ghost" className="mt-2 w-full" asChild><a href={`${baseUrl}/pdf`} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"><Download className="mr-2 h-4 w-4" />{view.role === "owner" ? "Open customer-signed PDF" : "Open original PDF"}</a></Button>
            </> : <div className="py-8 text-sm text-muted-foreground">{closedMessage}</div>}
            {view.canDecline && !view.declinedAt && !view.signedAt && <Button type="button" variant="outline" disabled={submitting} onClick={() => { setError(""); setDeclineOpen(true); }} className="mt-4 w-full border-destructive text-[#af1d35] dark:text-destructive hover:bg-destructive hover:text-destructive"><X className="mr-2 h-4 w-4" />Decline contract</Button>}
          </div>
        </aside>
      </div>
    </div>}
    <Dialog open={declineOpen} onOpenChange={(open) => { if (!submitting) setDeclineOpen(open); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Stop this signing request?</DialogTitle><DialogDescription>Declining ends this signing request for both parties. Any signature already recorded will stay in the contract history.</DialogDescription></DialogHeader>
        <div className="space-y-2"><label htmlFor="decline-reason" className="text-sm font-medium">Reason (optional)</label><Textarea id="decline-reason" maxLength={1000} value={declineReason} onChange={(event) => setDeclineReason(event.target.value)} placeholder="Tell the other party why you are declining" /></div>
        {error && <p role="alert" className="text-sm text-[#af1d35] dark:text-destructive">{error}</p>}
        <DialogFooter><Button type="button" variant="outline" disabled={submitting} onClick={() => setDeclineOpen(false)}>Keep reviewing</Button><Button type="button" variant="destructive" disabled={submitting} onClick={decline}>{submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Confirm decline</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </main>;
}
