// src/pages/RoofEstimatorWizard.tsx — 6-Step Estimate Wizard

import { useEffect, useState, useCallback, useMemo } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  saveEstimate,
  updateEstimate,
  getEstimateById,
  requestEagleViewInstant,
  type SaveEstimatePayload,
  type EagleViewReport,
  type EstimatePhoto,
  type PlaceDetailsResult,
} from "@/features/roof-estimator/services/roof-estimator-service";
import { useToast } from "@/hooks/use-toast";
import { generateEstimatePDF, downloadPDFBlob } from "@/features/roof-estimator/utils/generate-estimate-pdf";
import { buildEstimateSummaryPdf } from "@/features/roof-estimator/utils/generate-estimate-summary-pdf";
import { getClients, getClientById, type ClientEntity } from "@/features/clients/services/clients-service";
import { getLeads, getLeadById, type LeadEntity } from "@/features/leads/services/leads-service";
import {
  getWallet,
  chargeEstimate,
  checkBalance,
} from "@/features/wallet/services/wallet-service";
import { uploadFile } from "@/features/files/services/files-service";
import { getProjects } from "@/features/projects/services/projects-service";
import { getCompanyProfile, type CompanyProfile } from "@/features/settings/services/settings-service";
import {
  createQuote,
  getQuotes,
  updateQuote as updateLinkedQuote,
  type QuoteEntity,
} from "@/features/quotes/services/quotes-service";
import useIsMobile from "@/hooks/useIsMobile";
import AddressAutocompleteInput from "@/components/address/AddressAutocompleteInput";

interface OtherMaterial { name: string; qty: number; cost: number; }

/* ─── Constants ──────────────────────────────────────────── */

const STEPS = [
  { num: 1, label: "Client", icon: "👤" },
  { num: 2, label: "Address", icon: "📍" },
  { num: 3, label: "Materials", icon: "🧱" },
  { num: 4, label: "Labor", icon: "👷" },
  { num: 5, label: "Extras", icon: "🔧" },
  { num: 6, label: "Profit", icon: "💰" },
  { num: 7, label: "Final", icon: "📄" },
];

/* ─── Helpers ────────────────────────────────────────────── */

