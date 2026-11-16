import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams, Link } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  AlertCircle, Building2, CalendarClock, CheckCircle2, Download, Eye, FileSignature, FileText, Loader2, Mail, Plus, RefreshCw, Save, Search, Send, UserRound, XCircle, ChevronRight, ChevronDown, ChevronUp, Filter, Check, User, X, MoreHorizontal, Trash2
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  ContractEntity,
  ContractContactEntity,
  createContract,
  createInvoiceFromContract,
  declineContract,
  deleteContract,
  downloadContractPdf,
  getContractById,
  getContractContacts,
  getContracts,
  saveContractDocument,
  sendContract,
  updateContract,
} from "@/features/contracts";
import { getClients, type ClientEntity } from "@/features/clients/services/clients-service";
import { getDealById, getDeals, type ProjectEntity } from "@/features/projects/services/projects-service";
import { getQuoteById, getQuotes, type QuoteEntity } from "@/features/quotes/services/quotes-service";
import api from "@/lib/axios";
import { canAccessFeature } from "@/lib/access-control";
import { useCanPerformAction, useHasPermission } from "@/hooks/usePermissionAccess";

const today = () => new Date().toISOString().slice(0, 10);
const thirtyDays = () => new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);

function money(value: unknown, currency = "CAD") {
  return new Intl.NumberFormat("en-CA", { style: "currency", currency }).format(Number(value || 0));
}

function awaitingCompany(contract: ContractEntity) {
  return Boolean(contract.customerSignedAt || ["CUSTOMER_SIGNED", "OWNER_ISSUED", "OWNER_OPENED", "OWNER_VIEWED", "OWNER_PROCESSING"].includes(contract.signingStatus || ""));
}

function canSendContract(contract: ContractEntity) {
  return contract.status === "DRAFT" || (contract.status === "SENT" && !awaitingCompany(contract) && contract.signingStatus !== "PROCESSING");
}

function canRemindCompanySigner(contract: ContractEntity) {
  return contract.status === "SENT" && Boolean(contract.customerSignedAt && contract.ownerSigningEmailSentAt) && !contract.ownerSignedAt;
}

function statusBadge(contract: ContractEntity) {
  const normalized = contract.status.toUpperCase();
  if (normalized === "ACTIVE" || normalized === "COMPLETED") return <Badge className="bg-success hover:bg-success">{normalized === "ACTIVE" ? "Fully signed" : "Completed"}</Badge>;
  if (normalized === "SENT" && awaitingCompany(contract)) return <Badge className="bg-warning hover:bg-warning">{contract.ownerSigningEmailSentAt ? "Awaiting company" : "Company invite pending"}</Badge>;
  if (normalized === "SENT" && (contract.customerViewedAt || contract.signingStatus === "VIEWED")) return <Badge className="bg-info hover:bg-info">Viewed</Badge>;
  if (normalized === "SENT" && (contract.customerOpenedAt || contract.signingStatus === "OPENED")) return <Badge className="bg-info hover:bg-info">Opened</Badge>;
  if (normalized === "SENT") return <Badge className="bg-info hover:bg-info">Sent</Badge>;
  if (normalized === "CANCELLED") return <Badge variant="destructive">Declined</Badge>;
  if (normalized === "EXPIRED") return <Badge className="bg-warning hover:bg-warning">Expired</Badge>;
  return <Badge variant="outline">Draft</Badge>;
}

function contactName(contact?: ContractContactEntity | ContractEntity["contact"] | null) {
  if (!contact) return "";
  const firstName = "firstName" in contact ? contact.firstName : undefined;
  const lastName = "lastName" in contact ? contact.lastName : undefined;
  return contact.contactName || [firstName, lastName].filter(Boolean).join(" ").trim() || contact.email || "";
}

const getContractYear = (value?: string): number | null => {
  if (!value) return null;
  const calendarDate = value.match(/^(\d{4})/);
  if (calendarDate) return Number(calendarDate[1]);
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.getFullYear();
};

const StatCard = ({
  title,
  value,
  icon: Icon,
  color,
  prefix = "",
  suffix = "",
  delay = 0,
  sparklineData,
}: {
  title: string;
  value: string | number;
  icon: any;
  color: string;
  prefix?: string;
  suffix?: string;
  delay?: number;
  sparklineData?: number[];
}) => {
  const sparklinePath = useMemo(() => {
    const data = sparklineData || [];
    if (data.length < 2) return "";
    const max = Math.max(...data);
    const min = Math.min(...data);
    const range = max - min || 1;
    const width = 120;
    const height = 30;
    const step = width / (data.length - 1);
    return data
      .map((v, i) => {
        const x = i * step;
        const y = height - ((v - min) / range) * (height - 4) - 2;
        return `${i === 0 ? "M" : "L"} ${x} ${y}`;
      })
      .join(" ");
  }, [sparklineData]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay }}
      whileHover={{ y: -4 }}
      className="relative bg-card rounded-card p-[18px] border border-border hover:border-border hover:shadow-lg transition-all overflow-hidden group"
    >
      <div
        className="absolute -right-4 -top-4 w-20 h-20 rounded-full opacity-10 group-hover:opacity-20 transition-all"
        style={{ backgroundColor: color }}
      />

      <div className="relative flex items-start justify-between">
        <div>
          <p className="text-sm text-muted-foreground mb-1">{title}</p>
          <p className="text-xl sm:text-2xl font-bold text-foreground">
            {prefix}
            {typeof value === "number" ? value.toLocaleString() : value}
            {suffix}
          </p>
        </div>
        <div
          className="w-12 h-12 rounded-md flex items-center justify-center"
          style={{ backgroundColor: `${color}15` }}
        >
          <Icon size={22} style={{ color }} />
        </div>
      </div>

      {sparklinePath && (
        <div className="mt-3 -mx-1">
          <svg width="120" height="30" viewBox="0 0 120 30" className="w-full">
            <defs>
              <linearGradient id={`sparkGrad-${title.replace(/\s+/g, "")}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity="0.15" />
                <stop offset="100%" stopColor={color} stopOpacity="0" />
              </linearGradient>
            </defs>
            <path
              d={sparklinePath + ` L 120 30 L 0 30 Z`}
              fill={`url(#sparkGrad-${title.replace(/\s+/g, "")})`}
            />
            <path
              d={sparklinePath}
              fill="none"
              stroke={color}
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="opacity-60"
            />
          </svg>
        </div>
      )}
    </motion.div>
  );
};

type CompanyChoice = { id: string; clientName: string };
type DealChoice = { id: string; name: string; clientId?: string | null; clientName?: string | null; quoteId?: string | null };
type ProposalChoice = { id: string; quoteNumber: string; clientId?: string | null; clientName?: string | null; linkedProjectId?: string | null; total?: number; currency?: string; terms?: string | null };

function toDealChoice(deal: ProjectEntity): DealChoice {
  return { id: deal.id, name: deal.name, clientId: deal.client?.id, clientName: deal.client?.clientName, quoteId: deal.quoteId };
}

function toProposalChoice(proposal: QuoteEntity): ProposalChoice {
  return { id: proposal.id, quoteNumber: proposal.quoteNumber, clientId: proposal.client?.id, clientName: proposal.client?.clientName, linkedProjectId: proposal.linkedProjectId, total: proposal.total, currency: proposal.currency, terms: proposal.terms };
}

function contractFormValues(contract?: ContractEntity | null) {
  return {
    title: contract?.title || "",
    clientId: contract?.client?.id || contract?.clientId || "",
    contactId: contract?.contact?.id || contract?.contactId || "",
    projectId: contract?.projectId || "",
    quoteId: contract?.quoteId || "",
    value: contract?.value == null ? "" : String(contract.value),
    currency: contract?.currency || "CAD",
    startDate: contract?.startDate ? contract.startDate.slice(0, 10) : today(),
    endDate: contract?.endDate ? contract.endDate.slice(0, 10) : thirtyDays(),
    terms: contract?.terms || "",
    notes: contract?.notes || "",
    description: contract?.description || "",
  };
}

