import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Check, ChevronDown, Download, FileText, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button, FinCard, FinHead, FinPage, Icon } from "./finance-tpl/kit";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { createContract, downloadContractPdf, getContractById, importContractDraft, prepareReadyContractPdf, sendContract, updateContract, uploadReadyContractPdf, type ContractDesign, type ContractEntity, type ContractContactEntity, type ContractImportDraft, type UploadedContractPdf } from "@/features/contracts";
import { ContractContinuousEditor } from "@/features/contracts/components/ContractContinuousEditor";
import { ContractDocumentPreview } from "@/features/contracts/components/ContractDocumentPreview";
import { continuousDocumentSendError } from "@/features/contracts/components/contract-continuous-design";
import { cloneContractDesign, contractSaveFailureMessage, designSaveError, designSendError, legacyContractDesign, normalizeContractDesign, prepareDesignForSave, type PreviewFields } from "@/features/contracts/components/contract-design";
import { getClients, type ClientEntity } from "@/features/clients/services/clients-service";
import { getStoredTenant } from "@/features/auth/lib/auth-storage";
import { getDealById, getDeals, type ProjectEntity } from "@/features/projects/services/projects-service";
import { getQuoteById, getQuotes, type QuoteEntity } from "@/features/quotes/services/quotes-service";
import { useWorkspaceBranding } from "@/features/settings/context/workspace-branding";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import api from "@/lib/axios";
import { useUnsavedChangesGuard } from "@/hooks/useUnsavedChangesGuard";

type Step = "details" | "agreement" | "document" | "review";
type Choice = { id: string; label: string };
type CompanyChoice = Choice & { email?: string | null };
type DealChoice = Choice & { clientId?: string | null; clientName?: string | null; quoteId?: string | null };
type ProposalChoice = Choice & { clientId?: string | null; clientName?: string | null; dealId?: string | null; total?: number; currency?: string; terms?: string | null; description?: string | null; contact?: QuoteEntity["contact"] };
type ContactChoice = Choice & { email?: string | null; companyId?: string | null };
type Draft = {
  kind: "SALES" | "CONTRACTOR";
  title: string;
  clientId: string;
  contactId: string;
  projectId: string;
  quoteId: string;
  showValue: boolean;
  value: string;
  currency: string;
  startDate: string;
  endDate: string;
  description: string;
  terms: string;
  notes: string;
};

function localDate(offsetDays = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

const emptyDraft = (): Draft => ({
  kind: "SALES", title: "", clientId: "", contactId: "", projectId: "", quoteId: "", showValue: false, value: "",
  currency: "CAD", startDate: localDate(), endDate: localDate(30),
  description: "", terms: "", notes: "",
});

const asCompany = (client: ClientEntity): CompanyChoice | null =>
  typeof client.id === "string" && client.clientName ? { id: client.id, label: client.clientName, email: client.primaryEmail } : null;
const asDeal = (deal: ProjectEntity): DealChoice => ({
  id: deal.id, label: deal.name, clientId: deal.client?.id, clientName: deal.client?.clientName, quoteId: deal.quoteId,
});
const asProposal = (proposal: QuoteEntity): ProposalChoice => ({
  id: proposal.id, label: proposal.quoteNumber, clientId: proposal.client?.id, clientName: proposal.client?.clientName,
  dealId: proposal.linkedProjectId, total: proposal.total, currency: proposal.currency,
  terms: proposal.terms, description: proposal.description, contact: proposal.contact,
});
const asContact = (contact: ContractContactEntity): ContactChoice => ({
  id: contact.id,
  label: contact.contactName || [contact.firstName, contact.lastName].filter(Boolean).join(" ") || contact.email || "Contact",
  email: contact.email, companyId: contact.companyId,
});
const uniqueChoices = <T extends Choice>(items: T[], selected: T | null): T[] =>
  selected && !items.some((item) => item.id === selected.id) ? [selected, ...items] : items;

function proposalContent(draft: Draft, previous: ProposalChoice | null, next: ProposalChoice | null) {
  const previousValue = previous?.total == null ? null : String(previous.total);
  const keepValue = draft.value && draft.value !== previousValue;
  const keepDescription = draft.description && draft.description !== (previous?.description || "");
  const keepTerms = draft.terms && draft.terms !== (previous?.terms || "");
  return {
    value: keepValue ? draft.value : next?.total == null ? "" : String(next.total),
    showValue: next?.total != null ? true : draft.showValue,
    currency: previous && draft.currency !== previous.currency ? draft.currency : next?.currency || draft.currency,
    description: keepDescription ? draft.description : next?.description || "",
    terms: keepTerms ? draft.terms : next?.terms || "",
  };
}

function RecordPicker<T extends Choice>({ label, value, selected, items, search, onSearch, onSelect, disabled, emptyText, error }: {
  label: string; value: string; selected: T | null; items: T[]; search: string;
  onSearch: (value: string) => void; onSelect: (item: T | null) => void;
  disabled?: boolean; emptyText: string; error?: string;
}) {
  const [open, setOpen] = useState(false);
  const choices = uniqueChoices(items, selected);
  const plainLabel = label.replace(/\s*\*$/, "");
  return <div className="min-w-0 space-y-2">
    <Label>{label}</Label>
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" role="combobox" aria-expanded={open} aria-label={label.endsWith("*") ? `${plainLabel} (required)` : plainLabel} disabled={disabled}
          className="h-10 w-full justify-between gap-2 border-border bg-card px-3 font-normal text-foreground">
          <span className="truncate">{selected?.label || (value ? "Loading selection..." : `Select ${plainLabel.toLowerCase()}`)}</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(360px,calc(100vw-2rem))] p-0">
        <Command shouldFilter={false}>
          <CommandInput placeholder={`Search ${plainLabel.toLowerCase()}...`} value={search} onValueChange={onSearch} />
          <CommandList>
            <CommandEmpty>{emptyText}</CommandEmpty>
            <CommandItem value="none" onSelect={() => { onSelect(null); setOpen(false); }}>None</CommandItem>
            {choices.map((item) => <CommandItem key={item.id} value={item.id} onSelect={() => { onSelect(item); setOpen(false); }}>
              <Check className={`mr-2 h-4 w-4 ${value === item.id ? "text-success" : "text-transparent"}`} />
              <span className="truncate">{item.label}</span>
            </CommandItem>)}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
  </div>;
}

const COMPANY_LOOKUP_ERROR = "Companies could not be loaded. Try searching again.";

function money(value: string, currency: string) {
  return new Intl.NumberFormat("en-CA", { style: "currency", currency }).format(Number(value || 0));
}

function contractDraft(contract: ContractEntity): Draft {
  return {
    kind: contract.kind || "SALES", title: contract.title || "", clientId: contract.clientId || contract.client?.id || "",
    contactId: contract.contactId || contract.contact?.id || "", projectId: contract.projectId || "",
    quoteId: contract.quoteId || "", showValue: contract.showValue ?? true,
    value: String(contract.value ?? ""), currency: contract.currency || "CAD",
    startDate: contract.startDate?.slice(0, 10) || localDate(), endDate: contract.endDate?.slice(0, 10) || localDate(30),
    description: contract.description || "", terms: contract.terms || "", notes: contract.notes || "",
  };
}

function syncLegacySections(design: ContractDesign, current: Draft, patch: Partial<Draft>): ContractDesign {
  if (!("description" in patch || "terms" in patch || "notes" in patch)) return design;
  const mappings = [
    { key: "description" as const, id: "contract-scope" },
    { key: "terms" as const, id: "contract-terms" },
    { key: "notes" as const, id: "contract-notes" },
  ];
  let sections = design.sections.map((section) => {
    const mapping = mappings.find((item) => item.id === section.id);
    if (!mapping || !(mapping.key in patch) || (section.body || "") !== current[mapping.key]) return section;
    return { ...section, body: patch[mapping.key] || "", richText: undefined };
  });
  if ("notes" in patch && patch.notes?.trim() && !sections.some((section) => section.id === "contract-notes")) {
    sections = [...sections, { id: "contract-notes", type: "PARAGRAPH", title: "Additional notes", body: patch.notes }];
  }
  if ("notes" in patch && !patch.notes?.trim()) {
    sections = sections.filter((section) => section.id !== "contract-notes");
  }
  return { ...design, sections };
}

