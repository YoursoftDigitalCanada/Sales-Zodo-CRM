import { useMemo, useRef, useState } from "react";
import Papa from "papaparse";
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Loader2, Upload, X } from "lucide-react";
import api from "@/lib/axios";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/components/ui/use-toast";

type CsvRow = Record<string, string>;
type ImportResult = { imported: number; failed: number; duplicates: number; errors: string[] };

const normalizeKey = (value: string) => value.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
const read = (row: CsvRow, ...keys: string[]) => {
  const normalized = Object.fromEntries(Object.entries(row).map(([key, value]) => [normalizeKey(key), String(value || "").trim()]));
  return keys.map(normalizeKey).map((key) => normalized[key]).find(Boolean) || "";
};

function parseLead(row: CsvRow, index: number) {
  const firstName = read(row, "first name", "firstname");
  const lastName = read(row, "last name", "lastname");
  const email = read(row, "email");
  const phone = read(row, "phone", "mobile");
  const companyName = read(row, "company name", "company");
  if (!firstName || !lastName || !email || !phone || !companyName) {
    throw new Error(`Row ${index + 2}: first name, last name, email, phone, and company name are required.`);
  }
  const statusValue = read(row, "status").toUpperCase().replace(/\s+/g, "_");
  const temperatureValue = read(row, "temperature").toUpperCase();
  const status = ["NEW", "CONTACTED", "QUALIFIED", "PROPOSAL", "NEGOTIATION", "WON", "LOST"].includes(statusValue) ? statusValue : "NEW";
  const temperature = ["HOT", "WARM", "COLD"].includes(temperatureValue) ? temperatureValue : "WARM";
  return {
    firstName,
    lastName,
    email,
    phone,
    companyName,
    jobTitle: read(row, "job title") || undefined,
    location: read(row, "location") || undefined,
    city: read(row, "city") || undefined,
    state: read(row, "state", "province") || undefined,
    zipCode: read(row, "zip code", "postal code", "zipcode") || undefined,
    productInterest: read(row, "product interest") || undefined,
    notes: read(row, "notes") || undefined,
    potentialValue: Number(read(row, "potential value", "value").replace(/[^0-9.-]/g, "")) || 0,
    status,
    temperature,
  };
}

