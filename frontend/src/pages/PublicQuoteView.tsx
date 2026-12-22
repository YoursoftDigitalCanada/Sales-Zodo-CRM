import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useParams } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Eye, FileStack, Loader2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { API_ORIGIN, buildApiUrl } from "@/services/api";
import { isRoofingPublicMarketingEnabled } from "@/lib/public-product-config";
import { cn } from "@/lib/utils";

interface QuoteCompany {
  companyName: string;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  logoUrl?: string | null;
}

interface QuoteClient {
  name: string;
  email?: string | null;
  phone?: string | null;
  company?: string | null;
  address?: string | null;
}

interface QuoteProject {
  title?: string | null;
  address?: string | null;
  jobType?: string | null;
  recipientType?: string | null;
}

interface QuoteItem {
  description: string;
  quantity: number;
  unitPrice: number;
  total: number;
}

interface RoofEstimatePhoto {
  label?: string | null;
  url: string;
}

interface RoofEstimateTakeoffItem {
  id?: string;
  description: string;
  category?: string | null;
  quantity?: number | null;
  unit?: string | null;
  unitPrice?: number | null;
  wasteFactor?: number | null;
  wasteQuantity?: number | null;
  totalQuantity?: number | null;
  totalPrice?: number | null;
}

interface RoofEstimateTakeoff {
  id?: string;
  scenarioName?: string | null;
  materialType?: string | null;
  adjustedAreaSqft?: number | null;
  wasteFactor?: number | null;
  subtotal?: number | null;
  laborCost?: number | null;
  materialCost?: number | null;
  accessoryCost?: number | null;
  tearOffCost?: number | null;
  totalPrice?: number | null;
  items?: RoofEstimateTakeoffItem[];
}

interface QuoteRoofEstimate {
  id: string;
  address?: string | null;
  satelliteImageUrl?: string | null;
  roofAreaSqft?: number | null;
  trueSurfaceAreaSqft?: number | null;
  pitch?: string | null;
  roofType?: string | null;
  stories?: number | null;
  layers?: number | null;
  pricePerSqft?: number | null;
  totalEstimate?: number | null;
  confidence?: number | null;
  measurementSource?: string | null;
  notes?: string | null;
  photoUrls?: Array<string | RoofEstimatePhoto> | null;
  takeoff?: RoofEstimateTakeoff | null;
}

interface PublicQuote {
  quoteNumber: string;
  status: string;
  company: QuoteCompany;
  client: QuoteClient;
  project: QuoteProject;
  issueDate: string;
  validUntil: string;
  currency: string;
  subtotal: number;
  taxRate: number;
  taxAmount: number;
  discountAmount: number;
  total: number;
  scopeOfWork?: string | null;
  notes?: string | null;
  terms?: string | null;
  items: QuoteItem[];
  signedAt?: string | null;
  signedBy?: string | null;
  signatureType?: string | null;
  isContract?: boolean;
  contractVersion?: number;
  roofEstimate?: QuoteRoofEstimate | null;
  requiresDigitalSignature?: boolean;
  canSign: boolean;
  canReject: boolean;
}

// The pad is a white "paper" surface in every theme, so dark ink always shows and matches the signed PDF.
// It uses bg-[#FFFFFF] rather than bg-white because the shared dark-mode rule for [class~="bg-white"]
// repaints bg-white elements with the dark card colour.
const SIGNATURE_INK = "#0F172A";

const formatCurrency = (value: number, currency = "CAD") =>
  new Intl.NumberFormat("en-CA", { style: "currency", currency }).format(value);

const formatDate = (value?: string | null) =>
  value
    ? new Date(value).toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" })
    : "-";

const formatNumber = (value?: number | null, maximumFractionDigits = 0) =>
  value === null || value === undefined
    ? "-"
    : new Intl.NumberFormat("en-CA", { maximumFractionDigits }).format(value);

const resolvePublicAssetUrl = (value?: string | null) => {
  if (!value) {
    return null;
  }
  if (/^https?:\/\//i.test(value)) {
    return value;
  }
  return `${API_ORIGIN}${value.startsWith("/") ? value : `/${value}`}`;
};