export default function ContractCreator() {
  const { branding } = useWorkspaceBranding();
  const { id: routeId } = useParams();
  const [searchParams] = useSearchParams();
  const prefillKey = searchParams.toString();
  const previewRequested = searchParams.get("preview") === "1";
  const canViewDeals = useCanPerformAction("projects", "view");
  const canViewProposals = useCanPerformAction("quotes", "view");
  const canCreateContacts = useCanPerformAction("contacts", "create");
  const canCreateContracts = useCanPerformAction("contracts", "create");
  const canUpdateContracts = useCanPerformAction("contracts", "update");
  const [step, setStep] = useState<Step>("details");
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [design, setDesign] = useState<ContractDesign>(() => legacyContractDesign());
  const [documentMode, setDocumentMode] = useState<"edit" | "ready">("edit");
  const [uploadedPdf, setUploadedPdf] = useState<UploadedContractPdf | null>(null);
  const importFileRef = useRef<HTMLInputElement>(null);
  const readyFileRef = useRef<HTMLInputElement>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [importProgress, setImportProgress] = useState(0);
  const [importError, setImportError] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<ContractImportDraft | null>(null);
  const [importConfirmOpen, setImportConfirmOpen] = useState(false);
  const [confirmEditModeOpen, setConfirmEditModeOpen] = useState(false);
  const [record, setRecord] = useState<ContractEntity | null>(null);
  const recordIdRef = useRef<string | null>(routeId || null);
  const loadedIdRef = useRef<string | null>(null);
  const loadedPrefillRef = useRef<string | null>(null);
  const activeDealIdRef = useRef<string | null>(null);
  const activeProposalIdRef = useRef<string | null>(null);
  const savingRef = useRef(false);
  const requestIdRef = useRef<string | null>(null);
  const pdfUrlRef = useRef<string | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  /* Unsaved-changes guard (tab close, in-app links, browser Back/Forward). The page's own
     navigations go through the guard's navigate so they never prompt and keep history clean. */
  const { navigate } = useUnsavedChangesGuard(dirty, {
    message: "You have unsaved changes to this contract. Leave without saving and discard them?",
    onDiscard: () => setDirty(false),
  });
  const [busy, setBusy] = useState<"loading" | "saving" | "preview" | "sending" | null>(routeId ? "loading" : null);
  const [showErrors, setShowErrors] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [contractorOpen, setContractorOpen] = useState(false);
  const [contractorBusy, setContractorBusy] = useState(false);
  const [contractorDetails, setContractorDetails] = useState({ firstName: "", lastName: "", email: "", phone: "" });
  const [recipientEmail, setRecipientEmail] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [initialsSide, setInitialsSide] = useState<"left" | "right">("right");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [companySearch, setCompanySearch] = useState("");
  const [contactSearch, setContactSearch] = useState("");
  const [dealSearch, setDealSearch] = useState("");
  const [proposalSearch, setProposalSearch] = useState("");
  const [companies, setCompanies] = useState<CompanyChoice[]>([]);
  const [contacts, setContacts] = useState<ContactChoice[]>([]);
  const [deals, setDeals] = useState<DealChoice[]>([]);
  const [proposals, setProposals] = useState<ProposalChoice[]>([]);
  const [selectedCompany, setSelectedCompany] = useState<CompanyChoice | null>(null);
  const [selectedContact, setSelectedContact] = useState<ContactChoice | null>(null);
  const [selectedDeal, setSelectedDeal] = useState<DealChoice | null>(null);
  const [selectedProposal, setSelectedProposal] = useState<ProposalChoice | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [prefillBlocked, setPrefillBlocked] = useState(false);

  useEffect(() => () => { if (pdfUrlRef.current) URL.revokeObjectURL(pdfUrlRef.current); }, []);

  const clearPdf = () => {
    if (pdfUrlRef.current) URL.revokeObjectURL(pdfUrlRef.current);
    pdfUrlRef.current = null;
    setPdfUrl(null);
  };

  const switchToEditMode = () => {
    setDocumentMode("edit");
    setUploadedPdf(null);
    setDirty(true);
    clearPdf();
  };

  const change = (patch: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setDesign((current) => syncLegacySections(current, draft, patch));
    setDirty(true);
    clearPdf();
  };

  const changeDesign = (next: ContractDesign) => {
    setDesign(next);
    setDirty(true);
    clearPdf();
  };

  const uploadImport = async (file?: File) => {
    if (!file || importBusy) return;
    setImportError(null);
    if (!/\.(pdf|txt|docx)$/i.test(file.name)) {
      setImportError("Choose a PDF, DOCX, or plain text (.txt) contract.");
      return;
    }
    if (!file.size) {
      setImportError("The selected contract is empty.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setImportError("Contract files must be 10 MB or smaller.");
      return;
    }
    setImportBusy(true);
    setImportProgress(0);
    setImportResult(null);
    try {
      const result = await importContractDraft(file, setImportProgress);
      if (result?.reviewRequired !== true || result.design?.version !== 1 || !Array.isArray(result.design.sections) ||
        !result.design.sections.length || !result.fields || !Array.isArray(result.warnings) ||
        !result.warnings.every((warning) => typeof warning === "string")) {
        throw new Error("The contract could not be prepared for review. Try another file.");
      }
      const importedDesign = normalizeContractDesign(result.design);
      if (importedDesign.sections.length !== result.design.sections.length) {
        throw new Error("Some contract sections could not be read. Try another file.");
      }
      const validationError = designSaveError(importedDesign);
      if (validationError) throw new Error(`Imported document needs correction: ${validationError}`);
      setImportResult({ ...result, design: importedDesign, sourceFileName: result.sourceFileName || file.name });
      setImportProgress(100);
    } catch (error: any) {
      setImportError(error?.response?.data?.message || error?.message || "Could not import this contract. Try again.");
    } finally { setImportBusy(false); }
  };

  const applyImport = () => {
    if (!importResult) return;
    const fields = importResult.fields;
    setDraft((current) => {
      const hasLinks = Boolean(current.clientId || current.contactId || current.projectId || current.quoteId);
      return {
        ...current,
        kind: fields.kind && (!hasLinks || fields.kind === current.kind) ? fields.kind : current.kind,
        title: typeof fields.title === "string" ? fields.title : current.title,
        showValue: fields.value == null ? current.showValue : true,
        value: typeof fields.value === "number" || typeof fields.value === "string" ? String(fields.value) : current.value,
        currency: fields.currency && ["CAD", "USD", "EUR", "GBP"].includes(fields.currency) ? fields.currency : current.currency,
        startDate: typeof fields.startDate === "string" ? fields.startDate.slice(0, 10) : current.startDate,
        endDate: typeof fields.endDate === "string" ? fields.endDate.slice(0, 10) : current.endDate,
        description: "", terms: "", notes: "",
      };
    });
    setDesign(cloneContractDesign(importResult.design));
    setDocumentMode("edit");
    setUploadedPdf(null);
    setDirty(true);
    clearPdf();
    setImportResult(null);
    setImportConfirmOpen(false);
    toast.success("Imported draft applied. Review and save it before sending.");
  };

  useEffect(() => {
    if (!routeId || loadedIdRef.current === routeId) return;
    loadedIdRef.current = routeId;
    let cancelled = false;
    setBusy("loading");
    void getContractById(routeId).then(async (contract) => {
      if (cancelled) return;
      if (contract.status !== "DRAFT") {
        toast.error("Only draft contracts can be edited.");
        void navigate(`/contracts?contractId=${encodeURIComponent(routeId)}`, { replace: true });
        return;
      }
      recordIdRef.current = contract.id;
      activeDealIdRef.current = contract.projectId || null;
      activeProposalIdRef.current = contract.quoteId || null;
      setRecord(contract);
      setOwnerEmail(contract.ownerSignerEmail || "");
      setDraft(contractDraft(contract));
      if (contract.design?.version === 2) {
        setDocumentMode("ready");
        setUploadedPdf(contract.design);
        setInitialsSide(contract.design.recipient?.side || "right");
      } else {
        setDocumentMode("edit");
        setUploadedPdf(null);
        setDesign(normalizeContractDesign(contract.design, legacyContractDesign(contract.description || "", contract.terms || "", contract.notes || "")));
      }
      setDirty(false);
      setSelectedCompany(contract.client ? { id: contract.client.id, label: contract.client.clientName, email: contract.client.primaryEmail } : null);
      setSelectedContact(contract.contact ? { id: contract.contact.id, label: contract.contact.contactName || contract.contact.email || "Contact", email: contract.contact.email } : null);
      setSelectedDeal(contract.project ? { id: contract.project.id, label: contract.project.name, clientId: contract.project.clientId, quoteId: contract.project.quoteId } : null);
      setSelectedProposal(contract.quote ? { id: contract.quote.id, label: contract.quote.quoteNumber, clientId: contract.quote.clientId } : null);
      setRecipientEmail(contract.contact?.email || contract.client?.primaryEmail || "");
      setRecipientName(contract.design?.version === 2 && contract.design.recipient?.name || contract.contact?.contactName || "");
      if (contract.design?.version === 2 && contract.design.recipient?.email) setRecipientEmail(contract.design.recipient.email);
      if (contract.projectId && canViewDeals && !contract.project) void getDealById(contract.projectId).then((deal) => { if (!cancelled) setSelectedDeal(asDeal(deal)); }).catch(() => { if (!cancelled) setLookupError("Linked Deal details could not be loaded."); });
      if (contract.quoteId && canViewProposals && !contract.quote) void getQuoteById(contract.quoteId).then((quote) => { if (!cancelled) setSelectedProposal(asProposal(quote)); }).catch(() => { if (!cancelled) setLookupError("Linked Proposal details could not be loaded."); });
      if (previewRequested || contract.design?.version === 2) {
        try {
          const blob = await downloadContractPdf(contract.id);
          if (cancelled) return;
          const url = URL.createObjectURL(blob);
          clearPdf();
          pdfUrlRef.current = url;
          setPdfUrl(url);
          if (previewRequested) setStep("review");
        } catch (error: any) {
          if (!cancelled) toast.error(error?.response?.data?.message || "Could not generate the contract PDF.");
        }
      }
    }).catch((error) => {
      if (!cancelled) { setLookupError(error?.response?.data?.message || "This contract could not be loaded."); loadedIdRef.current = null; }
    }).finally(() => { if (!cancelled) setBusy(null); });
    return () => { cancelled = true; };
  }, [routeId, canViewDeals, canViewProposals, navigate, previewRequested]);

  useEffect(() => {
    if (routeId || !prefillKey || loadedPrefillRef.current === prefillKey) return;
    loadedPrefillRef.current = prefillKey;
    const dealId = searchParams.get("dealId");
    const directQuoteId = searchParams.get("quoteId");
    const proposalId = searchParams.get("proposalId");
    if (!dealId && !directQuoteId && !proposalId) return;
    let cancelled = false;
    setBusy("loading");
    const loadPrefill = async () => {
      try {
        let quoteId = directQuoteId;
        let resolvedDealId = dealId;
        if (dealId && !canViewDeals) throw new Error("Deal viewing permission is required to link this contract.");
        if ((directQuoteId || proposalId) && !canViewProposals) throw new Error("Proposal viewing permission is required to link this contract.");
        if (!quoteId && proposalId && canViewProposals) {
          const response = await api.get(`/proposals/${encodeURIComponent(proposalId)}`);
          const proposal = response.data?.data || response.data;
          quoteId = proposal.quoteId || null;
          resolvedDealId ||= proposal.projectId || null;
          if (!quoteId) throw new Error("This Proposal has no linked sales record to use for a contract.");
        }
        let deal = resolvedDealId && canViewDeals ? asDeal(await getDealById(resolvedDealId)) : null;
        quoteId ||= deal?.quoteId || null;
        const proposal = quoteId && canViewProposals ? asProposal(await getQuoteById(quoteId)) : null;
        if (!deal && proposal?.dealId && canViewDeals) deal = asDeal(await getDealById(proposal.dealId));
        if (deal?.clientId && proposal?.clientId && deal.clientId !== proposal.clientId) throw new Error("The Deal and Proposal belong to different companies.");
        if (deal?.quoteId && proposal?.id && deal.quoteId !== proposal.id) throw new Error("The Proposal does not belong to the selected Deal.");
        if (deal && proposal?.dealId && proposal.dealId !== deal.id) throw new Error("The Proposal does not belong to the selected Deal.");
        if (cancelled) return;
        const clientId = proposal?.clientId || deal?.clientId || "";
        const clientName = proposal?.clientName || deal?.clientName;
        if (clientId && clientName) setSelectedCompany({ id: clientId, label: clientName });
        activeDealIdRef.current = deal?.id || proposal?.dealId || null;
        activeProposalIdRef.current = proposal?.id || null;
        setSelectedDeal(deal);
        setSelectedProposal(proposal);
        if (proposal?.contact && clientId) {
          setSelectedContact({ id: proposal.contact.id, label: proposal.contact.contactName || proposal.contact.email || "Contact", email: proposal.contact.email, companyId: clientId });
          setRecipientEmail(proposal.contact.email || "");
        }
        setDraft((current) => ({
          ...current, clientId, projectId: deal?.id || proposal?.dealId || "", quoteId: proposal?.id || "",
          contactId: proposal?.contact?.id || "", title: current.title || (proposal?.label ? `Agreement for ${proposal.label}` : deal?.label ? `Agreement for ${deal.label}` : ""),
          showValue: proposal?.total == null ? current.showValue : true,
          value: proposal?.total == null ? current.value : String(proposal.total),
          currency: proposal?.currency || current.currency,
          description: proposal?.description || current.description,
          terms: proposal?.terms || current.terms,
        }));
        setDesign((current) => ({ ...current, sections: current.sections.map((section) => {
          if (section.id === "contract-scope" && !section.body && proposal?.description) return { ...section, body: proposal.description };
          if (section.id === "contract-terms" && !section.body && proposal?.terms) return { ...section, body: proposal.terms };
          return section;
        }) }));
      } catch (error: any) {
        if (!cancelled) { setLookupError(error?.response?.data?.message || error?.message || "Could not load linked sales records."); setPrefillBlocked(true); }
      } finally { if (!cancelled) setBusy(null); }
    };
    void loadPrefill();
    return () => { cancelled = true; };
  }, [routeId, prefillKey, canViewDeals, canViewProposals, searchParams]);

  useEffect(() => {
    if (draft.kind !== "SALES") { setCompanies([]); return; }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void getClients({ search: companySearch.trim() || undefined, limit: 100 })
        .then((items) => { if (!cancelled) setCompanies(items.map(asCompany).filter((item): item is CompanyChoice => Boolean(item))); })
        .then(() => { if (!cancelled) setLookupError((current) => current === COMPANY_LOOKUP_ERROR ? null : current); })
        .catch(() => { if (!cancelled) setLookupError(COMPANY_LOOKUP_ERROR); });
    }, 200);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [companySearch, draft.kind]);

  useEffect(() => {
    if (draft.kind === "SALES" && !draft.clientId) { setContacts([]); return; }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void api.get("/contacts", { params: { ...(draft.kind === "SALES" ? { companyId: draft.clientId } : {}), search: contactSearch.trim() || undefined, limit: 100 } })
        .then((response) => { if (!cancelled) setContacts((response.data?.data || []).map(asContact)); })
        .catch(() => { if (!cancelled) setContacts([]); });
    }, 200);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [draft.kind, draft.clientId, contactSearch]);

  useEffect(() => {
    if (!canViewDeals || draft.kind !== "SALES") return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void getDeals({ limit: 100, search: dealSearch.trim() || undefined, clientId: draft.clientId || undefined })
        .then((items) => { if (!cancelled) setDeals(items.map(asDeal)); })
        .catch(() => { if (!cancelled) setDeals([]); });
    }, 200);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [canViewDeals, dealSearch, draft.clientId, draft.kind]);

  useEffect(() => {
    if (!canViewProposals || draft.kind !== "SALES") return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void getQuotes({ limit: 100, search: proposalSearch.trim() || undefined, clientId: draft.clientId || undefined })
        .then((result) => { if (!cancelled) setProposals(result.data.map(asProposal)); })
        .catch(() => { if (!cancelled) setProposals([]); });
    }, 200);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [canViewProposals, proposalSearch, draft.clientId, draft.kind]);

  const errors = useMemo(() => ({
    title: draft.title.trim() ? "" : "Enter a contract title.",
    clientId: draft.kind === "SALES" && !draft.clientId ? "Select a company." : "",
    contactId: draft.kind === "CONTRACTOR" && !draft.contactId ? "Select a contractor contact." : "",
    value: !draft.showValue || (draft.value.trim() !== "" && Number.isFinite(Number(draft.value)) && Number(draft.value) >= 0) ? "" : "Enter a valid non-negative value.",
    startDate: draft.startDate ? "" : "Select a start date.",
    endDate: draft.endDate && draft.endDate >= draft.startDate ? "" : "End date must be on or after the start date.",
  }), [draft]);
  const hasErrors = Object.values(errors).some(Boolean);
  const sendDesignError = documentMode === "ready"
    ? (!uploadedPdf ? "Upload a ready-made PDF before sending this contract."
      : !uploadedPdf.recipient || uploadedPdf.recipient.name !== recipientName.trim().replace(/\s+/g, " ") ||
        uploadedPdf.recipient.email !== recipientEmail.trim().toLowerCase() || uploadedPdf.recipient.side !== initialsSide
        ? "Add recipient initials and preview the PDF before sending." : null)
    : designSendError(design) || continuousDocumentSendError(design)
    || (!draft.showValue && JSON.stringify(design).includes("{{contract.value}}")
      ? "Remove the contract value field from the document or enable a structured contract value." : null);
  const canSend = Boolean(canUpdateContracts && pdfUrl && record && !dirty && !importResult && !sendDesignError &&
    (documentMode === "ready" || !designSaveError(design)));
  // Explain why "Send for signature" is disabled (sendDesignError is already shown on its own).
  const sendBlockedReason = canSend || sendDesignError ? null
    : !canUpdateContracts ? "You do not have permission to send contracts."
      : importResult ? "Apply or discard the imported draft on the Document step first."
        : documentMode !== "ready" && designSaveError(design) ? designSaveError(design)
          : !record || !pdfUrl || dirty ? "Save and preview the PDF to send the latest version."
            : null;

  const selectKind = (kind: Draft["kind"]) => {
    if (kind === draft.kind) return;
    setSelectedCompany(null);
    setSelectedContact(null);
    setSelectedDeal(null);
    setSelectedProposal(null);
    setRecipientEmail("");
    setRecipientName("");
    activeDealIdRef.current = null;
    activeProposalIdRef.current = null;
    change({ kind, clientId: "", contactId: "", projectId: "", quoteId: "" });
  };

  const createContractor = async () => {
    const firstName = contractorDetails.firstName.trim();
    const lastName = contractorDetails.lastName.trim();
    const email = contractorDetails.email.trim();
    const phone = contractorDetails.phone.trim();
    if (!firstName || !lastName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !phone) {
      toast.error("Enter the contractor's first name, last name, email, and phone.");
      return;
    }
    setContractorBusy(true);
    try {
      const response = await api.post("/contacts", { firstName, lastName, email, mobilePhone: phone, type: "CLIENT", tags: ["Contractor"] });
      const contact = asContact(response.data?.data || response.data);
      setContacts((current) => [contact, ...current.filter((item) => item.id !== contact.id)]);
      setSelectedContact(contact);
      setRecipientEmail(contact.email || "");
      setRecipientName(contact.label);
      change({ contactId: contact.id });
      setContractorOpen(false);
      setContractorDetails({ firstName: "", lastName: "", email: "", phone: "" });
      toast.success("Contractor contact added");
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Could not add the contractor contact.");
    } finally { setContractorBusy(false); }
  };

  const selectCompany = (company: CompanyChoice | null) => {
    const changed = company?.id !== draft.clientId;
    setSelectedCompany(company);
    if (changed) { setSelectedContact(null); setSelectedDeal(null); setSelectedProposal(null); setRecipientEmail(company?.email || ""); setRecipientName(""); activeDealIdRef.current = null; activeProposalIdRef.current = null; }
    change(changed ? {
      clientId: company?.id || "", contactId: "", projectId: "", quoteId: "",
      ...(selectedProposal ? proposalContent(draft, selectedProposal, null) : {}),
    } : { clientId: company?.id || "" });
  };
  const selectContact = (contact: ContactChoice | null) => {
    setSelectedContact(contact);
    setRecipientEmail(contact?.email || selectedCompany?.email || "");
    setRecipientName(contact?.label || "");
    change({ contactId: contact?.id || "" });
  };
  const selectDeal = (deal: DealChoice | null) => {
    activeDealIdRef.current = deal?.id || null;
    if (deal?.clientId && deal.clientId !== draft.clientId) {
      setSelectedCompany({ id: deal.clientId, label: deal.clientName || "Company" });
      setSelectedContact(null);
      setRecipientEmail("");
    }
    const clearProposal = Boolean(selectedProposal && (
      (!deal && selectedProposal.dealId) ||
      (deal && ((deal.clientId && selectedProposal.clientId && deal.clientId !== selectedProposal.clientId) ||
        (deal.quoteId && deal.quoteId !== selectedProposal.id) ||
        (selectedProposal.dealId && selectedProposal.dealId !== deal.id)))
    ));
    if (clearProposal) setSelectedProposal(null);
    const nextQuoteId = canViewProposals && deal?.quoteId ? deal.quoteId : clearProposal ? "" : draft.quoteId;
    activeProposalIdRef.current = nextQuoteId || null;
    setSelectedDeal(deal);
    change({ projectId: deal?.id || "", clientId: deal?.clientId || draft.clientId,
      contactId: deal?.clientId && deal.clientId !== draft.clientId ? "" : draft.contactId,
      quoteId: nextQuoteId,
      ...(clearProposal ? proposalContent(draft, selectedProposal, null) : {}),
    });
    if (deal?.quoteId && canViewProposals) void getQuoteById(deal.quoteId).then((quote) => {
      if (activeDealIdRef.current !== deal.id || activeProposalIdRef.current !== quote.id) return;
      const next = asProposal(quote);
      if (next.clientId && deal.clientId && next.clientId !== deal.clientId) throw new Error("Proposal belongs to another company.");
      setSelectedProposal(next);
      setDraft((current) => current.projectId === deal.id && current.quoteId === next.id ? {
        ...current, showValue: next.total == null ? current.showValue : true,
        value: next.total == null ? current.value : String(next.total),
        currency: next.currency || current.currency, terms: current.terms || next.terms || "",
        description: current.description || next.description || "",
      } : current);
    }).catch(() => {
      if (activeDealIdRef.current !== deal.id) return;
      activeProposalIdRef.current = null;
      setSelectedProposal(null);
      setDraft((current) => current.projectId === deal.id ? { ...current, quoteId: "" } : current);
      toast.error("Could not link the Deal's Proposal. Select it again or continue without a Proposal.");
    });
  };
  const selectProposal = (proposal: ProposalChoice | null) => {
    if (proposal?.dealId && draft.projectId && proposal.dealId !== draft.projectId) {
      toast.error("The Proposal does not belong to the selected Deal.");
      return;
    }
    activeProposalIdRef.current = proposal?.id || null;
    if (proposal?.clientId && proposal.clientId !== draft.clientId) {
      setSelectedCompany({ id: proposal.clientId, label: proposal.clientName || "Company" });
      setSelectedContact(null);
      setRecipientEmail("");
    }
    setSelectedProposal(proposal);
    if (proposal?.contact && proposal.clientId) {
      setSelectedContact({ id: proposal.contact.id, label: proposal.contact.contactName || proposal.contact.email || "Contact", email: proposal.contact.email, companyId: proposal.clientId });
      setRecipientEmail(proposal.contact.email || "");
    }
    change({ quoteId: proposal?.id || "", clientId: proposal?.clientId || draft.clientId,
      projectId: proposal?.dealId || draft.projectId,
      contactId: proposal?.contact?.id || (proposal?.clientId && proposal.clientId !== draft.clientId ? "" : draft.contactId),
      ...proposalContent(draft, selectedProposal, proposal),
    });
    if (proposal?.dealId && canViewDeals) void getDealById(proposal.dealId).then((deal) => {
      if (activeProposalIdRef.current !== proposal.id) return;
      setSelectedDeal(asDeal(deal));
      activeDealIdRef.current = deal.id;
    }).catch(() => toast.error("Could not load the Proposal's Deal."));
  };

  const saveDraft = async (previewAfterSave = false, stayOnPage = false): Promise<ContractEntity | null> => {
    if (prefillBlocked || routeId && !record) {
      toast.error("Resolve the linked-record error before saving this contract.");
      return null;
    }
    setShowErrors(true);
    if (hasErrors) { setStep(errors.title || errors.clientId || errors.contactId ? "details" : "agreement"); toast.error("Complete the required contract details before saving."); return null; }
    const validationError = documentMode === "edit" ? designSaveError(design) : null;
    if (validationError) { setStep("document"); toast.error(validationError); return null; }
    if (savingRef.current) return null;
    savingRef.current = true;
    setBusy("saving");
    try {
      const payload = {
        kind: draft.kind, title: draft.title.trim(), clientId: draft.kind === "SALES" ? draft.clientId : null, contactId: draft.contactId || null,
        projectId: draft.kind === "SALES" ? draft.projectId || null : null, quoteId: draft.kind === "SALES" ? draft.quoteId || null : null,
        showValue: draft.showValue, value: draft.showValue ? Number(draft.value) : 0,
        currency: draft.currency, startDate: draft.startDate, endDate: draft.endDate,
        description: draft.description.trim() || null, terms: draft.terms.trim() || null, notes: draft.notes.trim() || null,
        ...(documentMode === "edit" ? { design: prepareDesignForSave(design) } : uploadedPdf ? {} : { design: null }),
      };
      const existingId = recordIdRef.current;
      const saved = existingId ? await updateContract(existingId, payload) : await createContract(payload);
      recordIdRef.current = saved.id;
      loadedIdRef.current = existingId ? saved.id : null;
      setRecord(saved);
      setDirty(false);
      if (!existingId && canUpdateContracts && !stayOnPage) void navigate(`/contracts/${saved.id}/edit${previewAfterSave ? "?preview=1" : ""}`, { replace: true });
      toast.success(existingId ? "Draft updated" : "Draft created");
      return saved;
    } catch (error: any) {
      toast.error(contractSaveFailureMessage(error));
      return null;
    } finally { savingRef.current = false; setBusy(null); }
  };

  const generatePreview = async () => {
    if (documentMode === "ready" && !uploadedPdf) { setStep("document"); toast.error("Upload the ready-made PDF first."); return; }
    if (documentMode === "ready" && (recipientName.trim().length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail.trim()))) {
      setStep("document"); toast.error("Enter the recipient's full name and email before previewing."); return;
    }
    const wasNew = !recordIdRef.current;
    const saved = await saveDraft(true);
    if (!saved) return;
    if (wasNew && canUpdateContracts) return;
    setBusy("preview");
    try {
      if (documentMode === "ready") {
        const prepared = await prepareReadyContractPdf(saved.id, recipientName.trim(), recipientEmail.trim(), initialsSide);
        setRecord(prepared);
        if (prepared.design?.version === 2) setUploadedPdf(prepared.design);
      }
      const blob = await downloadContractPdf(saved.id);
      const url = URL.createObjectURL(blob);
      clearPdf();
      pdfUrlRef.current = url;
      setPdfUrl(url);
      setStep("review");
    } catch (error: any) { toast.error(error?.response?.data?.message || "Could not generate the contract PDF."); }
    finally { setBusy(null); }
  };

  const uploadReadyPdf = async (file?: File) => {
    if (!file || importBusy) return;
    setImportError(null);
    if (!/\.pdf$/i.test(file.name) || file.type && file.type !== "application/pdf" || !file.size || file.size > 10 * 1024 * 1024) {
      setImportError("Choose a PDF contract between 1 byte and 10 MB.");
      return;
    }
    const hadRecord = Boolean(recordIdRef.current);
    const saved = await saveDraft(false, true);
    if (!saved) return;
    setImportBusy(true);
    setImportProgress(0);
    try {
      const updated = await uploadReadyContractPdf(saved.id, file, setImportProgress);
      if (updated.design?.version !== 2) throw new Error("The uploaded PDF could not be linked to this contract.");
      setRecord(updated);
      setUploadedPdf(updated.design);
      if (updated.design.recipient) { setRecipientName(updated.design.recipient.name); setRecipientEmail(updated.design.recipient.email); setInitialsSide(updated.design.recipient.side); }
      setImportResult(null);
      setDirty(false);
      const blob = await downloadContractPdf(updated.id);
      const url = URL.createObjectURL(blob);
      clearPdf();
      pdfUrlRef.current = url;
      setPdfUrl(url);
      toast.success("Ready-made PDF saved. Review it before sending for signature.");
    } catch (error: any) {
      setImportError(error?.response?.data?.message || error?.message || "Could not save the PDF contract.");
    } finally {
      setImportBusy(false);
      if (!hadRecord && canUpdateContracts) void navigate(`/contracts/${saved.id}/edit`, { replace: true });
    }
  };

  const deliver = async () => {
    if (!canSend || !record) return;
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailPattern.test(recipientEmail.trim())) { toast.error(`Enter a valid ${draft.kind === "CONTRACTOR" ? "contractor" : "customer"} email address.`); return; }
    if (!emailPattern.test(ownerEmail.trim())) { toast.error("Enter a valid company Owner email address."); return; }
    if (recipientEmail.trim().toLowerCase() === ownerEmail.trim().toLowerCase()) { toast.error(`The ${draft.kind === "CONTRACTOR" ? "contractor" : "customer"} and company Owner must use different email addresses.`); return; }
    requestIdRef.current ||= crypto.randomUUID();
    setBusy("sending");
    try {
      await sendContract(record.id, recipientEmail.trim(), ownerEmail.trim(), requestIdRef.current);
      toast.success(`Contract email accepted for delivery to ${recipientEmail.trim()}`);
      setSendOpen(false);
      void navigate(`/contracts?contractId=${encodeURIComponent(record.id)}`);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Delivery was not confirmed. Check the contract status before retrying.");
    } finally { setBusy(null); }
  };

  const tenant = getStoredTenant();
  const companyName = branding?.companyName || tenant?.name || "";
  const previewFields: PreviewFields = {
    "{{contract.title}}": draft.title,
    "{{contract.number}}": record?.contractNumber,
    "{{contract.value}}": draft.showValue && draft.value.trim() && Number.isFinite(Number(draft.value)) ? money(draft.value, draft.currency) : "Not specified",
    "{{contract.startDate}}": draft.startDate,
    "{{contract.endDate}}": draft.endDate,
    "{{counterparty.name}}": draft.kind === "CONTRACTOR" ? selectedContact?.label : selectedCompany?.label,
    "{{company.name}}": companyName,
  };
  const importedFields = importResult?.fields;
  const importPreviewFields: PreviewFields = {
    ...previewFields,
    "{{contract.title}}": importedFields?.title || previewFields["{{contract.title}}"],
    "{{contract.value}}": importedFields?.value == null ? previewFields["{{contract.value}}"] : String(importedFields.value),
    "{{contract.startDate}}": importedFields?.startDate || previewFields["{{contract.startDate}}"],
    "{{contract.endDate}}": importedFields?.endDate || previewFields["{{contract.endDate}}"],
  };
  const importedKindConflicts = Boolean(importedFields?.kind && importedFields.kind !== draft.kind &&
    (draft.clientId || draft.contactId || draft.projectId || draft.quoteId));
  const preview = <div className="card fin-card fin-preview">
    <div className="card-head fin-preview-head">
      <span>{documentMode === "ready" ? "Original PDF" : "Live document preview (layout approximation)"}</span>
      {pdfUrl && step === "review" && <div className="flex flex-wrap items-center gap-3">
        <a href={pdfUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-success hover:underline">Open PDF</a>
        <a href={pdfUrl} download={`${record?.contractNumber || "contract"}.pdf`} className="inline-flex items-center gap-1 text-success hover:underline"><Download className="h-4 w-4" />Download</a>
      </div>}
    </div>
    {documentMode === "ready" ? (pdfUrl
      ? <iframe title="Ready-made contract PDF" src={pdfUrl} className="h-[min(75vh,780px)] w-full" />
      : <p className="px-4 py-10 text-center text-sm text-muted-foreground">Upload a PDF, add recipient initials, then preview the copy recipients will sign.</p>)
      : <ContractDocumentPreview design={design} fields={previewFields} companyName={companyName} logoUrl={branding?.logoUrl || tenant?.logo} counterpartyLabel={draft.kind === "CONTRACTOR" ? "Contractor" : "Client"} showValue={draft.showValue} />}
  </div>;

  const isBusy = Boolean(busy || importBusy);
  const loadingRecord = busy === "loading" && Boolean(routeId) && !record;
  return <>
    <FinPage className="fin-editor-page">
    <FinHead
      page="/contracts"
      eyebrow="Contracts"
      title={routeId ? "Edit contract" : "Create contract"}
      sub={<span className="fin-head-sub"><Link to="/contracts" className="fin-back-link"><Icon name="arrowLeft" size={14} />Contracts</Link><span>{record?.contractNumber || "Unsaved draft"}</span></span>}
    >
      <Button type="button" variant="outline" onClick={() => void saveDraft()} disabled={isBusy || prefillBlocked || Boolean(routeId && !record)}><Icon name="check" size={15} />Save draft</Button>
    </FinHead>
    <div className="fin-editor">
      {lookupError && <div role="alert" className="fin-alert danger fin-alert-row"><span>{lookupError}</span>{prefillBlocked && <Button type="button" variant="outline" size="sm" onClick={() => { setPrefillBlocked(false); setLookupError(null); setDraft(emptyDraft()); setSelectedCompany(null); setSelectedContact(null); setSelectedDeal(null); setSelectedProposal(null); activeDealIdRef.current = null; activeProposalIdRef.current = null; void navigate("/contracts/new", { replace: true }); }}>Start without links</Button>}</div>}
      <nav aria-label="Contract creation" className="seg fin-stepper">
        {(["details", "agreement", "document", "review"] as Step[]).map((item, index) => <button key={item} type="button" onClick={() => setStep(item)}
          aria-current={step === item ? "step" : undefined} className={step === item ? "on" : ""}>
          <em>0{index + 1}</em>{item}
        </button>)}
      </nav>
      <div className="fin-split fin-editor-split">
        <main className="min-w-0"><FinCard className="fin-editor-card">
          {busy === "loading" && !record && <div role="status" className="flex items-center gap-2 py-8 text-sm text-body-text"><Loader2 className="h-4 w-4 animate-spin" />Loading contract...</div>}
          {step === "details" && !loadingRecord && <section aria-labelledby="contract-details-heading" className="space-y-6">
            <div><h2 id="contract-details-heading" className="fin-sec-h">Contract details</h2></div>
            <div className="space-y-2"><Label>Agreement type</Label><div role="group" aria-label="Agreement type" className="seg fin-pressed">
              {([['SALES', 'Sales agreement'], ['CONTRACTOR', 'Contractor agreement']] as const).map(([kind, label]) => <button key={kind} type="button" aria-pressed={draft.kind === kind} onClick={() => selectKind(kind)} className={draft.kind === kind ? "on" : ""}>{label}</button>)}
            </div></div>
            <div className="space-y-2"><Label htmlFor="contract-title">Title *</Label><Input id="contract-title" value={draft.title} maxLength={200} onChange={(event) => change({ title: event.target.value })} placeholder="e.g. Software services agreement" />{showErrors && errors.title && <p role="alert" className="text-xs text-destructive">{errors.title}</p>}</div>
            {draft.kind === "SALES" ? <div className="grid gap-5 sm:grid-cols-2">
              <RecordPicker label="Company *" value={draft.clientId} selected={selectedCompany} items={companies} search={companySearch} onSearch={setCompanySearch} onSelect={selectCompany} emptyText="No companies found" error={showErrors ? errors.clientId : undefined} />
              <RecordPicker label="Primary contact" value={draft.contactId} selected={selectedContact} items={contacts} search={contactSearch} onSearch={setContactSearch} onSelect={selectContact} disabled={!draft.clientId} emptyText="No contacts found" />
              <RecordPicker label="Deal" value={draft.projectId} selected={selectedDeal} items={deals} search={dealSearch} onSearch={setDealSearch} onSelect={selectDeal} disabled={!canViewDeals} emptyText="No deals found" />
              <RecordPicker label="Proposal" value={draft.quoteId} selected={selectedProposal} items={proposals} search={proposalSearch} onSearch={setProposalSearch} onSelect={selectProposal} disabled={!canViewProposals} emptyText="No proposals found" />
            </div> : <div className="max-w-lg space-y-3"><RecordPicker label="Contractor *" value={draft.contactId} selected={selectedContact} items={contacts} search={contactSearch} onSearch={setContactSearch} onSelect={selectContact} emptyText="No contacts found" error={showErrors ? errors.contactId : undefined} />
              {canCreateContacts && <Button type="button" variant="outline" size="sm" onClick={() => setContractorOpen(true)}><Icon name="plus" size={15} stroke={2.4} />Add contractor</Button>}
            </div>}
            <div className="border-t border-border pt-5"><Button type="button" onClick={() => setStep("agreement")}>Continue <Icon name="arrowRight" size={15} /></Button></div>
          </section>}
          {step === "agreement" && !loadingRecord && <section aria-labelledby="contract-agreement-heading" className="space-y-6">
            <div><h2 id="contract-agreement-heading" className="fin-sec-h">Agreement</h2></div>
            <div className="grid gap-5 sm:grid-cols-2">
              <div className="flex items-center gap-3 sm:col-span-2"><Switch id="contract-show-value" checked={draft.showValue} onCheckedChange={(showValue) => change({ showValue })} className="data-[state=checked]:bg-success" /><Label htmlFor="contract-show-value">Include contract value</Label></div>
              {draft.showValue && <div className="space-y-2 sm:col-span-2 sm:max-w-md"><Label htmlFor="contract-value">Contract value *</Label><div className="flex gap-2"><Input id="contract-value" type="number" min="0" step="0.01" value={draft.value} onChange={(event) => change({ value: event.target.value })} className="min-w-0 flex-1" /><Select value={draft.currency} onValueChange={(value) => change({ currency: value })}><SelectTrigger aria-label="Currency" className="w-24 shrink-0"><SelectValue /></SelectTrigger><SelectContent>{["CAD", "USD", "EUR", "GBP"].map((currency) => <SelectItem key={currency} value={currency}>{currency}</SelectItem>)}</SelectContent></Select></div>{showErrors && errors.value && <p role="alert" className="text-xs text-destructive">{errors.value}</p>}</div>}
              <div className="space-y-2"><Label htmlFor="contract-start">Start date *</Label><Input id="contract-start" type="date" value={draft.startDate} onChange={(event) => change({ startDate: event.target.value })} />{showErrors && errors.startDate && <p role="alert" className="text-xs text-destructive">{errors.startDate}</p>}</div>
              <div className="space-y-2"><Label htmlFor="contract-end">End date *</Label><Input id="contract-end" type="date" min={draft.startDate} value={draft.endDate} onChange={(event) => change({ endDate: event.target.value })} />{showErrors && errors.endDate && <p role="alert" className="text-xs text-destructive">{errors.endDate}</p>}</div>
            </div>
            <div className="flex gap-2 border-t border-border pt-5"><Button type="button" variant="outline" onClick={() => setStep("details")}>Back</Button><Button type="button" onClick={() => setStep("document")}>Document <Icon name="arrowRight" size={15} /></Button></div>
          </section>}
          {step === "document" && !loadingRecord && <section aria-labelledby="contract-document-heading" className="space-y-5">
            <div><h2 id="contract-document-heading" className="fin-sec-h">Document</h2></div>
            <div role="group" aria-label="Contract document method" className="seg fin-pressed">
              <button type="button" aria-pressed={documentMode === "edit"} onClick={() => { if (documentMode !== "edit") { if (uploadedPdf) setConfirmEditModeOpen(true); else switchToEditMode(); } }}
                className={documentMode === "edit" ? "on" : ""}>Parse and edit</button>
              <button type="button" aria-pressed={documentMode === "ready"} onClick={() => { if (documentMode !== "ready") { setDocumentMode("ready"); setDirty(true); clearPdf(); } }}
                className={documentMode === "ready" ? "on" : ""}>Send ready PDF</button>
            </div>
            {documentMode === "edit" ? <>
            <div className="space-y-3 border-y border-border py-5">
              <div><h3 className="text-sm font-semibold">Upload a contract to edit</h3><p className="mt-1 text-xs text-body-text">PDF, DOCX, or TXT, up to 10 MB. Text is extracted and sent to the CRM's configured AI provider for a review-only draft. Applying it creates a reflowed editable document; original pages, positioning, tables, and images are not edited in place and source layout is not preserved. Check every clause before sending.</p></div>
              <Input ref={importFileRef} type="file" accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" aria-label="Contract file" className="sr-only"
                onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; void uploadImport(file); }} />
              <Button type="button" variant="outline" disabled={isBusy || !canCreateContracts || Boolean(routeId && !canUpdateContracts)} onClick={() => importFileRef.current?.click()}>
                {importBusy ? <Icon name="refresh" size={15} className="fin-spin" /> : <Icon name="upload" size={15} />}{importBusy ? "Importing contract..." : "Choose PDF, DOCX, or TXT"}
              </Button>
              {importBusy && <div role="status" className="text-xs text-body-text">{importProgress < 99 ? `Uploading ${importProgress}%` : "Analyzing contract..."}</div>}
              {importError && <p role="alert" className="text-sm text-destructive">{importError}</p>}
              {importResult && <div aria-label="Imported contract review" className="space-y-4 border-t border-border pt-4">
                <div className="flex flex-wrap items-start justify-between gap-3"><div><h4 className="text-sm font-semibold">Review {importResult.sourceFileName}</h4><p className="mt-1 text-xs text-body-text">Check every clause and extracted field. The current document stays unchanged until you apply this draft.</p></div>
                  <div className="flex gap-2"><Button type="button" variant="outline" onClick={() => setImportResult(null)}>Discard import</Button><Button type="button" onClick={() => setImportConfirmOpen(true)}>Apply imported draft</Button></div>
                </div>
                {importResult.warnings.length > 0 && <div role="alert" className="fin-alert warn fin-alert-block"><p className="font-medium">Import review notes</p><ul className="mt-1 list-disc pl-5">{importResult.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></div>}
                {importedKindConflicts && <p role="status" className="text-xs text-warning">The imported agreement type differs from this linked contract. Its current type and CRM links will be kept.</p>}
                <dl className="grid gap-x-5 gap-y-2 text-sm sm:grid-cols-2">{([
                  ["Title", importedFields?.title], ["Agreement type", importedFields?.kind], ["Value", importedFields?.value],
                  ["Currency", importedFields?.currency], ["Start date", importedFields?.startDate], ["End date", importedFields?.endDate],
                ] as [string, string | number | undefined][]).filter(([, value]) => value !== undefined && value !== "").map(([label, value]) => <div key={label} className="min-w-0 border-b border-sunken py-2"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="break-words font-medium">{value}</dd></div>)}</dl>
                <div className="max-h-[32rem] overflow-auto border border-border"><ContractDocumentPreview design={importResult.design} fields={importPreviewFields} companyName={companyName} logoUrl={branding?.logoUrl || tenant?.logo} counterpartyLabel={draft.kind === "CONTRACTOR" ? "Contractor" : "Client"} showValue={draft.showValue} /></div>
              </div>}
            </div>
            <div className="space-y-2"><h3 className="text-sm font-semibold">Edit document</h3><ContractContinuousEditor design={design} onChange={changeDesign} /></div>
            {!draft.showValue && <p className="text-xs text-body-text">Amounts already written in the document remain part of its text until you remove them.</p>}
            </> : <div className="space-y-3 border-y border-border py-5">
              <div><h3 className="text-sm font-semibold">Upload the finished contract</h3>
                <p className="mt-1 text-xs text-body-text">PDF only, up to 10 MB. Its original pages and layout are preserved. The recipient and company owner will sign this same document in sequence.</p></div>
              <Input ref={readyFileRef} type="file" accept=".pdf,application/pdf" aria-label="Ready-made contract PDF" className="sr-only"
                onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; void uploadReadyPdf(file); }} />
              <Button type="button" variant="outline" disabled={isBusy || !canUpdateContracts} onClick={() => readyFileRef.current?.click()}>
                {importBusy ? <Icon name="refresh" size={15} className="fin-spin" /> : <Icon name="upload" size={15} />}
                {importBusy ? "Uploading PDF..." : uploadedPdf ? "Replace PDF" : "Choose ready PDF"}
              </Button>
              {importBusy && <p role="status" className="text-xs text-body-text">Uploading {importProgress}%</p>}
              {uploadedPdf && <p className="text-sm text-body-text">Current PDF: <strong>{uploadedPdf.fileName}</strong></p>}
              {uploadedPdf && <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2"><Label htmlFor="initials-recipient-name">Recipient full name *</Label><Input id="initials-recipient-name" value={recipientName} onChange={(event) => { setRecipientName(event.target.value); clearPdf(); }} placeholder="Recipient full name" /></div>
                <div className="space-y-2"><Label htmlFor="initials-recipient-email">Recipient email *</Label><Input id="initials-recipient-email" type="email" value={recipientEmail} onChange={(event) => { setRecipientEmail(event.target.value); clearPdf(); }} /></div>
                <div className="space-y-2"><Label htmlFor="initials-side">Footer side</Label><Select value={initialsSide} onValueChange={(value: "left" | "right") => { setInitialsSide(value); clearPdf(); }}><SelectTrigger id="initials-side"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="left">Left</SelectItem><SelectItem value="right">Right</SelectItem></SelectContent></Select></div>
                <p className="self-end text-xs text-body-text">The initials identify the intended recipient; they are not a signature. Review every page for footer overlap.</p>
              </div>}
              {importError && <p role="alert" className="text-sm text-destructive">{importError}</p>}
            </div>}
            <div className="xl:hidden">{preview}</div>
            <div className="flex gap-2 border-t border-border pt-5"><Button type="button" variant="outline" onClick={() => setStep("agreement")}>Back</Button><Button type="button" onClick={() => setStep("review")}>Review <Icon name="arrowRight" size={15} /></Button></div>
          </section>}
          {step === "review" && !loadingRecord && <section aria-labelledby="contract-review-heading" className="space-y-5">
            <div><h2 id="contract-review-heading" className="fin-sec-h">Review and send</h2></div>
            <dl className="divide-y divide-border border-y border-border text-sm">
              {[["Title", draft.title || "Not entered"], ...(draft.kind === "CONTRACTOR" ? [["Contractor", selectedContact?.label || "Not selected"]] : [["Company", selectedCompany?.label || "Not selected"], ["Contact", selectedContact?.label || "Not selected"], ["Deal", selectedDeal?.label || "Not linked"], ["Proposal", selectedProposal?.label || "Not linked"]]), ...(draft.showValue ? [["Value", draft.value.trim() ? money(draft.value, draft.currency) : "Not entered"]] : []), ["Dates", `${draft.startDate || "—"} to ${draft.endDate || "—"}`]].map(([label, value]) => <div key={label} className="flex justify-between gap-4 py-3"><dt className="text-muted-foreground">{label}</dt><dd className="max-w-[65%] break-words text-right font-medium">{value}</dd></div>)}
            </dl>
            {sendDesignError && <div role="alert" className="fin-alert warn">{sendDesignError}</div>}
            <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" onClick={() => setStep("document")}>{documentMode === "ready" ? "Change PDF" : "Edit document"}</Button><Button type="button" onClick={() => void generatePreview()} disabled={isBusy || prefillBlocked || Boolean(routeId && !record) || documentMode === "ready" && !uploadedPdf}>{busy === "preview" ? <Icon name="refresh" size={15} className="fin-spin" /> : <FileText className="mr-2 h-4 w-4" />}Save and preview PDF</Button></div>
            <div className="xl:hidden">{preview}</div>
            <div className="border-t border-border pt-5"><Button type="button" onClick={() => setSendOpen(true)} disabled={!canSend || isBusy} aria-describedby={sendBlockedReason ? "contract-send-blocked" : undefined}><Icon name="send" size={15} />Send for signature</Button>{sendBlockedReason && <p id="contract-send-blocked" className="mt-2 text-xs text-body-text">{sendBlockedReason}</p>}</div>
          </section>}
        </FinCard></main>
        <aside aria-label="Contract preview" className="fin-preview-rail">{preview}</aside>
      </div>
    </div>
    </FinPage>
    <Dialog open={sendOpen} onOpenChange={(open) => { if (!isBusy) setSendOpen(open); }}>
      <DialogContent className="max-h-[calc(100svh-2rem)] max-w-md overflow-y-auto rounded-md"><DialogHeader><DialogTitle>Send for signature</DialogTitle><DialogDescription>We email the customer or contractor first. After they sign, the company Owner receives a separate signing link.</DialogDescription></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2"><Label htmlFor="contract-recipient">Customer / Contractor email *</Label><Input id="contract-recipient" type="email" autoComplete="email" value={recipientEmail} onChange={(event) => { setRecipientEmail(event.target.value); requestIdRef.current = null; if (documentMode === "ready") clearPdf(); }} /></div>
          {documentMode === "ready" && !canSend && <p role="status" className="text-xs text-warning">Recipient changed. Return to Document, then save and preview the initialed PDF again.</p>}
          <div className="space-y-2"><Label htmlFor="contract-owner-email">Company Owner email *</Label><Input id="contract-owner-email" type="email" autoComplete="email" value={ownerEmail} onChange={(event) => { setOwnerEmail(event.target.value); requestIdRef.current = null; }} /><p className="text-xs text-muted-foreground">This address will receive the private company-signing link after the customer signs. Check it carefully.</p></div>
        </div>
        <DialogFooter><Button type="button" variant="outline" onClick={() => setSendOpen(false)} disabled={isBusy}>Cancel</Button><Button type="button" onClick={() => void deliver()} disabled={isBusy || !canSend || !recipientEmail.trim() || !ownerEmail.trim()}>{busy === "sending" ? <Icon name="refresh" size={15} className="fin-spin" /> : <Icon name="send" size={15} />}Send contract</Button></DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={confirmEditModeOpen} onOpenChange={setConfirmEditModeOpen}>
      <DialogContent className="max-w-md rounded-md">
        <DialogHeader><DialogTitle>Switch to Parse and edit?</DialogTitle><DialogDescription>The uploaded ready-made PDF will be removed from this contract. The next save will use the editable document instead.</DialogDescription></DialogHeader>
        <DialogFooter><Button type="button" variant="outline" onClick={() => setConfirmEditModeOpen(false)}>Keep ready PDF</Button><Button type="button" onClick={() => { setConfirmEditModeOpen(false); switchToEditMode(); }}>Remove PDF and edit</Button></DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={importConfirmOpen} onOpenChange={setImportConfirmOpen}>
      <DialogContent className="max-w-md rounded-md"><DialogHeader><DialogTitle>Replace current draft?</DialogTitle><DialogDescription>Applying the import will replace unsaved document sections and extracted contract details. Linked company, contact, deal, and proposal records will stay attached. The imported text must be reviewed and saved, then its PDF previewed before sending.</DialogDescription></DialogHeader>
        <DialogFooter><Button type="button" variant="outline" onClick={() => setImportConfirmOpen(false)}>Keep current draft</Button><Button type="button" onClick={applyImport}>Replace with import</Button></DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={contractorOpen} onOpenChange={(open) => { if (!contractorBusy) setContractorOpen(open); }}>
      <DialogContent className="max-w-md rounded-md"><DialogHeader><DialogTitle>Add contractor</DialogTitle><DialogDescription>Create a contact for the person who will sign this agreement.</DialogDescription></DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2"><div className="space-y-2"><Label htmlFor="contractor-first-name">First name *</Label><Input id="contractor-first-name" value={contractorDetails.firstName} onChange={(event) => setContractorDetails((current) => ({ ...current, firstName: event.target.value }))} /></div><div className="space-y-2"><Label htmlFor="contractor-last-name">Last name *</Label><Input id="contractor-last-name" value={contractorDetails.lastName} onChange={(event) => setContractorDetails((current) => ({ ...current, lastName: event.target.value }))} /></div></div>
        <div className="space-y-2"><Label htmlFor="contractor-email">Email *</Label><Input id="contractor-email" type="email" value={contractorDetails.email} onChange={(event) => setContractorDetails((current) => ({ ...current, email: event.target.value }))} /></div>
        <div className="space-y-2"><Label htmlFor="contractor-phone">Phone *</Label><Input id="contractor-phone" type="tel" value={contractorDetails.phone} onChange={(event) => setContractorDetails((current) => ({ ...current, phone: event.target.value }))} /></div>
        <DialogFooter><Button type="button" variant="outline" disabled={contractorBusy} onClick={() => setContractorOpen(false)}>Cancel</Button><Button type="button" disabled={contractorBusy} onClick={() => void createContractor()}>{contractorBusy && <Icon name="refresh" size={15} className="fin-spin" />}Add contractor</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