function ContractDialog({ contract, clients, contacts, onSaved, trigger, prefill, canViewDeals, canViewProposals }: {
  contract?: ContractEntity | null;
  clients: ClientEntity[];
  contacts: ContractContactEntity[];
  onSaved: () => void;
  trigger?: React.ReactNode;
  prefill?: { dealId?: string | null; quoteId?: string | null; proposalId?: string | null; autoOpen?: boolean };
  canViewDeals: boolean;
  canViewProposals: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(contractFormValues(contract));
  const activeDealId = useRef(form.projectId);
  const activeProposalId = useRef(form.quoteId);
  const [companySearch, setCompanySearch] = useState("");
  const [companyResults, setCompanyResults] = useState<ClientEntity[]>([]);
  const [selectedCompany, setSelectedCompany] = useState<CompanyChoice | null>(null);
  const [contactSearch, setContactSearch] = useState("");
  const [contactResults, setContactResults] = useState<ContractContactEntity[]>([]);
  const [deals, setDeals] = useState<DealChoice[]>([]);
  const [proposals, setProposals] = useState<ProposalChoice[]>([]);
  const [selectedDeal, setSelectedDeal] = useState<DealChoice | null>(null);
  const [selectedProposal, setSelectedProposal] = useState<ProposalChoice | null>(null);
  const [dealSearch, setDealSearch] = useState("");
  const [proposalSearch, setProposalSearch] = useState("");
  const [dealLookupError, setDealLookupError] = useState(false);
  const [proposalLookupError, setProposalLookupError] = useState(false);
  const [prefillLoading, setPrefillLoading] = useState(false);

  useEffect(() => {
    if (prefill?.autoOpen) setOpen(true);
  }, [prefill?.autoOpen]);

  useEffect(() => {
    if (!open) return;
    setForm(contractFormValues(contract));
    activeDealId.current = contract?.projectId || "";
    activeProposalId.current = contract?.quoteId || "";
    setSelectedCompany(contract?.client ? { id: contract.client.id, clientName: contract.client.clientName } : null);
    const linkedContract = contract as (ContractEntity & { project?: DealChoice | null; quote?: ProposalChoice | null }) | null | undefined;
    setSelectedDeal(linkedContract?.project ? { id: linkedContract.project.id, name: linkedContract.project.name, clientId: linkedContract.project.clientId, quoteId: linkedContract.project.quoteId } : null);
    setSelectedProposal(linkedContract?.quote ? { id: linkedContract.quote.id, quoteNumber: linkedContract.quote.quoteNumber, clientId: linkedContract.quote.clientId } : null);
    setDealSearch("");
    setProposalSearch("");
    setCompanySearch("");
    setContactSearch("");
  }, [contract, open]);

  useEffect(() => {
    setContactResults([]);
    setDeals([]);
    setProposals([]);
  }, [form.clientId]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void getClients({ search: companySearch.trim() || undefined, limit: 100 })
        .then((results) => { if (!cancelled) setCompanyResults(results); })
        .catch(() => { if (!cancelled) setCompanyResults([]); });
    }, 250);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [open, companySearch]);

  useEffect(() => {
    if (!open || !form.clientId) { setContactResults([]); return; }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void api.get('/contacts', { params: { companyId: form.clientId, search: contactSearch.trim() || undefined, limit: 100 } })
        .then((response) => { if (!cancelled) setContactResults(response.data?.data || []); })
        .catch(() => { if (!cancelled) setContactResults([]); });
    }, 250);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [open, form.clientId, contactSearch]);

  useEffect(() => {
    if (!open || !canViewDeals) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void getDeals({ limit: 100, search: dealSearch.trim() || undefined, clientId: form.clientId || undefined })
        .then((result) => { if (!cancelled) { setDeals(result.map(toDealChoice)); setDealLookupError(false); } })
        .catch(() => { if (!cancelled) { setDeals([]); setDealLookupError(true); } });
    }, 250);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [open, canViewDeals, dealSearch, form.clientId]);

  useEffect(() => {
    if (!open || !canViewProposals) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void getQuotes({ limit: 100, search: proposalSearch.trim() || undefined, clientId: form.clientId || undefined })
        .then((result) => { if (!cancelled) { setProposals(result.data.map(toProposalChoice)); setProposalLookupError(false); } })
        .catch(() => { if (!cancelled) { setProposals([]); setProposalLookupError(true); } });
    }, 250);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [open, canViewProposals, proposalSearch, form.clientId]);

  useEffect(() => {
    if (!open || contract || (!prefill?.dealId && !prefill?.quoteId && !prefill?.proposalId)) return;
    let cancelled = false;
    setPrefillLoading(true);
    const applyPrefill = async () => {
      try {
        let dealId = prefill.dealId || null;
        let quoteId = prefill.quoteId || null;
        if (!quoteId && prefill.proposalId && canViewProposals) {
          const response = await api.get(`/proposals/${encodeURIComponent(prefill.proposalId)}`);
          const proposal = response.data?.data || response.data;
          quoteId = proposal.quoteId || null;
          dealId = dealId || proposal.projectId || null;
        }
        const deal = dealId && canViewDeals ? toDealChoice(await getDealById(dealId)) : null;
        quoteId = quoteId || deal?.quoteId || null;
        const proposal = quoteId && canViewProposals ? toProposalChoice(await getQuoteById(quoteId)) : null;
        if (deal?.clientId && proposal?.clientId && deal.clientId !== proposal.clientId) {
          throw new Error("The Deal and Proposal belong to different companies.");
        }
        if (deal?.quoteId && proposal?.id && deal.quoteId !== proposal.id) {
          throw new Error("The Proposal does not belong to the selected Deal.");
        }
        if (deal && proposal?.linkedProjectId && proposal.linkedProjectId !== deal.id) {
          throw new Error("The Proposal does not belong to the selected Deal.");
        }
        if (cancelled) return;
        activeDealId.current = deal?.id || "";
        activeProposalId.current = proposal?.id || "";
        setSelectedDeal(deal);
        setSelectedProposal(proposal);
        const clientId = proposal?.clientId || deal?.clientId;
        const clientName = proposal?.clientName || deal?.clientName;
        if (clientId && clientName) setSelectedCompany({ id: clientId, clientName });
        setForm((current) => ({
          ...current,
          clientId: clientId || current.clientId,
          projectId: deal?.id || "",
          quoteId: proposal?.id || "",
          value: proposal?.total == null ? current.value : String(proposal.total),
          currency: proposal?.currency || current.currency,
          terms: proposal?.terms || current.terms,
        }));
      } catch (error: any) {
        if (!cancelled) toast.error(error?.response?.data?.message || error?.message || "Could not load linked sales records");
      } finally {
        if (!cancelled) setPrefillLoading(false);
      }
    };
    void applyPrefill();
    return () => { cancelled = true; };
  }, [open, contract, prefill?.dealId, prefill?.quoteId, prefill?.proposalId, canViewDeals, canViewProposals]);

  const loadedCompanies = companySearch.trim() ? companyResults : companyResults.length ? companyResults : clients;
  const companyChoices: CompanyChoice[] = loadedCompanies
    .filter((client): client is ClientEntity & { id: string; clientName: string } => typeof client.id === 'string' && Boolean(client.clientName))
    .map((client) => ({ id: client.id, clientName: client.clientName }));
  if (selectedCompany && !companyChoices.some((company) => company.id === selectedCompany.id)) companyChoices.unshift(selectedCompany);
  const selectedContact = contract?.contact && (contract.client?.id || contract.clientId) === form.clientId
    ? { ...contract.contact, companyId: form.clientId }
    : contacts.find((contact) => contact.id === form.contactId && contact.companyId === form.clientId);
  const visibleContacts = contactSearch.trim()
    ? [...contactResults]
    : contactResults.length ? [...contactResults] : contacts.filter((contact) => contact.companyId === form.clientId);
  if (selectedContact && !visibleContacts.some((contact) => contact.id === selectedContact.id)) visibleContacts.unshift(selectedContact);
  const dealChoices = selectedDeal && !deals.some((deal) => deal.id === selectedDeal.id) ? [selectedDeal, ...deals] : deals;
  const proposalChoices = selectedProposal && !proposals.some((proposal) => proposal.id === selectedProposal.id) ? [selectedProposal, ...proposals] : proposals;

  const selectDeal = (id: string) => {
    const deal = id === "none" ? null : dealChoices.find((item) => item.id === id) || null;
    activeDealId.current = deal?.id || "";
    setSelectedDeal(deal);
    if (deal?.clientId && deal.clientName) setSelectedCompany({ id: deal.clientId, clientName: deal.clientName });
    if (deal?.clientId && selectedProposal?.clientId && deal.clientId !== selectedProposal.clientId) {
      activeProposalId.current = "";
      setSelectedProposal(null);
    }
    if (canViewProposals && deal?.quoteId && deal.quoteId !== form.quoteId) activeProposalId.current = deal.quoteId;
    setForm((current) => ({
      ...current,
      projectId: deal?.id || "",
      clientId: deal?.clientId || current.clientId,
      contactId: deal?.clientId && deal.clientId !== current.clientId ? "" : current.contactId,
      quoteId: canViewProposals && deal?.quoteId && deal.quoteId !== current.quoteId
        ? deal.quoteId
        : deal?.clientId && selectedProposal?.clientId && deal.clientId !== selectedProposal.clientId ? "" : current.quoteId,
    }));
    if (deal?.quoteId && deal.quoteId !== form.quoteId && canViewProposals) {
      void getQuoteById(deal.quoteId)
        .then((quote) => {
          if (activeDealId.current === deal.id && activeProposalId.current === quote.id) setSelectedProposal(toProposalChoice(quote));
        })
        .catch(() => { if (activeDealId.current === deal.id) setSelectedProposal(null); });
    }
  };

  const selectProposal = (id: string) => {
    const proposal = id === "none" ? null : proposalChoices.find((item) => item.id === id) || null;
    activeProposalId.current = proposal?.id || "";
    setSelectedProposal(proposal);
    if (proposal?.clientId && proposal.clientName) setSelectedCompany({ id: proposal.clientId, clientName: proposal.clientName });
    const linkedDeal = proposal?.linkedProjectId ? dealChoices.find((deal) => deal.id === proposal.linkedProjectId) : null;
    if (linkedDeal) { activeDealId.current = linkedDeal.id; setSelectedDeal(linkedDeal); }
    else if (proposal?.clientId && selectedDeal?.clientId && proposal.clientId !== selectedDeal.clientId) { activeDealId.current = ""; setSelectedDeal(null); }
    if (proposal?.linkedProjectId && !linkedDeal && canViewDeals) {
      const previousDealId = activeDealId.current;
      void getDealById(proposal.linkedProjectId)
        .then((deal) => {
          if (activeProposalId.current !== proposal.id || activeDealId.current !== previousDealId) return;
          const choice = toDealChoice(deal);
          activeDealId.current = choice.id;
          setSelectedDeal(choice);
          setForm((current) => current.quoteId === proposal.id ? { ...current, projectId: choice.id } : current);
        })
        .catch(() => toast.error("Could not load the Proposal's linked Deal"));
    }
    setForm((current) => ({
      ...current,
      quoteId: proposal?.id || "",
      projectId: linkedDeal?.id || (selectedDeal && proposal && ((selectedDeal.quoteId && selectedDeal.quoteId !== proposal.id) || (selectedDeal.clientId && proposal.clientId && selectedDeal.clientId !== proposal.clientId)) ? "" : current.projectId),
      clientId: proposal?.clientId || current.clientId,
      contactId: proposal?.clientId && proposal.clientId !== current.clientId ? "" : current.contactId,
      value: !contract && proposal?.total != null ? String(proposal.total) : current.value,
      currency: !contract && proposal?.currency ? proposal.currency : current.currency,
      terms: !contract && !current.terms ? proposal?.terms || "" : current.terms,
    }));
  };

  const submit = async () => {
    if (!form.title.trim() || !form.clientId || form.value === "") {
      toast.error("Title, company, and value are required");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        title: form.title,
        clientId: form.clientId,
        contactId: form.contactId || null,
        projectId: form.projectId || null,
        quoteId: form.quoteId || null,
        value: Number(form.value),
        currency: form.currency || "CAD",
        startDate: form.startDate,
        endDate: form.endDate,
        terms: form.terms || null,
        notes: form.notes || null,
        description: form.description || null,
      };
      if (contract) await updateContract(contract.id, payload);
      else await createContract(payload);
      toast.success(contract ? "Contract updated" : "Contract created");
      setOpen(false);
      onSaved();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Could not save contract");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ? trigger : (contract ? <Button size="sm" variant="outline">Edit</Button> : <Button><Plus className="mr-2 h-4 w-4" />Create Contract</Button>)}
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100svh-2rem)] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{contract ? "Edit Contract" : "Create Contract"}</DialogTitle>
          <DialogDescription>Link the contract to a company, Deal, and Proposal.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2"><Label>Title</Label><Input value={form.title} onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))} /></div>
          <div className="space-y-2"><Label htmlFor="contract-company-search">Company</Label><Input id="contract-company-search" value={companySearch} onChange={(event) => { setCompanyResults([]); setCompanySearch(event.target.value); }} placeholder="Search companies" /><Select value={form.clientId} onValueChange={(value) => { activeDealId.current = ""; activeProposalId.current = ""; setSelectedCompany(companyChoices.find((company) => company.id === value) || null); setSelectedDeal(null); setSelectedProposal(null); setForm((p) => ({ ...p, clientId: value, contactId: "", projectId: "", quoteId: "" })); }}><SelectTrigger><SelectValue placeholder="Select company" /></SelectTrigger><SelectContent>{companyChoices.map((client) => <SelectItem key={client.id} value={client.id}>{client.clientName}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-2"><Label htmlFor="contract-contact-search">Primary Contact</Label><Input id="contract-contact-search" value={contactSearch} onChange={(event) => { setContactResults([]); setContactSearch(event.target.value); }} placeholder="Search contacts" disabled={!form.clientId} /><Select value={form.contactId || "none"} onValueChange={(value) => setForm((p) => ({ ...p, contactId: value === "none" ? "" : value }))} disabled={!form.clientId}><SelectTrigger><SelectValue placeholder="Select contact" /></SelectTrigger><SelectContent><SelectItem value="none">No contact</SelectItem>{visibleContacts.map((contact) => <SelectItem key={contact.id} value={contact.id}>{contactName(contact)}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-2"><Label htmlFor="contract-deal-search">Deal</Label><Input id="contract-deal-search" value={dealSearch} onChange={(event) => { setDeals([]); setDealSearch(event.target.value); }} placeholder="Search deals" disabled={!canViewDeals} /><Select value={form.projectId || "none"} onValueChange={selectDeal} disabled={!canViewDeals}><SelectTrigger><SelectValue placeholder="Select deal" /></SelectTrigger><SelectContent><SelectItem value="none">No deal</SelectItem>{dealChoices.map((deal) => <SelectItem key={deal.id} value={deal.id}>{deal.name}</SelectItem>)}</SelectContent></Select>{dealLookupError && <p className="text-xs text-destructive">Deals could not be loaded.</p>}{!canViewDeals && <p className="text-xs text-muted-foreground">Deal viewing permission is required to link a deal.</p>}</div>
          <div className="space-y-2"><Label htmlFor="contract-proposal-search">Proposal</Label><Input id="contract-proposal-search" value={proposalSearch} onChange={(event) => { setProposals([]); setProposalSearch(event.target.value); }} placeholder="Search proposals" disabled={!canViewProposals} /><Select value={form.quoteId || "none"} onValueChange={selectProposal} disabled={!canViewProposals}><SelectTrigger><SelectValue placeholder="Select proposal" /></SelectTrigger><SelectContent><SelectItem value="none">No proposal</SelectItem>{proposalChoices.map((proposal) => <SelectItem key={proposal.id} value={proposal.id}>{proposal.quoteNumber}</SelectItem>)}</SelectContent></Select>{proposalLookupError && <p className="text-xs text-destructive">Proposals could not be loaded.</p>}{!canViewProposals && <p className="text-xs text-muted-foreground">Proposal viewing permission is required to link a proposal.</p>}</div>
          <div className="space-y-2"><Label>Value</Label><Input type="number" min="0" value={form.value} onChange={(e) => setForm((p) => ({ ...p, value: e.target.value }))} /></div>
          <div className="space-y-2"><Label>Start Date</Label><Input type="date" value={form.startDate} onChange={(e) => setForm((p) => ({ ...p, startDate: e.target.value }))} /></div>
          <div className="space-y-2"><Label>End Date</Label><Input type="date" value={form.endDate} onChange={(e) => setForm((p) => ({ ...p, endDate: e.target.value }))} /></div>
          <div className="space-y-2 sm:col-span-2"><Label>Terms</Label><Textarea value={form.terms} onChange={(e) => setForm((p) => ({ ...p, terms: e.target.value }))} /></div>
          <div className="space-y-2 sm:col-span-2"><Label>Scope and deliverables</Label><Textarea value={form.description} onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))} /></div>
          <div className="space-y-2 sm:col-span-2"><Label>Notes</Label><Textarea value={form.notes} onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))} /></div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button onClick={submit} disabled={saving || prefillLoading} style={{ background: "hsl(var(--brand-active))", color: "hsl(var(--primary-foreground))" }}>{saving ? "Saving..." : prefillLoading ? "Loading links..." : "Save Contract"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DetailRow({ label, value }: { label: string; value?: string | number | null }) {
  return (
    <div className="rounded-md bg-background p-3">
      <p className="text-xs font-medium uppercase text-muted-foreground">{label}</p>
      <p className="mt-1 text-sm font-medium text-foreground break-words">{value || "-"}</p>
    </div>
  );
}

function ContractDetailDialog({
  contract,
  onClose,
  onDownload,
  onViewPdf,
  onAction,
  onDecline,
  onCreateInvoice,
  onSend,
  onRemindOwner,
  remindingOwner,
  onDelete,
  canUpdate,
  canDelete,
  canCreateInvoice,
  canViewDeals,
  canViewProposals,
  canViewDocuments,
  canViewContacts,
}: {
  contract: ContractEntity | null;
  onClose: () => void;
  onDownload: (contract: ContractEntity) => void;
  onViewPdf: (contract: ContractEntity) => void;
  onAction: (label: string, action: () => Promise<unknown>) => void;
  onDecline: (contract: ContractEntity) => void;
  onCreateInvoice: (contract: ContractEntity) => void;
  onSend: (contract: ContractEntity) => void;
  onRemindOwner: (contract: ContractEntity) => void;
  remindingOwner: boolean;
  onDelete: (contract: ContractEntity) => void;
  canUpdate: boolean;
  canDelete: boolean;
  canCreateInvoice: boolean;
  canViewDeals: boolean;
  canViewProposals: boolean;
  canViewDocuments: boolean;
  canViewContacts: boolean;
}) {
  if (!contract) return null;
  const docsUrl = `/documents?linkedEntityType=Contract&linkedEntityId=${encodeURIComponent(contract.id)}`;
  const dealUrl = contract.projectId ? `/deals?dealId=${encodeURIComponent(contract.projectId)}` : "";
  const proposalUrl = contract.quoteId ? `/proposals?quoteId=${encodeURIComponent(contract.quoteId)}` : "";

  return (
    <Dialog open={Boolean(contract)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="grid h-[calc(100svh-1rem)] w-[calc(100vw-1rem)] max-w-4xl grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden rounded-xl p-0 sm:h-auto sm:max-h-[calc(100svh-2rem)] sm:w-[calc(100vw-2rem)] sm:rounded-2xl">
        <DialogHeader className="shrink-0 border-b border-border bg-card px-4 py-4 pr-12 text-left sm:px-6 sm:py-5 sm:pr-14">
          <DialogTitle className="flex min-w-0 flex-wrap items-center gap-2 text-base sm:gap-3 sm:text-lg">
            <span className="min-w-0 break-all sm:break-normal">{contract.contractNumber}</span>
            {statusBadge(contract)}
          </DialogTitle>
          <DialogDescription className="break-words pr-2">{contract.title}</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain bg-background px-4 py-4 sm:space-y-5 sm:px-6 sm:py-5">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {contract.kind === "CONTRACTOR" ? <DetailRow label="Contractor" value={contactName(contract.contact)} /> : <><DetailRow label="Company" value={contract.client?.clientName} /><DetailRow label="Contact" value={contactName(contract.contact)} /></>}
            {contract.showValue !== false && <DetailRow label="Value" value={money(contract.value, contract.currency)} />}
            <DetailRow label="Fully signed at" value={contract.signedAt ? new Date(contract.signedAt).toLocaleDateString() : awaitingCompany(contract) ? contract.ownerSigningEmailSentAt ? "Awaiting company" : "Company invite pending" : "Pending signatures"} />
            {contract.signerName && <DetailRow label="Customer signer" value={contract.signerName} />}
            {contract.ownerSignerName && <DetailRow label="Company signer" value={contract.ownerSignerName} />}
            {contract.declinedAt && <DetailRow label="Declined at" value={new Date(contract.declinedAt).toLocaleString()} />}
            {contract.declinedByRole && <DetailRow label="Declined by" value={contract.declinedByRole === "OWNER" ? "Company signer" : contract.declinedByRole === "CUSTOMER" ? "Customer" : "Team member"} />}
          </div>
          {contract.declineReason && <p className="border-l-2 border-destructive pl-3 text-sm text-muted-foreground">Reason: {contract.declineReason}</p>}

          {(["SENT", "ACTIVE", "COMPLETED"].includes(contract.status) || (contract.status === "CANCELLED" && Boolean(contract.customerSignedAt))) && <section aria-label="Signing progress" className="border-b border-border pb-4">
            <h3 className="mb-3 text-sm font-semibold text-foreground">Signing progress</h3>
            <ol className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
              {([
                ["Sent", contract.signingEmailSentAt, true],
                ["Customer opened", contract.customerOpenedAt, Boolean(contract.customerOpenedAt || contract.customerViewedAt || awaitingCompany(contract) || contract.signedAt || ["OPENED", "VIEWED", "PROCESSING"].includes(contract.signingStatus || ""))],
                ["Customer viewed PDF", contract.customerViewedAt, Boolean(contract.customerViewedAt || awaitingCompany(contract) || contract.signedAt || contract.signingStatus === "VIEWED")],
                ["Customer signed", contract.customerSignedAt, Boolean(awaitingCompany(contract) || contract.signedAt)],
                ["Company opened", contract.ownerOpenedAt, Boolean(contract.ownerOpenedAt || contract.ownerViewedAt || contract.signedAt || ["OWNER_OPENED", "OWNER_VIEWED", "OWNER_PROCESSING"].includes(contract.signingStatus || ""))],
                ["Company viewed PDF", contract.ownerViewedAt, Boolean(contract.ownerViewedAt || contract.signedAt || ["OWNER_VIEWED", "OWNER_PROCESSING"].includes(contract.signingStatus || ""))],
                ["Company signed", contract.ownerSignedAt || contract.signedAt, Boolean(contract.ownerSignedAt || contract.signedAt)],
              ] as const).map(([label, at, complete], index) => {
                return <li key={label} className="flex items-start gap-2"><span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs ${complete ? "bg-success text-success-foreground" : "border border-border text-muted-foreground"}`}>{complete ? <Check className="h-3 w-3" /> : index + 1}</span><span className={complete ? "font-medium text-foreground" : "text-muted-foreground"}>{label}{at && <span className="block text-xs font-normal text-muted-foreground">{new Date(at).toLocaleString()}</span>}</span></li>;
              })}
            </ol>
          </section>}

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-md border bg-card p-4">
              <h3 className="mb-3 flex items-center gap-2 font-semibold text-foreground"><Building2 className="h-4 w-4 text-brand-active" />Relationships</h3>
              <div className="space-y-2 text-sm">
                {contract.kind === "CONTRACTOR" && contract.contactId && <div className="flex min-h-9 items-center justify-between gap-3"><span className="text-muted-foreground">Contractor contact</span>{canViewContacts ? <Button size="sm" variant="ghost" className="min-w-0 text-brand-active" asChild><Link to={`/contacts?contactId=${encodeURIComponent(contract.contactId)}`}>Open contact</Link></Button> : <span>{contactName(contract.contact)}</span>}</div>}
                {contract.kind !== "CONTRACTOR" && <>
                  <div className="flex min-h-9 items-center justify-between gap-3"><span className="text-muted-foreground">Proposal</span>{proposalUrl && canViewProposals ? <Button size="sm" variant="ghost" className="min-w-0 text-brand-active" asChild><Link to={proposalUrl}>{(contract as ContractEntity & { quote?: ProposalChoice | null }).quote?.quoteNumber || "Open Proposal"}</Link></Button> : <span>{proposalUrl ? "Linked" : "-"}</span>}</div>
                  <div className="flex min-h-9 items-center justify-between gap-3"><span className="text-muted-foreground">Deal</span>{dealUrl && canViewDeals ? <Button size="sm" variant="ghost" className="min-w-0 text-brand-active" asChild><Link to={dealUrl}>{(contract as ContractEntity & { project?: DealChoice | null }).project?.name || "Open Deal"}</Link></Button> : <span>{dealUrl ? "Linked" : "-"}</span>}</div>
                </>}
                <div className="flex min-h-9 items-center justify-between gap-3"><span className="text-muted-foreground">Documents</span>{canViewDocuments ? <Button size="sm" variant="ghost" className="shrink-0 text-brand-active" asChild><Link to={docsUrl}>Open</Link></Button> : <Button size="sm" variant="ghost" className="shrink-0 text-brand-active" onClick={() => onViewPdf(contract)}>View PDF</Button>}</div>
                {contract.signedFileId && <div className="flex min-h-9 items-center justify-between gap-3"><span className="text-muted-foreground">Signed copy</span><Button size="sm" variant="ghost" className="shrink-0 text-brand-active" onClick={() => onViewPdf(contract)}>View document</Button></div>}
              </div>
            </section>

            <section className="rounded-md border bg-card p-4">
              <h3 className="mb-3 flex items-center gap-2 font-semibold text-foreground"><CalendarClock className="h-4 w-4 text-brand-active" />Lifecycle</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <DetailRow label="Start Date" value={new Date(contract.startDate).toLocaleDateString()} />
                <DetailRow label="End Date" value={new Date(contract.endDate).toLocaleDateString()} />
                <DetailRow label="Created" value={new Date(contract.createdAt).toLocaleDateString()} />
                <DetailRow label="Updated" value={new Date(contract.updatedAt).toLocaleDateString()} />
              </div>
            </section>
          </div>

          {(contract.terms || contract.notes || contract.description) && (
            <section className="rounded-md border bg-card p-4">
              <h3 className="mb-3 font-semibold text-foreground">Terms, Notes, and Scope</h3>
              <div className="space-y-3 break-words text-sm text-muted-foreground">
                {contract.description && <p className="whitespace-pre-wrap">{contract.description}</p>}
                {contract.terms && <p className="whitespace-pre-wrap">{contract.terms}</p>}
                {contract.notes && <p className="whitespace-pre-wrap">{contract.notes}</p>}
              </div>
            </section>
          )}
        </div>

        <DialogFooter className="max-h-[42svh] shrink-0 overflow-y-auto border-t border-border bg-card px-4 py-3 sm:max-h-none sm:flex-row sm:flex-wrap sm:justify-end sm:gap-2 sm:space-x-0 sm:px-6 sm:py-4">
          {canUpdate && canSendContract(contract) && <Button className="w-full sm:w-auto" onClick={() => onSend(contract)} style={{ background: "hsl(var(--brand-active))" }}><Send className="mr-2 h-4 w-4" />{contract.status === "SENT" ? "Resend" : "Send"}</Button>}
          {canUpdate && canRemindCompanySigner(contract) && <Button className="w-full sm:w-auto" variant="outline" disabled={remindingOwner} onClick={() => onRemindOwner(contract)}>{remindingOwner ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Mail className="mr-2 h-4 w-4" />}Remind company signer</Button>}
          {canUpdate && contract.status === "SENT" && <Button className="w-full sm:w-auto" variant="outline" onClick={() => onDecline(contract)}><XCircle className="mr-2 h-4 w-4" />Decline</Button>}
          <Button className="w-full sm:w-auto" variant="outline" onClick={() => onDownload(contract)}><Download className="mr-2 h-4 w-4" />{contract.signedFileId ? "Download signed PDF" : contract.status === "CANCELLED" && contract.customerSignedAt ? "Download customer-signed PDF" : "Download PDF"}</Button>
          {contract.signedFileId ? <span className="flex min-h-9 items-center text-sm text-muted-foreground">Signed copy saved to Documents</span> : canUpdate && <Button className="w-full sm:w-auto" variant="outline" onClick={() => onAction("Contract saved to Documents", () => saveContractDocument(contract.id, "sent"))}><Save className="mr-2 h-4 w-4" />Save to Documents</Button>}
          {canCreateInvoice && contract.kind !== "CONTRACTOR" && contract.showValue !== false && <Button className="w-full sm:w-auto" variant="outline" onClick={() => onCreateInvoice(contract)}><FileText className="mr-2 h-4 w-4" />Create Invoice</Button>}
          {canDelete && contract.status === "DRAFT" && <Button variant="outline" className="w-full border-destructive text-destructive hover:bg-destructive hover:text-destructive sm:w-auto" onClick={() => onDelete(contract)}><Trash2 className="mr-2 h-4 w-4" />Delete</Button>}
          {canDelete && contract.status !== "DRAFT" && <span className="flex min-h-9 items-center text-sm text-muted-foreground">Sent and signed contracts are retained</span>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ContractPdfPreviewDialog({ contract, onClose, onDownload }: {
  contract: ContractEntity | null;
  onClose: () => void;
  onDownload: (contract: ContractEntity) => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!contract) return;
    let cancelled = false;
    let objectUrl: string | null = null;
    setUrl(null);
    setError(false);
    void downloadContractPdf(contract.id).then((blob) => {
      objectUrl = URL.createObjectURL(blob);
      if (cancelled) URL.revokeObjectURL(objectUrl);
      else setUrl(objectUrl);
    }).catch(() => {
      if (!cancelled) setError(true);
    });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [contract?.id]);

  return <Dialog open={Boolean(contract)} onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="grid h-[calc(100svh-1rem)] w-[calc(100vw-1rem)] max-w-5xl grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 sm:h-[calc(100svh-2rem)] sm:w-[calc(100vw-2rem)]">
      <DialogHeader className="border-b px-4 py-4 pr-12 text-left sm:px-6">
        <DialogTitle>{contract?.signedFileId ? "Signed contract" : "Contract PDF"} {contract?.contractNumber}</DialogTitle>
        <DialogDescription>{contract?.title}</DialogDescription>
      </DialogHeader>
      {url ? <iframe title={`Contract ${contract?.contractNumber} PDF`} src={url} sandbox="" className="h-full w-full border-0 bg-card" />
        : <div className="flex items-center justify-center px-4 text-center text-sm text-muted-foreground">{error ? "PDF preview is unavailable. Try downloading the contract." : "Loading PDF..."}</div>}
      <DialogFooter className="border-t px-4 py-3 sm:px-6">
        <Button variant="outline" onClick={onClose}>Close</Button>
        {contract && <Button variant="outline" onClick={() => onDownload(contract)}><Download className="mr-2 h-4 w-4" />Download PDF</Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

function SendContractDialog({
  contract,
  onClose,
  onSent,
}: {
  contract: ContractEntity | null;
  onClose: () => void;
  onSent: () => void;
}) {
  const [email, setEmail] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [isSending, setIsSending] = useState(false);
  const requestIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!contract) return;
    requestIdRef.current = null;
    setEmail(contract.signingRecipientEmail || contract.contact?.email || contract.client?.primaryEmail || "");
    setOwnerEmail(contract.ownerSignerEmail || "");
  }, [contract?.id]);

  const handleSend = async () => {
    if (!contract || !email.trim() || !ownerEmail.trim()) return;
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailPattern.test(email.trim()) || !emailPattern.test(ownerEmail.trim())) {
      toast.error("Enter valid contractor and company Owner email addresses.");
      return;
    }
    if (email.trim().toLowerCase() === ownerEmail.trim().toLowerCase()) {
      toast.error("Contractor and company Owner must use different email addresses.");
      return;
    }
    setIsSending(true);
    try {
      requestIdRef.current ||= crypto.randomUUID();
      await sendContract(contract.id, email.trim(), ownerEmail.trim(), requestIdRef.current);
      toast.success(`Contract email accepted for delivery to ${email.trim()}`);
      onSent();
      onClose();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Could not send contract email");
    } finally {
      setIsSending(false);
    }
  };

  return (
    <Dialog open={Boolean(contract)} onOpenChange={(open) => { if (!open && !isSending) onClose(); }}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto p-0 rounded-md sm:max-w-[450px]">
        <div className="p-6 border-b border-border bg-success/10">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-foreground">{contract?.status === "SENT" ? "Resend Contract" : "Send Contract"}</DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Email the contractor first. The company Owner gets a signing link after the contractor signs.
            </DialogDescription>
          </DialogHeader>
        </div>
        <div className="p-6 space-y-5">
          <div className="p-4 bg-background rounded-md flex items-center gap-4">
            <div className="w-12 h-12 rounded-md bg-brand-active/10 flex items-center justify-center">
              <FileSignature size={24} className="text-brand-active" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-semibold text-foreground truncate">{contract?.contractNumber}</p>
              <p className="text-sm text-muted-foreground truncate">{contract?.client?.clientName || contactName(contract?.contact) || contract?.title}</p>
            </div>
            {contract?.showValue !== false && <p className="text-base font-bold text-brand-active">{money(contract?.value, contract?.currency)}</p>}
          </div>
          <div className="space-y-2">
            <label htmlFor="contract-recipient-email" className="text-sm font-medium text-muted-foreground">
              Customer / Contractor Email <span className="text-destructive">*</span>
            </label>
            <div className="relative">
              <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="contract-recipient-email"
                type="email"
                value={email}
                onChange={(event) => { requestIdRef.current = null; setEmail(event.target.value); }}
                placeholder="client@example.com"
                className="h-11 pl-10 rounded-md border-border focus:border-brand-active focus:ring-2 focus:ring-brand-active/20"
              />
            </div>
          </div>
          <div className="space-y-2">
            <label htmlFor="contract-owner-email" className="text-sm font-medium text-muted-foreground">Company Owner Email <span className="text-destructive">*</span></label>
            <Input id="contract-owner-email" type="email" autoComplete="email" value={ownerEmail}
              onChange={(event) => { requestIdRef.current = null; setOwnerEmail(event.target.value); }}
              placeholder="owner@example.com" className="h-11 rounded-md border-border focus:border-brand-active focus:ring-2 focus:ring-brand-active/20" />
            <p className="text-xs text-muted-foreground">This address will receive the private company-signing link after the customer signs. Check it carefully.</p>
          </div>
          {contract?.status === "SENT" && contract.signingEmailSentAt && (
            <p className="text-xs text-muted-foreground">Last sent {new Date(contract.signingEmailSentAt).toLocaleString()}</p>
          )}
          <div className="flex items-start gap-3 p-3 bg-info rounded-md">
            <AlertCircle size={18} className="text-info mt-0.5" />
            <p className="text-xs text-info">
              The contractor receives the PDF and a 14-day signing link. The Owner receives a separate link only after the contractor signs.
            </p>
          </div>
        </div>
        <DialogFooter className="p-6 pt-0 gap-3">
          <Button variant="outline" onClick={onClose} disabled={isSending} className="rounded-md">Cancel</Button>
          <Button onClick={handleSend} disabled={isSending || !email.trim() || !ownerEmail.trim()} className="bg-brand-active hover:bg-brand-active/90 text-primary-foreground rounded-md">
            {isSending ? <Loader2 size={16} className="animate-spin mr-2" /> : <Send size={16} className="mr-2" />}
            {contract?.status === "SENT" ? "Resend Contract" : "Send Contract"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function ContractsPage() {
  const navigate = useNavigate();
  const { id: pathContractId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const canCreate = useCanPerformAction("contracts", "create");
  const canUpdate = useCanPerformAction("contracts", "update");
  const canDelete = useCanPerformAction("contracts", "delete");
  const canCreateInvoice = useHasPermission("invoices.create");
  const canViewDeals = useCanPerformAction("projects", "view");
  const canViewProposals = useCanPerformAction("quotes", "view");
  const canViewDocuments = useCanPerformAction("files", "view") && canAccessFeature("files");
  const canViewContacts = useCanPerformAction("contacts", "view") && canAccessFeature("clients");
  const [contracts, setContracts] = useState<ContractEntity[]>([]);
  const [clients, setClients] = useState<ClientEntity[]>([]);
  const [contacts, setContacts] = useState<ContractContactEntity[]>([]);
  const [selectedContract, setSelectedContract] = useState<ContractEntity | null>(null);
  const [previewContract, setPreviewContract] = useState<ContractEntity | null>(null);
  const [contractToSend, setContractToSend] = useState<ContractEntity | null>(null);
  const [remindingOwnerId, setRemindingOwnerId] = useState<string | null>(null);
  const ownerReminderRequestIds = useRef(new Map<string, string>());
  const [contractToDelete, setContractToDelete] = useState<ContractEntity | null>(null);
  const [contractToDecline, setContractToDecline] = useState<ContractEntity | null>(null);
  const [declineReason, setDeclineReason] = useState("");
  const [declining, setDeclining] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [detailError, setDetailError] = useState(false);

  useEffect(() => {
    if (searchParams.get("create") !== "1" || !canCreate) return;
    const prefill = new URLSearchParams();
    for (const key of ["dealId", "quoteId", "proposalId"]) {
      const value = searchParams.get(key);
      if (value) prefill.set(key, value);
    }
    navigate(`/contracts/new${prefill.size ? `?${prefill.toString()}` : ""}`, { replace: true });
  }, [canCreate, navigate, searchParams]);

  // Filters
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [nameFilter, setNameFilter] = useState("ALL");
  const [yearFilter, setYearFilter] = useState("ALL");
  const [activeTab, setActiveTab] = useState("all");
  const [sortBy, setSortBy] = useState<"date" | "value" | "name">("date");
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");

  const load = async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const [contractResult, clientResult, contactResult] = await Promise.all([
        getContracts(),
        getClients().catch((error) => {
          console.warn("Could not load companies for contracts", error);
          return [];
        }),
        getContractContacts().catch((error) => {
          console.warn("Could not load contacts for contracts", error);
          return [];
        }),
      ]);
      setContracts(contractResult.data);
      setClients(Array.isArray(clientResult) ? clientResult : []);
      setContacts(contactResult);
    } catch (error: any) {
      setLoadError(true);
      toast.error(error?.response?.data?.message || "Could not load contracts");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  useEffect(() => {
    const contractId = pathContractId || searchParams.get("contractId");
    if (!contractId || loading) return;
    let cancelled = false;
    setDetailError(false);
    const contract = contracts.find((item) => item.id === contractId);
    if (contract) {
      setSelectedContract(contract);
    } else {
      setSelectedContract(null);
      void getContractById(contractId)
        .then((record) => { if (!cancelled) setSelectedContract(record); })
        .catch(() => { if (!cancelled) setDetailError(true); });
    }
    return () => { cancelled = true; };
  }, [contracts, loading, pathContractId, searchParams]);

  // Derived filter options
  const uniqueClientNames = useMemo(() => {
    const names = new Set<string>();
    contracts.forEach((c) => {
      const name = c.client?.clientName;
      if (name) names.add(name);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [contracts]);

  const uniqueYears = useMemo(() => {
    const years = new Set<number>();
    contracts.forEach((c) => {
      const year = getContractYear(c.startDate);
      if (year) years.add(year);
    });
    return Array.from(years).sort((a, b) => b - a);
  }, [contracts]);

  // 1. Base Filtered Contracts (respects all dropdown filters)
  const baseFilteredContracts = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return contracts.filter((contract) => {
      const status = contract.status.toUpperCase();

      // Status dropdown filter
      if (statusFilter !== "ALL" && status !== statusFilter) return false;

      // Name filter
      if (nameFilter !== "ALL") {
        if (contract.client?.clientName !== nameFilter) return false;
      }

      // Year filter
      if (yearFilter !== "ALL") {
        const year = getContractYear(contract.startDate);
        if (!year || String(year) !== yearFilter) return false;
      }

      // Search filter
      if (needle) {
        return [
          contract.contractNumber,
          contract.title,
          contract.client?.clientName,
          contactName(contract.contact),
        ].some((value) => String(value || "").toLowerCase().includes(needle));
      }

      return true;
    });
  }, [contracts, search, statusFilter, nameFilter, yearFilter]);

  // Stats calculation (based on baseFilteredContracts)
  const sentCount = baseFilteredContracts.filter((c) => c.status === "SENT").length;
  const signedCount = baseFilteredContracts.filter((c) => c.status === "ACTIVE").length;
  const draftCount = baseFilteredContracts.filter((c) => c.status === "DRAFT").length;
  const otherCount = baseFilteredContracts.filter((c) => ["CANCELLED", "EXPIRED", "COMPLETED"].includes(c.status)).length;
  const pipelineValue = baseFilteredContracts.reduce((sum, c) => sum + (c.showValue === false ? 0 : Number(c.value || 0)), 0);

  // 2. Tab Filter & Sorting (for the table)
  const filteredContracts = useMemo(() => {
    const result = baseFilteredContracts.filter((contract) => {
      const status = contract.status.toUpperCase();
      if (activeTab === "signed" && status !== "ACTIVE") return false;
      if (activeTab === "sent" && status !== "SENT") return false;
      if (activeTab === "draft" && status !== "DRAFT") return false;
      if (activeTab === "other" && !["CANCELLED", "EXPIRED", "COMPLETED"].includes(status)) return false;
      return true;
    });

    result.sort((a, b) => {
      let comparison = 0;
      if (sortBy === "date") {
        comparison = new Date(a.startDate || 0).getTime() - new Date(b.startDate || 0).getTime();
      } else if (sortBy === "value") {
        comparison = Number(a.value || 0) - Number(b.value || 0);
      } else if (sortBy === "name") {
        comparison = String(a.client?.clientName || contactName(a.contact) || "").localeCompare(String(b.client?.clientName || contactName(b.contact) || ""));
      }
      return sortOrder === "asc" ? comparison : -comparison;
    });

    return result;
  }, [baseFilteredContracts, activeTab, sortBy, sortOrder]);

  const hasActiveFilters = Boolean(search) || statusFilter !== "ALL" || nameFilter !== "ALL" || yearFilter !== "ALL";

  const clearAllFilters = () => {
    setSearch("");
    setStatusFilter("ALL");
    setNameFilter("ALL");
    setYearFilter("ALL");
  };

  const downloadPdf = async (contract: ContractEntity) => {
    try {
      const blob = await downloadContractPdf(contract.id);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${contract.contractNumber || "contract"}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Could not download PDF");
    }
  };

  const runAction = async (label: string, action: () => Promise<unknown>) => {
    try {
      const result = await action();
      toast.success(label);
      await load();
      return result;
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Action failed");
      return undefined;
    }
  };

  const confirmDecline = async () => {
    if (!contractToDecline || declining) return;
    setDeclining(true);
    try {
      const updated = await declineContract(contractToDecline.id, declineReason.trim());
      toast.success("Contract declined");
      setContractToDecline(null);
      setDeclineReason("");
      if (selectedContract?.id === updated.id) setSelectedContract(updated);
      await load();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Could not decline contract");
    } finally {
      setDeclining(false);
    }
  };

  const remindCompanySigner = async (contract: ContractEntity) => {
    if (!canUpdate || !canRemindCompanySigner(contract) || remindingOwnerId) return;
    const requestId = ownerReminderRequestIds.current.get(contract.id) || crypto.randomUUID();
    ownerReminderRequestIds.current.set(contract.id, requestId);
    setRemindingOwnerId(contract.id);
    try {
      await api.post(`/contracts/${encodeURIComponent(contract.id)}/resend-owner`, { requestId });
      ownerReminderRequestIds.current.delete(contract.id);
      toast.success("Company signer reminded");
      await load();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Could not remind company signer");
    } finally {
      setRemindingOwnerId(null);
    }
  };

  const handleDelete = async () => {
    if (!contractToDelete) return;
    try {
      await deleteContract(contractToDelete.id);
      toast.success("Contract deleted successfully");
      setContractToDelete(null);
      if (selectedContract?.id === contractToDelete.id) {
        closeContract();
      }
      await load();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Could not delete contract");
    }
  };

  const createInvoice = async (contract: ContractEntity) => {
    try {
      const invoice = await createInvoiceFromContract(contract.id) as { id?: string; invoiceNumber?: string };
      toast.success(invoice?.invoiceNumber ? `Invoice ${invoice.invoiceNumber} is ready` : "Invoice is ready");
      await load();
      if (invoice?.id) navigate(`/invoice/${invoice.id}/edit`);
      else navigate(`/invoice?contractId=${encodeURIComponent(contract.id)}`);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Could not create invoice from contract");
    }
  };

  const openContract = (contract: ContractEntity) => {
    setSelectedContract(contract);
    const next = new URLSearchParams(searchParams);
    next.set("contractId", contract.id);
    setSearchParams(next, { replace: true });
  };

  const closeContract = () => {
    setSelectedContract(null);
    const next = new URLSearchParams(searchParams);
    next.delete("contractId");
    if (pathContractId) {
      navigate(`/contracts${next.size ? `?${next.toString()}` : ""}`, { replace: true });
    } else {
      setSearchParams(next, { replace: true });
    }
  };

  return (
    <div className="min-h-full">
      <main className="flex-1 pb-24 md:pb-0">
        {/* ── Header ── */}
        <header className="crm-module-header sticky top-0 z-30 bg-card backdrop-blur-xl border-b border-border">
          <div className="px-4 py-3 sm:px-6 sm:py-4 lg:px-8">
            <div className="crm-toolbar-row">
              <div className="crm-toolbar-meta">
                <div className="crm-toolbar-breadcrumb hidden sm:flex mb-1">
                  <Link to="/dashboard" className="hover:text-brand-active">
                    Dashboard
                  </Link>
                  <ChevronRight size={14} />
                  <span className="crm-toolbar-breadcrumb-current" style={{ color: "hsl(var(--brand-active))" }}>Contracts</span>
                </div>
                <h1 className="crm-toolbar-title text-lg sm:text-[clamp(1.35rem,1.12rem+0.48vw,1.75rem)]">Contracts</h1>
              </div>

              <div className="crm-toolbar-actions gap-2 sm:gap-3">
                <Button variant="outline" onClick={load} disabled={loading} className="crm-toolbar-button gap-2 bg-card h-9">
                  <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
                  <span className="hidden sm:inline">Refresh</span>
                </Button>
                {canCreate && (
                  <Button
                    className="crm-toolbar-button gap-2 h-9"
                    size="sm"
                    onClick={() => navigate("/contracts/new")}
                    style={{
                      background: "hsl(var(--brand-active))",
                      color: "hsl(var(--card))",
                      border: "1px solid hsl(var(--primary) / 0.16)",
                      boxShadow: "0 8px 20px hsl(var(--primary) / 0.16)",
                    }}
                  >
                    <Plus size={16} />
                    <span className="hidden sm:inline">Create Contract</span>
                    <span className="sm:hidden">Create</span>
                  </Button>
                )}
              </div>
            </div>
          </div>
        </header>

        <div className="page-shell">
          {loadError && (
            <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive bg-destructive px-4 py-3 text-sm text-destructive">
              <span>Contracts could not be loaded. {contracts.length ? "Showing the last loaded records." : "Records and totals are unavailable."}</span>
              <Button variant="outline" size="sm" onClick={() => void load()}>Retry</Button>
            </div>
          )}
          {detailError && (
            <div role="alert" className="mb-4 rounded-md border border-destructive bg-destructive px-4 py-3 text-sm text-destructive">
              This contract is unavailable or you do not have access.
            </div>
          )}
          {/* ── Stats Cards ── */}
          {(!loadError || contracts.length > 0) && <div className="mb-4 lg:mb-8 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 sm:gap-4 lg:gap-6">
            <StatCard
              title="Total Contracts"
              value={baseFilteredContracts.length}
              icon={FileSignature}
              color="hsl(var(--brand-active))"
              sparklineData={[3, 5, 4, 7, 6, 8, baseFilteredContracts.length || 10]}
            />
            <StatCard
              title="Pipeline Value"
              value={money(pipelineValue)}
              icon={FileText}
              color="hsl(var(--warning))"
              delay={0.1}
              sparklineData={[1000, 2500, 1800, 3200, 2800, 4100, pipelineValue || 1000]}
            />
            <StatCard
              title="Sent"
              value={sentCount}
              icon={Send}
              color="hsl(var(--info))"
              delay={0.2}
              sparklineData={[2, 3, 1, 4, 3, 2, sentCount || 1]}
            />
            <StatCard
              title="Signed"
              value={signedCount}
              icon={CheckCircle2}
              color="hsl(var(--success))"
              delay={0.3}
              sparklineData={[1, 2, 3, 2, 4, 3, signedCount || 1]}
            />
          </div>}

          {/* ── Main Content Card ── */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-card rounded-card border border-border overflow-hidden"
          >
            {/* Tabs & Filters */}
            <div className="p-3 sm:p-4 border-b border-border">
              <Tabs value={activeTab} onValueChange={setActiveTab}>
                <div className="flex items-center justify-between mb-3 sm:mb-4 gap-2">
                  <div className="overflow-x-auto -mx-1 px-1 flex-1 min-w-0">
                    <TabsList className="bg-subtle rounded-md p-1 inline-flex w-max">
                      <TabsTrigger value="all" className="rounded-md data-[state=active]:bg-card text-xs sm:text-sm px-2 sm:px-3">
                        All ({baseFilteredContracts.length})
                      </TabsTrigger>
                      <TabsTrigger value="signed" className="rounded-md data-[state=active]:bg-card text-xs sm:text-sm px-2 sm:px-3">
                        Signed ({signedCount})
                      </TabsTrigger>
                      <TabsTrigger value="sent" className="rounded-md data-[state=active]:bg-card text-xs sm:text-sm px-2 sm:px-3">
                        Sent ({sentCount})
                      </TabsTrigger>
                      <TabsTrigger value="draft" className="rounded-md data-[state=active]:bg-card text-xs sm:text-sm px-2 sm:px-3">
                        Draft ({draftCount})
                      </TabsTrigger>
                      {otherCount > 0 && (
                        <TabsTrigger value="other" className="rounded-md data-[state=active]:bg-card text-xs sm:text-sm px-2 sm:px-3">
                          Other ({otherCount})
                        </TabsTrigger>
                      )}
                    </TabsList>
                  </div>
                </div>

                {/* Search & Filter Dropdowns */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
                  <div className="relative flex-1 sm:max-w-md">
                    <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder="Search contracts, titles, clients..."
                      className="pl-9 h-10 rounded-md border-border w-full"
                    />
                  </div>

                  <div className="flex items-center gap-2 overflow-x-auto">
                    {/* Status Filter */}
                    <Select value={statusFilter} onValueChange={setStatusFilter}>
                      <SelectTrigger className="w-[120px] sm:w-[140px] h-9 sm:h-10 rounded-md border-border text-xs sm:text-sm flex-shrink-0">
                        <SelectValue placeholder="Status" />
                      </SelectTrigger>
                      <SelectContent className="rounded-md">
                        <SelectItem value="ALL" className="rounded-md">All Statuses</SelectItem>
                        <SelectItem value="DRAFT" className="rounded-md">Draft</SelectItem>
                        <SelectItem value="SENT" className="rounded-md">Sent</SelectItem>
                        <SelectItem value="ACTIVE" className="rounded-md">Signed</SelectItem>
                        <SelectItem value="COMPLETED" className="rounded-md">Completed</SelectItem>
                        <SelectItem value="CANCELLED" className="rounded-md">Declined</SelectItem>
                        <SelectItem value="EXPIRED" className="rounded-md">Expired</SelectItem>
                      </SelectContent>
                    </Select>

                    {/* Client Name Filter */}
                    <Select value={nameFilter} onValueChange={setNameFilter}>
                      <SelectTrigger className="w-[120px] sm:w-[150px] h-9 sm:h-10 rounded-md border-border text-xs sm:text-sm flex-shrink-0">
                        <SelectValue placeholder="Client" />
                      </SelectTrigger>
                      <SelectContent className="rounded-md max-h-64">
                        <SelectItem value="ALL" className="rounded-md">All Clients</SelectItem>
                        {uniqueClientNames.map((name) => (
                          <SelectItem key={name} value={name} className="rounded-md">
                            <div className="flex items-center gap-2">
                              <User size={14} className="text-muted-foreground" />
                              {name}
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    {/* Year Filter */}
                    <Select value={yearFilter} onValueChange={setYearFilter}>
                      <SelectTrigger className="w-[90px] sm:w-[110px] h-9 sm:h-10 rounded-md border-border text-xs sm:text-sm flex-shrink-0">
                        <SelectValue placeholder="Year" />
                      </SelectTrigger>
                      <SelectContent className="rounded-md">
                        <SelectItem value="ALL" className="rounded-md">All Years</SelectItem>
                        {uniqueYears.map((year) => (
                          <SelectItem key={year} value={String(year)} className="rounded-md">
                            <div className="flex items-center gap-2">
                              <CalendarClock size={14} className="text-muted-foreground" />
                              {year}
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    {/* Sort Dropdown */}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="outline" className="rounded-md gap-1 sm:gap-2 h-9 sm:h-10 text-xs sm:text-sm flex-shrink-0">
                          <Filter size={14} />
                          <span className="hidden sm:inline">Sort</span>
                          {sortOrder === "asc" ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-48 rounded-md">
                        <DropdownMenuItem onClick={() => { setSortBy("date"); setSortOrder(prev => prev === "asc" ? "desc" : "asc"); }} className="rounded-md">
                          <CalendarClock size={14} className="mr-2" /> Date
                          {sortBy === "date" && <Check size={14} className="ml-auto text-brand-active" />}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => { setSortBy("value"); setSortOrder(prev => prev === "asc" ? "desc" : "asc"); }} className="rounded-md">
                          <FileText size={14} className="mr-2" /> Value
                          {sortBy === "value" && <Check size={14} className="ml-auto text-brand-active" />}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => { setSortBy("name"); setSortOrder(prev => prev === "asc" ? "desc" : "asc"); }} className="rounded-md">
                          <User size={14} className="mr-2" /> Client Name
                          {sortBy === "name" && <Check size={14} className="ml-auto text-brand-active" />}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>

                {/* Active Filter Chips */}
                {hasActiveFilters && (
                  <div className="flex items-center gap-2 mt-3 flex-wrap">
                    <span className="text-xs text-muted-foreground font-medium">Active filters:</span>
                    {search && (
                      <span className="inline-flex items-center gap-1 px-2 py-1 bg-subtle text-muted-foreground rounded-md text-xs">
                        <Search size={10} /> "{search}"
                        <button onClick={() => setSearch("")} className="ml-0.5 hover:text-destructive transition-colors"><X size={12} /></button>
                      </span>
                    )}
                    {statusFilter !== "ALL" && (
                      <span className="inline-flex items-center gap-1 px-2 py-1 bg-subtle text-muted-foreground rounded-md text-xs">
                        Status: {statusFilter.charAt(0) + statusFilter.slice(1).toLowerCase()}
                        <button onClick={() => setStatusFilter("ALL")} className="ml-0.5 hover:text-destructive transition-colors"><X size={12} /></button>
                      </span>
                    )}
                    {nameFilter !== "ALL" && (
                      <span className="inline-flex items-center gap-1 px-2 py-1 bg-subtle text-muted-foreground rounded-md text-xs">
                        Client: {nameFilter}
                        <button onClick={() => setNameFilter("ALL")} className="ml-0.5 hover:text-destructive transition-colors"><X size={12} /></button>
                      </span>
                    )}
                    {yearFilter !== "ALL" && (
                      <span className="inline-flex items-center gap-1 px-2 py-1 bg-subtle text-muted-foreground rounded-md text-xs">
                        Year: {yearFilter}
                        <button onClick={() => setYearFilter("ALL")} className="ml-0.5 hover:text-destructive transition-colors"><X size={12} /></button>
                      </span>
                    )}
                    <Button variant="ghost" size="sm" className="text-xs text-muted-foreground hover:text-destructive h-7 px-2" onClick={clearAllFilters}>
                      <X size={12} className="mr-1" /> Clear all
                    </Button>
                  </div>
                )}
              </Tabs>
            </div>

            {/* ── Table Content ── */}
            {loading ? (
              <div className="p-6">
                <div className="space-y-3">
                  {[1, 2, 3, 4].map((i) => <div key={i} className="h-14 bg-subtle rounded-md animate-pulse" />)}
                </div>
              </div>
            ) : loadError && contracts.length === 0 ? null : (
              <div className="responsive-table">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Contract</TableHead>
                      <TableHead>Counterparty</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Dates</TableHead>
                      <TableHead>Value</TableHead>
                      <TableHead className="w-28 text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredContracts.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={6} className="text-center py-12">
                          <div className="flex flex-col items-center">
                            <FileSignature size={48} className="text-muted-foreground mb-3" />
                            <p className="text-muted-foreground font-medium">
                              {hasActiveFilters ? "No matching contracts" : "No contracts yet"}
                            </p>
                            <p className="text-muted-foreground text-sm mt-1">
                              {hasActiveFilters ? "Try adjusting your filters." : "Create your first contract to get started."}
                            </p>
                            {hasActiveFilters && (
                              <Button variant="outline" className="rounded-md mt-4" onClick={clearAllFilters}>
                                Clear Filters
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredContracts.map((contract) => (
                        <TableRow key={contract.id} className="group cursor-pointer transition-colors" onClick={() => openContract(contract)}>
                          <TableCell>
                            <div>
                              <p className="font-medium text-foreground group-hover:text-brand-active transition-colors">{contract.contractNumber}</p>
                              <p className="text-xs text-muted-foreground truncate max-w-[150px] sm:max-w-[200px]">{contract.title}</p>
                            </div>
                          </TableCell>
                          <TableCell>
                            <div>
                              <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                                {contract.kind === "CONTRACTOR" ? <UserRound size={14} className="text-muted-foreground" /> : <Building2 size={14} className="text-muted-foreground" />}
                                {contract.kind === "CONTRACTOR" ? contactName(contract.contact) || "-" : contract.client?.clientName || "-"}
                              </p>
                              {contract.kind !== "CONTRACTOR" && contract.contact && (
                                <p className="flex items-center gap-1.5 text-xs text-muted-foreground mt-0.5">
                                  <UserRound size={12} />
                                  {contactName(contract.contact)}
                                </p>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>{statusBadge(contract)}</TableCell>
                          <TableCell>
                            <div className="text-sm text-muted-foreground">
                              {new Date(contract.startDate).toLocaleDateString()}
                              <span className="mx-1 text-muted-foreground">→</span>
                              {new Date(contract.endDate).toLocaleDateString()}
                            </div>
                            {contract.signedAt ? <div className="text-xs text-success mt-0.5 font-medium">Fully signed {new Date(contract.signedAt).toLocaleDateString()}</div> : contract.customerSignedAt ? <>
                              <div className="mt-0.5 text-xs font-medium text-warning">Customer signed {new Date(contract.customerSignedAt).toLocaleDateString()}</div>
                              {contract.ownerViewedAt ? <div className="mt-0.5 text-xs text-muted-foreground">Company viewed PDF {new Date(contract.ownerViewedAt).toLocaleDateString()}</div> : contract.ownerOpenedAt && <div className="mt-0.5 text-xs text-muted-foreground">Company opened {new Date(contract.ownerOpenedAt).toLocaleDateString()}</div>}
                            </> : contract.customerViewedAt ? <div className="mt-0.5 text-xs font-medium text-info">Viewed PDF {new Date(contract.customerViewedAt).toLocaleDateString()}</div> : contract.customerOpenedAt && <div className="mt-0.5 text-xs font-medium text-info">Opened {new Date(contract.customerOpenedAt).toLocaleDateString()}</div>}
                          </TableCell>
                          <TableCell>
                            <span className="font-semibold text-foreground">
                              {contract.showValue === false ? "-" : money(contract.value, contract.currency)}
                            </span>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                              <TooltipProvider>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button aria-label={`View ${contract.contractNumber}`} variant="ghost" size="icon" className="h-8 w-8 rounded-md" onClick={() => openContract(contract)}>
                                      <Eye size={16} className="text-muted-foreground" />
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent>View Details</TooltipContent>
                                </Tooltip>
                                {canUpdate && canSendContract(contract) && (
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button aria-label={`Send ${contract.contractNumber}`} variant="ghost" size="icon" className="h-8 w-8 rounded-md" onClick={() => setContractToSend(contract)}>
                                        <Send size={16} className="text-muted-foreground" />
                                      </Button>
                                    </TooltipTrigger>
                                    <TooltipContent>Send Contract</TooltipContent>
                                  </Tooltip>
                                )}
                                {canUpdate && canRemindCompanySigner(contract) && (
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button aria-label={`Remind company signer for ${contract.contractNumber}`} variant="ghost" size="icon" className="h-8 w-8 rounded-md" disabled={Boolean(remindingOwnerId)} onClick={() => void remindCompanySigner(contract)}>
                                        {remindingOwnerId === contract.id ? <Loader2 size={16} className="animate-spin text-muted-foreground" /> : <Mail size={16} className="text-muted-foreground" />}
                                      </Button>
                                    </TooltipTrigger>
                                    <TooltipContent>Remind company signer</TooltipContent>
                                  </Tooltip>
                                )}
                              </TooltipProvider>
                              
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button aria-label={`More actions for ${contract.contractNumber}`} variant="ghost" size="icon" className="h-8 w-8 rounded-md">
                                    <MoreHorizontal size={16} className="text-muted-foreground" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-48 rounded-md">
                                  <DropdownMenuItem onClick={() => openContract(contract)} className="rounded-md">
                                    <Eye size={14} className="mr-2" /> View Details
                                  </DropdownMenuItem>
                                  {canUpdate && contract.status === "DRAFT" && <DropdownMenuItem onClick={() => navigate(`/contracts/${encodeURIComponent(contract.id)}/edit`)} className="rounded-md w-full"><FileSignature size={14} className="mr-2" /> Edit Contract</DropdownMenuItem>}
                                  {canUpdate && canSendContract(contract) && (
                                    <DropdownMenuItem onClick={() => setContractToSend(contract)} className="rounded-md">
                                      <Send size={14} className="mr-2" /> {contract.status === "SENT" ? "Resend" : "Send"}
                                    </DropdownMenuItem>
                                  )}
                                  {canUpdate && canRemindCompanySigner(contract) && <DropdownMenuItem disabled={Boolean(remindingOwnerId)} onClick={() => void remindCompanySigner(contract)} className="rounded-md"><Mail size={14} className="mr-2" /> Remind company signer</DropdownMenuItem>}
                                  {contract.signedFileId && <DropdownMenuItem onClick={() => setPreviewContract(contract)} className="rounded-md"><FileSignature size={14} className="mr-2" />View signed document</DropdownMenuItem>}
                                  {canUpdate && contract.status === "SENT" && (
                                    <DropdownMenuItem onClick={() => setContractToDecline(contract)} className="rounded-md text-destructive focus:text-destructive">
                                      <XCircle size={14} className="mr-2" /> Decline
                                    </DropdownMenuItem>
                                  )}
                                  <DropdownMenuItem onClick={() => downloadPdf(contract)} className="rounded-md">
                                    <Download size={14} className="mr-2" /> Download PDF
                                  </DropdownMenuItem>
                                  {canUpdate && !contract.signedFileId && <DropdownMenuItem onClick={() => runAction("Contract saved to Documents", () => saveContractDocument(contract.id, "sent"))} className="rounded-md">
                                    <Save size={14} className="mr-2" /> Save to Documents
                                  </DropdownMenuItem>}
                                  {canCreateInvoice && contract.kind !== "CONTRACTOR" && contract.showValue !== false && <DropdownMenuItem onClick={() => createInvoice(contract)} className="rounded-md">
                                    <FileText size={14} className="mr-2" /> Create Invoice
                                  </DropdownMenuItem>}
                                  {canDelete && contract.status === "DRAFT" && <DropdownMenuItem onClick={() => setContractToDelete(contract)} className="rounded-md text-destructive focus:text-destructive focus:bg-destructive">
                                    <Trash2 size={14} className="mr-2" /> Delete Contract
                                  </DropdownMenuItem>}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            )}

            {/* Results Count Footer */}
            {!loading && filteredContracts.length > 0 && (
              <div className="px-4 py-3 border-t border-border text-xs text-muted-foreground">
                Showing {filteredContracts.length} of {baseFilteredContracts.length} contract{baseFilteredContracts.length !== 1 ? "s" : ""}
              </div>
            )}
          </motion.div>
        </div>
      </main>

      {/* Overlays */}
      <ContractDetailDialog 
        contract={selectedContract} 
        onClose={closeContract} 
        onDownload={downloadPdf} 
        onViewPdf={(contract) => { closeContract(); setPreviewContract(contract); }}
        onAction={runAction} 
        onDecline={setContractToDecline}
        onCreateInvoice={createInvoice} 
        onSend={setContractToSend} 
        onRemindOwner={(contract) => { void remindCompanySigner(contract); }}
        remindingOwner={remindingOwnerId === selectedContract?.id}
        canUpdate={canUpdate}
        canDelete={canDelete}
        canCreateInvoice={canCreateInvoice}
        canViewDeals={canViewDeals}
        canViewProposals={canViewProposals}
        canViewDocuments={canViewDocuments}
        canViewContacts={canViewContacts}
        onDelete={(c) => {
          closeContract();
          setContractToDelete(c);
        }}
      />
      <ContractPdfPreviewDialog contract={previewContract} onClose={() => setPreviewContract(null)} onDownload={downloadPdf} />
      <Dialog open={Boolean(contractToDecline)} onOpenChange={(open) => { if (!open && !declining) { setContractToDecline(null); setDeclineReason(""); } }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Decline {contractToDecline?.contractNumber}?</DialogTitle><DialogDescription>This ends the signing request for both parties. Signatures already recorded remain in the contract history.</DialogDescription></DialogHeader>
          <div className="space-y-2"><Label htmlFor="crm-decline-reason">Reason (optional)</Label><Textarea id="crm-decline-reason" maxLength={1000} value={declineReason} onChange={(event) => setDeclineReason(event.target.value)} placeholder="Why is this contract being declined?" /></div>
          <DialogFooter><Button variant="outline" disabled={declining} onClick={() => setContractToDecline(null)}>Keep contract</Button><Button variant="destructive" disabled={declining} onClick={confirmDecline}>{declining && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Confirm decline</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      {canUpdate && <SendContractDialog
        contract={contractToSend} 
        onClose={() => setContractToSend(null)} 
        onSent={load} 
      />}
      
      <AlertDialog open={Boolean(contractToDelete)} onOpenChange={(open) => { if (!open) setContractToDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Contract?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete {contractToDelete?.contractNumber}? This action cannot be undone and will permanently remove the contract and its history.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            {canDelete && <AlertDialogAction onClick={handleDelete} className="bg-destructive hover:bg-destructive text-destructive-foreground">Delete</AlertDialogAction>}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