// Status text: the success/warning/info/destructive tokens are too light for text on light
// surfaces (2.0-3.6:1), so light mode uses darker shades of the same hues (all >= 5.6:1 on
// their 10% tinted boxes) and dark mode keeps the tokens.
const statusConfig = (status: string) => {
  const normalized = status.toLowerCase();
  if (normalized === "signed") {
    return { bg: "bg-success/10", text: "text-[#096748] dark:text-success", icon: CheckCircle2, label: "Signed" };
  }
  if (normalized === "accepted") {
    return { bg: "bg-success/10", text: "text-[#096748] dark:text-success", icon: CheckCircle2, label: "Accepted" };
  }
  if (normalized === "rejected" || normalized === "declined") {
    return { bg: "bg-destructive/10", text: "text-[#af1d35] dark:text-destructive", icon: XCircle, label: "Rejected" };
  }
  if (normalized === "viewed") {
    return { bg: "bg-info/10", text: "text-[#1147bb] dark:text-info", icon: Eye, label: "Viewed" };
  }
  if (normalized === "expired") {
    return { bg: "bg-warning/10", text: "text-[#7e4207] dark:text-warning", icon: AlertTriangle, label: "Expired" };
  }
  return { bg: "bg-info/10", text: "text-[#1147bb] dark:text-info", icon: FileStack, label: "Sent" };
};