const fmt = (n: number | null | undefined) =>
  n != null ? `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "$0.00";

const parseMeasurementNumber = (value?: string | number | null): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return null;

  const match = value.replace(/,/g, "").match(/-?\d+(\.\d+)?/);
  if (!match) return null;

  const parsed = Number(match[0]);
  return Number.isFinite(parsed) ? parsed : null;
};

const normalizePitch = (report: Pick<EagleViewReport, "pitch" | "pitchTable">): string => {
  const directPitch = report.pitch?.trim();
  if (directPitch) {
    if (directPitch.includes("/")) return directPitch;
    const parsedPitch = parseMeasurementNumber(directPitch);
    return parsedPitch !== null ? `${parsedPitch}/12` : directPitch;
  }

  if (!Array.isArray(report.pitchTable) || report.pitchTable.length === 0) {
    return "";
  }

  const primaryPitch = [...report.pitchTable]
    .map((row) => ({
      pitch: row.Pitch?.trim() || "",
      area: parseMeasurementNumber(row.RoofArea) ?? 0,
      percentage: parseMeasurementNumber(row.PercentageRoofArea) ?? 0,
    }))
    .sort((left, right) => right.area - left.area || right.percentage - left.percentage)[0];

  if (!primaryPitch?.pitch) return "";
  return primaryPitch.pitch.includes("/") ? primaryPitch.pitch : `${primaryPitch.pitch}/12`;
};

const isLikelyPdfUrl = (url?: string | null): boolean =>
  Boolean(url && /(?:\.pdf(?:$|[?#]))|getreportfile|reportdownload/i.test(url));

const DEFAULT_OBLIQUE_VIEW_LABELS = ["North View", "East View", "South View", "West View"] as const;

const splitPreviewSource = (url?: string | null) => {
  if (!url || isLikelyPdfUrl(url)) return { imageUrl: "", reportUrl: "" };
  return { imageUrl: url, reportUrl: "" };
};

const isValidEmail = (value: string): boolean =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

const normalizeEstimatePhotos = (
  photos?: Array<string | EstimatePhoto> | null,
): EstimatePhoto[] => (Array.isArray(photos) ? photos : [])
  .map((photo, index) => {
    if (typeof photo === "string") {
      const url = photo.trim();
      if (!url) return null;
      return {
        label: DEFAULT_OBLIQUE_VIEW_LABELS[index] || `View ${index + 1}`,
        url,
      } satisfies EstimatePhoto;
    }

    if (!photo || typeof photo !== "object") return null;
    const label = String(photo.label || "").trim();
    const url = String(photo.url || "").trim();
    if (!url) return null;

    return {
      label: label || DEFAULT_OBLIQUE_VIEW_LABELS[index] || `View ${index + 1}`,
      url,
    } satisfies EstimatePhoto;
  })
  .filter((photo): photo is EstimatePhoto => Boolean(photo));

const readString = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";

const isEagleViewSandboxPlace = (
  details: Pick<PlaceDetailsResult, "city" | "state" | "country" | "postalCode">,
): boolean => {
  const city = readString(details.city).toLowerCase();
  const state = readString(details.state).toLowerCase();
  const country = readString(details.country).toLowerCase();
  const postalCode = readString(details.postalCode).replace(/\s+/g, "").toLowerCase();
  const looksLikeOmahaZip = /^681\d{2}$/.test(postalCode);

  return (country === "us" || country === "usa" || country === "united states")
    && state === "ne"
    && (city === "omaha" || looksLikeOmahaZip);
};

const joinAddressParts = (...parts: unknown[]) =>
  parts
    .map((part) => readString(part))
    .filter(Boolean)
    .join(", ");

const getClientRecordName = (client: Record<string, unknown>): string =>
  readString(client.clientName)
  || readString(client.ClientName)
  || readString(client.name)
  || readString(client.Name);

const getClientRecordEmail = (client: Record<string, unknown>): string =>
  readString(client.primaryEmail)
  || readString(client.contactEmail)
  || readString(client.ContactEmail)
  || readString(client.email);

const getClientRecordPhone = (client: Record<string, unknown>): string =>
  readString(client.primaryPhone)
  || readString(client.primaryContactPhone)
  || readString(client.contactNo)
  || readString(client.ContactNo)
  || readString(client.directPhone)
  || readString(client.phone)
  || readString(client.mobile);

const getClientRecordCompany = (client: Record<string, unknown>): string =>
  readString(client.companyName)
  || getClientRecordName(client);

const getClientRecordAddress = (client: Record<string, unknown>): string =>
  joinAddressParts(
    client.streetAddress,
    client.billingAddressLine1,
    client.suite,
    client.billingAddressLine2,
    client.city,
    client.province,
    client.state,
    client.postalCode,
    client.pincode,
    client.country,
  );

const getLeadRecordName = (lead: Record<string, unknown>): string => {
  const fullName = readString(lead.fullName);
  if (fullName) return fullName;

  const firstName = readString(lead.firstName);
  const lastName = readString(lead.lastName);
  const combined = `${firstName} ${lastName}`.trim();

  return combined || readString(lead.name);
};

const getLeadRecordEmail = (lead: Record<string, unknown>): string =>
  readString(lead.email);

const getLeadRecordPhone = (lead: Record<string, unknown>): string =>
  readString(lead.phone)
  || readString(lead.mobile)
  || readString(lead.secondaryPhone);

const getLeadRecordCompany = (lead: Record<string, unknown>): string =>
  readString(lead.companyName)
  || readString(lead.company);

const getLeadRecordAddress = (lead: Record<string, unknown>): string =>
  joinAddressParts(
    lead.propertyAddress,
    lead.address,
    lead.city,
    lead.state,
    lead.zipCode,
    lead.postalCode,
  );

const createEstimateDocumentNumber = (estimateId: string): string =>
  `EST-${estimateId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toUpperCase() || "DRAFT"}`;

const parseCustomQuoteNumber = (quoteNumber?: string | null): number => {
  const match = String(quoteNumber || "").match(/^Quote-(\d+)$/i);
  return match ? Number(match[1]) : 0;
};

/* ─── WizardData type ────────────────────────────────────── */

interface WizardData {
  // Step 1: Client Info
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  clientCompany: string;
  sourceType: "client" | "lead" | "manual";
  leadId: string;
  // Step 2: Address
  address: string;
  placeId: string;
  latitude: number;
  longitude: number;
  satelliteImageUrl: string;
  eagleViewReportUrl: string;
  photoUrls: EstimatePhoto[];
  roofAreaSqft: number;
  confidence: number;
  processingTimeSec: number;
  aiModel: string;
  pitch: string;
  roofType: string;
  stories: number;
  layers: number;
  wastePercent: number;
  measurementSource: string;
  tearOffRequired: boolean;
  // Step 3: Materials
  shingleType: string;
  shingleQty: number;
  shinglePricePerSq: number;
  underlaymentQty: number;
  underlaymentCost: number;
  iceWaterShieldQty: number;
  iceWaterShieldCost: number;
  ridgeCapQty: number;
  ridgeCapCost: number;
  starterStripQty: number;
  starterStripCost: number;
  flashingQty: number;
  flashingCostWizard: number;
  ventQty: number;
  ventCostWizard: number;
  nailsAccessoriesQty: number;
  nailsAccessoriesCost: number;
  // Step 3
  laborCostPerSquare: number;
  numberOfLaborers: number;
  daysRequired: number;
  laborRatePerWorker: number;
  // Step 4
  dumpsterCost: number;
  permitCost: number;
  deliveryFee: number;
  equipmentRentalCost: number;
  disposalFee: number;
  // Step 5
  overheadPercent: number;
  profitMarginPercent: number;
  taxPercent: number;
  // Notes
  notes: string;
  clientId: string;
  // Dynamic materials
  otherMaterials: OtherMaterial[];
}

type SectionId =
  | "client"
  | "address"
  | "materials"
  | "labor"
  | "extras"
  | "profit"
  | "summary";

const DEFAULT_DATA: WizardData = {
  clientName: "", clientEmail: "", clientPhone: "", clientCompany: "",
  sourceType: "manual", leadId: "",
  address: "", placeId: "", latitude: 0, longitude: 0, satelliteImageUrl: "", eagleViewReportUrl: "", photoUrls: [],
  roofAreaSqft: 0, confidence: 0, processingTimeSec: 0, aiModel: "",
  pitch: "", roofType: "gable", stories: 1, layers: 1, wastePercent: 10,
  measurementSource: "", tearOffRequired: false,
  shingleType: "Architectural Shingles",
  shingleQty: 1, shinglePricePerSq: 0,
  underlaymentQty: 1, underlaymentCost: 0,
  iceWaterShieldQty: 1, iceWaterShieldCost: 0,
  ridgeCapQty: 1, ridgeCapCost: 0,
  starterStripQty: 1, starterStripCost: 0,
  flashingQty: 1, flashingCostWizard: 0,
  ventQty: 1, ventCostWizard: 0,
  nailsAccessoriesQty: 1, nailsAccessoriesCost: 0,
  laborCostPerSquare: 0, numberOfLaborers: 3, daysRequired: 2, laborRatePerWorker: 350,
  dumpsterCost: 0, permitCost: 0, deliveryFee: 0, equipmentRentalCost: 0, disposalFee: 0,
  overheadPercent: 10, profitMarginPercent: 20, taxPercent: 13,
  notes: "", clientId: "",
  otherMaterials: [],
};

const ESTIMATE_SECTIONS: { id: SectionId; title: string; shortLabel: string; icon: string; description: string }[] = [
  { id: "client", title: "Client / Lead Information", shortLabel: "Client", icon: "👤", description: "Search or enter contact details." },
  { id: "address", title: "Address & Roof Measurement", shortLabel: "Address", icon: "📍", description: "Property address and EagleView data." },
  { id: "materials", title: "Material Pricing", shortLabel: "Materials", icon: "🧱", description: "Shingles, accessories, and extras." },
  { id: "labor", title: "Labor Inputs", shortLabel: "Labor", icon: "👷", description: "Crew size, days, and labor rate." },
  { id: "extras", title: "Equipment & Extra Costs", shortLabel: "Extras", icon: "🔧", description: "Dumpsters, permits, and rentals." },
  { id: "profit", title: "Profit & Overhead", shortLabel: "Profit", icon: "💰", description: "Margins, overhead, and tax." },
  { id: "summary", title: "Estimate Summary", shortLabel: "Summary", icon: "📋", description: "Final review and generation." },
];

const MOBILE_ACTION_BAR_OFFSET = "calc(env(safe-area-inset-bottom, 0px) + var(--mobile-browser-bottom-offset, 0px) + 8px)";
const MOBILE_PAGE_BOTTOM_PADDING = "calc(132px + var(--mobile-browser-bottom-offset, 0px))";

/* ─── Styled Input ───────────────────────────────────────── */

const inputBaseStyle: React.CSSProperties = {
  width: "100%", borderRadius: 8,
  border: "1px solid hsl(var(--border))", fontSize: 13, outline: "none",
  background: "#fff", color: "hsl(var(--foreground))", transition: "border-color .15s",
  boxSizing: "border-box",
};

const inputStyle: React.CSSProperties = {
  ...inputBaseStyle,
  padding: "10px 14px",
};

const inputStyleCompact: React.CSSProperties = {
  ...inputBaseStyle,
  padding: "8px 10px",
  fontSize: 12,
};

const responsiveGrid = (
  isCompact: boolean,
  desktopColumns: string,
  mobileColumns = "1fr",
  gap = 12,
): React.CSSProperties => ({
  display: "grid",
  gridTemplateColumns: isCompact ? mobileColumns : desktopColumns,
  gap,
});

const responsiveSplitRow = (
  isCompact: boolean,
  desktopAlignment: React.CSSProperties["alignItems"] = "center",
): React.CSSProperties => ({
  display: "flex",
  justifyContent: "space-between",
  alignItems: isCompact ? "flex-start" : desktopAlignment,
  flexDirection: isCompact ? "column" : "row",
  gap: isCompact ? 8 : 12,
});

const responsiveInlineBetween = (isCompact: boolean): React.CSSProperties => ({
  display: "flex",
  justifyContent: "space-between",
  alignItems: isCompact ? "flex-start" : "center",
  flexWrap: isCompact ? "wrap" : "nowrap",
  gap: isCompact ? 8 : 12,
});

function Field({ label, children, hint, compact }: { label: string; children: React.ReactNode; hint?: string; compact?: boolean }) {
  return (
    <div style={{ marginBottom: compact ? 10 : 16 }}>
      <label style={{ display: "block", fontSize: compact ? 11 : 12, fontWeight: 600, color: "hsl(var(--muted-foreground))", marginBottom: compact ? 3 : 5 }}>{label}</label>
      {children}
      {hint && <div style={{ fontSize: 11, color: "hsl(var(--muted-foreground))", marginTop: 3 }}>{hint}</div>}
    </div>
  );
}

function NumberInput({ value, onChange, prefix, suffix, ...rest }: {
  value: number; onChange: (v: number) => void; prefix?: string; suffix?: string;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  return (
    <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
      {prefix && <span style={{ position: "absolute", left: 12, color: "hsl(var(--muted-foreground))", fontSize: 13, pointerEvents: "none" }}>{prefix}</span>}
      <input
        type="number"
        value={value || ""}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
        style={{ ...inputStyle, paddingLeft: prefix ? 28 : 14, paddingRight: suffix ? 36 : 14 }}
        {...rest}
      />
      {suffix && <span style={{ position: "absolute", right: 12, color: "hsl(var(--muted-foreground))", fontSize: 12, pointerEvents: "none" }}>{suffix}</span>}
    </div>
  );
}

/* ─── Progress Indicator ─────────────────────────────────── */

function StepIndicator({ current }: { current: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 0, marginBottom: 28 }}>
      {STEPS.map((s, i) => {
        const done = s.num < current;
        const active = s.num === current;
        return (
          <div key={s.num} style={{ display: "flex", alignItems: "center" }}>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4, minWidth: 70 }}>
              <div style={{
                width: 38, height: 38, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center",
                fontWeight: 700, fontSize: 14,
                background: done ? "hsl(var(--success))" : active ? "linear-gradient(135deg,hsl(var(--primary)),hsl(var(--primary)))" : "hsl(var(--sunken))",
                color: done || active ? "#fff" : "hsl(var(--muted-foreground))",
                boxShadow: active ? "0 2px 12px rgba(102,55,244,.3)" : "none",
                transition: "all .3s ease",
              }}>
                {done ? (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
                ) : s.icon}
              </div>
              <span style={{
                fontSize: 10, fontWeight: 600,
                color: active ? "hsl(var(--primary))" : done ? "hsl(var(--success))" : "hsl(var(--muted-foreground))",
              }}>{s.label}</span>
            </div>
            {i < STEPS.length - 1 && (
              <div style={{
                width: 40, height: 3, borderRadius: 2, margin: "0 4px", marginBottom: 18,
                background: done ? "hsl(var(--success))" : "hsl(var(--border))",
                transition: "background .3s ease",
              }} />
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ─── Main Wizard ────────────────────────────────────────── */

export default function RoofEstimatorWizard() {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();
  const { isMobile, isTablet, width } = useIsMobile();
  const isCompact = isMobile || isTablet;
  const summaryChipColumns = isCompact
    ? width < 480
      ? "1fr"
      : "repeat(2, minmax(0, 1fr))"
    : "repeat(auto-fit, minmax(160px, 1fr))";

  const [data, setData] = useState<WizardData>(DEFAULT_DATA);
  const [saving, setSaving] = useState(false);
  const [estimateId, setEstimateId] = useState<string | null>(id || null);
  const [activeSection, setActiveSection] = useState<SectionId>("client");

  // Step 1: Client/Lead
  const [clients, setClients] = useState<ClientEntity[]>([]);
  const [leads, setLeads] = useState<LeadEntity[]>([]);
  const [clientSearchQ, setClientSearchQ] = useState("");
  const [selectionLoading, setSelectionLoading] = useState(false);

  // Step 2 specific
  // const [detecting, setDetecting] = useState(false); // AI detection disabled
  const [eagleViewLoading, setEagleViewLoading] = useState(false);
  const [eagleViewStatus, setEagleViewStatus] = useState<string>("");
  const [eagleViewError, setEagleViewError] = useState<string>("");

  // Wallet balance
  const [walletBalance, setWalletBalance] = useState<number | null>(null);;
  const [companyProfile, setCompanyProfile] = useState<CompanyProfile | null>(null);

  // Update helper
  const up = useCallback(<K extends keyof WizardData>(key: K, val: WizardData[K]) => {
    setData((prev) => ({ ...prev, [key]: val }));
  }, []);

  const resetEagleViewMeasurement = useCallback((updates: Partial<WizardData> = {}) => {
    setData((prev) => ({
      ...prev,
      satelliteImageUrl: "",
      eagleViewReportUrl: "",
      photoUrls: [],
      roofAreaSqft: 0,
      confidence: 0,
      processingTimeSec: 0,
      aiModel: "",
      pitch: "",
      measurementSource: "",
      ...updates,
    }));
  }, []);

  const handleSourceTypeChange = useCallback((nextSourceType: WizardData["sourceType"]) => {
    setClientSearchQ("");
    setData((prev) => {
      if (prev.sourceType === nextSourceType) {
        return prev;
      }

      if (nextSourceType === "manual") {
        return {
          ...prev,
          sourceType: "manual",
          clientId: "",
          leadId: "",
        };
      }

      return {
        ...prev,
        sourceType: nextSourceType,
        clientId: "",
        leadId: "",
        clientName: "",
        clientEmail: "",
        clientPhone: "",
        clientCompany: "",
      };
    });
  }, []);

  const clearSelectedSource = useCallback(() => {
    setClientSearchQ("");
    setData((prev) => ({
      ...prev,
      sourceType: "manual",
      clientId: "",
      leadId: "",
      clientName: "",
      clientEmail: "",
      clientPhone: "",
      clientCompany: "",
    }));
  }, []);

  const handleSelectClient = useCallback(async (clientId: string) => {
    if (!clientId) return;

    setSelectionLoading(true);
    try {
      const clientRecord = await getClientById(clientId);
      const normalizedClient = (clientRecord || {}) as Record<string, unknown>;

      resetEagleViewMeasurement({
        sourceType: "client",
        clientId,
        leadId: "",
        clientName: getClientRecordName(normalizedClient),
        clientEmail: getClientRecordEmail(normalizedClient),
        clientPhone: getClientRecordPhone(normalizedClient),
        clientCompany: getClientRecordCompany(normalizedClient),
        address: getClientRecordAddress(normalizedClient),
        placeId: "",
        latitude: 0,
        longitude: 0,
      });
      setClientSearchQ("");
    } catch (error) {
      console.error("Failed to load client details for roof estimate:", error);
      toast({
        title: "Error",
        description: "Failed to load the selected client details.",
        variant: "destructive",
      });
    } finally {
      setSelectionLoading(false);
    }
  }, [resetEagleViewMeasurement, toast]);

  const handleSelectLead = useCallback(async (leadId: string) => {
    if (!leadId) return;

    setSelectionLoading(true);
    try {
      const leadRecord = await getLeadById(leadId);
      const normalizedLead = (leadRecord || {}) as Record<string, unknown>;

      resetEagleViewMeasurement({
        sourceType: "lead",
        clientId: "",
        leadId,
        clientName: getLeadRecordName(normalizedLead),
        clientEmail: getLeadRecordEmail(normalizedLead),
        clientPhone: getLeadRecordPhone(normalizedLead),
        clientCompany: getLeadRecordCompany(normalizedLead),
        address: getLeadRecordAddress(normalizedLead),
        placeId: "",
        latitude: 0,
        longitude: 0,
      });
      setClientSearchQ("");
    } catch (error) {
      console.error("Failed to load lead details for roof estimate:", error);
      toast({
        title: "Error",
        description: "Failed to load the selected lead details.",
        variant: "destructive",
      });
    } finally {
      setSelectionLoading(false);
    }
  }, [resetEagleViewMeasurement, toast]);

  // Load clients + leads + wallet on mount
  useEffect(() => {
    (async () => {
      try {
        const [c, l] = await Promise.all([getClients(), getLeads()]);
        setClients(c);
        setLeads(l);
      } catch { /* silent */ }
      // Fetch wallet balance separately (non-blocking)
      try {
        const w = await getWallet();
        setWalletBalance(w.balance);
      } catch { /* silent — wallet may not exist yet */ }
      try {
        const profile = await getCompanyProfile();
        setCompanyProfile(profile);
      } catch { /* silent — branding is optional */ }
    })();
  }, []);

  // Load existing estimate when editing
  useEffect(() => {
    if (id) {
      (async () => {
        try {
          const est = await getEstimateById(id);
          const previewSource = splitPreviewSource(est.satelliteImageUrl || "");
          const estimateLeadName = est.lead
            ? `${readString(est.lead.firstName)} ${readString(est.lead.lastName)}`.trim()
            : "";
          setEstimateId(est.id);
          setData({
            clientName: est.client?.clientName || estimateLeadName || "",
            clientEmail: est.client?.primaryEmail || est.lead?.email || "",
            clientPhone: est.client?.primaryPhone || est.lead?.phone || "",
            clientCompany: est.client?.companyName || est.lead?.companyName || est.client?.clientName || "",
            sourceType: est.leadId ? "lead" : est.clientId ? "client" : "manual",
            leadId: est.leadId || "",
            address: est.address || "", placeId: "", latitude: est.latitude || 0,
            longitude: est.longitude || 0, satelliteImageUrl: previewSource.imageUrl,
            eagleViewReportUrl: previewSource.reportUrl,
            photoUrls: normalizeEstimatePhotos(est.photoUrls),
            roofAreaSqft: est.roofAreaSqft || 0, confidence: est.confidence || 0,
            processingTimeSec: est.processingTimeSec || 0, aiModel: est.aiModel || "",
            pitch: est.pitch || "", roofType: est.roofType || "gable",
            stories: est.stories || 1, layers: est.layers || 1,
            wastePercent: est.wastePercent ?? 10, measurementSource: est.measurementSource || "",
            tearOffRequired: est.tearOffRequired || false,
            shingleType: est.shingleType || "Architectural Shingles",
            shingleQty: 1, shinglePricePerSq: est.shinglePricePerSq || 0,
            underlaymentQty: 1, underlaymentCost: est.underlaymentCost || 0,
            iceWaterShieldQty: 1, iceWaterShieldCost: est.iceWaterShieldCost || 0,
            ridgeCapQty: 1, ridgeCapCost: est.ridgeCapCost || 0,
            starterStripQty: 1, starterStripCost: est.starterStripCost || 0,
            flashingQty: 1, flashingCostWizard: est.flashingCostWizard || 0,
            ventQty: 1, ventCostWizard: est.ventCostWizard || 0,
            nailsAccessoriesQty: 1, nailsAccessoriesCost: est.nailsAccessoriesCost || 0,
            laborCostPerSquare: est.laborCostPerSquare || 0,
            numberOfLaborers: est.numberOfLaborers || 3,
            daysRequired: est.daysRequired || 2,
            laborRatePerWorker: est.laborRatePerWorker || 350,
            dumpsterCost: est.dumpsterCost || 0,
            permitCost: est.permitCost || 0,
            deliveryFee: est.deliveryFee || 0,
            equipmentRentalCost: est.equipmentRentalCost || 0,
            disposalFee: est.disposalFee || 0,
            overheadPercent: est.overheadPercent ?? 10,
            profitMarginPercent: est.profitMarginPercent ?? 20,
            taxPercent: est.taxPercent ?? 13,
            notes: est.notes || "", clientId: est.clientId || "",
            otherMaterials: [],
          });
        } catch {
          toast({ title: "Error", description: "Failed to load estimate", variant: "destructive" });
          navigate("/roof-estimator");
        }
      })();
    }
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ── Computed totals ──────────────────────────── */

  const otherMaterialsTotal = useMemo(() =>
    data.otherMaterials.reduce((s, m) => s + ((m.qty || 1) * (m.cost || 0)), 0), [data.otherMaterials]);

  const totalMaterialCost = useMemo(() =>
    (data.shingleQty * data.shinglePricePerSq) +
    (data.underlaymentQty * data.underlaymentCost) +
    (data.iceWaterShieldQty * data.iceWaterShieldCost) +
    (data.ridgeCapQty * data.ridgeCapCost) +
    (data.starterStripQty * data.starterStripCost) +
    (data.flashingQty * data.flashingCostWizard) +
    (data.ventQty * data.ventCostWizard) +
    (data.nailsAccessoriesQty * data.nailsAccessoriesCost) +
    otherMaterialsTotal, [data, otherMaterialsTotal]);

  const totalLaborCost = useMemo(() =>
    data.numberOfLaborers * data.daysRequired * data.laborRatePerWorker, [data]);

  const totalEquipmentCost = useMemo(() =>
    data.dumpsterCost + data.permitCost + data.deliveryFee +
    data.equipmentRentalCost + data.disposalFee, [data]);

  const subtotal = totalMaterialCost + totalLaborCost + totalEquipmentCost;
  const overheadAmount = subtotal * (data.overheadPercent / 100);
  const profitAmount = subtotal * (data.profitMarginPercent / 100);
  const preTotal = subtotal + overheadAmount + profitAmount;
  const taxAmount = preTotal * (data.taxPercent / 100);
  const finalPrice = preTotal + taxAmount;
  const roofSquares = data.roofAreaSqft / 100;
  const pricePerSquare = roofSquares > 0 ? finalPrice / roofSquares : 0;
  const hasValidEagleViewMeasurement =
    data.measurementSource === "eagleview"
    && data.roofAreaSqft > 0
    && Boolean(data.pitch.trim());
  const canGenerateEstimate = hasValidEagleViewMeasurement && !saving && !eagleViewLoading;

  const getSectionValidation = useCallback((sectionId: SectionId): { valid: boolean; message: string } => {
    switch (sectionId) {
      case "client":
        if (data.sourceType === "client" && !data.clientId) {
          return { valid: false, message: "Select a client from the dropdown or switch to manual entry." };
        }
        if (data.sourceType === "lead" && !data.leadId) {
          return { valid: false, message: "Select a lead from the dropdown or switch to manual entry." };
        }
        if (!data.clientName.trim()) {
          return { valid: false, message: "Enter the client or contact name to continue." };
        }
        if (data.clientEmail.trim() && !isValidEmail(data.clientEmail)) {
          return { valid: false, message: "Enter a valid client email address to continue." };
        }
        return { valid: true, message: "" };
      case "address":
        if (!data.address.trim()) {
          return { valid: false, message: "Select the property address first." };
        }
        if (!hasValidEagleViewMeasurement) {
          return {
            valid: false,
            message: eagleViewError || "Load valid EagleView roof area and pitch before continuing.",
          };
        }
        return { valid: true, message: "" };
      case "materials":
        if (!data.shingleType.trim()) {
          return { valid: false, message: "Enter the shingle type to continue." };
        }
        return { valid: true, message: "" };
      case "labor":
        if (data.numberOfLaborers <= 0) {
          return { valid: false, message: "Number of laborers must be greater than 0." };
        }
        if (data.daysRequired <= 0) {
          return { valid: false, message: "Days required must be greater than 0." };
        }
        if (data.laborRatePerWorker <= 0) {
          return { valid: false, message: "Rate per worker / day must be greater than 0." };
        }
        return { valid: true, message: "" };
      case "extras":
        return { valid: true, message: "" };
      case "profit":
        if (data.overheadPercent < 0 || data.overheadPercent > 100) {
          return { valid: false, message: "Overhead must be between 0% and 100%." };
        }
        if (data.profitMarginPercent < 0 || data.profitMarginPercent > 100) {
          return { valid: false, message: "Profit margin must be between 0% and 100%." };
        }
        if (data.taxPercent < 0 || data.taxPercent > 100) {
          return { valid: false, message: "Tax must be between 0% and 100%." };
        }
        return { valid: true, message: "" };
      case "summary":
        if (!hasValidEagleViewMeasurement) {
          return {
            valid: false,
            message: eagleViewError || "Load valid EagleView roof area and pitch before generating the estimate.",
          };
        }
        return { valid: true, message: "" };
      default:
        return { valid: true, message: "" };
    }
  }, [data, eagleViewError, hasValidEagleViewMeasurement]);

  const currentSectionValidation = getSectionValidation(activeSection);

  const moveToSection = useCallback((targetSectionId: SectionId) => {
    const targetIndex = ESTIMATE_SECTIONS.findIndex((section) => section.id === targetSectionId);
    const currentIndex = ESTIMATE_SECTIONS.findIndex((section) => section.id === activeSection);

    if (targetIndex <= currentIndex) {
      setActiveSection(targetSectionId);
      return;
    }

    for (let index = 0; index < targetIndex; index += 1) {
      const section = ESTIMATE_SECTIONS[index];
      const validation = getSectionValidation(section.id);
      if (!validation.valid) {
        setActiveSection(section.id);
        toast({
          title: "Complete This Section First",
          description: validation.message,
          variant: "destructive",
        });
        return;
      }
    }

    setActiveSection(targetSectionId);
  }, [activeSection, getSectionValidation, toast]);

  const handleNextSection = useCallback(() => {
    const currentIndex = ESTIMATE_SECTIONS.findIndex((section) => section.id === activeSection);
    const currentValidation = getSectionValidation(activeSection);

    if (!currentValidation.valid) {
      toast({
        title: "Section Incomplete",
        description: currentValidation.message,
        variant: "destructive",
      });
      return;
    }

    const nextSection = ESTIMATE_SECTIONS[currentIndex + 1];
    if (nextSection) {
      setActiveSection(nextSection.id);
    }
  }, [activeSection, getSectionValidation, toast]);

  const handlePreviousSection = useCallback(() => {
    const currentIndex = ESTIMATE_SECTIONS.findIndex((section) => section.id === activeSection);
    const previousSection = ESTIMATE_SECTIONS[currentIndex - 1];
    if (previousSection) {
      setActiveSection(previousSection.id);
    }
  }, [activeSection]);

  /* ── Address autocomplete ─────────────────────── */

  const handleAddressInput = useCallback((val: string) => {
    resetEagleViewMeasurement({
      address: val,
      placeId: "",
      latitude: 0,
      longitude: 0,
    });
    setEagleViewError("");
  }, [resetEagleViewMeasurement]);

  const selectAddress = useCallback(async (details: PlaceDetailsResult) => {
    const resolvedAddress = details.formattedAddress || details.addressLine1 || "";
    const normalizedPlaceId = details.placeId || "";
    const hasResolvedCoordinates = Number.isFinite(details.lat) && Number.isFinite(details.lng) && !(details.lat === 0 && details.lng === 0);
    const hasStructuredSandboxFields = Boolean(details.city || details.state || details.postalCode || details.country);

    resetEagleViewMeasurement({
      address: resolvedAddress,
      placeId: normalizedPlaceId,
      latitude: hasResolvedCoordinates ? details.lat : 0,
      longitude: hasResolvedCoordinates ? details.lng : 0,
    });
    setEagleViewError("");

    if (!resolvedAddress) {
      setEagleViewError("Could not load the selected property details.");
      toast({ title: "Warning", description: "Could not load the selected property details" });
      return;
    }

    if (hasStructuredSandboxFields && !isEagleViewSandboxPlace(details)) {
      const message = "EagleView sandbox currently supports Omaha, Nebraska addresses only. Pick an Omaha address from autocomplete to continue.";
      resetEagleViewMeasurement({
        address: resolvedAddress,
        placeId: normalizedPlaceId,
        latitude: hasResolvedCoordinates ? details.lat : 0,
        longitude: hasResolvedCoordinates ? details.lng : 0,
      });
      setEagleViewError(message);
      toast({
        title: "Sandbox Address Required",
        description: message,
        variant: "destructive",
      });
      return;
    }

    // EagleView measurement order + imagery
    setEagleViewLoading(true);
    setEagleViewStatus("Checking EagleView sandbox measurements…");

    try {
      const requestPayload = details.addressLine1 && (details.city || details.state || details.postalCode)
        ? {
            addressLine1: details.addressLine1,
            city: details.city,
            state: details.state,
            postalCode: details.postalCode,
            country: details.country,
            ...(hasResolvedCoordinates ? { latitude: details.lat, longitude: details.lng } : {}),
          }
        : resolvedAddress;
      const report = await requestEagleViewInstant(requestPayload);

      const roofArea = parseMeasurementNumber(report.area);
      const pitch = normalizePitch(report);
      if (roofArea === null || roofArea <= 0 || !pitch) {
        throw new Error("EagleView lookup failed: Missing roof data");
      }

      const previewSource = splitPreviewSource(report.imageDataUrl || report.imageUrl || "");
      setData((prev) => ({
        ...prev,
        address: resolvedAddress || prev.address,
        placeId: normalizedPlaceId,
        latitude: hasResolvedCoordinates ? details.lat : prev.latitude,
        longitude: hasResolvedCoordinates ? details.lng : prev.longitude,
        roofAreaSqft: roofArea,
        pitch,
        roofType: report.roofType || prev.roofType,
        satelliteImageUrl: previewSource.imageUrl,
        eagleViewReportUrl: "",
        photoUrls: normalizeEstimatePhotos(report.obliqueImages),
        measurementSource: "eagleview",
        aiModel: "eagleview",
      }));
      setEagleViewError("");

      toast({
        title: "📡 EagleView Data Loaded",
        description: `Area: ${report.area} | Pitch: ${pitch}${previewSource.imageUrl ? " | Image: Loaded" : ""}`,
      });
    } catch (err: any) {
      resetEagleViewMeasurement({
        address: resolvedAddress,
        placeId: normalizedPlaceId,
        latitude: hasResolvedCoordinates ? details.lat : 0,
        longitude: hasResolvedCoordinates ? details.lng : 0,
      });
      const message = err?.message || "Unable to fetch roof data from EagleView.";
      setEagleViewError(message);
      toast({
        title: "EagleView Error",
        description: message,
        variant: "destructive",
      });
    } finally {
      setEagleViewLoading(false);
      setEagleViewStatus("");
    }
  }, [resetEagleViewMeasurement, toast]);

  // Keep the wizard on the EagleView sandbox flow only.

  /* ── Create Estimate ──────────────────────────── */

  const buildPayload = useCallback((): SaveEstimatePayload => {
    if (!hasValidEagleViewMeasurement) {
      throw new Error("Valid EagleView roof area and pitch are required before saving this estimate.");
    }

    return {
      address: data.address, latitude: data.latitude, longitude: data.longitude,
      satelliteImageUrl: data.satelliteImageUrl, roofAreaSqft: data.roofAreaSqft,
      confidence: data.confidence, processingTimeSec: data.processingTimeSec,
      aiModel: data.aiModel, pricePerSqft: data.roofAreaSqft > 0 ? finalPrice / data.roofAreaSqft : 0,
      manualAdjustment: 0, totalEstimate: finalPrice,
      snowMode: false, notes: data.notes || undefined,
      clientId: data.sourceType === "client" ? (data.clientId || null) : null,
      leadId: data.sourceType === "lead" ? (data.leadId || null) : null,
      pitch: data.pitch, roofType: data.roofType, stories: data.stories, layers: data.layers,
      measurementSource: data.measurementSource || undefined, tearOffRequired: data.tearOffRequired,
      photoUrls: data.photoUrls.length > 0 ? data.photoUrls : undefined,
      wastePercent: data.wastePercent,
      shingleType: data.shingleType, shinglePricePerSq: data.shinglePricePerSq,
      underlaymentCost: data.underlaymentCost, iceWaterShieldCost: data.iceWaterShieldCost,
      ridgeCapCost: data.ridgeCapCost, starterStripCost: data.starterStripCost,
      flashingCostWizard: data.flashingCostWizard, ventCostWizard: data.ventCostWizard,
      nailsAccessoriesCost: data.nailsAccessoriesCost, totalMaterialCost,
      laborCostPerSquare: data.laborCostPerSquare, numberOfLaborers: data.numberOfLaborers,
      daysRequired: data.daysRequired, laborRatePerWorker: data.laborRatePerWorker, totalLaborCost,
      dumpsterCost: data.dumpsterCost, permitCost: data.permitCost, deliveryFee: data.deliveryFee,
      equipmentRentalCost: data.equipmentRentalCost, disposalFee: data.disposalFee, totalEquipmentCost,
      overheadPercent: data.overheadPercent, profitMarginPercent: data.profitMarginPercent,
      taxPercent: data.taxPercent, overheadAmount, profitAmount, taxAmount,
      finalEstimatePrice: finalPrice, currentStep: 7, status: "draft",
    };
  }, [data, finalPrice, hasValidEagleViewMeasurement, totalMaterialCost, totalLaborCost, totalEquipmentCost, overheadAmount, profitAmount, taxAmount]);

  const handleComplete = useCallback(async () => {
    if (!hasValidEagleViewMeasurement) {
      toast({
        title: "EagleView Data Required",
        description: eagleViewError || "Load valid EagleView roof measurements before generating the estimate.",
        variant: "destructive",
      });
      return;
    }

    setSaving(true);
    try {
      // Check wallet balance first
      try {
        const balanceCheck = await checkBalance(20);
        if (!balanceCheck.sufficient) {
          toast({
            title: "Insufficient Wallet Balance",
            description: `You need $20.00 but only have $${balanceCheck.currentBalance.toFixed(2)}. Please add funds.`,
            variant: "destructive",
          });
          setSaving(false);
          return;
        }
      } catch {
        // If wallet check fails, proceed anyway (wallet may not be set up)
      }
      const payload = { ...buildPayload(), status: "completed", currentStep: 7 };
      let savedId = estimateId;
      if (estimateId) {
        await updateEstimate(estimateId, payload);
      } else {
        const result = await saveEstimate(payload);
        savedId = result.id;
        setEstimateId(result.id);
      }

      const estimateDocumentNumber = createEstimateDocumentNumber(savedId || "NEW");
      const linkedLeadId = data.sourceType === "lead" && data.leadId ? data.leadId : undefined;
      const linkedClientId = data.sourceType === "client" && data.clientId ? data.clientId : undefined;

      let linkedQuote: QuoteEntity | null = null;
      try {
        const relatedQuoteParams = linkedLeadId
          ? { leadId: linkedLeadId, limit: 100 }
          : linkedClientId
            ? { clientId: linkedClientId, limit: 100 }
            : { limit: 100 };

        const existingQuotes = await getQuotes(relatedQuoteParams);
        linkedQuote = existingQuotes.data.find((quote) => quote.roofEstimateId === savedId) || null;

        let nextQuoteNumber = linkedQuote?.quoteNumber || "";
        if (!nextQuoteNumber) {
          const customQuotes = await getQuotes({
            search: "Quote-",
            sortBy: "quoteNumber",
            sortOrder: "desc",
            limit: 100,
          });
          const maxCustomQuote = customQuotes.data.reduce(
            (currentMax, quote) => Math.max(currentMax, parseCustomQuoteNumber(quote.quoteNumber)),
            0,
          );
          const nextQuoteIndex = Math.max(maxCustomQuote, customQuotes.meta.total) + 1;
          nextQuoteNumber = `Quote-${String(nextQuoteIndex).padStart(2, "0")}`;
        }

        const quotePayload: Record<string, unknown> = {
          clientId: linkedClientId || null,
          leadId: linkedLeadId || null,
          validUntil: new Date(Date.now() + (30 * 24 * 60 * 60 * 1000)).toISOString(),
          currency: "CAD",
          taxRate: 0,
          discountAmount: 0,
          notes: data.notes?.trim() || `Generated from roof estimate ${estimateDocumentNumber}`,
          terms: "See attached estimate report for EagleView sandbox measurements and estimate context.",
          items: [
            {
              description: `Roofing quote for ${data.address}`,
              quantity: 1,
              unitPrice: finalPrice,
              total: finalPrice,
              sortOrder: 0,
            },
          ],
          roofEstimateId: savedId || null,
        };

        linkedQuote = linkedQuote
          ? await updateLinkedQuote(linkedQuote.id, quotePayload)
          : await createQuote({
            quoteNumber: nextQuoteNumber,
            ...quotePayload,
          });
      } catch (quoteError) {
        console.error("Failed to create linked quote for roof estimate", quoteError);
        throw new Error("Could not create the linked quote record.");
      }

      const estimatePdfFileName = "Estimate Report.pdf";
      const quotePdfFileName = `${linkedQuote.quoteNumber}.pdf`;

      // Generate PDFs
      toast({ title: "Generating Reports…", description: "Building your estimate documents" });
      const estimatePdfBlob = await generateEstimatePDF({
        // Client / Lead
        clientName: data.clientName,
        clientEmail: data.clientEmail,
        clientPhone: data.clientPhone,
        clientCompany: data.clientCompany,
        sourceType: data.sourceType,
        // Property
        address: data.address,
        roofAreaSqft: data.roofAreaSqft,
        pitch: data.pitch,
        roofType: data.roofType,
        stories: data.stories,
        layers: data.layers,
        wastePercent: data.wastePercent,
        measurementSource: data.measurementSource,
        tearOffRequired: data.tearOffRequired,
        confidence: data.confidence,
        satelliteImageUrl: data.satelliteImageUrl,
        photoUrls: data.photoUrls,
        // Materials (qty × unit price)
        shingleType: data.shingleType,
        shingleQty: data.shingleQty,
        shinglePricePerSq: data.shinglePricePerSq,
        underlaymentQty: data.underlaymentQty,
        underlaymentCost: data.underlaymentCost,
        iceWaterShieldQty: data.iceWaterShieldQty,
        iceWaterShieldCost: data.iceWaterShieldCost,
        ridgeCapQty: data.ridgeCapQty,
        ridgeCapCost: data.ridgeCapCost,
        starterStripQty: data.starterStripQty,
        starterStripCost: data.starterStripCost,
        flashingQty: data.flashingQty,
        flashingCostWizard: data.flashingCostWizard,
        ventQty: data.ventQty,
        ventCostWizard: data.ventCostWizard,
        nailsAccessoriesQty: data.nailsAccessoriesQty,
        nailsAccessoriesCost: data.nailsAccessoriesCost,
        totalMaterialCost,
        otherMaterials: data.otherMaterials,
        // Labor
        laborCostPerSquare: data.laborCostPerSquare,
        numberOfLaborers: data.numberOfLaborers,
        daysRequired: data.daysRequired,
        laborRatePerWorker: data.laborRatePerWorker,
        totalLaborCost,
        // Equipment
        dumpsterCost: data.dumpsterCost,
        permitCost: data.permitCost,
        deliveryFee: data.deliveryFee,
        equipmentRentalCost: data.equipmentRentalCost,
        disposalFee: data.disposalFee,
        totalEquipmentCost,
        // Profit / Overhead / Tax
        overheadPercent: data.overheadPercent,
        profitMarginPercent: data.profitMarginPercent,
        taxPercent: data.taxPercent,
        overheadAmount,
        profitAmount,
        taxAmount,
        finalEstimatePrice: finalPrice,
        // Meta
        estimateId: savedId || "NEW",
        createdAt: new Date().toISOString(),
        notes: data.notes || undefined,
        branding: {
          companyName: companyProfile?.companyName || "ZODO CRM",
          companyLogoUrl: companyProfile?.logoUrl || null,
          companyEmail: companyProfile?.email || null,
          companyPhone: companyProfile?.phone || null,
          companyAddress: companyProfile?.address || null,
          companyDomain: companyProfile?.domain || null,
        },
      });

      const summaryPdfResult = await buildEstimateSummaryPdf({
        estimateNumber: linkedQuote.quoteNumber,
        createdAt: new Date().toISOString(),
        branding: {
          companyName: companyProfile?.companyName || "ZODO CRM",
          companyLogoUrl: companyProfile?.logoUrl || null,
          companyPhone: companyProfile?.phone || null,
          companyEmail: companyProfile?.email || null,
          companyAddress: companyProfile?.address || null,
        },
        client: {
          name: data.clientName || "Client",
          company: data.clientCompany || "",
          email: data.clientEmail || "",
          phone: data.clientPhone || "",
        },
        property: {
          address: data.address,
          roofAreaSqft: data.roofAreaSqft,
          roofSquares,
          pitch: data.pitch || "—",
          roofType: data.roofType || "—",
          stories: data.stories,
          layers: data.layers,
          shingleType: data.shingleType,
        },
        pricing: {
          materials: totalMaterialCost,
          labor: totalLaborCost,
          equipment: totalEquipmentCost,
          overheadLabel: `Overhead (${data.overheadPercent}%)`,
          overheadAmount,
          profitLabel: `Profit (${data.profitMarginPercent}%)`,
          profitAmount,
          taxLabel: `Tax (${data.taxPercent}%)`,
          taxAmount,
          total: finalPrice,
          pricePerSquare,
        },
        imagery: {
          orthoUrl: data.satelliteImageUrl,
          obliqueImages: data.photoUrls,
        },
        notes: data.notes || undefined,
      });

      // Download PDFs locally
      downloadPDFBlob(estimatePdfBlob, estimatePdfFileName);
      downloadPDFBlob(summaryPdfResult.blob, quotePdfFileName);

      // Upload PDFs to File Manager and link them to the related records.
      try {
        let projectId: string | undefined;
        if (linkedClientId) {
          try {
            const projects = await getProjects({ clientId: linkedClientId, limit: 1 });
            if (projects.length > 0) {
              projectId = String(projects[0].id);
            }
          } catch {
            // Upload without a project link if the client has no project yet.
          }
        }

        const uploadOptions = {
          projectId,
          clientId: linkedClientId,
          leadId: linkedLeadId,
          quoteId: linkedQuote.id,
        };

        const estimatePdfFile = new File([estimatePdfBlob], estimatePdfFileName, { type: "application/pdf" });
        const summaryPdfFile = new File([summaryPdfResult.blob], quotePdfFileName, { type: "application/pdf" });

        const [uploadedEstimatePdf, uploadedSummaryPdf] = await Promise.all([
          uploadFile(estimatePdfFile, uploadOptions),
          uploadFile(summaryPdfFile, uploadOptions),
        ]);

        const pdfUrl = uploadedEstimatePdf?.id;

        if (pdfUrl && savedId) {
          await updateEstimate(savedId, { pdfUrl } as any);
        }

        toast({
          title: "📁 PDFs Saved",
          description: projectId
            ? `Both PDFs saved to File Manager and linked to the project as ${uploadedSummaryPdf.name}`
            : linkedLeadId
              ? "Both PDFs saved to File Manager and linked to the selected lead"
              : "Both PDFs saved to File Manager and linked to the selected client",
        });
      } catch {
        // The user still receives both downloads even if the upload step fails.
      }

      // Charge wallet $20 for the estimate
      try {
        await chargeEstimate(savedId || "NEW");
        toast({ title: "💳 Wallet Charged", description: "$20.00 deducted for estimate generation" });
      } catch {
        // Wallet charge failed silently — estimate is already saved
      }

      toast({ title: "Estimate Completed", description: `Estimate Report and ${linkedQuote.quoteNumber} are ready.` });
      navigate("/roof-estimator");
    } catch (e: any) {
      toast({ title: "Error", description: e?.message || "Could not complete estimate", variant: "destructive" });
    } finally { setSaving(false); }
  }, [buildPayload, companyProfile, eagleViewError, estimateId, data, toast, navigate, totalMaterialCost, totalLaborCost, totalEquipmentCost, overheadAmount, profitAmount, taxAmount, finalPrice, hasValidEagleViewMeasurement, pricePerSquare, roofSquares]);

  const previewImageUrl = !isLikelyPdfUrl(data.satelliteImageUrl) ? data.satelliteImageUrl : "";
  const obliquePreviewImages = normalizeEstimatePhotos(data.photoUrls);
  const activeSectionConfig = ESTIMATE_SECTIONS.find((section) => section.id === activeSection) || ESTIMATE_SECTIONS[0];
  const activeSectionIndex = ESTIMATE_SECTIONS.findIndex((section) => section.id === activeSection);
  const sectionSummaries: Record<SectionId, string> = {
    client: data.clientName || data.clientEmail || "Search or enter contact details",
    address: hasValidEagleViewMeasurement
      ? `${roofSquares.toFixed(1)} squares loaded`
      : data.address || "Enter property address",
    materials: totalMaterialCost > 0 ? fmt(totalMaterialCost) : "Set material pricing",
    labor: totalLaborCost > 0 ? fmt(totalLaborCost) : "Add crew and labor rates",
    extras: totalEquipmentCost > 0 ? fmt(totalEquipmentCost) : "Optional permits and equipment",
    profit: finalPrice > 0 ? fmt(finalPrice) : "Set margins and tax",
    summary: canGenerateEstimate ? "Ready to generate" : "Waiting for roof data",
  };
  const sectionReady: Record<SectionId, boolean> = {
    client: getSectionValidation("client").valid,
    address: getSectionValidation("address").valid,
    materials: getSectionValidation("materials").valid,
    labor: getSectionValidation("labor").valid,
    extras: getSectionValidation("extras").valid,
    profit: getSectionValidation("profit").valid,
    summary: getSectionValidation("summary").valid,
  };

  const renderActiveSection = () => {
    switch (activeSection) {
      case "client":
        return (
          <Step1ClientInfo
            data={data}
            up={up}
            clients={clients}
            leads={leads}
            clientSearchQ={clientSearchQ}
            setClientSearchQ={setClientSearchQ}
            onSourceTypeChange={handleSourceTypeChange}
            onClearSelection={clearSelectedSource}
            onSelectClient={handleSelectClient}
            onSelectLead={handleSelectLead}
            selectionLoading={selectionLoading}
            isCompact={isCompact}
            hideHeader
          />
        );
      case "address":
        return (
          <Step2Address
            data={data}
            up={up}
            onAddressInput={handleAddressInput}
            onSelectAddress={selectAddress}
            eagleViewLoading={eagleViewLoading}
            eagleViewStatus={eagleViewStatus}
            eagleViewError={eagleViewError}
            isCompact={isCompact}
            hideHeader
          />
        );
      case "materials":
        return (
          <Step3Materials
            data={data}
            up={up}
            total={totalMaterialCost}
            otherMaterials={data.otherMaterials}
            onOtherMaterialsChange={(mats) => up("otherMaterials", mats)}
            isCompact={isCompact}
            hideHeader
          />
        );
      case "labor":
        return <Step4Labor data={data} up={up} total={totalLaborCost} isCompact={isCompact} hideHeader />;
      case "extras":
        return <Step5Extras data={data} up={up} total={totalEquipmentCost} isCompact={isCompact} hideHeader />;
      case "profit":
        return (
          <Step6Profit
            data={data}
            up={up}
            subtotal={subtotal}
            overheadAmount={overheadAmount}
            profitAmount={profitAmount}
            taxAmount={taxAmount}
            finalPrice={finalPrice}
            isCompact={isCompact}
            hideHeader
          />
        );
      case "summary":
        return (
          <Step7Final
            data={data}
            totalMaterialCost={totalMaterialCost}
            totalLaborCost={totalLaborCost}
            totalEquipmentCost={totalEquipmentCost}
            overheadAmount={overheadAmount}
            profitAmount={profitAmount}
            taxAmount={taxAmount}
            finalPrice={finalPrice}
            roofSquares={roofSquares}
            pricePerSquare={pricePerSquare}
            walletBalance={walletBalance}
            isCompact={isCompact}
            hideHeader
          />
        );
      default:
        return null;
    }
  };

  return (
    <div style={{
      padding: isMobile ? `12px 10px ${MOBILE_PAGE_BOTTOM_PADDING}` : isTablet ? "20px 20px 40px" : "24px 24px 40px",
      width: "100%",
      maxWidth: "min(1440px, 100%)",
      margin: "0 auto",
      fontFamily: "'Inter',sans-serif",
      boxSizing: "border-box",
      overflowX: "hidden",
    }}>
      <style>{`
        .roof-estimator-shell,
        .roof-estimator-nav,
        .roof-estimator-main,
        .roof-estimator-preview {
          min-width: 0;
          max-width: 100%;
        }

        .roof-estimator-shell {
          display: grid;
          grid-template-columns: minmax(210px, 230px) minmax(0, 1fr) minmax(300px, 340px);
          gap: 20px;
          align-items: start;
          width: 100%;
          overflow-x: hidden;
        }

        .roof-estimator-nav {
          position: sticky;
          top: 24px;
          width: 100%;
          overflow-x: hidden;
        }

        .roof-estimator-nav-list {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }

        .roof-estimator-main {
          min-width: 0;
          width: 100%;
          overflow-x: hidden;
        }

        .roof-estimator-preview {
          position: sticky;
          top: 24px;
          width: 100%;
          overflow-x: hidden;
        }

        .roof-estimator-main > *,
        .roof-estimator-preview > * {
          min-width: 0;
          max-width: 100%;
        }

        .roof-estimator-preview img {
          max-width: 100%;
        }

        .roof-estimator-action-bar {
          display: flex;
          justify-content: flex-end;
          align-items: center;
          gap: 10px;
          width: 100%;
          max-width: 100%;
          overflow-x: hidden;
          box-sizing: border-box;
        }

        @media (max-width: 1280px) {
          .roof-estimator-shell {
            grid-template-columns: minmax(200px, 220px) minmax(0, 1fr);
          }

          .roof-estimator-preview {
            grid-column: 1 / -1;
            position: static;
          }
        }

        @media (max-width: 980px) {
          .roof-estimator-shell {
            grid-template-columns: 1fr;
            gap: 16px;
          }

          .roof-estimator-nav {
            position: static;
          }

          .roof-estimator-nav-list {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 10px;
          }

          .roof-estimator-nav-list > button {
            min-width: 0;
            width: 100%;
          }

          .roof-estimator-action-bar {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            align-items: stretch;
          }
        }

        @media (max-width: 560px) {
          .roof-estimator-nav-list {
            grid-template-columns: 1fr;
          }

          .roof-estimator-action-bar {
            grid-template-columns: 1fr;
          }
        }

        @media (max-width: 768px) {
          .roof-estimator-main input[type="number"],
          .roof-estimator-main input[type="text"],
          .roof-estimator-main input[type="email"],
          .roof-estimator-main input[type="tel"],
          .roof-estimator-main select,
          .roof-estimator-main textarea {
            padding: 8px 10px !important;
            font-size: 12px !important;
          }
        }

        @media (max-width: 390px) {
          .roof-estimator-main input[type="number"],
          .roof-estimator-main input[type="text"],
          .roof-estimator-main input[type="email"],
          .roof-estimator-main input[type="tel"],
          .roof-estimator-main select,
          .roof-estimator-main textarea {
            padding: 7px 8px !important;
            font-size: 11px !important;
          }
        }
      `}</style>
      {/* Back to list */}
      <button onClick={() => navigate("/roof-estimator")} style={{
        display: "flex", alignItems: "center", gap: 6, background: "none", border: "none",
        color: "hsl(var(--muted-foreground))", fontSize: isMobile ? 12 : 13, fontWeight: 500, cursor: "pointer", marginBottom: isMobile ? 10 : 16,
        padding: 0,
      }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="15 18 9 12 15 6"/></svg>
        Back to Estimates
      </button>

      <div style={{ display: "flex", justifyContent: "space-between", gap: isMobile ? 12 : 20, alignItems: "flex-start", flexWrap: "wrap", marginBottom: isMobile ? 14 : 24, width: "100%", minWidth: 0 }}>
        <div style={{ flex: 1, minWidth: 0, width: isCompact ? "100%" : undefined }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
            <span style={{
              display: "inline-flex", alignItems: "center", gap: 6,
              padding: "6px 12px", borderRadius: 999, background: "rgba(15,23,42,.04)",
              border: "1px solid hsl(var(--border))", color: "hsl(var(--foreground))", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".06em",
            }}>
              {estimateId ? "Editing Estimate" : "EagleView Sandbox Workspace"}
            </span>
            {data.measurementSource === "eagleview" && (
              <span style={{
                display: "inline-flex", alignItems: "center", gap: 6,
                padding: "6px 12px", borderRadius: 999, background: "rgba(16,185,129,.08)",
                border: "1px solid rgba(16,185,129,.15)", color: "hsl(var(--success))", fontSize: 11, fontWeight: 700,
              }}>
                EagleView Connected
              </span>
            )}
          </div>

          <h1 style={{ fontSize: isMobile ? 20 : 28, fontWeight: 900, color: "hsl(var(--foreground))", marginBottom: isMobile ? 4 : 6, letterSpacing: "-0.03em" }}>
            {estimateId ? "Edit Estimate" : "Create Estimate"}
          </h1>
          {!isMobile && (
          <p style={{ color: "hsl(var(--muted-foreground))", fontSize: 14, maxWidth: 760, lineHeight: 1.6, marginBottom: 14 }}>
            Capture contact details, pull EagleView roof measurements, price the job, and generate the estimate from one cleaner workspace.
          </p>
          )}

          <div style={{
            display: "grid",
            gridTemplateColumns: summaryChipColumns,
            gap: isMobile ? 8 : 10,
            width: "100%",
          }}>
            {[
              { label: "Client", value: data.clientName || "Not selected" },
              { label: "Property", value: data.address || "Waiting for address" },
              { label: "Roof Area", value: hasValidEagleViewMeasurement ? `${data.roofAreaSqft.toLocaleString()} sq ft` : "No measurement yet" },
              { label: "Live Total", value: fmt(finalPrice) },
            ].map((chip) => (
              <div key={chip.label} style={{
                padding: isMobile ? "7px 10px" : "10px 12px", borderRadius: isMobile ? 10 : 12, background: "#fff",
                border: "1px solid hsl(var(--border))", boxShadow: "0 1px 3px rgba(15,23,42,.04)",
                minWidth: 0,
              }}>
                <div style={{ fontSize: isMobile ? 9 : 10, color: "hsl(var(--muted-foreground))", fontWeight: 700, textTransform: "uppercase", letterSpacing: ".05em", marginBottom: isMobile ? 2 : 4 }}>
                  {chip.label}
                </div>
                <div style={{ fontSize: isMobile ? 12 : 13, color: "hsl(var(--foreground))", fontWeight: 700, overflowWrap: "anywhere" }}>{chip.value}</div>
              </div>
            ))}
          </div>
        </div>

        {walletBalance !== null && (
          <div style={{
            minWidth: 0, width: isCompact ? "100%" : 280, maxWidth: isCompact ? "100%" : 280, background: "#fff", borderRadius: 16,
            border: "1px solid hsl(var(--border))", boxShadow: "0 8px 28px rgba(15,23,42,.06)",
            padding: "16px 18px",
          }}>
            <div style={{ fontSize: 11, fontWeight: 800, color: "hsl(var(--muted-foreground))", textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 6 }}>
              Wallet Check
            </div>
            <div style={{ fontSize: 20, fontWeight: 900, color: walletBalance >= 20 ? "hsl(var(--success))" : "hsl(var(--destructive))", marginBottom: 4 }}>
              ${walletBalance.toFixed(2)}
            </div>
            <div style={{ fontSize: 12, color: "hsl(var(--muted-foreground))", lineHeight: 1.5 }}>
              {walletBalance >= 20 ? "Ready to charge $20.00 when you generate this estimate." : "Add funds before generating the final estimate."}
            </div>
          </div>
        )}
      </div>

      <div className="roof-estimator-shell">
        <aside className="roof-estimator-nav" style={{
          background: "#fff",
          borderRadius: isMobile ? 14 : 18,
          border: "1px solid hsl(var(--border))",
          boxShadow: "0 10px 30px rgba(15,23,42,.05)",
          padding: isMobile ? 10 : 16,
        }}>
          <div style={{ fontSize: 11, fontWeight: 800, color: "hsl(var(--muted-foreground))", textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 12 }}>
            Estimator Sections
          </div>
          <div className="roof-estimator-nav-list">
            {ESTIMATE_SECTIONS.map((section) => {
              const isActive = section.id === activeSection;
              return (
                <button
                  key={section.id}
                  onClick={() => moveToSection(section.id)}
                  style={{
                    border: isActive ? "1px solid rgba(102,55,244,.32)" : "1px solid hsl(var(--border))",
                    background: isActive ? "linear-gradient(135deg, rgba(102,55,244,.10), rgba(102,55,244,.03))" : "#fff",
                    color: isActive ? "hsl(var(--primary))" : "hsl(var(--foreground))",
                    borderRadius: 16,
                    padding: isMobile ? "8px 10px" : "12px 14px",
                    cursor: "pointer",
                    display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12,
                    textAlign: "left",
                    boxShadow: isActive ? "0 8px 24px rgba(102,55,244,.10)" : "none",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                    <div style={{
                      width: isMobile ? 30 : 38, height: isMobile ? 30 : 38, borderRadius: isMobile ? 8 : 12,
                      background: isActive ? "hsl(var(--primary))" : "hsl(var(--subtle))",
                      color: isActive ? "#fff" : "hsl(var(--muted-foreground))",
                      display: "flex", alignItems: "center", justifyContent: "center",
                      fontSize: isMobile ? 14 : 18, flexShrink: 0,
                    }}>
                      {section.icon}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: isMobile ? 11 : 13, fontWeight: 800, color: isActive ? "hsl(var(--primary))" : "hsl(var(--foreground))" }}>{section.shortLabel}</div>
                      <div style={{ fontSize: 11, color: "hsl(var(--muted-foreground))", marginTop: 3, whiteSpace: "normal", overflowWrap: "anywhere", lineHeight: 1.35 }}>
                        {sectionSummaries[section.id]}
                      </div>
                    </div>
                  </div>
                  <div style={{
                    width: 18, height: 18, borderRadius: "50%",
                    background: sectionReady[section.id] ? "hsl(var(--success))" : isActive ? "hsl(var(--primary) / 0.1)" : "hsl(var(--border))",
                    color: "#fff", fontSize: 11, fontWeight: 800,
                    display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
                  }}>
                    {sectionReady[section.id] ? "✓" : activeSectionIndex >= 0 && ESTIMATE_SECTIONS[activeSectionIndex].id === section.id ? "•" : ""}
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        <div className="roof-estimator-main">
          <div style={{
            background: "#fff",
            borderRadius: isMobile ? 14 : 20,
            border: "1px solid hsl(var(--border))",
            boxShadow: "0 16px 36px rgba(15,23,42,.05)",
            overflow: "hidden",
          }}>
            <div style={{
              padding: isMobile ? "14px 12px 12px" : "22px 24px 18px",
              borderBottom: "1px solid hsl(var(--border))",
              background: "linear-gradient(180deg, rgba(248,250,252,1) 0%, rgba(255,255,255,1) 100%)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-start",
              gap: isMobile ? 10 : 16,
              flexWrap: "wrap",
            }}>
              <div style={{ display: "flex", alignItems: "center", gap: isMobile ? 10 : 14, minWidth: 0, flex: 1 }}>
                <div style={{
                  width: isMobile ? 36 : 48, height: isMobile ? 36 : 48, borderRadius: isMobile ? 10 : 16,
                  background: "linear-gradient(135deg,hsl(var(--primary)),hsl(var(--primary)))",
                  color: "#fff",
                  display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: isMobile ? 16 : 22,
                  boxShadow: "0 10px 24px rgba(102,55,244,.22)",
                }}>
                  {activeSectionConfig.icon}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: isMobile ? 15 : 20, fontWeight: 900, color: "hsl(var(--foreground))", letterSpacing: "-0.02em" }}>
                    {activeSectionConfig.title}
                  </div>
                  <div style={{ fontSize: isMobile ? 11 : 13, color: "hsl(var(--muted-foreground))", marginTop: isMobile ? 2 : 4, lineHeight: 1.5 }}>
                    {activeSectionConfig.description}
                  </div>
                </div>
              </div>
              <div style={{
                padding: isMobile ? "7px 10px" : "10px 12px", borderRadius: isMobile ? 8 : 12,
                background: "#fff", border: "1px solid hsl(var(--border))",
                minWidth: 0,
                width: isCompact ? "100%" : "auto",
              }}>
                <div style={{ fontSize: isMobile ? 9 : 10, fontWeight: 800, color: "hsl(var(--muted-foreground))", textTransform: "uppercase", letterSpacing: ".08em", marginBottom: isMobile ? 2 : 4 }}>
                  Current Focus
                </div>
                <div style={{ fontSize: isMobile ? 12 : 14, fontWeight: 800, color: "hsl(var(--foreground))" }}>
                  Section {activeSectionIndex + 1} of {ESTIMATE_SECTIONS.length}
                </div>
              </div>
            </div>

            <div style={{ padding: isMobile ? "14px 12px" : "24px" }}>
              {renderActiveSection()}
            </div>
          </div>

          <div className="roof-estimator-action-bar" style={{
            marginTop: isMobile ? 12 : 18,
            paddingTop: isMobile ? 12 : 18,
            borderTop: "1px solid hsl(var(--border))",
            position: isMobile ? "sticky" : "static",
            bottom: isMobile ? MOBILE_ACTION_BAR_OFFSET : "auto",
            background: isMobile ? "rgba(255,255,255,.96)" : "transparent",
            padding: isMobile ? "10px 10px 10px" : undefined,
            borderRadius: isMobile ? 14 : undefined,
            boxShadow: isMobile ? "0 -8px 20px rgba(15,23,42,.08)" : "none",
            zIndex: isMobile ? 20 : "auto",
            width: "100%",
            maxWidth: "100%",
            boxSizing: "border-box",
            overflowX: "hidden",
          }}>
            {!currentSectionValidation.valid && (
              <div style={{
                marginRight: isMobile ? 0 : "auto",
                gridColumn: isMobile ? "1 / -1" : undefined,
                fontSize: 12,
                color: activeSection === "address" || activeSection === "summary" ? "hsl(var(--destructive))" : "hsl(var(--muted-foreground))",
              }}>
                {currentSectionValidation.message}
              </div>
            )}
            {activeSection !== "client" && (
              <button onClick={handlePreviousSection} disabled={saving} style={{
                padding: isMobile ? "8px 14px" : "10px 18px", borderRadius: 8, border: "1px solid hsl(var(--border))",
                background: "#fff", color: "hsl(var(--muted-foreground))", fontSize: isMobile ? 12 : 13, fontWeight: 600,
                cursor: "pointer", opacity: saving ? 0.7 : 1,
                width: isMobile ? "100%" : undefined,
              }}>
                Previous
              </button>
            )}
            {activeSection === "summary" ? (
              <>
                <button onClick={handleComplete} disabled={!canGenerateEstimate} style={{
                  padding: isMobile ? "8px 16px" : "10px 22px", borderRadius: 8, border: "none",
                  background: "linear-gradient(135deg,hsl(var(--success)),hsl(var(--success)))", color: "#fff",
                  fontSize: isMobile ? 12 : 13, fontWeight: 700, cursor: canGenerateEstimate ? "pointer" : "not-allowed",
                  display: "flex", alignItems: "center", gap: 6,
                  boxShadow: "0 2px 8px rgba(16,185,129,.25)", opacity: canGenerateEstimate ? 1 : 0.55,
                  justifyContent: "center",
                  width: isMobile ? "100%" : undefined,
                  gridColumn: isMobile ? "1 / -1" : undefined,
                }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>
                  Generate Estimate
                </button>
              </>
            ) : (
              <button onClick={handleNextSection} disabled={saving} style={{
                padding: isMobile ? "8px 16px" : "10px 22px", borderRadius: 8, border: "none",
                background: "linear-gradient(135deg,hsl(var(--primary)),hsl(var(--primary)))", color: "#fff",
                fontSize: isMobile ? 12 : 13, fontWeight: 700, cursor: "pointer",
                display: "flex", alignItems: "center", gap: 6,
                boxShadow: "0 2px 8px rgba(102,55,244,.25)", opacity: saving ? 0.7 : 1,
                justifyContent: "center",
                width: isMobile ? "100%" : undefined,
                gridColumn: activeSection === "client" && isMobile ? "1 / -1" : undefined,
              }}>
                Next
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="9 18 15 12 9 6"/></svg>
              </button>
            )}
          </div>
        </div>

        <aside className="roof-estimator-preview" style={{
          background: "#fff", borderRadius: 20,
          border: "1px solid hsl(var(--border))", boxShadow: "0 16px 36px rgba(15,23,42,.05)",
          overflow: "hidden",
        }}>
          <div style={{
            padding: "16px 18px", borderBottom: "1px solid hsl(var(--border))",
            fontSize: 14, fontWeight: 800, color: "hsl(var(--foreground))",
            ...responsiveInlineBetween(isCompact),
          }}>
            <span>📊 Live Estimate Preview</span>
            <span style={{ fontSize: 11, color: hasValidEagleViewMeasurement ? "hsl(var(--success))" : "hsl(var(--muted-foreground))", fontWeight: 700 }}>
              {hasValidEagleViewMeasurement ? "Roof data ready" : "Awaiting roof data"}
            </span>
          </div>
          <div style={{
            padding: 14, background: "hsl(var(--background))", display: "grid", gap: 12,
            borderBottom: "1px solid hsl(var(--border))",
          }}>
            {previewImageUrl || obliquePreviewImages.length > 0 ? (
              <>
                {previewImageUrl && (
                  <PreviewImageCard
                    label="Ortho View"
                    imageUrl={previewImageUrl}
                    minHeight={210}
                  />
                )}
                {obliquePreviewImages.length > 0 && (
                  <div style={{ ...responsiveGrid(isCompact, "1fr 1fr") }}>
                    {obliquePreviewImages.map((photo) => (
                      <PreviewImageCard
                        key={`${photo.label}-${photo.url.slice(0, 24)}`}
                        label={photo.label}
                        imageUrl={photo.url}
                        minHeight={108}
                      />
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div style={{
                minHeight: 240, display: "flex", alignItems: "center", justifyContent: "center",
                textAlign: "center", color: "hsl(var(--muted-foreground))", borderRadius: 16, background: "hsl(var(--surface-subtle))", border: "1px dashed hsl(var(--border))",
              }}>
                <div>
                  <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
                  <div style={{ fontSize: 12, marginTop: 6 }}>Enter an Omaha, Nebraska address to load EagleView ortho and directional views</div>
                </div>
              </div>
            )}
          </div>
          <div style={{ padding: "16px 18px" }}>
            <div style={{ ...responsiveGrid(isCompact, "1fr 1fr"), marginBottom: 14 }}>
              <div style={{
                padding: "10px 12px", borderRadius: 12, background: "hsl(var(--background))", border: "1px solid hsl(var(--border))",
              }}>
                <div style={{ fontSize: 10, color: "hsl(var(--muted-foreground))", textTransform: "uppercase", fontWeight: 800, marginBottom: 4 }}>Client</div>
                <div style={{ fontSize: 13, color: "hsl(var(--foreground))", fontWeight: 700, overflowWrap: "anywhere" }}>{data.clientName || "Not selected"}</div>
              </div>
              <div style={{
                padding: "10px 12px", borderRadius: 12, background: "hsl(var(--background))", border: "1px solid hsl(var(--border))",
              }}>
                <div style={{ fontSize: 10, color: "hsl(var(--muted-foreground))", textTransform: "uppercase", fontWeight: 800, marginBottom: 4 }}>Company</div>
                <div style={{ fontSize: 13, color: "hsl(var(--foreground))", fontWeight: 700, overflowWrap: "anywhere" }}>{data.clientCompany || "—"}</div>
              </div>
            </div>
            {data.address && (
              <div style={{ fontSize: 13, color: "hsl(var(--foreground))", fontWeight: 600, marginBottom: 10, overflowWrap: "anywhere" }}>{data.address}</div>
            )}
            <div style={{ ...responsiveGrid(isCompact, "1fr 1fr", "1fr 1fr", 8) }}>
              <MiniStat label="Roof Area" value={`${data.roofAreaSqft.toLocaleString()} sq ft`} />
              <MiniStat label="Squares" value={roofSquares.toFixed(1)} />
              <MiniStat label="Pitch" value={data.pitch || "—"} />
              <MiniStat label="Roof Type" value={data.roofType ? data.roofType.charAt(0).toUpperCase() + data.roofType.slice(1) : "—"} />
            </div>
            {/* Running totals */}
            <div style={{ marginTop: 14, borderTop: "1px solid hsl(var(--border))", paddingTop: 14 }}>
              {[
                { label: "Materials", value: totalMaterialCost },
                { label: "Labor", value: totalLaborCost },
                { label: "Equipment", value: totalEquipmentCost },
              ].map((r) => (
                <div key={r.label} style={{ ...responsiveInlineBetween(isCompact), fontSize: 12, marginBottom: 4 }}>
                  <span style={{ color: "hsl(var(--muted-foreground))" }}>{r.label}</span>
                  <span style={{ color: "hsl(var(--foreground))", fontWeight: 600 }}>{fmt(r.value)}</span>
                </div>
              ))}
              <div style={{ height: 1, background: "hsl(var(--border))", margin: "6px 0" }} />
              {[
                { label: `Overhead (${data.overheadPercent}%)`, value: overheadAmount },
                { label: `Profit (${data.profitMarginPercent}%)`, value: profitAmount },
                { label: `Tax (${data.taxPercent}%)`, value: taxAmount },
              ].map((r) => (
                <div key={r.label} style={{ ...responsiveInlineBetween(isCompact), fontSize: 11, marginBottom: 3 }}>
                  <span style={{ color: "hsl(var(--muted-foreground))" }}>{r.label}</span>
                  <span style={{ color: "hsl(var(--muted-foreground))", fontWeight: 500 }}>{fmt(r.value)}</span>
                </div>
              ))}
              <div style={{
                ...responsiveSplitRow(isCompact), fontSize: 16,
                fontWeight: 800, color: "hsl(var(--primary))", paddingTop: 10, marginTop: 6, borderTop: "2px solid hsl(var(--primary))",
              }}>
                <span>TOTAL</span>
                <span>{fmt(finalPrice)}</span>
              </div>
            </div>
            {/* Wallet info */}
            <div style={{
              marginTop: 14, padding: "10px 14px", borderRadius: 10,
              background: "rgba(102,55,244,.06)", border: "1px solid rgba(102,55,244,.12)",
              display: "flex", alignItems: isCompact ? "flex-start" : "center", gap: 8, fontSize: 12,
              flexDirection: isCompact ? "column" : "row",
            }}>
              <span>💳</span>
              <div>
                <div style={{ color: "hsl(var(--muted-foreground))", fontWeight: 500 }}>Each estimate costs <strong style={{ color: "hsl(var(--primary))" }}>$20.00</strong></div>
                {walletBalance !== null && (
                  <div style={{ color: walletBalance >= 20 ? "hsl(var(--success))" : "hsl(var(--destructive))", fontWeight: 600, marginTop: 2 }}>
                    Balance: ${walletBalance.toFixed(2)} {walletBalance >= 20 ? "✔" : "— Insufficient"}
                  </div>
                )}
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

/* ─── Mini Stat (sidebar) ────────────────────────────────── */

function PreviewImageCard({ label, imageUrl, minHeight }: { label: string; imageUrl: string; minHeight: number }) {
  return (
    <div style={{
      borderRadius: 16,
      background: "hsl(var(--card))",
      border: "1px solid hsl(var(--border))",
      overflow: "hidden",
      boxShadow: "0 6px 18px rgba(15,23,42,.06)",
    }}>
      <div style={{
        padding: "10px 12px",
        borderBottom: "1px solid hsl(var(--border))",
        fontSize: 11,
        fontWeight: 800,
        letterSpacing: ".04em",
        textTransform: "uppercase",
        color: "hsl(var(--muted-foreground))",
      }}>
        {label}
      </div>
      <div style={{
        minHeight,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "hsl(var(--background))",
        padding: 10,
      }}>
        <img
          src={imageUrl}
          alt={label}
          style={{
            display: "block",
            width: "100%",
            height: "100%",
            maxHeight: minHeight - 20,
            objectFit: "contain",
          }}
        />
      </div>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div style={{
      background: "hsl(var(--background))", borderRadius: 8, padding: "8px 10px",
    }}>
      <div style={{ fontSize: 10, color: "hsl(var(--muted-foreground))", marginBottom: 2 }}>{label}</div>
      <div style={{ fontSize: 13, fontWeight: 600, color: "hsl(var(--foreground))" }}>{value}</div>
    </div>
  );
}

/* ─── Step 1: Client / Lead Selection ────────────────────── */

function Step1ClientInfo({
  data,
  up,
  clients,
  leads,
  clientSearchQ,
  setClientSearchQ,
  onSourceTypeChange,
  onClearSelection,
  onSelectClient,
  onSelectLead,
  selectionLoading,
  isCompact = false,
  hideHeader = false,
}: {
  data: WizardData;
  up: <K extends keyof WizardData>(key: K, val: WizardData[K]) => void;
  clients: ClientEntity[];
  leads: LeadEntity[];
  clientSearchQ: string;
  setClientSearchQ: (q: string) => void;
  onSourceTypeChange: (nextSourceType: WizardData["sourceType"]) => void;
  onClearSelection: () => void;
  onSelectClient: (clientId: string) => void;
  onSelectLead: (leadId: string) => void;
  selectionLoading: boolean;
  isCompact?: boolean;
  hideHeader?: boolean;
}) {
  const q = clientSearchQ.toLowerCase();
  const selectorColumns = isCompact
    ? "repeat(auto-fit, minmax(132px, 1fr))"
    : "repeat(3, minmax(0, 1fr))";

  const filteredClients = q
    ? clients.filter((c) => {
        const name = c.clientName || c.ClientName || c.name || "";
        const email = c.primaryEmail || c.contactEmail || "";
        return name.toLowerCase().includes(q) || email.toLowerCase().includes(q);
      })
    : clients;

  const filteredLeads = q
    ? leads.filter((l) => {
        const name = String(l.fullName || l.firstName || l.name || "");
        const email = String(l.email || "");
        return name.toLowerCase().includes(q) || email.toLowerCase().includes(q);
      })
    : leads;

  const selectedRecordId = data.sourceType === "client"
    ? data.clientId
    : data.sourceType === "lead"
      ? data.leadId
      : "";
  const selectionOptions = data.sourceType === "lead" ? filteredLeads : filteredClients;
  const selectionLabel = data.sourceType === "lead" ? "Lead" : "Client";

  return (
    <div>
      {!hideHeader && (
        <>
          <h2 style={{ fontSize: 18, fontWeight: 700, color: "hsl(var(--foreground))", marginBottom: 4 }}>👤 Client / Lead Information</h2>
          <p style={{ fontSize: 13, color: "hsl(var(--muted-foreground))", marginBottom: 20 }}>Choose whether this estimate is for a client or lead, then auto-fill the form from the selected record.</p>
        </>
      )}

      <Field label="Estimate For" compact={isCompact}>
        <div style={{ display: "grid", gridTemplateColumns: selectorColumns, gap: isCompact ? 6 : 8 }}>
          {[
            { id: "client", label: "Client", icon: "👤" },
            { id: "lead", label: "Lead", icon: "🧲" },
            { id: "manual", label: "Manual", icon: "✍️" },
          ].map((option) => {
            const isActive = data.sourceType === option.id;
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => onSourceTypeChange(option.id as WizardData["sourceType"])}
                style={{
                  padding: isCompact ? "8px 8px" : "10px 12px",
                  borderRadius: isCompact ? 8 : 10,
                  border: isActive ? "1px solid hsl(var(--primary))" : "1px solid hsl(var(--border))",
                  background: isActive ? "hsl(var(--primary) / .10)" : "#FFFFFF",
                  color: isActive ? "hsl(var(--foreground))" : "hsl(var(--body-text))",
                  fontSize: isCompact ? 12 : 13,
                  fontWeight: 700,
                  cursor: "pointer",
                  transition: "all .15s ease",
                  minHeight: isCompact ? 52 : 76,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: isCompact ? 4 : 6,
                  boxShadow: isActive ? "0 8px 18px hsl(var(--primary) / .14)" : "none",
                  minWidth: 0,
                }}
              >
                <span style={{ fontSize: isCompact ? 16 : 18, lineHeight: 1 }}>{option.icon}</span>
                <span style={{ lineHeight: 1.1, textAlign: "center", wordBreak: "break-word", fontSize: isCompact ? 11 : undefined }}>{option.label}</span>
              </button>
            );
          })}
        </div>
      </Field>

      {data.sourceType !== "manual" ? (
        <>
          <Field label={`Filter ${selectionLabel}s`} compact={isCompact}>
            <input
              placeholder={`Type a ${selectionLabel.toLowerCase()} name or email to filter…`}
              value={clientSearchQ}
              onChange={(e) => setClientSearchQ(e.target.value)}
              style={isCompact ? inputStyleCompact : inputStyle}
            />
          </Field>

          <Field
            label={`Select ${selectionLabel}`}
            compact={isCompact}
            hint={selectionOptions.length > 0
              ? `${selectionOptions.length} ${selectionLabel.toLowerCase()}${selectionOptions.length === 1 ? "" : "s"} available`
              : `No ${selectionLabel.toLowerCase()}s match the current filter.`}
          >
            <select
              value={selectedRecordId || "none"}
              onChange={(e) => {
                const value = e.target.value;
                if (value === "none") return;
                if (data.sourceType === "client") {
                  onSelectClient(value);
                  return;
                }
                onSelectLead(value);
              }}
              style={isCompact ? inputStyleCompact : inputStyle}
              disabled={selectionLoading}
            >
              <option value="none">
                {selectionLoading ? `Loading ${selectionLabel.toLowerCase()} details...` : `Select a ${selectionLabel.toLowerCase()}`}
              </option>
              {selectionOptions.map((record) => {
                if (data.sourceType === "lead") {
                  const lead = record as LeadEntity;
                  const optionId = String(lead.id || "");
                  const optionName = String(lead.fullName || lead.firstName || lead.name || "Unnamed Lead");
                  const optionEmail = String(lead.email || "");
                  return (
                    <option key={optionId} value={optionId}>
                      {optionEmail ? `${optionName} - ${optionEmail}` : optionName}
                    </option>
                  );
                }

                const client = record as ClientEntity;
                const optionId = String(client.id || client.Id || "");
                const optionName = client.clientName || client.ClientName || client.name || client.Name || "Unnamed Client";
                const optionEmail = client.primaryEmail || client.contactEmail || client.ContactEmail || client.email || "";
                return (
                  <option key={optionId} value={optionId}>
                    {optionEmail ? `${optionName} - ${optionEmail}` : optionName}
                  </option>
                );
              })}
            </select>
          </Field>
        </>
      ) : (
        <div style={{
          marginBottom: isCompact ? 10 : 14,
          padding: isCompact ? "8px 10px" : "12px 14px",
          borderRadius: isCompact ? 8 : 10,
          border: "1px dashed hsl(var(--border))",
          background: "hsl(var(--background))",
          fontSize: isCompact ? 11 : 12,
          color: "hsl(var(--muted-foreground))",
          lineHeight: 1.6,
          whiteSpace: "normal",
          overflowWrap: "anywhere",
        }}>
          Manual entry is enabled. Type the contact details below if this estimate is not tied to an existing lead or client.
        </div>
      )}

      {data.sourceType !== "manual" && (
        <div style={{ marginBottom: 14, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <span style={{
            padding: "3px 10px", borderRadius: 20, fontSize: 11, fontWeight: 600,
            background: data.sourceType === "client" ? "rgba(102,55,244,.1)" : "rgba(234,88,12,.1)",
            color: data.sourceType === "client" ? "hsl(var(--primary))" : "hsl(var(--warning))",
          }}>
            {data.sourceType === "client" ? "✓ Client Selected" : "✓ Lead Selected"}
          </span>
          <button onClick={onClearSelection} style={{
            fontSize: 11, color: "hsl(var(--muted-foreground))", background: "none", border: "none", cursor: "pointer", textDecoration: "underline",
          }}>Clear</button>
        </div>
      )}

      <div style={responsiveGrid(isCompact, "1fr 1fr")}>
        <Field label="Client / Contact Name" compact={isCompact}>
          <input value={data.clientName} onChange={(e) => up("clientName", e.target.value)} style={isCompact ? inputStyleCompact : inputStyle} placeholder="Full name" />
        </Field>
        <Field label="Company" compact={isCompact}>
          <input value={data.clientCompany} onChange={(e) => up("clientCompany", e.target.value)} style={isCompact ? inputStyleCompact : inputStyle} placeholder="Company name" />
        </Field>
        <Field label="Email" compact={isCompact}>
          <input value={data.clientEmail} onChange={(e) => up("clientEmail", e.target.value)} style={isCompact ? inputStyleCompact : inputStyle} placeholder="email@example.com" type="email" />
        </Field>
        <Field label="Phone" compact={isCompact}>
          <input value={data.clientPhone} onChange={(e) => up("clientPhone", e.target.value)} style={isCompact ? inputStyleCompact : inputStyle} placeholder="(555) 000-0000" type="tel" />
        </Field>
      </div>
    </div>
  );
}

/* ─── Step 2: Address & Roof Measurement ─────────────────── */

function Step2Address({ data, up, onAddressInput, onSelectAddress, eagleViewLoading, eagleViewStatus, eagleViewError, isCompact = false, hideHeader = false }: {
  data: WizardData;
  up: <K extends keyof WizardData>(key: K, val: WizardData[K]) => void;
  onAddressInput: (val: string) => void;
  onSelectAddress: (details: PlaceDetailsResult) => void;
  eagleViewLoading: boolean;
  eagleViewStatus: string;
  eagleViewError: string;
  isCompact?: boolean;
  hideHeader?: boolean;
}) {
  return (
    <div>
      {!hideHeader && (
        <>
          <h2 style={{ fontSize: 18, fontWeight: 700, color: "hsl(var(--foreground))", marginBottom: 4 }}>📍 Address & Roof Measurement</h2>
          <p style={{ fontSize: 13, color: "hsl(var(--muted-foreground))", marginBottom: 20 }}>Enter an Omaha, Nebraska property address and EagleView sandbox will provide the roof measurements.</p>
        </>
      )}

      {/* Address input with autocomplete */}
      <Field label="Property Address" compact={isCompact}>
        <AddressAutocompleteInput
          id="wizard-address-input"
          placeholder="Start typing an address…"
          value={data.address}
          onValueChange={onAddressInput}
          onSelectAddress={(details) => void onSelectAddress(details)}
          className={isCompact ? "h-10 rounded-md border-border text-[12px] focus:border-primary focus:ring-2 focus:ring-primary/20" : "h-11 rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20"}
          iconClassName="text-muted-foreground"
        />
      </Field>

      {/* Status indicators */}
      {eagleViewLoading && (
        <div style={{
          display: "flex", alignItems: "center", gap: 10, padding: "12px 16px",
          background: "rgba(102,55,244,.06)", borderRadius: 10, marginBottom: 16,
          border: "1px solid rgba(102,55,244,.15)",
        }}>
          <div style={{ width: 16, height: 16, border: "2px solid hsl(var(--border))", borderTopColor: "hsl(var(--primary))", borderRadius: "50%", animation: "spin 1s linear infinite" }} />
          <div style={{ fontSize: 13, color: "hsl(var(--primary))", fontWeight: 500 }}>
            {eagleViewStatus || "Loading EagleView sandbox data…"}
          </div>
        </div>
      )}

      {eagleViewError && (
        <div style={{
          padding: "12px 16px",
          background: "rgba(220,38,38,.06)",
          borderRadius: 10,
          marginBottom: 16,
          border: "1px solid rgba(220,38,38,.18)",
          fontSize: 13,
          color: "hsl(var(--destructive))",
          fontWeight: 500,
        }}>
          {eagleViewError}
        </div>
      )}

      {/* Measurement source badge */}
      {data.measurementSource && (
        <div style={{ marginBottom: 14, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <span style={{
            padding: "3px 10px", borderRadius: 20, fontSize: 11, fontWeight: 600,
            background: "rgba(59,130,246,.12)",
            color: "hsl(var(--info))",
          }}>
            📡 EagleView Sandbox Measurement
          </span>
        </div>
      )}

      {/* Measurement fields */}
      <div style={responsiveGrid(isCompact, "1fr 1fr")}>
        <Field label="Roof Area (sq ft)" compact={isCompact}>
          <NumberInput value={data.roofAreaSqft} onChange={(v) => up("roofAreaSqft", v)} suffix="sq ft" />
        </Field>
        <Field label="Pitch" compact={isCompact}>
          <select value={data.pitch} onChange={(e) => up("pitch", e.target.value)} style={isCompact ? inputStyleCompact : inputStyle}>
            <option value="">Select pitch</option>
            {["3/12","4/12","5/12","6/12","7/12","8/12","9/12","10/12","11/12","12/12"].map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
        </Field>
        <Field label="Roof Type" compact={isCompact}>
          <select value={data.roofType} onChange={(e) => up("roofType", e.target.value)} style={isCompact ? inputStyleCompact : inputStyle}>
            {["gable","hip","flat","mansard","gambrel","shed"].map((t) => (
              <option key={t} value={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</option>
            ))}
          </select>
        </Field>
        <Field label="Stories" compact={isCompact}>
          <NumberInput value={data.stories} onChange={(v) => up("stories", v)} min={1} max={5} />
        </Field>
        <Field label="Layers" compact={isCompact}>
          <NumberInput value={data.layers} onChange={(v) => up("layers", v)} min={1} max={5} />
        </Field>
        <Field label="Waste %" compact={isCompact}>
          <NumberInput value={data.wastePercent} onChange={(v) => up("wastePercent", v)} suffix="%" />
        </Field>
      </div>

      <Field label="Tear-off Required?" compact={isCompact}>
        <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: isCompact ? 12 : 13 }}>
          <input type="checkbox" checked={data.tearOffRequired} onChange={(e) => up("tearOffRequired", e.target.checked)} />
          Yes, existing roof needs to be removed
        </label>
      </Field>

      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  );
}

/* ─── Step 2: Material Pricing ───────────────────────────── */

function Step3Materials({ data, up, total, otherMaterials, onOtherMaterialsChange, isCompact = false, hideHeader = false }: {
  data: WizardData;
  up: <K extends keyof WizardData>(key: K, val: WizardData[K]) => void;
  total: number;
  otherMaterials: OtherMaterial[];
  onOtherMaterialsChange: (mats: OtherMaterial[]) => void;
  isCompact?: boolean;
  hideHeader?: boolean;
}) {
  const addMaterial = () => onOtherMaterialsChange([...otherMaterials, { name: "", qty: 1, cost: 0 }]);
  const removeMaterial = (idx: number) => onOtherMaterialsChange(otherMaterials.filter((_, i) => i !== idx));
  const updateMaterial = (idx: number, field: keyof OtherMaterial, val: string | number) => {
    const copy = [...otherMaterials];
    (copy[idx] as any)[field] = val;
    onOtherMaterialsChange(copy);
  };

  const materials: { label: string; qtyKey: keyof WizardData; priceKey: keyof WizardData }[] = [
    { label: "Shingles (per sq)", qtyKey: "shingleQty", priceKey: "shinglePricePerSq" },
    { label: "Underlayment", qtyKey: "underlaymentQty", priceKey: "underlaymentCost" },
    { label: "Ice & Water Shield", qtyKey: "iceWaterShieldQty", priceKey: "iceWaterShieldCost" },
    { label: "Ridge Cap", qtyKey: "ridgeCapQty", priceKey: "ridgeCapCost" },
    { label: "Starter Strip", qtyKey: "starterStripQty", priceKey: "starterStripCost" },
    { label: "Flashing", qtyKey: "flashingQty", priceKey: "flashingCostWizard" },
    { label: "Vents", qtyKey: "ventQty", priceKey: "ventCostWizard" },
    { label: "Nails & Accessories", qtyKey: "nailsAccessoriesQty", priceKey: "nailsAccessoriesCost" },
  ];

  const fmtLine = (q: number, p: number) => {
    const t = q * p;
    return `$${t.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  return (
    <div>
      {!hideHeader && (
        <>
          <h2 style={{ fontSize: 18, fontWeight: 700, color: "hsl(var(--foreground))", marginBottom: 4 }}>🧱 Material Pricing</h2>
          <p style={{ fontSize: 13, color: "hsl(var(--muted-foreground))", marginBottom: 20 }}>Enter quantity and unit price for each material. Line totals auto-calculate.</p>
        </>
      )}

      <Field label="Shingle Type" compact={isCompact}>
        <input value={data.shingleType} onChange={(e) => up("shingleType", e.target.value)} style={isCompact ? inputStyleCompact : inputStyle} placeholder="e.g. Architectural Shingles" />
      </Field>

      {isCompact ? (
        <div style={{ display: "grid", gap: 10 }}>
          {materials.map((mat) => (
            <div
              key={mat.label}
              style={{
                border: "1px solid hsl(var(--border))",
                borderRadius: 12,
                padding: 12,
                background: "hsl(var(--background))",
              }}
            >
              <div style={{ fontSize: 13, color: "hsl(var(--foreground))", fontWeight: 700, marginBottom: 10 }}>{mat.label}</div>
              <div style={responsiveGrid(true, "1fr 80px 120px", "repeat(auto-fit, minmax(150px, 1fr))", 10)}>
                <Field label="Qty">
                  <NumberInput value={data[mat.qtyKey] as number} onChange={(v) => up(mat.qtyKey, v as any)} />
                </Field>
                <Field label="Unit Price">
                  <NumberInput value={data[mat.priceKey] as number} onChange={(v) => up(mat.priceKey, v as any)} prefix="$" />
                </Field>
              </div>
              <div style={{ fontSize: 12, color: "hsl(var(--muted-foreground))" }}>
                Line total: <strong style={{ color: "hsl(var(--foreground))" }}>{fmtLine(data[mat.qtyKey] as number, data[mat.priceKey] as number)}</strong>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 80px 120px 100px", gap: 8, marginBottom: 6, padding: "0 2px" }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: "hsl(var(--muted-foreground))", textTransform: "uppercase" }}>Material</span>
            <span style={{ fontSize: 11, fontWeight: 700, color: "hsl(var(--muted-foreground))", textTransform: "uppercase" }}>Qty</span>
            <span style={{ fontSize: 11, fontWeight: 700, color: "hsl(var(--muted-foreground))", textTransform: "uppercase" }}>Unit Price</span>
            <span style={{ fontSize: 11, fontWeight: 700, color: "hsl(var(--muted-foreground))", textTransform: "uppercase", textAlign: "right" }}>Line Total</span>
          </div>

          {materials.map((mat) => (
            <div key={mat.label} style={{
              display: "grid", gridTemplateColumns: "1fr 80px 120px 100px", gap: 8,
              alignItems: "center", padding: "6px 2px",
              borderBottom: "1px solid hsl(var(--sunken))",
            }}>
              <span style={{ fontSize: 13, color: "hsl(var(--foreground))", fontWeight: 500 }}>{mat.label}</span>
              <NumberInput value={data[mat.qtyKey] as number} onChange={(v) => up(mat.qtyKey, v as any)} />
              <NumberInput value={data[mat.priceKey] as number} onChange={(v) => up(mat.priceKey, v as any)} prefix="$" />
              <span style={{ fontSize: 13, fontWeight: 600, color: "hsl(var(--muted-foreground))", textAlign: "right" }}>
                {fmtLine(data[mat.qtyKey] as number, data[mat.priceKey] as number)}
              </span>
            </div>
          ))}
        </>
      )}

      {/* Other Materials — dynamic rows */}
      <div style={{ marginTop: 20, borderTop: "1px solid hsl(var(--border))", paddingTop: 16 }}>
        <div style={{ ...responsiveInlineBetween(isCompact), marginBottom: 10 }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: "hsl(var(--foreground))" }}>Other Materials</span>
          <button onClick={addMaterial} style={{
            padding: "6px 14px", borderRadius: 6, border: "1px solid hsl(var(--primary))",
            background: "rgba(102,55,244,.06)", color: "hsl(var(--primary))", fontSize: 12,
            fontWeight: 600, cursor: "pointer", display: "flex", alignItems: "center", gap: 4,
          }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            Add Material
          </button>
        </div>
        {otherMaterials.length === 0 && (
          <div style={{ fontSize: 12, color: "hsl(var(--muted-foreground))", padding: "10px 0" }}>No additional materials added yet.</div>
        )}
        {!isCompact && otherMaterials.length > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 80px 120px 100px 36px", gap: 8, marginBottom: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: "hsl(var(--muted-foreground))", textTransform: "uppercase" }}>Name</span>
            <span style={{ fontSize: 11, fontWeight: 700, color: "hsl(var(--muted-foreground))", textTransform: "uppercase" }}>Qty</span>
            <span style={{ fontSize: 11, fontWeight: 700, color: "hsl(var(--muted-foreground))", textTransform: "uppercase" }}>Unit Price</span>
            <span style={{ fontSize: 11, fontWeight: 700, color: "hsl(var(--muted-foreground))", textTransform: "uppercase", textAlign: "right" }}>Total</span>
            <span />
          </div>
        )}
        {otherMaterials.map((m, idx) => (
          isCompact ? (
            <div key={idx} style={{ border: "1px solid hsl(var(--border))", borderRadius: 12, padding: 12, background: "hsl(var(--card))", marginBottom: 8 }}>
              <Field label="Name">
                <input value={m.name} onChange={(e) => updateMaterial(idx, "name", e.target.value)}
                  placeholder="e.g. Drip Edge" style={inputStyle} />
              </Field>
              <div style={responsiveGrid(true, "1fr 80px 120px", "repeat(auto-fit, minmax(150px, 1fr))", 10)}>
                <Field label="Qty">
                  <NumberInput value={m.qty} onChange={(v) => updateMaterial(idx, "qty", v)} />
                </Field>
                <Field label="Unit Price">
                  <NumberInput value={m.cost} onChange={(v) => updateMaterial(idx, "cost", v)} prefix="$" />
                </Field>
              </div>
              <div style={{ ...responsiveInlineBetween(true) }}>
                <span style={{ fontSize: 12, color: "hsl(var(--muted-foreground))" }}>Total: <strong style={{ color: "hsl(var(--foreground))" }}>{fmtLine(m.qty || 1, m.cost || 0)}</strong></span>
                <button onClick={() => removeMaterial(idx)} title="Remove" style={{
                  padding: "8px 10px",
                  display: "flex", alignItems: "center", justifyContent: "center",
                  borderRadius: 8, border: "1px solid hsl(var(--destructive) / 0.1)", background: "hsl(var(--destructive) / 0.1)",
                  color: "hsl(var(--destructive))", cursor: "pointer", flexShrink: 0,
                }}>
                  Remove
                </button>
              </div>
            </div>
          ) : (
            <div key={idx} style={{ display: "grid", gridTemplateColumns: "1fr 80px 120px 100px 36px", gap: 8, alignItems: "center", marginBottom: 6 }}>
              <input value={m.name} onChange={(e) => updateMaterial(idx, "name", e.target.value)}
                placeholder="e.g. Drip Edge" style={inputStyle} />
              <NumberInput value={m.qty} onChange={(v) => updateMaterial(idx, "qty", v)} />
              <NumberInput value={m.cost} onChange={(v) => updateMaterial(idx, "cost", v)} prefix="$" />
              <span style={{ fontSize: 13, fontWeight: 600, color: "hsl(var(--muted-foreground))", textAlign: "right" }}>
                {fmtLine(m.qty || 1, m.cost || 0)}
              </span>
              <button onClick={() => removeMaterial(idx)} title="Remove" style={{
                width: 32, height: 32, display: "flex", alignItems: "center", justifyContent: "center",
                borderRadius: 6, border: "1px solid hsl(var(--destructive) / 0.1)", background: "hsl(var(--destructive) / 0.1)",
                color: "hsl(var(--destructive))", cursor: "pointer", flexShrink: 0,
              }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                </svg>
              </button>
            </div>
          )
        ))}
      </div>

      <div style={{
        ...responsiveSplitRow(isCompact),
        padding: "14px 18px", background: "rgba(102,55,244,.06)", borderRadius: 10,
        marginTop: 12,
      }}>
        <span style={{ fontSize: 14, fontWeight: 600, color: "hsl(var(--muted-foreground))" }}>Total Material Cost</span>
        <span style={{ fontSize: 20, fontWeight: 800, color: "hsl(var(--primary))" }}>{fmt(total)}</span>
      </div>
    </div>
  );
}

/* ─── Step 3: Labor Inputs ───────────────────────────────── */

function Step4Labor({ data, up, total, isCompact = false, hideHeader = false }: {
  data: WizardData;
  up: <K extends keyof WizardData>(key: K, val: WizardData[K]) => void;
  total: number;
  isCompact?: boolean;
  hideHeader?: boolean;
}) {
  return (
    <div>
      {!hideHeader && (
        <>
          <h2 style={{ fontSize: 18, fontWeight: 700, color: "hsl(var(--foreground))", marginBottom: 4 }}>👷 Labor Inputs</h2>
          <p style={{ fontSize: 13, color: "hsl(var(--muted-foreground))", marginBottom: 20 }}>Enter labor details. Total = Workers × Days × Rate.</p>
        </>
      )}

      <div style={responsiveGrid(isCompact, "1fr 1fr")}>
        <Field label="Cost Per Square (optional)" compact={isCompact}><NumberInput value={data.laborCostPerSquare} onChange={(v) => up("laborCostPerSquare", v)} prefix="$" /></Field>
        <Field label="Number of Laborers" compact={isCompact}><NumberInput value={data.numberOfLaborers} onChange={(v) => up("numberOfLaborers", v)} /></Field>
        <Field label="Days Required" compact={isCompact}><NumberInput value={data.daysRequired} onChange={(v) => up("daysRequired", v)} /></Field>
        <Field label="Rate per Worker / Day" compact={isCompact}><NumberInput value={data.laborRatePerWorker} onChange={(v) => up("laborRatePerWorker", v)} prefix="$" /></Field>
      </div>

      <div style={{ fontSize: 13, color: "hsl(var(--muted-foreground))", padding: "12px 0", borderBottom: "1px solid hsl(var(--border))", overflowWrap: "anywhere" }}>
        <strong>{data.numberOfLaborers}</strong> workers × <strong>{data.daysRequired}</strong> days × <strong>${data.laborRatePerWorker.toLocaleString()}</strong>/day
      </div>

      <div style={{
        ...responsiveSplitRow(isCompact),
        padding: "14px 18px", background: "rgba(102,55,244,.06)", borderRadius: 10,
        marginTop: 12,
      }}>
        <span style={{ fontSize: 14, fontWeight: 600, color: "hsl(var(--muted-foreground))" }}>Total Labor Cost</span>
        <span style={{ fontSize: 20, fontWeight: 800, color: "hsl(var(--primary))" }}>{fmt(total)}</span>
      </div>
    </div>
  );
}

/* ─── Step 4: Equipment & Extras ─────────────────────────── */

function Step5Extras({ data, up, total, isCompact = false, hideHeader = false }: {
  data: WizardData;
  up: <K extends keyof WizardData>(key: K, val: WizardData[K]) => void;
  total: number;
  isCompact?: boolean;
  hideHeader?: boolean;
}) {
  return (
    <div>
      {!hideHeader && (
        <>
          <h2 style={{ fontSize: 18, fontWeight: 700, color: "hsl(var(--foreground))", marginBottom: 4 }}>🔧 Equipment & Extra Costs</h2>
          <p style={{ fontSize: 13, color: "hsl(var(--muted-foreground))", marginBottom: 20 }}>Add any additional costs for equipment, permits, and disposal.</p>
        </>
      )}

      <div style={responsiveGrid(isCompact, "1fr 1fr")}>
        <Field label="Dumpster" compact={isCompact}><NumberInput value={data.dumpsterCost} onChange={(v) => up("dumpsterCost", v)} prefix="$" /></Field>
        <Field label="Permit" compact={isCompact}><NumberInput value={data.permitCost} onChange={(v) => up("permitCost", v)} prefix="$" /></Field>
        <Field label="Delivery Fee" compact={isCompact}><NumberInput value={data.deliveryFee} onChange={(v) => up("deliveryFee", v)} prefix="$" /></Field>
        <Field label="Equipment Rental" compact={isCompact}><NumberInput value={data.equipmentRentalCost} onChange={(v) => up("equipmentRentalCost", v)} prefix="$" /></Field>
        <Field label="Disposal Fee" compact={isCompact}><NumberInput value={data.disposalFee} onChange={(v) => up("disposalFee", v)} prefix="$" /></Field>
      </div>

      <div style={{
        ...responsiveSplitRow(isCompact),
        padding: "14px 18px", background: "rgba(102,55,244,.06)", borderRadius: 10,
        marginTop: 8,
      }}>
        <span style={{ fontSize: 14, fontWeight: 600, color: "hsl(var(--muted-foreground))" }}>Total Equipment & Extras</span>
        <span style={{ fontSize: 20, fontWeight: 800, color: "hsl(var(--primary))" }}>{fmt(total)}</span>
      </div>
    </div>
  );
}

/* ─── Step 5: Profit & Overhead ──────────────────────────── */

function Step6Profit({ data, up, subtotal, overheadAmount, profitAmount, taxAmount, finalPrice, isCompact = false, hideHeader = false }: {
  data: WizardData;
  up: <K extends keyof WizardData>(key: K, val: WizardData[K]) => void;
  subtotal: number; overheadAmount: number; profitAmount: number; taxAmount: number; finalPrice: number;
  isCompact?: boolean;
  hideHeader?: boolean;
}) {
  return (
    <div>
      {!hideHeader && (
        <>
          <h2 style={{ fontSize: 18, fontWeight: 700, color: "hsl(var(--foreground))", marginBottom: 4 }}>💰 Profit & Overhead</h2>
          <p style={{ fontSize: 13, color: "hsl(var(--muted-foreground))", marginBottom: 20 }}>Set your overhead, profit margin, and tax percentages.</p>
        </>
      )}

      <div style={responsiveGrid(isCompact, "1fr 1fr 1fr")}>
        <Field label="Overhead %" compact={isCompact}><NumberInput value={data.overheadPercent} onChange={(v) => up("overheadPercent", v)} suffix="%" /></Field>
        <Field label="Profit Margin %" compact={isCompact}><NumberInput value={data.profitMarginPercent} onChange={(v) => up("profitMarginPercent", v)} suffix="%" /></Field>
        <Field label="Tax %" compact={isCompact}><NumberInput value={data.taxPercent} onChange={(v) => up("taxPercent", v)} suffix="%" /></Field>
      </div>

      {/* Breakdown */}
      <div style={{
        background: "hsl(var(--background))", borderRadius: 12, padding: "18px 20px", marginTop: 16,
        border: "1px solid hsl(var(--border))",
      }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: "hsl(var(--foreground))", marginBottom: 12 }}>Cost Breakdown</div>
        {[
          { label: "Subtotal (Materials + Labor + Extras)", value: subtotal },
          { label: `Overhead (${data.overheadPercent}%)`, value: overheadAmount },
          { label: `Profit Margin (${data.profitMarginPercent}%)`, value: profitAmount },
          { label: `Tax (${data.taxPercent}%)`, value: taxAmount },
        ].map((r) => (
          <div key={r.label} style={{
            ...responsiveInlineBetween(isCompact), padding: "6px 0",
            fontSize: 13, borderBottom: "1px solid hsl(var(--border))",
          }}>
            <span style={{ color: "hsl(var(--muted-foreground))" }}>{r.label}</span>
            <span style={{ color: "hsl(var(--foreground))", fontWeight: 600 }}>{fmt(r.value)}</span>
          </div>
        ))}
        <div style={{
          ...responsiveSplitRow(isCompact, "baseline"), paddingTop: 12,
          fontSize: 18, fontWeight: 800, color: "hsl(var(--primary))",
        }}>
          <span>Final Estimate</span>
          <span>{fmt(finalPrice)}</span>
        </div>
      </div>
    </div>
  );
}

/* ─── Step 6: Final Summary ──────────────────────────────── */

function Step7Final({ data, totalMaterialCost, totalLaborCost, totalEquipmentCost,
  overheadAmount, profitAmount, taxAmount, finalPrice, roofSquares, pricePerSquare, walletBalance, isCompact = false, hideHeader = false }: {
  data: WizardData;
  totalMaterialCost: number; totalLaborCost: number; totalEquipmentCost: number;
  overheadAmount: number; profitAmount: number; taxAmount: number;
  finalPrice: number; roofSquares: number; pricePerSquare: number;
  walletBalance: number | null;
  isCompact?: boolean;
  hideHeader?: boolean;
}) {
  return (
    <div>
      {!hideHeader && (
        <>
          <h2 style={{ fontSize: 18, fontWeight: 700, color: "hsl(var(--foreground))", marginBottom: 4 }}>📋 Estimate Summary</h2>
          <p style={{ fontSize: 13, color: "hsl(var(--muted-foreground))", marginBottom: 20 }}>Review your complete estimate before finalizing.</p>
        </>
      )}

      {/* Client Info */}
      <div style={{
        background: "hsl(var(--background))", borderRadius: 12, padding: "16px 20px", marginBottom: 16,
        border: "1px solid hsl(var(--border))",
      }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: "hsl(var(--foreground))", marginBottom: 8 }}>👤 Client Information</div>
        <div style={{ ...responsiveGrid(isCompact, "1fr 1fr"), fontSize: 12 }}>
          <div><span style={{ color: "hsl(var(--muted-foreground))" }}>Name</span><div style={{ color: "hsl(var(--foreground))", fontWeight: 500, overflowWrap: "anywhere" }}>{data.clientName || "—"}</div></div>
          <div><span style={{ color: "hsl(var(--muted-foreground))" }}>Email</span><div style={{ color: "hsl(var(--foreground))", fontWeight: 500, overflowWrap: "anywhere" }}>{data.clientEmail || "—"}</div></div>
          <div><span style={{ color: "hsl(var(--muted-foreground))" }}>Phone</span><div style={{ color: "hsl(var(--foreground))", fontWeight: 500, overflowWrap: "anywhere" }}>{data.clientPhone || "—"}</div></div>
          <div><span style={{ color: "hsl(var(--muted-foreground))" }}>Company</span><div style={{ color: "hsl(var(--foreground))", fontWeight: 500, overflowWrap: "anywhere" }}>{data.clientCompany || "—"}</div></div>
        </div>
      </div>

      {/* Property Info */}
      <div style={{
        background: "hsl(var(--background))", borderRadius: 12, padding: "16px 20px", marginBottom: 16,
        border: "1px solid hsl(var(--border))",
      }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: "hsl(var(--foreground))", marginBottom: 8 }}>🏠 Property Details</div>
        <div style={{ ...responsiveGrid(isCompact, "1fr 1fr 1fr"), fontSize: 12 }}>
          <div><span style={{ color: "hsl(var(--muted-foreground))" }}>Address</span><div style={{ color: "hsl(var(--foreground))", fontWeight: 500, overflowWrap: "anywhere" }}>{data.address || "—"}</div></div>
          <div><span style={{ color: "hsl(var(--muted-foreground))" }}>Roof Area</span><div style={{ color: "hsl(var(--foreground))", fontWeight: 500 }}>{data.roofAreaSqft.toLocaleString()} sq ft</div></div>
          <div><span style={{ color: "hsl(var(--muted-foreground))" }}>Roof Squares</span><div style={{ color: "hsl(var(--foreground))", fontWeight: 500 }}>{roofSquares.toFixed(1)}</div></div>
          <div><span style={{ color: "hsl(var(--muted-foreground))" }}>Pitch</span><div style={{ color: "hsl(var(--foreground))", fontWeight: 500 }}>{data.pitch}</div></div>
          <div><span style={{ color: "hsl(var(--muted-foreground))" }}>Type</span><div style={{ color: "hsl(var(--foreground))", fontWeight: 500, textTransform: "capitalize" }}>{data.roofType}</div></div>
          <div><span style={{ color: "hsl(var(--muted-foreground))" }}>Shingle</span><div style={{ color: "hsl(var(--foreground))", fontWeight: 500, overflowWrap: "anywhere" }}>{data.shingleType || "—"}</div></div>
        </div>
      </div>

      {/* Full Breakdown */}
      <div style={{
        background: "#fff", borderRadius: 12, padding: "20px 22px",
        border: "1px solid hsl(var(--border))",
      }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: "hsl(var(--foreground))", marginBottom: 14 }}>Complete Cost Breakdown</div>
        {[
          { label: "Materials", value: totalMaterialCost, color: "hsl(var(--info))" },
          { label: "Labor", value: totalLaborCost, color: "hsl(var(--primary))" },
          { label: "Equipment & Extras", value: totalEquipmentCost, color: "hsl(var(--warning))" },
        ].map((r) => (
          <div key={r.label} style={{
            ...responsiveInlineBetween(isCompact),
            padding: "8px 0", borderBottom: "1px solid hsl(var(--sunken))",
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div style={{ width: 8, height: 8, borderRadius: "50%", background: r.color }} />
              <span style={{ fontSize: 13, color: "hsl(var(--muted-foreground))" }}>{r.label}</span>
            </div>
            <span style={{ fontSize: 13, fontWeight: 600, color: "hsl(var(--foreground))" }}>{fmt(r.value)}</span>
          </div>
        ))}

        <div style={{ height: 1, background: "hsl(var(--border))", margin: "8px 0" }} />

        {[
          { label: `Overhead (${data.overheadPercent}%)`, value: overheadAmount },
          { label: `Profit (${data.profitMarginPercent}%)`, value: profitAmount },
          { label: `Tax (${data.taxPercent}%)`, value: taxAmount },
        ].map((r) => (
          <div key={r.label} style={{
            ...responsiveInlineBetween(isCompact), padding: "6px 0", fontSize: 13,
          }}>
            <span style={{ color: "hsl(var(--muted-foreground))" }}>{r.label}</span>
            <span style={{ color: "hsl(var(--foreground))", fontWeight: 600 }}>{fmt(r.value)}</span>
          </div>
        ))}

        {/* Final price */}
        <div style={{
          ...responsiveSplitRow(isCompact),
          marginTop: 12, paddingTop: 16, borderTop: "2px solid hsl(var(--primary))",
        }}>
          <div>
            <div style={{ fontSize: 22, fontWeight: 800, color: "hsl(var(--primary))" }}>{fmt(finalPrice)}</div>
            <div style={{ fontSize: 11, color: "hsl(var(--muted-foreground))" }}>Price per square: {fmt(pricePerSquare)}</div>
          </div>
          <div style={{
            background: "rgba(102,55,244,.08)", borderRadius: 10, padding: "10px 16px", textAlign: "center",
            width: isCompact ? "100%" : "auto",
          }}>
            <div style={{ fontSize: 22, fontWeight: 800, color: "hsl(var(--primary))" }}>{roofSquares.toFixed(1)}</div>
            <div style={{ fontSize: 10, color: "hsl(var(--muted-foreground))" }}>Roof Squares</div>
          </div>
        </div>
      </div>

      {/* Wallet charge info */}
      <div style={{
        marginTop: 16, padding: "14px 18px", borderRadius: 12,
        background: "linear-gradient(135deg, rgba(102,55,244,.06), rgba(102,55,244,.02))",
        border: "1px solid rgba(102,55,244,.15)",
        display: "flex", alignItems: isCompact ? "stretch" : "center", justifyContent: "space-between",
        flexDirection: isCompact ? "column" : "row",
        gap: 12,
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{
            width: 36, height: 36, borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center",
            background: "linear-gradient(135deg,hsl(var(--primary)),hsl(var(--primary)))", color: "#fff", fontSize: 16,
          }}>💳</div>
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, color: "hsl(var(--foreground))" }}>Generate Estimate — $20.00</div>
            <div style={{ fontSize: 11, color: "hsl(var(--muted-foreground))" }}>This amount will be deducted from your wallet</div>
          </div>
        </div>
        {walletBalance !== null && (
          <div style={{
            padding: "6px 14px", borderRadius: 8, fontSize: 12, fontWeight: 700,
            background: walletBalance >= 20 ? "rgba(16,185,129,.1)" : "rgba(239,68,68,.1)",
            color: walletBalance >= 20 ? "hsl(var(--success))" : "hsl(var(--destructive))",
          }}>
            Balance: ${walletBalance.toFixed(2)} {walletBalance >= 20 ? "✔" : "✖"}
          </div>
        )}
      </div>

      {/* Notes */}
      <div style={{ marginTop: 16 }}>
        <Field label="Notes">
          <textarea
            value={data.notes}
            readOnly
            style={{ ...(isCompact ? inputStyleCompact : inputStyle), minHeight: 60, resize: "vertical" }}
            placeholder="No notes"
          />
        </Field>
      </div>
    </div>
  );
}
