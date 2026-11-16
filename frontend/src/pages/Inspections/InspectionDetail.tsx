import React, { useState, useEffect, useRef } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/use-toast";
import {
    ArrowLeft,
    Save,
    CheckCircle2,
    Phone,
    Mail,
    MapPin,
    Building2,
    FileText,
    ClipboardList,
    ArrowRight,
    Calendar,
    Sun,
    CloudLightning,
    Loader2,
} from "lucide-react";
import {
    deleteFile,
    downloadFile,
    fetchFileBlob,
    getFileById,
    uploadFile,
} from "@/features/files/services/files-service";
import {
    getInspectionById,
    updateInspection,
    type InspectionEntity,
} from "@/features/leads/services/inspections-service";
import type { CompanyProfile } from "@/features/settings/services/settings-service";
import { getCompanyProfile } from "@/features/settings/services/settings-service";
import InspectionReportPreviewDialog from "@/components/inspections/InspectionReportPreviewDialog";
import { ensureInspectionReportFile } from "@/features/leads/utils/ensure-inspection-report-file";
import InspectionPhotoSection from "./InspectionPhotoSection";

// ============================================
// SUB-COMPONENTS
// ============================================

const RadioGroup = ({
    options,
    value,
    onChange,
    name,
}: {
    options: { value: string; label: string }[];
    value: string;
    onChange: (val: string) => void;
    name: string;
}) => (
    <div className="flex flex-wrap gap-2">
        {options.map((opt) => (
            <label
                key={opt.value}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-all border ${value === opt.value
                    ? "border-info bg-info text-info"
                    : "border-border bg-card text-body-text hover:border-border"
                    }`}
            >
                <input
                    type="radio"
                    name={name}
                    value={opt.value}
                    checked={value === opt.value}
                    onChange={() => onChange(opt.value)}
                    className="sr-only"
                />
                <span
                    className={`w-3 h-3 rounded-full border-2 flex items-center justify-center ${value === opt.value ? "border-info" : "border-border"
                        }`}
                >
                    {value === opt.value && <span className="w-1.5 h-1.5 rounded-full bg-info" />}
                </span>
                {opt.label}
            </label>
        ))}
    </div>
);

const SectionCard = ({
    title,
    icon,
    children,
    className = "",
}: {
    title: string;
    icon: string;
    children: React.ReactNode;
    className?: string;
}) => (
    <div className={`bg-card rounded-card border border-border hover:shadow-md transition-shadow ${className}`}>
        <div className="px-4 py-3 border-b border-sunken">
            <h3 className="font-semibold text-foreground flex items-center gap-2">
                <span>{icon}</span>
                {title}
            </h3>
        </div>
        <div className="p-4">{children}</div>
    </div>
);

// ============================================
// HELPERS
// ============================================

function getInitials(name: string): string {
    return name.split(" ").map(n => n[0]).join("").toUpperCase().slice(0, 2);
}

function getInspectionCustomerProfile(inspection: InspectionEntity | null) {
    const lead = inspection?.lead;
    const client = inspection?.client;
    const name = lead
        ? `${lead.firstName || ""} ${lead.lastName || ""}`.trim() || lead.companyName || "Unknown"
        : client?.clientName || client?.companyName || "Unknown";
    const address = lead
        ? [lead.propertyAddress, lead.city, lead.state, lead.zipCode].filter(Boolean).join(", ")
        : [client?.streetAddress, client?.city, client?.province, client?.postalCode].filter(Boolean).join(", ");

    return {
        name,
        phone: lead?.phone || client?.primaryPhone || "",
        email: lead?.email || client?.primaryEmail || "",
        address,
        insurance: lead?.insuranceCompanyName || client?.insuranceCompanyName || "",
        claimNumber: lead?.claimNumber || "",
    };
}

function getSeverityFromRating(rating: string | null): { label: string; color: string; bgColor: string; score: number } {
    if (!rating) return { label: "N/A", color: "hsl(var(--muted-foreground))", bgColor: "hsl(var(--sunken))", score: 0 };
    const upper = rating.toUpperCase();
    if (upper === "HIGH" || upper === "SEVERE") return { label: "HIGH", color: "hsl(var(--destructive))", bgColor: "hsl(var(--destructive) / 0.1)", score: 8 };
    if (upper === "MODERATE" || upper === "MEDIUM") return { label: "MODERATE", color: "hsl(var(--warning))", bgColor: "#FEF3C7", score: 5 };
    if (upper === "LOW" || upper === "MINOR") return { label: "LOW", color: "hsl(var(--success))", bgColor: "#D1FAE5", score: 2 };
    // If it's a number
    const num = parseInt(rating);
    if (!isNaN(num)) {
        if (num >= 7) return { label: "HIGH", color: "hsl(var(--destructive))", bgColor: "hsl(var(--destructive) / 0.1)", score: num };
        if (num >= 4) return { label: "MODERATE", color: "hsl(var(--warning))", bgColor: "#FEF3C7", score: num };
        return { label: "LOW", color: "hsl(var(--success))", bgColor: "#D1FAE5", score: num };
    }
    return { label: rating, color: "hsl(var(--muted-foreground))", bgColor: "hsl(var(--sunken))", score: 0 };
}

const SAVED_FIELD_LABELS: Record<string, string> = {
    inspectionDate: "Inspection Date",
    inspectorName: "Inspector Name",
    inspectionType: "Inspection Type",
    weatherConditions: "Weather Conditions",
    accessMethod: "Access Method",
    overallCondition: "Overall Condition",
    overallDamageRating: "Overall Damage Rating",
    estimateStatus: "Estimate Status",
    roofStyle: "Roof Style",
    roofPitch: "Roof Pitch",
    totalSquares: "Total Squares",
    ridgeLength: "Ridge Length",
    valleyLength: "Valley Length",
    eaveLength: "Eave Length",
    rakeLength: "Rake Length",
    numberOfLayers: "Number Of Layers",
    deckingType: "Decking Type",
    deckingCondition: "Decking Condition",
    underlaymentType: "Underlayment Type",
    ventilationType: "Ventilation Type",
    ventilationCount: "Ventilation Count",
    flashingCondition: "Flashing Condition",
    gutterCondition: "Gutter Condition",
    skylightCount: "Skylight Count",
    skylightCondition: "Skylight Condition",
    chimneyCondition: "Chimney Condition",
    soffitFasciaCondition: "Soffit / Fascia Condition",
    dripEdgeCondition: "Drip Edge Condition",
    stormDamageFound: "Storm Damage Found",
    windDamageDetails: "Wind Damage Details",
    hailDamageDetails: "Hail Damage Details",
    hailSizeFound: "Hail Size Found",
    testSquareResults: "Test Square Results",
    interiorDamageFound: "Interior Damage Found",
    interiorDamageDetails: "Interior Damage Details",
    photosTakenCount: "Photos Taken",
    proposedMaterial: "Proposed Material",
    shingleBrand: "Shingle Brand",
    shingleLine: "Shingle Line",
    shingleColor: "Shingle Color",
    underlaymentChoice: "Underlayment Choice",
    ridgeCapType: "Ridge Cap Type",
    ventilationPlan: "Ventilation Plan",
    dripEdgeColor: "Drip Edge Color",
    warrantyType: "Warranty Type",
    warrantyYears: "Warranty Years",
    materialCost: "Material Cost",
    laborCost: "Labor Cost",
    tearOffCost: "Tear-Off Cost",
    permitCost: "Permit Cost",
    dumpsterCost: "Dumpster Cost",
    miscCost: "Misc Cost",
    subtotal: "Subtotal",
    overheadPercent: "Overhead Percent",
    profitPercent: "Profit Percent",
    totalEstimate: "Total Estimate",
    customerPrice: "Customer Price",
    depositRequired: "Deposit Required",
    depositCollected: "Deposit Collected",
    paymentMethod: "Payment Method",
    tentativeStartDate: "Tentative Start Date",
    estimatedDuration: "Estimated Duration",
    crewSize: "Crew Size",
    crewLeadName: "Crew Lead Name",
    materialsOrdered: "Materials Ordered",
    materialsDeliveryDate: "Materials Delivery Date",
    permitPulled: "Permit Pulled",
    permitNumber: "Permit Number",
    dumpsterOrdered: "Dumpster Ordered",
    dumpsterDeliveryDate: "Dumpster Delivery Date",
};

const SAVED_TEXTAREA_FIELDS = new Set([
    "inspectorNotes",
    "customerFeedback",
    "internalNotes",
]);

const SAVED_FIELD_KEYS = [
    "inspectionDate",
    "inspectorName",
    "inspectionType",
    "weatherConditions",
    "accessMethod",
    "overallCondition",
    "overallDamageRating",
    "estimateStatus",
    "roofStyle",
    "roofPitch",
    "totalSquares",
    "ridgeLength",
    "valleyLength",
    "eaveLength",
    "rakeLength",
    "numberOfLayers",
    "deckingType",
    "deckingCondition",
    "underlaymentType",
    "ventilationType",
    "ventilationCount",
    "flashingCondition",
    "gutterCondition",
    "skylightCount",
    "skylightCondition",
    "chimneyPresent",
    "chimneyCondition",
    "soffitFasciaCondition",
    "dripEdgePresent",
    "dripEdgeCondition",
    "iceWaterShieldPresent",
    "stormDamageFound",
    "windDamageDetails",
    "hailDamageDetails",
    "hailSizeFound",
    "testSquareResults",
    "interiorDamageFound",
    "interiorDamageDetails",
    "photosTakenCount",
    "proposedMaterial",
    "shingleBrand",
    "shingleLine",
    "shingleColor",
    "underlaymentChoice",
    "ridgeCapType",
    "ventilationPlan",
    "dripEdgeColor",
    "warrantyType",
    "warrantyYears",
    "materialCost",
    "laborCost",
    "tearOffCost",
    "permitCost",
    "dumpsterCost",
    "miscCost",
    "subtotal",
    "overheadPercent",
    "profitPercent",
    "totalEstimate",
    "customerPrice",
    "depositRequired",
    "depositCollected",
    "paymentMethod",
    "tentativeStartDate",
    "estimatedDuration",
    "crewSize",
    "crewLeadName",
    "materialsOrdered",
    "materialsDeliveryDate",
    "permitPulled",
    "permitNumber",
    "dumpsterOrdered",
    "dumpsterDeliveryDate",
    "inspectorNotes",
    "customerFeedback",
    "internalNotes",
] as const;

function formatSavedFieldValue(key: string, value: unknown): string {
    if (value == null) return "";

    if (typeof value === "boolean") {
        return value ? "Yes" : "No";
    }

    if (typeof value === "number") {
        return Number.isFinite(value) ? String(value) : "";
    }

    if (typeof value !== "string") {
        return "";
    }

    const trimmed = value.trim();
    if (!trimmed) return "";

    if (key.toLowerCase().includes("date")) {
        const parsed = new Date(trimmed);
        if (!Number.isNaN(parsed.getTime())) {
            return parsed.toLocaleString("en-US", {
                month: "short",
                day: "numeric",
                year: "numeric",
                hour: trimmed.includes("T") ? "numeric" : undefined,
                minute: trimmed.includes("T") ? "2-digit" : undefined,
            });
        }
    }

    return trimmed;
}

interface StoredInspectionPhoto {
    id: string;
    name: string;
    previewUrl: string;
}

// ============================================
// MAIN COMPONENT
// ============================================

const InspectionDetail = () => {
    const navigate = useNavigate();
    const { id } = useParams();
    const { toast } = useToast();
    const photoUrlsRef = useRef<string[]>([]);
    const reportPreviewUrlRef = useRef<string | null>(null);
    const companyProfileRef = useRef<CompanyProfile | null>(null);

    // Data state
    const [inspection, setInspection] = useState<InspectionEntity | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [photoLoading, setPhotoLoading] = useState(false);
    const [photoMutating, setPhotoMutating] = useState(false);
    const [inspectionPhotos, setInspectionPhotos] = useState<StoredInspectionPhoto[]>([]);
    const [reportGenerating, setReportGenerating] = useState(false);
    const [reportPreviewOpen, setReportPreviewOpen] = useState(false);
    const [reportPreviewUrl, setReportPreviewUrl] = useState<string | null>(null);
    const [reportFileId, setReportFileId] = useState<string | null>(null);
    const [reportFileName, setReportFileName] = useState("inspection-report.pdf");

    // Form state — populated from API data
    const [measurementSource, setMeasurementSource] = useState("manual");
    const [measurements, setMeasurements] = useState({
        totalSquares: "", pitch: "", stories: "", predominant: "",
        hipRidge: "", valley: "", eavesRakes: "", flashing: "", gutters: "",
    });
    const [recommendation, setRecommendation] = useState("no_action");
    const [inspectorNotes, setInspectorNotes] = useState("");

    // Damage assessment state
    const [roofField, setRoofField] = useState({ condition: "good", hailSize: "", hitCount: "" });
    const [flashings, setFlashings] = useState({ step: "good", pipeBoots: "good" });
    const [ridgeHip, setRidgeHip] = useState({ ridgeCap: "good", hipShingles: "good" });
    const [guttersState, setGuttersState] = useState({ condition: "good", downspouts: "good" });
    const [ventilation, setVentilation] = useState({ ridgeVent: false, soffitVent: false, boxVents: false, recommendation: "" });
    const [decking, setDecking] = useState({ condition: "Good", softSpots: "0", replacementSq: "0" });
    const [damageChecks, setDamageChecks] = useState({
        hail: false, wind: false, flashing: false, gutter: false, deck: false,
    });

    // Customer/lead info (from inspection.lead)
    const [customer, setCustomer] = useState({
        name: "", initials: "", phone: "", email: "", address: "",
        insurance: "", claimNumber: "",
    });
    const [inspDetails, setInspDetails] = useState({
        inspector: "", date: "", time: "", weather: "",
        cause: "", dateOfLoss: "", inspectionType: "",
    });

    const clearPhotoUrls = () => {
        photoUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
        photoUrlsRef.current = [];
    };

    const clearReportPreviewUrl = () => {
        if (reportPreviewUrlRef.current) {
            URL.revokeObjectURL(reportPreviewUrlRef.current);
            reportPreviewUrlRef.current = null;
        }
    };

    const ensureCompanyProfile = async () => {
        if (companyProfileRef.current) return companyProfileRef.current;
        const profile = await getCompanyProfile();
        companyProfileRef.current = profile;
        return profile;
    };

    const updateReportPreview = (previewUrl: string, fileId: string, fileName: string) => {
        clearReportPreviewUrl();
        reportPreviewUrlRef.current = previewUrl;
        setReportFileId(fileId);
        setReportFileName(fileName);
        setReportPreviewUrl(previewUrl);
    };

    // ---------- Load Data ----------
    useEffect(() => {
        const loadInspection = async () => {
            if (!id) return;
            try {
                setLoading(true);
                const found = await getInspectionById(id);
                setInspection(found);
                populateForm(found);
            } catch (err) {
                toast({ title: "Error", description: "Failed to load inspection.", variant: "destructive" });
                navigate("/inspections");
            } finally {
                setLoading(false);
            }
        };
        loadInspection();
    }, [id]);

    useEffect(() => {
        return () => {
            clearPhotoUrls();
            clearReportPreviewUrl();
        };
    }, []);

    const photoIdsKey = inspection?.photoFileIds?.join(",") || "";

    useEffect(() => {
        let cancelled = false;

        const loadPhotos = async () => {
            const photoFileIds = inspection?.photoFileIds || [];
            clearPhotoUrls();

            if (!inspection || photoFileIds.length === 0) {
                setInspectionPhotos([]);
                setPhotoLoading(false);
                return;
            }

            setPhotoLoading(true);
            try {
                const loadedPhotos = await Promise.all(
                    photoFileIds.map(async (fileId) => {
                        const [file, previewUrl] = await Promise.all([
                            getFileById(fileId),
                            fetchFileBlob(fileId),
                        ]);
                        return {
                            id: fileId,
                            name: file.originalName || file.name,
                            previewUrl,
                        };
                    }),
                );

                if (cancelled) {
                    loadedPhotos.forEach((photo) => URL.revokeObjectURL(photo.previewUrl));
                    return;
                }

                photoUrlsRef.current = loadedPhotos.map((photo) => photo.previewUrl);
                setInspectionPhotos(loadedPhotos);
            } catch {
                if (!cancelled) {
                    setInspectionPhotos([]);
                    toast({
                        title: "Photo load failed",
                        description: "Some inspection photos could not be loaded.",
                        variant: "destructive",
                    });
                }
            } finally {
                if (!cancelled) {
                    setPhotoLoading(false);
                }
            }
        };

        void loadPhotos();

        return () => {
            cancelled = true;
            clearPhotoUrls();
        };
    }, [inspection?.id, photoIdsKey, toast]);

    const applyInspectionUpdate = (updated: InspectionEntity) => {
        setInspection((current) => {
            if (!current) return updated;
            return {
                ...current,
                ...updated,
                lead: current.lead || updated.lead,
                client: current.client || updated.client,
            };
        });
        populateForm(updated);
    };

    const populateForm = (data: InspectionEntity) => {
        const customerProfile = getInspectionCustomerProfile(data);

        setCustomer({
            name: customerProfile.name,
            initials: getInitials(customerProfile.name),
            phone: customerProfile.phone,
            email: customerProfile.email,
            address: customerProfile.address,
            insurance: customerProfile.insurance,
            claimNumber: customerProfile.claimNumber,
        });

        const inspDate = data.inspectionDate ? new Date(data.inspectionDate) : null;
        setInspDetails({
            inspector: data.inspectorName || "Unassigned",
            date: inspDate ? inspDate.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "Not set",
            time: inspDate ? inspDate.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true }) : "",
            weather: (data.weatherConditions as string) || "",
            cause: (data.inspectionType as string) || "",
            dateOfLoss: "",
            inspectionType: (data.inspectionType as string) || "",
        });

        setMeasurements({
            totalSquares: data.totalSquares?.toString() || "",
            pitch: data.roofPitch || "",
            stories: "",
            predominant: "",
            hipRidge: data.ridgeLength?.toString() || "",
            valley: data.valleyLength?.toString() || "",
            eavesRakes: ((data.eaveLength || 0) + (data.rakeLength || 0)).toString() || "",
            flashing: "",
            gutters: "",
        });

        setInspectorNotes(data.inspectorNotes || "");

        // Damage assessment
        const stormDamage = data.stormDamageFound || false;
        setDamageChecks({
            hail: !!data.hailDamageDetails || !!data.hailSizeFound,
            wind: !!data.windDamageDetails,
            flashing: data.flashingCondition === "damaged" || data.flashingCondition === "replace",
            gutter: data.gutterCondition === "damaged" || data.gutterCondition === "replace",
            deck: data.deckingCondition === "damaged" || data.deckingCondition === "replace",
        });

        setRoofField({
            condition: data.overallCondition || "good",
            hailSize: data.hailSizeFound || "",
            hitCount: data.overallDamageRating || "",
        });

        setFlashings({
            step: data.flashingCondition || "good",
            pipeBoots: "good",
        });

        setRidgeHip({ ridgeCap: "good", hipShingles: "good" });

        setGuttersState({
            condition: data.gutterCondition || "good",
            downspouts: "good",
        });

        setVentilation({
            ridgeVent: data.ventilationType?.includes("ridge") || false,
            soffitVent: data.ventilationType?.includes("soffit") || false,
            boxVents: data.ventilationType?.includes("box") || false,
            recommendation: "",
        });

        setDecking({
            condition: data.deckingCondition || "Good",
            softSpots: "0",
            replacementSq: "0",
        });

        setRecommendation(
            data.recommendation === "full_replacement" || data.recommendation === "partial_repair" || data.recommendation === "no_action"
                ? data.recommendation
                : "no_action"
        );
    };

    // ---------- Save ----------
    const handleSave = async (isComplete = false) => {
        if (!inspection) return;
        setSaving(true);
        try {
            const payload: Record<string, unknown> = {
                inspectorNotes,
                overallCondition: roofField.condition,
                hailSizeFound: roofField.hailSize,
                overallDamageRating: roofField.hitCount || (damageChecks.hail ? "HIGH" : damageChecks.wind ? "MODERATE" : "LOW"),
                flashingCondition: flashings.step,
                gutterCondition: guttersState.condition,
                deckingCondition: decking.condition,
                stormDamageFound: damageChecks.hail || damageChecks.wind,
                windDamageDetails: damageChecks.wind ? "Wind damage observed" : null,
                hailDamageDetails: damageChecks.hail ? `Hail size: ${roofField.hailSize}` : null,
                totalSquares: measurements.totalSquares ? parseFloat(measurements.totalSquares) : null,
                roofPitch: measurements.pitch || null,
                ridgeLength: measurements.hipRidge ? parseFloat(measurements.hipRidge) : null,
                valleyLength: measurements.valley ? parseFloat(measurements.valley) : null,
                eaveLength: measurements.eavesRakes ? parseFloat(measurements.eavesRakes) : null,
                ventilationType: [
                    ventilation.ridgeVent ? "ridge" : null,
                    ventilation.soffitVent ? "soffit" : null,
                    ventilation.boxVents ? "box" : null,
                ].filter(Boolean).join(", ") || null,
                recommendation,
                estimateStatus: isComplete ? "completed" : "pending",
            };

            const updated = await updateInspection(inspection.id, payload);
            applyInspectionUpdate(updated);
            toast({
                title: isComplete ? "Report Completed" : "Report Saved",
                description: isComplete ? "Inspection report marked as complete." : "Inspection report has been saved.",
            });
        } catch (err) {
            toast({ title: "Error", description: "Failed to save inspection.", variant: "destructive" });
        } finally {
            setSaving(false);
        }
    };

    const handleAddPhotos = async (files: File[]) => {
        if (!inspection) return;

        const imageFiles = files.filter((file) => file.type.startsWith("image/"));
        if (imageFiles.length !== files.length) {
            toast({
                title: "Images only",
                description: "Please upload roof photos as image files.",
                variant: "destructive",
            });
        }
        if (imageFiles.length === 0) return;

        setPhotoMutating(true);
        try {
            const uploadedPhotos = await Promise.all(
                imageFiles.map((file) => uploadFile(file, {
                    leadId: inspection.leadId || undefined,
                    clientId: inspection.clientId || undefined,
                })),
            );
            const nextPhotoIds = [
                ...(inspection.photoFileIds || []),
                ...uploadedPhotos.map((file) => file.id),
            ];
            const updated = await updateInspection(inspection.id, {
                photoFileIds: nextPhotoIds,
                photosTakenCount: nextPhotoIds.length,
            });
            applyInspectionUpdate(updated);
            toast({
                title: "Photos uploaded",
                description: `${uploadedPhotos.length} roof photo${uploadedPhotos.length === 1 ? "" : "s"} added to this inspection.`,
            });
        } catch {
            toast({
                title: "Upload failed",
                description: "Roof photos could not be uploaded right now.",
                variant: "destructive",
            });
        } finally {
            setPhotoMutating(false);
        }
    };

    const handleRemovePhoto = async (photoId: string) => {
        if (!inspection) return;

        setPhotoMutating(true);
        try {
            const nextPhotoIds = (inspection.photoFileIds || []).filter((id) => id !== photoId);
            const updated = await updateInspection(inspection.id, {
                photoFileIds: nextPhotoIds,
                photosTakenCount: nextPhotoIds.length,
            });
            applyInspectionUpdate(updated);

            try {
                await deleteFile(photoId);
            } catch {
                toast({
                    title: "Photo detached",
                    description: "The photo was removed from this inspection, but file cleanup in storage needs a retry.",
                });
                return;
            }

            toast({
                title: "Photo removed",
                description: "The roof photo was removed from this inspection.",
            });
        } catch {
            toast({
                title: "Remove failed",
                description: "The roof photo could not be removed right now.",
                variant: "destructive",
            });
        } finally {
            setPhotoMutating(false);
        }
    };

    const handleDownloadReport = async () => {
        if (!reportFileId) return;

        try {
            await downloadFile(reportFileId, reportFileName);
        } catch {
            toast({
                title: "Download failed",
                description: "We couldn't download the inspection PDF right now.",
                variant: "destructive",
            });
        }
    };

    const handleGeneratePdf = async () => {
        if (!inspection) return;

        setReportGenerating(true);
        setReportPreviewOpen(true);
        clearReportPreviewUrl();
        setReportPreviewUrl(null);
        setReportFileId(null);

        try {
            const companyProfile = await ensureCompanyProfile();
            const snapshotOverrides = {
                customerName: customer.name,
                customerEmail: customer.email,
                customerPhone: customer.phone,
                propertyAddress: customer.address,
                insuranceCompany: customer.insurance,
                claimNumber: customer.claimNumber,
                inspectorName: inspDetails.inspector,
                inspectionType: inspDetails.inspectionType || inspDetails.cause,
                weatherConditions: inspDetails.weather,
                measurementSource,
                recommendation,
                inspectorNotes,
                measurements,
                roofField,
                flashings,
                ridgeHip,
                guttersState,
                ventilation,
                decking,
                damageChecks,
            };

            const result = await ensureInspectionReportFile({
                inspection,
                companyProfile,
                reuseExisting: false,
                snapshotOverrides,
            });
            updateReportPreview(result.previewUrl, result.fileId, result.fileName);
            toast({
                title: "Inspection PDF ready",
                description: "The report was saved to CRM files and opened here for review.",
            });
        } catch {
            setReportPreviewOpen(false);
            toast({
                title: "PDF generation failed",
                description: "We couldn't build the inspection PDF right now.",
                variant: "destructive",
            });
        } finally {
            setReportGenerating(false);
        }
    };

    // ---------- Loading State ----------
    if (loading) {
        return (
            <div className="min-h-full flex items-center justify-center">
                <div className="flex flex-col items-center">
                    <Loader2 className="w-8 h-8 animate-spin text-info mb-3" />
                    <p className="text-muted-foreground">Loading inspection...</p>
                </div>
            </div>
        );
    }

    if (!inspection) {
        return (
            <div className="min-h-full flex items-center justify-center">
                <div className="text-center">
                    <ClipboardList size={48} className="text-border mx-auto mb-3" />
                    <p className="text-muted-foreground font-medium">Inspection not found</p>
                    <Button variant="outline" className="mt-4" onClick={() => navigate("/inspections")}>
                        Back to Inspections
                    </Button>
                </div>
            </div>
        );
    }

    const severity = getSeverityFromRating(inspection.overallDamageRating);
    const savedFieldEntries = SAVED_FIELD_KEYS
        .map((key) => ({
            key,
            label: SAVED_FIELD_LABELS[key] || key,
            value: formatSavedFieldValue(key, inspection[key]),
        }))
        .filter((entry) => entry.value);
    const savedSummaryFields = savedFieldEntries.filter((entry) => !SAVED_TEXTAREA_FIELDS.has(entry.key));
    const savedNoteFields = savedFieldEntries.filter((entry) => SAVED_TEXTAREA_FIELDS.has(entry.key));

    return (
        <div className="min-h-full">
            {/* Top Header Bar */}
            <header className="crm-module-header bg-card border-b border-sunken sticky top-0 z-10">
                <div className="px-4 sm:px-6 lg:px-8 py-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex flex-wrap items-center gap-3">
                        <Button
                            variant="ghost"
                            size="sm"
                            className="rounded-lg text-muted-foreground hover:text-foreground gap-1.5"
                            onClick={() => navigate("/inspections")}
                        >
                            <ArrowLeft size={16} />
                            Back
                        </Button>
                        <div className="h-6 w-px bg-border" />
                        <h1 className="text-lg font-bold text-foreground flex items-center gap-2">
                            <ClipboardList size={20} className="text-info" />
                            Inspection Report
                        </h1>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                        <Button
                            variant="outline"
                            size="sm"
                            className="rounded-lg gap-1.5 border-border"
                            onClick={() => void handleGeneratePdf()}
                            disabled={reportGenerating}
                        >
                            {reportGenerating ? <Loader2 size={14} className="animate-spin" /> : <FileText size={14} />}
                            <span className="hidden sm:inline">Generate PDF</span>
                        </Button>
                        <Button
                            variant="outline"
                            size="sm"
                            className="rounded-lg gap-1.5 border-border"
                            onClick={() => handleSave(false)}
                            disabled={saving}
                        >
                            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                            <span className="hidden sm:inline">Save Draft</span>
                        </Button>
                        <Button
                            size="sm"
                            className="rounded-lg gap-1.5 bg-success hover:bg-success/90 text-success-foreground"
                            onClick={() => handleSave(true)}
                            disabled={saving}
                        >
                            <CheckCircle2 size={14} />
                            <span className="hidden sm:inline">Complete</span>
                        </Button>
                    </div>
                </div>
            </header>

            <div className="page-shell max-w-[1400px]">
                {/* Two Column Layout */}
                <div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-6 mb-6">
                    {/* LEFT COLUMN */}
                    <div className="space-y-6">
                        {/* Customer Info */}
                        <motion.div
                            initial={{ opacity: 0, x: -20 }}
                            animate={{ opacity: 1, x: 0 }}
                            className="bg-card rounded-card border border-border p-5 shadow-sm"
                        >
                            <div className="flex items-center gap-3 mb-4">
                                <Avatar className="h-14 w-14">
                                    <AvatarFallback className="bg-info text-info-foreground text-lg font-bold">
                                        {customer.initials}
                                    </AvatarFallback>
                                </Avatar>
                                <div>
                                    <h2 className="text-lg font-bold text-foreground">{customer.name}</h2>
                                    <p className="text-xs text-muted-foreground">Lead Customer</p>
                                </div>
                            </div>
                            <div className="space-y-3">
                                {customer.phone && (
                                    <div className="flex items-center gap-2.5 text-sm">
                                        <Phone size={15} className="text-muted-foreground" />
                                        <a href={`tel:${customer.phone}`} className="text-body-text hover:text-info">{customer.phone}</a>
                                    </div>
                                )}
                                {customer.email && (
                                    <div className="flex items-center gap-2.5 text-sm">
                                        <Mail size={15} className="text-muted-foreground" />
                                        <a href={`mailto:${customer.email}`} className="text-body-text hover:text-info">{customer.email}</a>
                                    </div>
                                )}
                                {customer.address && (
                                    <div className="flex items-start gap-2.5 text-sm">
                                        <MapPin size={15} className="text-muted-foreground mt-0.5" />
                                        <span className="text-body-text">{customer.address}</span>
                                    </div>
                                )}
                                {(customer.insurance || customer.claimNumber) && (
                                    <>
                                        <div className="h-px bg-sunken my-2" />
                                        {customer.insurance && (
                                            <div className="flex items-center gap-2.5 text-sm">
                                                <Building2 size={15} className="text-muted-foreground" />
                                                <span className="text-body-text">{customer.insurance}</span>
                                            </div>
                                        )}
                                        {customer.claimNumber && (
                                            <div className="flex items-center gap-2.5 text-sm">
                                                <FileText size={15} className="text-muted-foreground" />
                                                <span className="text-body-text">Claim# {customer.claimNumber}</span>
                                            </div>
                                        )}
                                    </>
                                )}
                            </div>
                        </motion.div>

                        {/* Damage Summary */}
                        <motion.div
                            initial={{ opacity: 0, x: -20 }}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ delay: 0.1 }}
                            className="bg-card rounded-card border border-border p-5 shadow-sm"
                        >
                            <h3 className="font-semibold text-foreground mb-3">Damage Summary</h3>
                            <div className="flex items-center gap-2 mb-4">
                                <span className="text-sm text-body-text">Severity:</span>
                                <Badge style={{ backgroundColor: severity.bgColor, color: severity.color }} className="font-semibold rounded-lg hover:opacity-90">
                                    {severity.label === "HIGH" ? "🔴" : severity.label === "MODERATE" ? "🟡" : "🟢"} {severity.label}
                                </Badge>
                            </div>
                            <div className="mb-4">
                                <div className="flex items-center justify-between mb-1">
                                    <span className="text-xs text-muted-foreground">Damage Rating</span>
                                    <span className="text-xs font-semibold text-body-text">{severity.score}/10</span>
                                </div>
                                <Progress value={severity.score * 10} className="h-2 rounded-full" />
                            </div>
                            <div className="space-y-2.5">
                                {[
                                    { key: "hail" as const, label: "Hail Damage" },
                                    { key: "wind" as const, label: "Wind Damage" },
                                    { key: "flashing" as const, label: "Flashing Damage" },
                                    { key: "gutter" as const, label: "Gutter Damage" },
                                    { key: "deck" as const, label: "Deck Damage" },
                                ].map((item) => (
                                    <label
                                        key={item.key}
                                        className="flex items-center gap-2.5 cursor-pointer"
                                        onClick={() => setDamageChecks(prev => ({ ...prev, [item.key]: !prev[item.key] }))}
                                    >
                                        <div className={`w-5 h-5 rounded flex items-center justify-center border-2 transition-colors ${damageChecks[item.key] ? "bg-success border-success" : "bg-card border-border"}`}>
                                            {damageChecks[item.key] && <CheckCircle2 size={12} className="text-success-foreground" />}
                                        </div>
                                        <span className={`text-sm ${damageChecks[item.key] ? "text-foreground font-medium" : "text-muted-foreground"}`}>
                                            {item.label}
                                        </span>
                                    </label>
                                ))}
                            </div>
                        </motion.div>
                    </div>

                    {/* RIGHT COLUMN */}
                    <div className="space-y-6">
                        {/* Inspection Details */}
                        <motion.div
                            initial={{ opacity: 0, x: 20 }}
                            animate={{ opacity: 1, x: 0 }}
                            className="bg-card rounded-card border border-border p-5 shadow-sm"
                        >
                            <h3 className="font-semibold text-foreground mb-4">Inspection Details</h3>
                            <div className="grid grid-cols-2 gap-4">
                                <div className="p-3 bg-subtle rounded-lg">
                                    <p className="text-xs text-muted-foreground mb-1">Inspector</p>
                                    <div className="flex items-center gap-2">
                                        <Avatar className="h-6 w-6">
                                            <AvatarFallback className="bg-info text-info text-xs font-medium">
                                                {getInitials(inspDetails.inspector)}
                                            </AvatarFallback>
                                        </Avatar>
                                        <span className="text-sm font-medium text-foreground">{inspDetails.inspector}</span>
                                    </div>
                                </div>
                                <div className="p-3 bg-subtle rounded-lg">
                                    <p className="text-xs text-muted-foreground mb-1">Date & Time</p>
                                    <div className="flex items-center gap-1.5">
                                        <Calendar size={14} className="text-muted-foreground" />
                                        <span className="text-sm font-medium text-foreground">
                                            {inspDetails.date}{inspDetails.time ? ` | ${inspDetails.time}` : ""}
                                        </span>
                                    </div>
                                </div>
                                <div className="p-3 bg-subtle rounded-lg">
                                    <p className="text-xs text-muted-foreground mb-1">Weather</p>
                                    <div className="flex items-center gap-1.5">
                                        <Sun size={14} className="text-warning" />
                                        <span className="text-sm font-medium text-foreground">{inspDetails.weather || "Not recorded"}</span>
                                    </div>
                                </div>
                                <div className="p-3 bg-subtle rounded-lg">
                                    <p className="text-xs text-muted-foreground mb-1">Type</p>
                                    <div className="flex items-center gap-1.5">
                                        <CloudLightning size={14} className="text-warning" />
                                        <span className="text-sm font-medium text-foreground">{inspDetails.cause || "General"}</span>
                                    </div>
                                </div>
                            </div>
                        </motion.div>

                        {/* Roof Measurements */}
                        <motion.div
                            initial={{ opacity: 0, x: 20 }}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ delay: 0.1 }}
                            className="bg-card rounded-card border border-border p-5 shadow-sm"
                        >
                            <div className="flex items-center justify-between mb-4">
                                <h3 className="font-semibold text-foreground">Roof Measurements</h3>
                                <div className="flex gap-1">
                                    {[
                                        { id: "eagleview", label: "📷 EagleView" },
                                        { id: "hover", label: "📡 Hover" },
                                        { id: "manual", label: "✏️ Manual" },
                                    ].map((src) => (
                                        <button
                                            key={src.id}
                                            onClick={() => setMeasurementSource(src.id)}
                                            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${measurementSource === src.id
                                                ? "bg-info text-info-foreground"
                                                : "bg-sunken text-body-text hover:bg-border"
                                                }`}
                                        >
                                            {src.label}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                                {[
                                    { key: "totalSquares", label: "Total Squares", suffix: "sq" },
                                    { key: "pitch", label: "Pitch", suffix: "" },
                                    { key: "stories", label: "Stories", suffix: "" },
                                    { key: "predominant", label: "Predominant", suffix: "sq" },
                                    { key: "hipRidge", label: "Hip/Ridge", suffix: "LF" },
                                    { key: "valley", label: "Valley", suffix: "LF" },
                                    { key: "eavesRakes", label: "Eaves/Rakes", suffix: "LF" },
                                    { key: "flashing", label: "Flashing", suffix: "LF" },
                                    { key: "gutters", label: "Gutters", suffix: "LF" },
                                ].map((field) => (
                                    <div key={field.key}>
                                        <Label className="text-xs text-muted-foreground mb-1">{field.label}</Label>
                                        <div className="relative">
                                            <Input
                                                value={measurements[field.key as keyof typeof measurements]}
                                                onChange={(e) => setMeasurements(prev => ({ ...prev, [field.key]: e.target.value }))}
                                                className="h-9 rounded-lg border-border text-sm pr-8"
                                            />
                                            {field.suffix && (
                                                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                                                    {field.suffix}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </motion.div>
                    </div>
                </div>

                {/* FULL WIDTH: Damage Assessment */}
                <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.2 }}
                    className="mb-6"
                >
                    <h2 className="text-lg font-bold text-foreground mb-4">Damage Assessment</h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {/* Card 1: Roof Field */}
                        <SectionCard title="ROOF FIELD" icon="🏠">
                            <div className="space-y-3">
                                <div>
                                    <Label className="text-xs text-muted-foreground mb-1.5 block">Shingles Condition</Label>
                                    <RadioGroup name="roof-condition" options={[{ value: "good", label: "Good" }, { value: "damaged", label: "Damaged" }, { value: "replace", label: "Replace" }]} value={roofField.condition} onChange={(v) => setRoofField(p => ({ ...p, condition: v }))} />
                                </div>
                                <div>
                                    <Label className="text-xs text-muted-foreground mb-1">Hail Size</Label>
                                    <Input value={roofField.hailSize} onChange={(e) => setRoofField(p => ({ ...p, hailSize: e.target.value }))} className="h-8 rounded-lg border-border text-sm" placeholder="e.g. 1.5 inch" />
                                </div>
                                <div>
                                    <Label className="text-xs text-muted-foreground mb-1">Hit Count</Label>
                                    <Input value={roofField.hitCount} onChange={(e) => setRoofField(p => ({ ...p, hitCount: e.target.value }))} className="h-8 rounded-lg border-border text-sm" placeholder="e.g. HIGH" />
                                </div>
                            </div>
                        </SectionCard>

                        {/* Card 2: Flashings */}
                        <SectionCard title="FLASHINGS" icon="📐">
                            <div className="space-y-3">
                                <div>
                                    <Label className="text-xs text-muted-foreground mb-1.5 block">Step Flashing</Label>
                                    <RadioGroup name="step-flashing" options={[{ value: "good", label: "Good" }, { value: "damaged", label: "Damaged" }, { value: "replace", label: "Replace" }]} value={flashings.step} onChange={(v) => setFlashings(p => ({ ...p, step: v }))} />
                                </div>
                                <div>
                                    <Label className="text-xs text-muted-foreground mb-1.5 block">Pipe Boots</Label>
                                    <RadioGroup name="pipe-boots" options={[{ value: "good", label: "Good" }, { value: "replace_all", label: "Replace All" }]} value={flashings.pipeBoots} onChange={(v) => setFlashings(p => ({ ...p, pipeBoots: v }))} />
                                </div>
                            </div>
                        </SectionCard>

                        {/* Card 3: Ridge/Hip */}
                        <SectionCard title="RIDGE/HIP" icon="🏔️">
                            <div className="space-y-3">
                                <div>
                                    <Label className="text-xs text-muted-foreground mb-1.5 block">Ridge Cap</Label>
                                    <RadioGroup name="ridge-cap" options={[{ value: "good", label: "Good" }, { value: "damaged", label: "Damaged" }, { value: "replace", label: "Replace" }]} value={ridgeHip.ridgeCap} onChange={(v) => setRidgeHip(p => ({ ...p, ridgeCap: v }))} />
                                </div>
                                <div>
                                    <Label className="text-xs text-muted-foreground mb-1.5 block">Hip Shingles</Label>
                                    <RadioGroup name="hip-shingles" options={[{ value: "good", label: "Good" }, { value: "replace", label: "Replace" }]} value={ridgeHip.hipShingles} onChange={(v) => setRidgeHip(p => ({ ...p, hipShingles: v }))} />
                                </div>
                            </div>
                        </SectionCard>

                        {/* Card 4: Gutters */}
                        <SectionCard title="GUTTERS" icon="💧">
                            <div className="space-y-3">
                                <div>
                                    <Label className="text-xs text-muted-foreground mb-1.5 block">Condition</Label>
                                    <RadioGroup name="gutter-condition" options={[{ value: "replace", label: "Replace" }, { value: "repair", label: "Repair" }, { value: "clean_only", label: "Clean Only" }]} value={guttersState.condition} onChange={(v) => setGuttersState(p => ({ ...p, condition: v }))} />
                                </div>
                                <div>
                                    <Label className="text-xs text-muted-foreground mb-1.5 block">Downspouts</Label>
                                    <RadioGroup name="downspouts" options={[{ value: "replace_all", label: "Replace All" }, { value: "repair", label: "Repair" }]} value={guttersState.downspouts} onChange={(v) => setGuttersState(p => ({ ...p, downspouts: v }))} />
                                </div>
                            </div>
                        </SectionCard>

                        {/* Card 5: Ventilation */}
                        <SectionCard title="VENTILATION" icon="🌡️">
                            <div className="space-y-3">
                                {[
                                    { label: "Ridge Vent", key: "ridgeVent" as const },
                                    { label: "Soffit Vent", key: "soffitVent" as const },
                                    { label: "Box Vents", key: "boxVents" as const },
                                ].map((item) => (
                                    <div key={item.key} className="flex items-center justify-between">
                                        <span className="text-sm text-body-text">{item.label}</span>
                                        <Switch checked={ventilation[item.key]} onCheckedChange={(val) => setVentilation(p => ({ ...p, [item.key]: val }))} />
                                    </div>
                                ))}
                                <div>
                                    <Label className="text-xs text-muted-foreground mb-1">Recommendation</Label>
                                    <Input value={ventilation.recommendation} onChange={(e) => setVentilation(p => ({ ...p, recommendation: e.target.value }))} className="h-8 rounded-lg border-border text-sm" placeholder="e.g. Add Ridge Vent" />
                                </div>
                            </div>
                        </SectionCard>

                        {/* Card 6: Decking */}
                        <SectionCard title="DECKING" icon="🪵">
                            <div className="space-y-3">
                                <div>
                                    <Label className="text-xs text-muted-foreground mb-1">Decking Condition</Label>
                                    <Badge className="bg-success text-success hover:bg-success rounded-lg">{decking.condition}</Badge>
                                </div>
                                <div>
                                    <Label className="text-xs text-muted-foreground mb-1">Soft Spots</Label>
                                    <Input type="number" value={decking.softSpots} onChange={(e) => setDecking(p => ({ ...p, softSpots: e.target.value }))} className="h-8 rounded-lg border-border text-sm w-24" />
                                </div>
                                <div>
                                    <Label className="text-xs text-muted-foreground mb-1">Replacement Squares</Label>
                                    <Input type="number" value={decking.replacementSq} onChange={(e) => setDecking(p => ({ ...p, replacementSq: e.target.value }))} className="h-8 rounded-lg border-border text-sm w-24" />
                                </div>
                            </div>
                        </SectionCard>
                    </div>
                </motion.div>

                <InspectionPhotoSection
                    items={inspectionPhotos}
                    onAddFiles={handleAddPhotos}
                    onRemove={handleRemovePhoto}
                    loading={photoLoading}
                    uploading={photoMutating}
                    disabled={saving || photoMutating}
                />

                <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.3 }}
                    className="bg-card rounded-card border border-border p-5 shadow-sm mb-6"
                >
                    <div className="flex items-center justify-between gap-3 mb-4">
                        <div>
                            <h3 className="font-semibold text-foreground">Saved Inspection Data</h3>
                            <p className="text-sm text-muted-foreground">This is the data currently stored for this inspection and used for the PDF.</p>
                        </div>
                        <Badge variant="outline" className="rounded-lg border-border text-body-text">
                            {savedFieldEntries.length} field{savedFieldEntries.length === 1 ? "" : "s"} saved
                        </Badge>
                    </div>

                    {savedSummaryFields.length > 0 ? (
                        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                            {savedSummaryFields.map((field) => (
                                <div key={field.key} className="rounded-lg border border-border bg-subtle px-3 py-2.5">
                                    <p className="text-xs text-muted-foreground mb-1">{field.label}</p>
                                    <p className="text-sm font-medium text-foreground break-words">{field.value}</p>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className="rounded-lg border border-dashed border-border bg-subtle px-4 py-5 text-sm text-muted-foreground">
                            No inspection fields have been saved yet.
                        </div>
                    )}

                    {savedNoteFields.length > 0 ? (
                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 mt-4">
                            {savedNoteFields.map((field) => (
                                <div key={field.key} className="rounded-lg border border-border bg-subtle px-3 py-2.5">
                                    <p className="text-xs text-muted-foreground mb-1">{field.label}</p>
                                    <p className="text-sm text-foreground whitespace-pre-wrap break-words">{field.value}</p>
                                </div>
                            ))}
                        </div>
                    ) : null}
                </motion.div>

                {/* INSPECTOR NOTES */}
                <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.35 }}
                    className="bg-card rounded-card border border-border p-5 shadow-sm mb-6"
                >
                    <h3 className="font-semibold text-foreground flex items-center gap-2 mb-3">📝 Inspector Notes</h3>
                    <div className="relative">
                        <Textarea
                            value={inspectorNotes}
                            onChange={(e) => setInspectorNotes(e.target.value)}
                            className="min-h-[120px] rounded-lg border-border text-sm resize-y"
                            maxLength={2000}
                        />
                        <span className="absolute bottom-2 right-3 text-xs text-muted-foreground">
                            {inspectorNotes.length}/2000
                        </span>
                    </div>
                    <div className="mt-5">
                        <Label className="text-sm font-medium text-body-text mb-3 block">Recommendation:</Label>
                        <div className="flex flex-wrap gap-3">
                            {[
                                { value: "full_replacement", label: "Full Replacement" },
                                { value: "partial_repair", label: "Partial Repair" },
                                { value: "no_action", label: "No Action" },
                            ].map((opt) => (
                                <label
                                    key={opt.value}
                                    className={`flex-1 min-w-[140px] px-4 py-3 rounded-xl text-sm font-medium text-center cursor-pointer transition-all border-2 ${recommendation === opt.value
                                        ? "border-info bg-info text-info"
                                        : "border-border bg-card text-body-text hover:border-border"
                                        }`}
                                >
                                    <input type="radio" name="recommendation" value={opt.value} checked={recommendation === opt.value} onChange={() => setRecommendation(opt.value)} className="sr-only" />
                                    {recommendation === opt.value && "● "}{opt.label}
                                </label>
                            ))}
                        </div>
                    </div>
                </motion.div>

                {/* ACTION BUTTONS */}
                <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.4 }}
                    className="flex flex-wrap items-center gap-3"
                >
                    <Button className="rounded-xl bg-info hover:bg-info/90 text-info-foreground gap-2 px-6"
                        onClick={() => navigate("/roof-estimator")}
                    >
                        Generate Estimate <ArrowRight size={16} />
                    </Button>
                    <Button variant="outline" className="rounded-xl gap-2 border-border px-6">
                        <Calendar size={16} /> Schedule Adjuster Meeting
                    </Button>
                    <Button variant="ghost" className="rounded-xl text-body-text" onClick={() => handleSave(false)} disabled={saving}>
                        {saving ? <Loader2 size={14} className="animate-spin mr-1" /> : null}
                        Save Report
                    </Button>
                    <Button variant="link" className="text-muted-foreground hover:text-body-text" onClick={() => navigate("/inspections")}>
                        Cancel
                    </Button>
                </motion.div>
            </div>

            <InspectionReportPreviewDialog
                open={reportPreviewOpen}
                onOpenChange={setReportPreviewOpen}
                pdfUrl={reportPreviewUrl}
                fileName={reportFileName}
                title="Inspection Report Preview"
                subtitle={customer.name || "Inspection report"}
                loading={reportGenerating}
                onDownload={() => void handleDownloadReport()}
            />
        </div>
    );
};

export default InspectionDetail;