const formatMeasurementSource = (value?: string | null) => {
  const normalized = String(value || "").trim();
  if (!normalized) {
    return "-";
  }
  return normalized
    .replace(/_/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
};

const normalizeRoofEstimatePhotos = (photos?: Array<string | RoofEstimatePhoto> | null) =>
  (Array.isArray(photos) ? photos : [])
    .map((photo, index) => {
      if (typeof photo === "string") {
        const url = resolvePublicAssetUrl(photo);
        if (!url) return null;
        return { label: `Supporting Photo ${index + 1}`, url };
      }
      const url = resolvePublicAssetUrl(photo?.url);
      if (!url) return null;
      return {
        label: photo?.label?.trim() || `Supporting Photo ${index + 1}`,
        url,
      };
    })
    .filter((photo): photo is { label: string; url: string } => Boolean(photo));

export default function PublicQuoteView() {
  const { token } = useParams<{ token: string }>();
  const { pathname } = useLocation();
  const [quote, setQuote] = useState<PublicQuote | null>(null);
  const [publicResource, setPublicResource] = useState<"quotes" | "proposals" | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [responding, setResponding] = useState(false);
  const [signatureMode, setSignatureMode] = useState<"draw" | "type">("draw");
  const [fullName, setFullName] = useState("");
  const [typedSignature, setTypedSignature] = useState("");
  const [agreeToTerms, setAgreeToTerms] = useState(false);
  const [responseStatus, setResponseStatus] = useState<string | null>(null);
  const [rejectConfirmOpen, setRejectConfirmOpen] = useState(false);
  const [hasDrawnSignature, setHasDrawnSignature] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const existing = document.head.querySelector<HTMLMetaElement>('meta[name="referrer"]');
    const previousContent = existing?.content;
    const meta = existing || document.createElement('meta');
    if (!existing) {
      meta.name = 'referrer';
      document.head.appendChild(meta);
    }
    meta.content = 'no-referrer';

    return () => {
      if (existing) {
        meta.content = previousContent || '';
      } else {
        meta.remove();
      }
    };
  }, []);

  useEffect(() => {
    if (!token) return;

    const loadQuote = async () => {
      try {
        setLoading(true);
        setError(null);
        let loaded: PublicQuote | null = null;
        let matchedResource: "quotes" | "proposals" | null = null;
        let lastMessage = "Proposal not found or link has expired.";

        for (const resource of ["quotes", "proposals"] as const) {
          const res = await fetch(buildApiUrl(`/public/${resource}/${token}`));
          if (res.ok) {
            loaded = await res.json();
            matchedResource = resource;
            break;
          }

          const payload = await res.json().catch(() => ({}));
          lastMessage = payload.message || lastMessage;
          if (res.status !== 404) {
            throw new Error(lastMessage);
          }
        }

        if (!loaded || !matchedResource) {
          throw new Error(lastMessage);
        }
        setQuote(loaded);
        setPublicResource(matchedResource);
        setFullName((current) => current || loaded?.client?.name || "");
      } catch (err: any) {
        setError(err.message || "Unable to load proposal.");
      } finally {
        setLoading(false);
      }
    };

    void loadQuote();
  }, [token]);

  useEffect(() => {
    if (!quote || signatureMode !== "draw") return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    // Keep the bitmap in step with the CSS size (rotation, window resize) so strokes stay under the pointer.
    const sizeCanvas = (initial: boolean) => {
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const width = Math.round(rect.width * dpr);
      const height = Math.round(rect.height * dpr);
      if (!width || !height || (!initial && canvas.width === width && canvas.height === height)) return;
      let previous: HTMLCanvasElement | null = null;
      if (!initial && canvas.width && canvas.height) {
        previous = document.createElement("canvas");
        previous.width = canvas.width;
        previous.height = canvas.height;
        previous.getContext("2d")?.drawImage(canvas, 0, 0);
      }
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.lineWidth = 2;
      ctx.strokeStyle = SIGNATURE_INK;
      ctx.clearRect(0, 0, rect.width, rect.height);
      if (previous) ctx.drawImage(previous, 0, 0, rect.width, rect.height);
    };

    sizeCanvas(true);
    setHasDrawnSignature(false);
    const onResize = () => sizeCanvas(false);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(onResize) : null;
    observer?.observe(canvas);
    window.addEventListener("resize", onResize);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", onResize);
    };
  }, [quote, signatureMode]);

  const isClosed = useMemo(() => {
    if (!quote) return false;
    // Once the visitor has signed or rejected in this session the form is final.
    if (responseStatus) return true;
    return !quote.canSign && !quote.canReject;
  }, [quote, responseStatus]);

  const isExpired = useMemo(() => {
    if (!quote) return false;
    const status = quote.status.toLowerCase();
    if (status === "expired") return true;
    // The server decides whether signing is still allowed; only show the banner when it agrees.
    return !quote.canSign && new Date(quote.validUntil) < new Date() && !["signed", "accepted", "rejected", "declined"].includes(status);
  }, [quote]);
  const docLabel = pathname.startsWith("/estimate/") ? "Estimate"
    : quote?.isContract || ["signed"].includes(String(quote?.status || "").toLowerCase()) ? "Contract"
      : "Proposal";

  const currentStatus = responseStatus || quote?.status || "sent";
  const normalizedCurrentStatus = currentStatus.toLowerCase();
  const badge = statusConfig(currentStatus);
  const StatusIcon = badge.icon;
  const companyLogoUrl = resolvePublicAssetUrl(quote?.company.logoUrl);
  const showLegacyAssessment = isRoofingPublicMarketingEnabled && Boolean(quote?.roofEstimate);
  const roofEstimateSatelliteUrl = resolvePublicAssetUrl(showLegacyAssessment ? quote?.roofEstimate?.satelliteImageUrl : undefined);
  const roofEstimatePhotos = useMemo(
    () => showLegacyAssessment ? normalizeRoofEstimatePhotos(quote?.roofEstimate?.photoUrls) : [],
    [showLegacyAssessment, quote?.roofEstimate?.photoUrls],
  );

  const getCanvasPoint = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
  };

  const startDrawing = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (isClosed || signatureMode !== "draw") return;
    drawingRef.current = true;
    const point = getCanvasPoint(event);
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (ctx) {
      ctx.beginPath();
      ctx.arc(point.x, point.y, 1, 0, Math.PI * 2);
      ctx.fillStyle = SIGNATURE_INK;
      ctx.fill();
    }
    setHasDrawnSignature(true);
    lastPointRef.current = point;
  };

  const drawSignature = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || signatureMode !== "draw") return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    const lastPoint = lastPointRef.current;
    if (!canvas || !ctx || !lastPoint) return;

    const point = getCanvasPoint(event);
    ctx.beginPath();
    ctx.moveTo(lastPoint.x, lastPoint.y);
    ctx.lineTo(point.x, point.y);
    ctx.stroke();
    setHasDrawnSignature(true);
    lastPointRef.current = point;
  };

  const stopDrawing = () => {
    drawingRef.current = false;
    lastPointRef.current = null;
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawnSignature(false);
  };

  const handleRespond = async (action: "sign" | "reject") => {
    if (!token || !quote || !publicResource) return;

    const name = fullName.trim();
    const typedValue = typedSignature.trim() || name;
    const drawnSignature = canvasRef.current?.toDataURL("image/png") || "";
    const normalizedSignatureType = signatureMode === "type" ? "typed" : "drawn";

    if (action === "sign" && !name) {
      setError("Full name is required to sign the proposal.");
      return;
    }

    if (action === "sign" && signatureMode === "type" && !typedValue) {
      setError("Type the signature name before signing.");
      return;
    }

    if (action === "sign" && signatureMode === "draw" && (!hasDrawnSignature || !drawnSignature.startsWith("data:image"))) {
      setError("Draw the signature before signing.");
      return;
    }

    if (action === "sign" && !agreeToTerms) {
      setError("Please agree to the proposal terms before signing.");
      return;
    }

    try {
      setResponding(true);
      setError(null);
      const responsePath = publicResource === "quotes"
        ? `/public/quotes/${token}/respond`
        : action === "sign"
          ? `/public/proposals/${token}/sign`
          : `/public/proposals/${token}/decline`;
      const responseBody = publicResource === "quotes"
        ? {
            action,
            signedByName: name,
            signatureType: action === "sign" ? normalizedSignatureType : undefined,
            signatureData: action === "sign" ? (signatureMode === "type" ? typedValue : drawnSignature) : undefined,
            agreeToTerms,
            hasDrawnSignature,
          }
        : {
            signedByName: action === "sign" ? name : undefined,
            signatureData: action === "sign" ? (signatureMode === "type" ? typedValue : drawnSignature) : undefined,
          };
      const res = await fetch(buildApiUrl(responsePath), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(responseBody),
      });

      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        throw new Error(payload.message || "Unable to complete this action.");
      }

      const result = await res.json();
      setResponseStatus(result.status);
      setQuote((current) => current ? {
        ...current,
        status: result.status,
        signedAt: ["SIGNED", "ACCEPTED"].includes(result.status) ? new Date().toISOString() : current.signedAt,
        signedBy: ["SIGNED", "ACCEPTED"].includes(result.status) ? name : current.signedBy,
        signatureType: ["SIGNED", "ACCEPTED"].includes(result.status) ? normalizedSignatureType : current.signatureType,
        isContract: result.status === "SIGNED" ? true : current.isContract,
        canSign: false,
        canReject: false,
      } : current);
    } catch (err: any) {
      setError(err.message || "Unable to complete this action.");
    } finally {
      setResponding(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-6">
        <div className="bg-card rounded-card border border-border p-8 text-center min-w-[280px]">
          <Loader2 className="h-8 w-8 animate-spin text-primary mx-auto mb-3" />
          <p className="text-sm text-muted-foreground">Loading proposal...</p>
        </div>
      </div>
    );
  }

  if (error && !quote) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-6">
        <div className="bg-card rounded-card border border-border p-8 max-w-lg text-center">
          <div className="w-12 h-12 rounded-md bg-destructive/10 text-[#af1d35] dark:text-destructive flex items-center justify-center mx-auto mb-4">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <h1 className="text-xl font-bold text-foreground mb-2">Proposal Unavailable</h1>
          <p className="text-sm text-muted-foreground">{error}</p>
        </div>
      </div>
    );
  }

  if (!quote) return null;

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-6xl mx-auto px-4 py-6 sm:px-6 sm:py-8">
        <div className="bg-card rounded-card border border-border p-6 mb-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-md bg-primary/10 flex items-center justify-center overflow-hidden">
                {companyLogoUrl ? (
                  <img src={companyLogoUrl} alt={quote.company.companyName} className="h-full w-full object-contain" />
                ) : (
                  <FileStack className="h-5 w-5 text-primary" />
                )}
              </div>
              <div>
                <p className="text-xs uppercase tracking-wider text-muted-foreground">{docLabel === "Estimate" ? "Estimate" : `Sales ${docLabel}`}</p>
                <h1 className="text-xl font-bold text-foreground">{quote.company.companyName}</h1>
                <p className="text-sm text-muted-foreground">{quote.quoteNumber}</p>
              </div>
            </div>
            <div className="flex flex-col items-start gap-2 sm:items-end">
              <span className={cn("inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold", badge.bg, badge.text)}>
                <StatusIcon className="h-3.5 w-3.5" />
                {badge.label}
              </span>
              <p className="text-xs text-muted-foreground">Version {quote.contractVersion || 1}</p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-6">
          <div className="space-y-6">
            <div className="bg-card rounded-card border border-border p-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
                <div className="p-4 bg-background rounded-md">
                  <p className="text-xs text-muted-foreground mb-2">Client Details</p>
                  <p className="text-sm font-semibold text-foreground">{quote.client.name}</p>
                  {quote.client.company && <p className="text-sm text-muted-foreground">{quote.client.company}</p>}
                  {quote.client.email && <p className="text-sm text-muted-foreground">{quote.client.email}</p>}
                  {quote.client.phone && <p className="text-sm text-muted-foreground">{quote.client.phone}</p>}
                  {quote.client.address && <p className="text-sm text-muted-foreground">{quote.client.address}</p>}
                </div>
                <div className="p-4 bg-background rounded-md">
                  <p className="text-xs text-muted-foreground mb-2">Deal Details</p>
                  <p className="text-sm font-semibold text-foreground">{quote.project.jobType || "Professional Service"}</p>
                  {quote.project.address && <p className="text-sm text-muted-foreground">{quote.project.address}</p>}
                  <p className="text-sm text-muted-foreground">Issued {formatDate(quote.issueDate)}</p>
                  <p className={cn("text-sm", isExpired ? "text-[#7e4207] dark:text-warning font-medium" : "text-muted-foreground")}>Valid until {formatDate(quote.validUntil)}</p>
                </div>
              </div>

              <div className="mb-6">
                <p className="text-sm font-semibold text-foreground mb-2">Scope of Work</p>
                <div className="p-4 bg-background rounded-md text-sm text-muted-foreground whitespace-pre-line">
                  {quote.scopeOfWork || quote.notes || "Scope is defined by the approved line items below."}
                </div>
              </div>

              {showLegacyAssessment && quote.roofEstimate && (
                <div className="mb-6 space-y-4">
                  <p className="text-sm font-semibold text-foreground">Service Assessment</p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                    <div className="p-4 bg-background rounded-md">
                      <p className="text-xs text-muted-foreground mb-1">Measured Area</p>
                      <p className="text-sm font-semibold text-foreground">
                        {quote.roofEstimate.roofAreaSqft !== null && quote.roofEstimate.roofAreaSqft !== undefined
                          ? `${formatNumber(quote.roofEstimate.roofAreaSqft)} sq ft`
                          : "-"}
                      </p>
                    </div>
                    <div className="p-4 bg-background rounded-md">
                      <p className="text-xs text-muted-foreground mb-1">Assessment Type</p>
                      <p className="text-sm font-semibold text-foreground">
                        {[quote.roofEstimate.pitch, quote.roofEstimate.roofType].filter(Boolean).join(" · ") || "Service Assessment"}
                      </p>
                    </div>
                    <div className="p-4 bg-background rounded-md">
                      <p className="text-xs text-muted-foreground mb-1">Assessment Total</p>
                      <p className="text-sm font-semibold text-foreground">
                        {quote.roofEstimate.totalEstimate !== null && quote.roofEstimate.totalEstimate !== undefined
                          ? formatCurrency(quote.roofEstimate.totalEstimate, quote.currency)
                          : "-"}
                      </p>
                    </div>
                    <div className="p-4 bg-background rounded-md">
                      <p className="text-xs text-muted-foreground mb-1">Price Per Sq Ft</p>
                      <p className="text-sm font-semibold text-foreground">
                        {quote.roofEstimate.pricePerSqft !== null && quote.roofEstimate.pricePerSqft !== undefined
                          ? formatCurrency(quote.roofEstimate.pricePerSqft, quote.currency)
                          : "-"}
                      </p>
                    </div>
                    <div className="p-4 bg-background rounded-md">
                      <p className="text-xs text-muted-foreground mb-1">Confidence / Source</p>
                      <p className="text-sm font-semibold text-foreground">
                        {quote.roofEstimate.confidence !== null && quote.roofEstimate.confidence !== undefined
                          ? `${formatNumber(quote.roofEstimate.confidence, 1)}%`
                          : "-"}
                        {" · "}
                        {formatMeasurementSource(quote.roofEstimate.measurementSource)}
                      </p>
                    </div>
                    <div className="p-4 bg-background rounded-md">
                      <p className="text-xs text-muted-foreground mb-1">Stories / Layers</p>
                      <p className="text-sm font-semibold text-foreground">
                        {[
                          quote.roofEstimate.stories ? `${formatNumber(quote.roofEstimate.stories)} story${quote.roofEstimate.stories === 1 ? "" : "s"}` : null,
                          quote.roofEstimate.layers ? `${formatNumber(quote.roofEstimate.layers)} layer${quote.roofEstimate.layers === 1 ? "" : "s"}` : null,
                        ].filter(Boolean).join(" · ") || "-"}
                      </p>
                    </div>
                  </div>

                  {(roofEstimateSatelliteUrl || roofEstimatePhotos.length > 0) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {roofEstimateSatelliteUrl && (
                        <div className="border border-border rounded-md overflow-hidden bg-background">
                          <img
                            src={roofEstimateSatelliteUrl}
                            alt="Assessment imagery"
                            className="w-full h-56 object-cover bg-card"
                          />
                          <div className="p-3">
                            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Satellite View</p>
                            <p className="text-sm text-muted-foreground mt-1">{quote.roofEstimate.address || quote.project.address || "Supporting imagery"}</p>
                          </div>
                        </div>
                      )}

                      {roofEstimatePhotos.map((photo) => (
                        <div key={`${photo.url}-${photo.label}`} className="border border-border rounded-md overflow-hidden bg-background">
                          <img
                            src={photo.url}
                            alt={photo.label}
                            className="w-full h-56 object-cover bg-card"
                          />
                          <div className="p-3">
                            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Supporting Photo</p>
                            <p className="text-sm text-muted-foreground mt-1">{photo.label}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {quote.roofEstimate.takeoff && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <div className="p-4 bg-background rounded-md">
                          <p className="text-xs text-muted-foreground mb-1">Material Scenario</p>
                          <p className="text-sm font-semibold text-foreground">{quote.roofEstimate.takeoff.scenarioName || "-"}</p>
                        </div>
                        <div className="p-4 bg-background rounded-md">
                          <p className="text-xs text-muted-foreground mb-1">Material Type</p>
                          <p className="text-sm font-semibold text-foreground">{quote.roofEstimate.takeoff.materialType || "-"}</p>
                        </div>
                        <div className="p-4 bg-background rounded-md">
                          <p className="text-xs text-muted-foreground mb-1">Adjusted Area</p>
                          <p className="text-sm font-semibold text-foreground">
                            {quote.roofEstimate.takeoff.adjustedAreaSqft !== null && quote.roofEstimate.takeoff.adjustedAreaSqft !== undefined
                              ? `${formatNumber(quote.roofEstimate.takeoff.adjustedAreaSqft)} sq ft`
                              : "-"}
                          </p>
                        </div>
                        <div className="p-4 bg-background rounded-md">
                          <p className="text-xs text-muted-foreground mb-1">Takeoff Total</p>
                          <p className="text-sm font-semibold text-foreground">
                            {quote.roofEstimate.takeoff.totalPrice !== null && quote.roofEstimate.takeoff.totalPrice !== undefined
                              ? formatCurrency(quote.roofEstimate.takeoff.totalPrice, quote.currency)
                              : "-"}
                          </p>
                        </div>
                      </div>

                      {quote.roofEstimate.takeoff.items && quote.roofEstimate.takeoff.items.length > 0 && (
                        <div className="border border-border rounded-md overflow-hidden">
                          <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                              <thead>
                                <tr className="bg-background">
                                  <th className="text-left px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wider">Material</th>
                                  <th className="text-left px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wider">Category</th>
                                  <th className="text-right px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wider">Quantity</th>
                                  <th className="text-right px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wider">Total</th>
                                </tr>
                              </thead>
                              <tbody>
                                {quote.roofEstimate.takeoff.items.map((item, index) => (
                                  <tr key={item.id || `${item.description}-${index}`} className="border-t border-border">
                                    <td className="px-4 py-3 text-foreground">{item.description}</td>
                                    <td className="px-4 py-3 text-muted-foreground">{item.category || "-"}</td>
                                    <td className="px-4 py-3 text-right text-muted-foreground">
                                      {item.totalQuantity !== null && item.totalQuantity !== undefined
                                        ? `${formatNumber(item.totalQuantity, 2)}${item.unit ? ` ${item.unit}` : ""}`
                                        : "-"}
                                    </td>
                                    <td className="px-4 py-3 text-right font-medium text-foreground">
                                      {item.totalPrice !== null && item.totalPrice !== undefined
                                        ? formatCurrency(item.totalPrice, quote.currency)
                                        : "-"}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {quote.roofEstimate.notes && (
                    <div className="p-4 bg-background rounded-md">
                      <p className="text-xs text-muted-foreground mb-2">Assessment Notes</p>
                      <p className="text-sm text-muted-foreground whitespace-pre-line">{quote.roofEstimate.notes}</p>
                    </div>
                  )}
                </div>
              )}

              <div className="mb-6">
                <p className="text-sm font-semibold text-foreground mb-2">Line Items</p>
                <div className="border border-border rounded-md overflow-x-auto">
                  <table className="w-full min-w-[480px] text-sm">
                    <thead>
                      <tr className="bg-background">
                        <th className="text-left px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wider">Description</th>
                        <th className="text-center px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wider w-20">Qty</th>
                        <th className="text-right px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wider w-28">Rate</th>
                        <th className="text-right px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wider w-28">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {quote.items.map((item, index) => (
                        <tr key={`${item.description}-${index}`} className="border-t border-border">
                          <td className="px-4 py-3 break-words text-foreground">{item.description}</td>
                          <td className="px-4 py-3 text-center text-muted-foreground">{item.quantity}</td>
                          <td className="px-4 py-3 whitespace-nowrap text-right text-muted-foreground">{formatCurrency(item.unitPrice, quote.currency)}</td>
                          <td className="px-4 py-3 whitespace-nowrap text-right font-medium text-foreground">{formatCurrency(item.total, quote.currency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="flex justify-end">
                <div className="w-full sm:w-80 p-4 bg-background rounded-md space-y-2">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Subtotal</span>
                    <span className="font-medium text-foreground">{formatCurrency(quote.subtotal, quote.currency)}</span>
                  </div>
                  {quote.taxAmount > 0 && (
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">Tax ({quote.taxRate}%)</span>
                      <span className="font-medium text-foreground">{formatCurrency(quote.taxAmount, quote.currency)}</span>
                    </div>
                  )}
                  {quote.discountAmount > 0 && (
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">Discount</span>
                      <span className="font-medium text-[#096748] dark:text-success">-{formatCurrency(quote.discountAmount, quote.currency)}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between text-base font-bold pt-2 border-t border-border">
                    <span className="text-foreground">Total</span>
                    <span className="text-primary">{formatCurrency(quote.total, quote.currency)}</span>
                  </div>
                </div>
              </div>
            </div>

            {quote.terms && (
              <div className="bg-card rounded-card border border-border p-6">
                <p className="text-sm font-semibold text-foreground mb-2">Terms & Conditions</p>
                <div className="text-sm text-muted-foreground whitespace-pre-line">{quote.terms}</div>
              </div>
            )}
          </div>

          <div className="space-y-6">
            <div className="bg-card rounded-card border border-border p-6">
              <p className="text-sm font-semibold text-foreground mb-4">{docLabel} Status</p>
              <div className="space-y-3">
                <div className="p-3 bg-background rounded-md">
                  <p className="text-xs text-muted-foreground">Status</p>
                  <p className={cn("text-sm font-semibold", isExpired ? "text-[#7e4207] dark:text-warning" : badge.text)}>{isExpired && !responseStatus ? "Expired" : badge.label}</p>
                </div>
                <div className="p-3 bg-background rounded-md">
                  <p className="text-xs text-muted-foreground">Total</p>
                  <p className="text-sm font-semibold text-foreground">{formatCurrency(quote.total, quote.currency)}</p>
                </div>
                {quote.validUntil && <div className="p-3 bg-background rounded-md">
                  <p className="text-xs text-muted-foreground">Valid until</p>
                  <p className="text-sm font-semibold text-foreground">{formatDate(quote.validUntil)}</p>
                </div>}
              </div>
            </div>

            <div className="bg-card rounded-card border border-border p-6">
              <p className="text-sm font-semibold text-foreground mb-4">Signature Section</p>

              {quote.requiresDigitalSignature && !isClosed && (
                <div className="p-4 rounded-md bg-info/10 border border-info/30 mb-4">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="h-5 w-5 text-[#1147bb] dark:text-info mt-0.5" />
                    <div>
                      <p className="text-sm font-semibold text-foreground">Digital signature required</p>
                      <p className="text-sm text-muted-foreground">Please review the {docLabel.toLowerCase()} details above and complete the signature below to finalize your approval.</p>
                    </div>
                  </div>
                </div>
              )}

              {["signed", "accepted"].includes(normalizedCurrentStatus) && (
                <div className="p-4 rounded-md bg-success/10 border border-success/30 mb-4">
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="h-5 w-5 text-[#096748] dark:text-success mt-0.5" />
                    <div>
                      <p className="text-sm font-semibold text-[#096748] dark:text-success">
                        {normalizedCurrentStatus === "signed" ? "Contract Active" : `${docLabel} Accepted`}
                      </p>
                      <p className="text-sm text-[#096748] dark:text-success">Signed by {quote.signedBy || fullName || "Client"} on {formatDate(quote.signedAt || new Date().toISOString())}.</p>
                    </div>
                  </div>
                </div>
              )}

              {["rejected", "declined"].includes(normalizedCurrentStatus) && (
                <div className="p-4 rounded-md bg-destructive/10 border border-destructive/30 mb-4">
                  <div className="flex items-start gap-3">
                    <XCircle className="h-5 w-5 text-[#af1d35] dark:text-destructive mt-0.5" />
                    <div>
                      <p className="text-sm font-semibold text-[#af1d35] dark:text-destructive">{docLabel} Rejected</p>
                      <p className="text-sm text-[#af1d35] dark:text-destructive">This {docLabel.toLowerCase()} has been rejected and is now read-only.</p>
                    </div>
                  </div>
                </div>
              )}

              {isExpired && (
                <div className="p-4 rounded-md bg-warning/10 border border-warning/30 mb-4">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="h-5 w-5 text-[#7e4207] dark:text-warning mt-0.5" />
                    <div>
                      <p className="text-sm font-semibold text-[#7e4207] dark:text-warning">{docLabel} Expired</p>
                      <p className="text-sm text-[#7e4207] dark:text-warning">This {docLabel.toLowerCase()} is no longer available for signature.</p>
                    </div>
                  </div>
                </div>
              )}

              {!isClosed && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="fullName">Full Name</Label>
                    <Input id="fullName" value={fullName} onChange={(event) => setFullName(event.target.value)} placeholder="Enter your full legal name" />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <Button type="button" variant={signatureMode === "draw" ? "default" : "outline"} className={signatureMode === "draw" ? "rounded-md bg-[#1147bb] text-white hover:bg-[#0e3c9e] dark:bg-info dark:text-info-foreground dark:hover:bg-info" : "rounded-md"} aria-pressed={signatureMode === "draw"} onClick={() => setSignatureMode("draw")}>
                      Draw Signature
                    </Button>
                    <Button type="button" variant={signatureMode === "type" ? "default" : "outline"} className={signatureMode === "type" ? "rounded-md bg-[#1147bb] text-white hover:bg-[#0e3c9e] dark:bg-info dark:text-info-foreground dark:hover:bg-info" : "rounded-md"} aria-pressed={signatureMode === "type"} onClick={() => setSignatureMode("type")}>
                      Type Signature
                    </Button>
                  </div>

                  {signatureMode === "draw" ? (
                    <div className="space-y-2">
                      <div className="border border-border rounded-md p-3 bg-background">
                        <canvas
                          ref={canvasRef}
                          aria-label="Signature drawing area"
                          aria-describedby="quote-signature-hint"
                          className="w-full h-40 bg-[#FFFFFF] rounded-card border border-border touch-none"
                          onPointerDown={startDrawing}
                          onPointerMove={drawSignature}
                          onPointerUp={stopDrawing}
                          onPointerLeave={stopDrawing}
                        />
                        <p id="quote-signature-hint" className="sr-only">Draw your signature with a mouse, finger or stylus. If you cannot draw, choose Type Signature instead.</p>
                      </div>
                      <div className="flex justify-end">
                        <Button type="button" variant="outline" className="rounded-md" onClick={clearCanvas}>
                          Clear Signature
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <Label htmlFor="typedSignature">Typed signature</Label>
                      <Input id="typedSignature" value={typedSignature} onChange={(event) => setTypedSignature(event.target.value)} placeholder="Type your signature" />
                      <div className="border border-border rounded-md p-4 bg-background min-h-[88px] flex items-center">
                        <span className="text-2xl italic text-foreground">{typedSignature || fullName || "Your signature will appear here"}</span>
                      </div>
                    </div>
                  )}

                  <div className="p-3 bg-background rounded-md">
                    <p className="text-xs text-muted-foreground">Date</p>
                    <p className="text-sm font-medium text-foreground">{formatDate(new Date().toISOString())}</p>
                  </div>

                  <label className="flex items-start gap-3 rounded-md p-3 bg-background cursor-pointer">
                    <Checkbox checked={agreeToTerms} onCheckedChange={(checked) => setAgreeToTerms(Boolean(checked))} />
                    <span className="text-sm text-muted-foreground">I agree to the {docLabel.toLowerCase()}, scope of work, taxes, and terms shown above.</span>
                  </label>

                  {error && <p role="alert" className="text-sm text-[#af1d35] dark:text-destructive">{error}</p>}

                  <div className="flex flex-col gap-3">
                    <Button
                      type="button"
                      // Same deep blue as the contract sign page: white text about 8:1 (NEW-058).
                      className="rounded-md bg-[#1147bb] text-white hover:bg-[#0e3c9e] dark:bg-info dark:text-info-foreground dark:hover:bg-info"
                      disabled={responding || !quote.canSign}
                      onClick={() => handleRespond("sign")}
                    >
                      {responding ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <CheckCircle2 className="h-4 w-4 mr-2" />}
                      Sign {docLabel}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="rounded-md text-[#af1d35] dark:text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-[#af1d35] dark:hover:text-destructive"
                      disabled={responding || !quote.canReject}
                      onClick={() => setRejectConfirmOpen(true)}
                    >
                      Reject {docLabel}
                    </Button>
                  </div>

                  <AlertDialog open={rejectConfirmOpen} onOpenChange={setRejectConfirmOpen}>
                    <AlertDialogContent className="rounded-md">
                      <AlertDialogHeader>
                        <AlertDialogTitle>Reject this {docLabel.toLowerCase()}?</AlertDialogTitle>
                        <AlertDialogDescription>
                          Rejecting is final. You will not be able to sign this {docLabel.toLowerCase()} afterwards unless the sender issues a new one.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel className="rounded-md">Keep Reviewing</AlertDialogCancel>
                        <AlertDialogAction
                          className="rounded-md bg-destructive hover:bg-destructive/90 text-destructive-foreground"
                          disabled={responding}
                          onClick={() => {
                            setRejectConfirmOpen(false);
                            void handleRespond("reject");
                          }}
                        >
                          Reject {docLabel}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              )}

              {isClosed && error && <p role="alert" className="mb-4 text-sm text-[#af1d35] dark:text-destructive">{error}</p>}

              {isClosed && quote.signedBy && (
                <div className="p-4 bg-background rounded-md">
                  <p className="text-xs text-muted-foreground mb-1">Signed By</p>
                  <p className="text-sm font-semibold text-foreground">{quote.signedBy}</p>
                  <p className="text-xs text-muted-foreground mt-2">Signed On</p>
                  <p className="text-sm font-medium text-foreground">{formatDate(quote.signedAt)}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