export default function DataImportPage() {
  const inputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<CsvRow[]>([]);
  const [validationError, setValidationError] = useState("");
  const [isImporting, setIsImporting] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);

  const parsedLeads = useMemo(() => {
    try {
      const leads = rows.map(parseLead);
      return { leads, error: "" };
    } catch (error) {
      return { leads: [], error: error instanceof Error ? error.message : "The CSV could not be validated." };
    }
  }, [rows]);

  const selectFile = (selected?: File) => {
    if (!selected) return;
    setFile(selected);
    setRows([]);
    setResult(null);
    setValidationError("");
    Papa.parse<CsvRow>(selected, {
      header: true,
      skipEmptyLines: "greedy",
      transformHeader: (header) => header.trim(),
      complete: ({ data, errors }) => {
        if (errors.length) setValidationError(errors[0].message);
        else if (!data.length) setValidationError("The selected CSV file is empty.");
        else if (data.length > 1000) setValidationError("Imports are limited to 1000 leads at a time.");
        else setRows(data);
      },
      error: (error) => setValidationError(error.message),
    });
  };

  const importLeads = async () => {
    if (!parsedLeads.leads.length) return;
    setIsImporting(true);
    try {
      const response = await api.post("/leads/import", { leads: parsedLeads.leads });
      const data = response.data?.data || response.data;
      setResult({ imported: data.imported || 0, failed: data.failed || 0, duplicates: data.duplicates || 0, errors: data.errors || [] });
      toast({ title: "Import completed", description: `${data.imported || 0} leads imported.` });
    } catch (error) {
      const message = (error as { response?: { data?: { message?: string } } }).response?.data?.message || "The leads could not be imported.";
      toast({ title: "Import failed", description: message, variant: "destructive" });
    } finally {
      setIsImporting(false);
    }
  };

  const downloadTemplate = () => {
    const csv = "First Name,Last Name,Email,Phone,Company Name,Job Title,Status,Temperature,Potential Value,City,Province,Postal Code,Product Interest,Notes\nJane,Doe,jane@example.com,+1 416-555-0100,Example Co,Owner,NEW,WARM,12000,Toronto,ON,M5V 1A1,Sales CRM,Requested a product walkthrough\n";
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "zodo-lead-import-template.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const clear = () => { setFile(null); setRows([]); setResult(null); setValidationError(""); if (inputRef.current) inputRef.current.value = ""; };
  const error = validationError || parsedLeads.error;

  return <div className="min-h-screen bg-[#F8FAFC]">
    <header className="border-b border-[#E2E8F0] bg-white"><div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-5 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8"><div className="flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#E0F2FE] text-[#0369A1]"><FileSpreadsheet size={20} /></div><div><h1 className="text-xl font-semibold text-[#0F172A]">Data Import</h1><p className="text-sm text-[#64748B]">Validate and import leads into this workspace from CSV.</p></div></div><Button variant="outline" className="gap-2 self-start" onClick={downloadTemplate}><Download size={16} />Download template</Button></div></header>
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6 lg:px-8">
      <section className="rounded-lg border border-[#E2E8F0] bg-white p-5"><input ref={inputRef} className="hidden" type="file" accept=".csv,text/csv" onChange={(event) => selectFile(event.target.files?.[0])} /><button type="button" onClick={() => inputRef.current?.click()} onDrop={(event) => { event.preventDefault(); selectFile(event.dataTransfer.files?.[0]); }} onDragOver={(event) => event.preventDefault()} className="flex min-h-48 w-full flex-col items-center justify-center rounded-md border border-dashed border-[#94A3B8] bg-[#F8FAFC] p-6 text-center transition-colors hover:border-[#0891B2] hover:bg-cyan-50/40"><Upload className="mb-3 text-[#0891B2]" size={28} /><span className="font-medium text-[#0F172A]">Choose a CSV file or drop it here</span><span className="mt-1 text-sm text-[#64748B]">Name, email, phone, and company are required. Maximum 1,000 leads per import.</span></button></section>
      {file && <section className="rounded-lg border border-[#E2E8F0] bg-white p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="font-medium text-[#0F172A]">{file.name}</p><p className="text-sm text-[#64748B]">{rows.length} data rows detected</p></div><div className="flex gap-2"><Button variant="outline" size="icon" onClick={clear} aria-label="Remove selected file"><X size={16} /></Button><Button onClick={() => void importLeads()} disabled={Boolean(error) || !parsedLeads.leads.length || isImporting} className="bg-[#0891B2] hover:bg-[#0E7490]">{isImporting && <Loader2 className="mr-2 animate-spin" size={16} />}Import {parsedLeads.leads.length || ""} leads</Button></div></div></section>}
      {error && <Alert variant="destructive"><AlertCircle className="h-4 w-4" /><AlertTitle>CSV needs attention</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>}
      {result && <Alert className="border-emerald-200 bg-emerald-50"><CheckCircle2 className="h-4 w-4 text-emerald-700" /><AlertTitle>Import complete</AlertTitle><AlertDescription><span className="mr-3">Imported: {result.imported}</span><span className="mr-3">Duplicates: {result.duplicates}</span><span>Failed: {result.failed}</span>{result.errors.length > 0 && <ul className="mt-2 list-disc pl-5">{result.errors.slice(0, 8).map((item, index) => <li key={index}>{item}</li>)}</ul>}</AlertDescription></Alert>}
      {rows.length > 0 && !error && <section className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-white"><div className="flex items-center justify-between border-b border-[#E2E8F0] px-4 py-3"><h2 className="font-semibold text-[#0F172A]">Preview</h2><Badge variant="secondary">First {Math.min(rows.length, 10)} rows</Badge></div><div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Email</TableHead><TableHead>Company</TableHead><TableHead>Status</TableHead><TableHead>Value</TableHead></TableRow></TableHeader><TableBody>{parsedLeads.leads.slice(0, 10).map((lead, index) => <TableRow key={index}><TableCell className="font-medium">{lead.firstName} {lead.lastName}</TableCell><TableCell>{lead.email || "-"}</TableCell><TableCell>{lead.companyName || "-"}</TableCell><TableCell><Badge variant="secondary">{lead.status}</Badge></TableCell><TableCell>{new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 }).format(lead.potentialValue)}</TableCell></TableRow>)}</TableBody></Table></div></section>}
      <section className="rounded-lg border border-[#E2E8F0] bg-white p-5"><h2 className="font-semibold text-[#0F172A]">Other imports</h2><p className="mt-1 text-sm text-[#64748B]">Bank statements and accounting transactions use Bookkeeping’s dedicated import workflow.</p><Button variant="outline" className="mt-4" onClick={() => window.location.assign("/bookkeeping")}>Open Bookkeeping imports</Button></section>
    </main>
  </div>;
}
