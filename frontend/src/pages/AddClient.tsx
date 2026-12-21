// src/pages/AddClient.tsx
import { useState, useEffect } from "react";
import { useParams } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
// import { Sidebar } from "@/components/Sidebar"; // Removed: global sidebar in App.tsx
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/use-toast";
import { NotificationBell } from "@/components/NotificationBell";
import FieldErrorMessage from "@/components/forms/FieldErrorMessage";
import {
  Loader2,
  Save,
  X,
  Upload,
  Image as ImageIcon,
  ArrowLeft,
  Users,
  Building2,
  MapPin,
  CreditCard,
  Tag,
  FileText,
  User,
  Phone,
  Mail,
  Globe,
  Hash,
  DollarSign,
  ChevronRight,
  Sparkles,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import TplIcon from "@/components/planora/tpl/Icon";
import { Card, CardHead, Chip, Field, PageHead, Select as TSelect } from "@/components/planora/tpl/ui";
import { TplLoading, TplNotice, TplPage } from "./Leads/tpl-kit";
import AddressAutocompleteInput from "@/components/address/AddressAutocompleteInput";
import { normalizeProvinceName } from "@/lib/address-utils";
import { getClientById, createClient, updateClient } from "@/services/clientService";
import { resolveClientLogoUrl, uploadClientLogo } from "@/features/clients";
import { getEmployees } from "@/features/users";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useUnsavedChangesGuard } from "@/hooks/useUnsavedChangesGuard";
import {
  getCanadianPhoneError,
  getCanadianPostalCodeError,
  getEmailAddressError,
  getPersonNameError,
  isValidPersonName,
  normalizeCanadianPostalCode,
  normalizeEmailAddress,
  normalizeWhitespace,
} from "@contracts/contact";

// ============================================
// CANADIAN DATA
// ============================================

// Logos are stored inline as data URLs; 2 MB keeps the request well under the API's 10 MB body limit.
const LOGO_MAX_BYTES = 2 * 1024 * 1024;
const COUNTRY_SUGGESTIONS = ["Canada", "United States", "United Kingdom", "Australia", "India", "Mexico"];
// Canadian rules apply to Canada (the default when no country is set); US accounts use ZIP codes.
const isCanadaCountry = (country?: string) => !country?.trim() || /^(ca|can|canada)$/i.test(country.trim());
const isUsCountry = (country?: string) => !!country && /^(us|usa|united states( of america)?)$/i.test(country.trim());
const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"];

const provincesOfCanada = [
  "Alberta",
  "British Columbia",
  "Manitoba",
  "New Brunswick",
  "Newfoundland and Labrador",
  "Northwest Territories",
  "Nova Scotia",
  "Nunavut",
  "Ontario",
  "Prince Edward Island",
  "Quebec",
  "Saskatchewan",
  "Yukon",
];

const leadSources = [
  "Website",
  "Referral",
  "Cold Call",
  "Advertisement",
  "Partner",
  "Social Media",
  "Trade Show",
  "Other",
];

const businessTypes = [
  "Corporation",
  "Sole Proprietorship",
  "Partnership",
  "Co-operative",
  "Non-Profit",
];

// ============================================
// TYPES
// ============================================

interface FormData {
  profileImage: string;
  clientName: string;
  clientType: string;
  primaryEmail: string;
  phone: string;
  status: string;
  assignedOwner: string;
  billingAddressLine1: string;
  billingAddressLine2: string;
  city: string;
  state: string;
  country: string;
  pincode: string;
  gstNumber: string;
  pstNumber: string;
  companyRegistrationNo: string;
  businessType: string;
  taxCategory: string;
  primaryContactName: string;
  primaryContactDesignation: string;
  primaryContactPhone: string;
  creditLimit: number | null;
  paymentTermsDays: number;
  currency: string;
  priceTier: string;
  leadSource: string;
  clientCategory: string;
  tags: string;
  notes: string;
  // Sales account preferences
  preferredContactMethod: string;
  bestTimeToContact: string;
  secondaryPhone: string;
}

type FormErrors = Partial<Record<keyof FormData, string>>;

// ============================================
// INITIAL STATE
// ============================================

const initialFormState: FormData = {
  profileImage: "",
  clientName: "",
  clientType: "Business",
  primaryEmail: "",
  phone: "",
  status: "Active",
  assignedOwner: "",
  billingAddressLine1: "",
  billingAddressLine2: "",
  city: "",
  state: "",
  country: "Canada",
  pincode: "",
  gstNumber: "",
  pstNumber: "",
  companyRegistrationNo: "",
  businessType: "",
  taxCategory: "Standard",
  primaryContactName: "",
  primaryContactDesignation: "",
  primaryContactPhone: "",
  creditLimit: null,
  paymentTermsDays: 0,
  currency: "CAD",
  priceTier: "Standard",
  leadSource: "",
  clientCategory: "Regular",
  tags: "",
  notes: "",
  // Sales account preferences
  preferredContactMethod: "",
  bestTimeToContact: "",
  secondaryPhone: "",
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const toUiClientType = (clientType?: string | null): string =>
  clientType?.toUpperCase() === "INDIVIDUAL" ? "Individual" : "Business";

const toApiClientType = (clientType: string): "BUSINESS" | "INDIVIDUAL" =>
  clientType.toLowerCase() === "individual" ? "INDIVIDUAL" : "BUSINESS";

const toUiStatus = (status?: string | null): string =>
  status?.toUpperCase() === "INACTIVE" ? "Inactive" : status?.toUpperCase() === "CHURNED" ? "Churned" : status?.toUpperCase() === "PROSPECT" ? "Prospect" : "Active";

const toApiStatus = (status: string): "ACTIVE" | "INACTIVE" | "CHURNED" | "PROSPECT" => {
  const normalized = status.toLowerCase();
  if (normalized === "inactive") return "INACTIVE";
  if (normalized === "churned") return "CHURNED";
  if (normalized === "prospect") return "PROSPECT";
  return "ACTIVE";
};

const normalizeTags = (tags: unknown): string => {
  if (Array.isArray(tags)) {
    return tags.join(", ");
  }

  return typeof tags === "string" ? tags : "";
};

const splitTags = (tags: string): string[] =>
  tags
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);

const isUuid = (value: string): boolean => UUID_REGEX.test(value.trim());

const mapApiClientToFormData = (data: any): FormData => {
  const paymentTermsDays = Number.parseInt(
    String(data.paymentTerms || "").replace(/[^0-9]/g, ""),
    10
  );

  return {
    profileImage: data.clientLogo || data.profileImage || "",
    clientName: data.clientName || "",
    clientType: toUiClientType(data.clientType),
    primaryEmail: data.primaryEmail || "",
    phone: data.primaryPhone || data.phone || "",
    status: toUiStatus(data.status),
    assignedOwner:
      typeof data.assignedOwner === "string"
        ? data.assignedOwner
        : `${data.assignedOwner?.firstName || ""} ${data.assignedOwner?.lastName || ""
          }`.trim(),
    billingAddressLine1: data.streetAddress || data.billingAddressLine1 || "",
    billingAddressLine2: data.suite || data.billingAddressLine2 || "",
    city: data.city || "",
    state: data.province || data.state || "",
    country: data.country || "Canada",
    pincode: data.postalCode || data.pincode || "",
    gstNumber: data.gstHstNumber || data.gstNumber || "",
    pstNumber: data.pstQstNumber || data.pstNumber || "",
    companyRegistrationNo:
      data.corpRegistrationNumber || data.companyRegistrationNo || "",
    businessType: data.businessStructure || data.businessType || "",
    taxCategory: data.taxCategory || "Standard",
    primaryContactName: data.contactName || data.primaryContactName || "",
    primaryContactDesignation:
      data.position || data.primaryContactDesignation || "",
    primaryContactPhone: data.directPhone || data.primaryContactPhone || "",
    creditLimit: data.creditLimit === null || data.creditLimit === undefined || data.creditLimit === "" ? null : Number(data.creditLimit),
    paymentTermsDays: Number.isFinite(paymentTermsDays) ? paymentTermsDays : 0,
    currency: data.currency || "CAD",
    priceTier: data.priceTier || "Standard",
    leadSource: data.leadSource || "",
    clientCategory: data.clientCategory || "Regular",
    tags: normalizeTags(data.tags),
    notes: data.internalNotes || data.notes || "",
    // Sales account preferences
    preferredContactMethod: data.preferredContactMethod || "",
    bestTimeToContact: data.bestTimeToContact || "",
    secondaryPhone: data.secondaryPhone || "",
  };
};

const mapFormDataToApiPayload = (data: FormData) => {
  const ownerValue = data.assignedOwner.trim();
  const ownerPayload =
    ownerValue === ""
      ? { assignedOwner: null }
      : isUuid(ownerValue)
        ? { assignedOwner: ownerValue }
        : {};

  const logoValue = data.profileImage.trim();
  const logoPayload =
    logoValue === ""
      ? { clientLogo: null }
      : /^https?:\/\//i.test(logoValue)
        ? { clientLogo: logoValue }
        : {};

  return {
    ...logoPayload,
    clientName:
      data.clientType === "Individual"
        ? normalizeWhitespace(data.clientName)
        : data.clientName.trim(),
    clientType: toApiClientType(data.clientType),
    primaryEmail: normalizeEmailAddress(data.primaryEmail),
    primaryPhone: data.phone.trim(),
    status: toApiStatus(data.status),
    ...ownerPayload,
    gstHstNumber: data.gstNumber || null,
    pstQstNumber: data.pstNumber || null,
    businessStructure: data.businessType || null,
    corpRegistrationNumber: data.companyRegistrationNo || null,
    streetAddress: data.billingAddressLine1.trim() || null,
    suite: data.billingAddressLine2.trim() || null,
    city: data.city.trim() || null,
    province: data.state.trim() || null,
    postalCode: data.pincode.trim()
      ? isCanadaCountry(data.country) ? normalizeCanadianPostalCode(data.pincode) : data.pincode.trim().toUpperCase()
      : null,
    country: data.country.trim() || null,
    internalNotes: data.notes.trim() || null,
    contactName: normalizeWhitespace(data.primaryContactName) || null,
    position: data.primaryContactDesignation.trim() || null,
    directPhone: data.primaryContactPhone.trim() || null,
    creditLimit: typeof data.creditLimit === "number" && Number.isFinite(data.creditLimit) ? data.creditLimit : null,
    paymentTerms:
      data.paymentTermsDays > 0 ? `${data.paymentTermsDays} days` : null,
    currency: data.currency || "CAD",
    leadSource: data.leadSource || null,
    clientCategory: data.clientCategory || null,
    tags: splitTags(data.tags),
    // Sales account preferences
    preferredContactMethod: data.preferredContactMethod || null,
    bestTimeToContact: data.bestTimeToContact || null,
    secondaryPhone: data.secondaryPhone.trim() || null,
  };
};

const validateClientForm = (data: FormData): FormErrors => {
  const errors: FormErrors = {};
  const clientName = normalizeWhitespace(data.clientName);

  if (!clientName) {
    errors.clientName = "Organization / company name is required.";
  } else if (data.clientType === "Individual" && !isValidPersonName(clientName)) {
    errors.clientName =
      "Contact name can only contain letters, spaces, apostrophes, periods, and hyphens.";
  }

  const primaryEmailError = getEmailAddressError(data.primaryEmail, "Primary email", {
    required: true,
  });
  if (primaryEmailError) {
    errors.primaryEmail = primaryEmailError;
  }

  const primaryPhoneError = getCanadianPhoneError(data.phone, "Primary phone", {
    required: true,
  });
  if (primaryPhoneError) {
    errors.phone = primaryPhoneError;
  }

  const postalCodeError = isCanadaCountry(data.country)
    ? getCanadianPostalCodeError(data.pincode, "Postal code")
    : isUsCountry(data.country) && data.pincode.trim() && !/^\d{5}(-\d{4})?$/.test(data.pincode.trim())
      ? "Enter a valid US ZIP code (12345 or 12345-6789)."
      : data.pincode.trim().length > 20
        ? "Postal code must be 20 characters or fewer."
        : null;
  if (postalCodeError) {
    errors.pincode = postalCodeError;
  }

  const contactNameError = getPersonNameError(
    data.primaryContactName,
    "Contact name",
  );
  if (contactNameError) {
    errors.primaryContactName = contactNameError;
  }

  const contactPhoneError = getCanadianPhoneError(
    data.primaryContactPhone,
    "Direct phone",
  );
  if (contactPhoneError) {
    errors.primaryContactPhone = contactPhoneError;
  }

  const secondaryPhoneError = getCanadianPhoneError(
    data.secondaryPhone,
    "Secondary phone",
  );
  if (secondaryPhoneError) {
    errors.secondaryPhone = secondaryPhoneError;
  }

  return errors;
};

// ============================================
// TEMPLATE FORM PARTS (Planora Settings.jsx `.form` / `.field-row` / Field)
// ============================================

const StyledCard = ({
  children,
  className,
  delay = 0,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}) => (
  <Card className={cn("st-card", className)} d={Math.round(delay * 600)}>
    {children}
  </Card>
);

const StyledCardHeader = ({
  title,
  subtitle,
}: {
  icon?: React.ElementType;
  title: string;
  subtitle?: string;
  color?: "teal" | "gold" | "navy" | "purple";
}) => <CardHead title={title} sub={subtitle} />;

const fieldLabel = (label: string, required?: boolean) => (
  <>
    {label}
    {required && <span style={{ color: "var(--red)", marginLeft: 4 }}>*</span>}
  </>
);

const StyledInput = ({
  label,
  required,
  icon: _icon,
  error,
  onClearError,
  ...props
}: {
  label: string;
  required?: boolean;
  icon?: React.ElementType;
  error?: string;
  onClearError?: () => void;
} & React.InputHTMLAttributes<HTMLInputElement>) => (
  <div>
    <Field label={fieldLabel(label, required)}>
      <input
        {...props}
        className={cn("input", error && "invalid", props.className)}
        aria-invalid={Boolean(error)}
      />
    </Field>
    {error ? <FieldErrorMessage message={error} onDismiss={onClearError} /> : null}
  </div>
);

const StyledSelect = ({
  label,
  required,
  value,
  onValueChange,
  placeholder,
  options,
  error,
  onClearError,
}: {
  label: string;
  required?: boolean;
  value: string;
  onValueChange: (value: string) => void;
  placeholder?: string;
  options: { value: string; label: string }[];
  error?: string;
  onClearError?: () => void;
}) => (
  <div>
    <Field label={fieldLabel(label, required)}>
      <TSelect
        block
        label={label}
        value={value}
        onChange={onValueChange}
        options={options.some((option) => option.value === value) ? options : [{ value, label: value || placeholder || "Select" }, ...options]}
      />
    </Field>
    {error ? <FieldErrorMessage message={error} onDismiss={onClearError} /> : null}
  </div>
);
// ============================================
// MAIN COMPONENT
// ============================================

const AddClientPage = () => {
  const { id } = useParams();
  const { toast } = useToast();
  const { isMobile } = useIsMobile();

  const isEditMode = Boolean(id);

  // State

  const [isLoading, setIsLoading] = useState(false);
  const [isFetching, setIsFetching] = useState(false);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  // Picked logo file; uploaded to POST /clients/:id/logo after the organization is saved.
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [formData, setFormData] = useState<FormData>(initialFormState);
  // Snapshot of the saved values, used to warn before leaving with unsaved edits.
  const [baseline, setBaseline] = useState<string>(() => JSON.stringify(initialFormState));
  const dirty = !isFetching && !isLoading && JSON.stringify(formData) !== baseline;
  const { navigate, confirmLeave } = useUnsavedChangesGuard(dirty, {
    message: "You have unsaved changes to this account. Leave without saving and discard them?",
    onDiscard: () => setBaseline(JSON.stringify(formData)),
  });
  const leavePage = async () => {
    if (dirty && !(await confirmLeave())) return;
    void navigate("/client-list");
  };
  const [formErrors, setFormErrors] = useState<FormErrors>({});
  const [activeSection, setActiveSection] = useState<string>("basic");
  const [employeeOptions, setEmployeeOptions] = useState<{ value: string; label: string }[]>([]);

  // Fetch employees for the Assigned Owner dropdown
  useEffect(() => {
    const fetchEmployeeList = async () => {
      try {
        const data = (await getEmployees()) as any[] || [];
        const options = data.map((e: any) => ({
          value: e.id,
          label: `${e.user?.firstName || ''} ${e.user?.lastName || ''}`.trim() || e.id,
        }));
        setEmployeeOptions(options);
      } catch (error) {
        console.error('Failed to fetch employees for dropdown:', error);
      }
    };
    fetchEmployeeList();
  }, []);

  // Fetch client data if editing
  useEffect(() => {
    if (isEditMode && id) {
      fetchClientData(id);
    }
  }, [id, isEditMode]);

  const fetchClientData = async (clientId: string) => {
    setIsFetching(true);
    try {
      const data = await getClientById(clientId) as any;

      if (data) {
        const mapped = mapApiClientToFormData(data);
        setFormData(mapped);
        setBaseline(JSON.stringify(mapped));
      }

      if (data?.clientLogo || data?.profileImage) {
        setPreviewImage(resolveClientLogoUrl(data.clientLogo || data.profileImage));
      }
    } catch (error: any) {
      console.error("Error fetching client:", error);
      toast({
        title: "Error",
        description: error.response?.data?.message || "Could not fetch client data.",
        variant: "destructive",
      });
      navigate("/client-list");
    } finally {
      setIsFetching(false);
    }
  };

  // Handlers
  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    const { id, value } = e.target;
    setFormData((prev) => {
      const next = { ...prev, [id]: value };
      // A Canadian province doesn't carry over to another country (and vice versa).
      if (id === "country" && isCanadaCountry(prev.country) !== isCanadaCountry(value)) {
        if (!isCanadaCountry(value) || !provincesOfCanada.includes(prev.state)) next.state = "";
      }
      return next;
    });
    setFormErrors((prev) => {
      if (!prev[id as keyof FormData]) {
        return prev;
      }

      const next = { ...prev };
      delete next[id as keyof FormData];
      return next;
    });
  };

  const handleNumberChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { id, value } = e.target;
    // An emptied field means "no value", not 0.
    setFormData((prev) => ({ ...prev, [id]: value === "" ? null : Number(value) }));
    setFormErrors((prev) => {
      if (!prev[id as keyof FormData]) {
        return prev;
      }

      const next = { ...prev };
      delete next[id as keyof FormData];
      return next;
    });
  };

  const handleSelectChange = (field: string, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    setFormErrors((prev) => {
      const next = { ...prev };
      delete next[field as keyof FormData];
      if (field === "clientType") {
        delete next.clientName;
      }
      return next;
    });
  };

  const clearFormError = (field: keyof FormData) => {
    setFormErrors((prev) => {
      if (!prev[field]) {
        return prev;
      }

      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) {
      if (!LOGO_TYPES.includes(file.type)) {
        toast({
          title: "Unsupported file",
          description: "Please choose a PNG, JPG or WEBP logo.",
          variant: "destructive",
        });
        return;
      }
      if (file.size > LOGO_MAX_BYTES) {
        toast({
          title: "File too large",
          description: "Please select an organization logo under 2 MB.",
          variant: "destructive",
        });
        return;
      }
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64String = reader.result as string;
        setPreviewImage(base64String);
        setLogoFile(file);
        setFormData((prev) => ({ ...prev, profileImage: base64String }));
      };
      reader.readAsDataURL(file);
    }
  };

  const handleRemoveImage = () => {
    setPreviewImage(null);
    setLogoFile(null);
    setFormData((prev) => ({ ...prev, profileImage: "" }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationErrors = validateClientForm(formData);
    setFormErrors(validationErrors);

    if (Object.keys(validationErrors).length > 0) {
      toast({
        title: "Validation error",
        description: "Please fix the highlighted organization details and try again.",
        variant: "destructive",
      });
      return;
    }

    setIsLoading(true);

    try {
      const url = isEditMode ? `/clients/${id}` : "/clients";
      const payload = mapFormDataToApiPayload(formData);

      const saved = isEditMode ? await updateClient(id!, payload) : await createClient(payload);
      const savedId = isEditMode ? id! : saved?.id ?? saved?.Id;

      // The logo is a file upload, sent once the organization exists.
      let logoFailed = false;
      if (logoFile && savedId) {
        try {
          await uploadClientLogo(savedId, logoFile);
          setLogoFile(null);
        } catch (logoError) {
          console.error("Logo upload failed:", logoError);
          logoFailed = true;
        }
      }

      toast({
        title: logoFailed ? "Saved without the logo" : "Success!",
        description: logoFailed
          ? "The organization was saved, but the logo couldn't be uploaded. Open it again to retry."
          : isEditMode
            ? "Organization updated successfully."
            : "Organization created successfully.",
        variant: logoFailed ? "destructive" : undefined,
      });
      navigate("/client-list");
    } catch (error: any) {
      console.error("API Error:", error);
      toast({
        title: "Error",
        description: error.response?.data?.message || "Failed to save. Check required fields.",
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  // Loading State
  if (isFetching) {
    return (
      <TplPage root="lp-page add-client-page">
        <PageHead eyebrow="Account management" title={isEditMode ? "Edit account" : "Add new account"} sub="Loading organization data..." />
        <Card>
          <TplLoading rows={5} />
        </Card>
      </TplPage>
    );
  }

  const saveLabel = `${isEditMode ? "Update" : "Save"} Organization`;

  return (
    <TplPage root="lp-page add-client-page" testId="add-client-page">
        <div>
          <button type="button" className="link-btn" onClick={() => void leavePage()}>
            <TplIcon name="arrowLeft" size={14} /> Organizations
          </button>
        </div>
        <PageHead
          eyebrow="Account management"
          title={isEditMode ? `Edit ${formData.clientName || "Account"}` : "Add new account"}
          sub={isEditMode
            ? "Update the account information below, then press Update to save your changes."
            : "Register a new software sales account in your CRM system."}
        >
          {isEditMode ? (
            <Chip tone={formData.status === "Active" ? "green" : formData.status === "Inactive" ? "red" : "amber"} dot>
              {formData.status}
            </Chip>
          ) : null}
          <NotificationBell iconSize={18} />
          {!isMobile ? (
            <>
              <button type="button" className="btn outline" onClick={() => void leavePage()}>
                <TplIcon name="close" size={16} /> Cancel
              </button>
              <button type="button" className="btn accent" onClick={handleSubmit} disabled={isLoading}>
                <TplIcon name={isLoading ? "refresh" : "check"} size={16} stroke={2.4} className={isLoading ? "spin" : undefined} /> {saveLabel}
              </button>
            </>
          ) : null}
        </PageHead>

        <form onSubmit={handleSubmit} style={{ paddingBottom: isMobile ? 80 : 0 }}>
          <div className="lp-split rev">
            {/* LEFT COLUMN */}
            <div className="lp-stack">
              {/* Basic Information */}
              <StyledCard delay={0.1}>
                <StyledCardHeader title="Account Information" subtitle="Company and account ownership" />
                <div className="st-row rv" style={{ "--i": 1, marginBottom: 18 } as React.CSSProperties}>
                  <label className="st-avatar" style={{ position: "relative", cursor: "pointer", width: 84, height: 84, borderRadius: 20, overflow: "hidden", display: "grid", placeItems: "center", background: "var(--soft)", outline: previewImage ? "2px solid var(--accent)" : "2px dashed var(--soft-3)" }}>
                    {previewImage ? (
                      <img src={previewImage} alt="Preview" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    ) : (
                      <TplIcon name="image" size={26} />
                    )}
                    <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleImageChange} style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer" }} aria-label="Upload account logo" />
                  </label>
                  <div>
                    <strong>Account Logo / Photo</strong>
                    <small>PNG, JPG or WEBP, up to 2 MB</small>
                  </div>
                  {previewImage ? (
                    <button type="button" className="btn ghost sm" style={{ color: "var(--red)" }} onClick={handleRemoveImage}>
                      Remove Image
                    </button>
                  ) : null}
                </div>
                <div className="form">
                  <div className="field-row">
                    <StyledInput
                      label="Account / Company Name"
                      required
                      id="clientName"
                      placeholder="e.g. Maple Leaf Tech"
                      value={formData.clientName}
                      onChange={handleInputChange}
                      error={formErrors.clientName}
                      onClearError={() => clearFormError("clientName")}
                    />
                    <StyledSelect
                      label="Account Type"
                      value={formData.clientType}
                      onValueChange={(val) => handleSelectChange("clientType", val)}
                      options={[
                        { value: "Business", label: "Business" },
                        { value: "Individual", label: "Individual" },
                      ]}
                    />
                  </div>
                  <div className="field-row">
                    <StyledInput
                      label="Primary Email"
                      required
                      id="primaryEmail"
                      type="email"
                      placeholder="contact@domain.ca"
                      value={formData.primaryEmail}
                      onChange={handleInputChange}
                      error={formErrors.primaryEmail}
                      onClearError={() => clearFormError("primaryEmail")}
                    />
                    <StyledInput
                      label="Primary Phone"
                      required
                      id="phone"
                      placeholder="+1 (416) 555-0199"
                      value={formData.phone}
                      onChange={handleInputChange}
                      error={formErrors.phone}
                      onClearError={() => clearFormError("phone")}
                    />
                  </div>
                  <div className="field-row">
                    <StyledSelect
                      label="Status"
                      value={formData.status}
                      onValueChange={(val) => handleSelectChange("status", val)}
                      options={[
                        { value: "Prospect", label: "Prospect" },
                        { value: "Active", label: "Active" },
                        { value: "Inactive", label: "Inactive" },
                        { value: "Churned", label: "Inactive / Churned" },
                      ]}
                    />
                    <StyledSelect
                      label="Assigned Owner"
                      value={formData.assignedOwner}
                      onValueChange={(val) => handleSelectChange("assignedOwner", val)}
                      placeholder="Select an employee"
                      options={employeeOptions}
                    />
                  </div>
                </div>
              </StyledCard>

              {/* Business & Tax Details */}
              <StyledCard delay={0.2}>
                <StyledCardHeader title="Business & Tax Details" subtitle="Canadian business registration" />
                <div className="form">
                  <div className="field-row">
                    <StyledInput label="GST/HST Number" id="gstNumber" placeholder="12345 6789 RT0001" value={formData.gstNumber} onChange={handleInputChange} />
                    <StyledInput label="PST/QST Number" id="pstNumber" placeholder="If applicable" value={formData.pstNumber} onChange={handleInputChange} />
                  </div>
                  <div className="field-row">
                    <StyledSelect
                      label="Business Structure"
                      value={formData.businessType}
                      onValueChange={(val) => handleSelectChange("businessType", val)}
                      placeholder="Select Type"
                      options={businessTypes.map((type) => ({ value: type, label: type }))}
                    />
                    <StyledInput label="Corp Registration No." id="companyRegistrationNo" placeholder="123456-7" value={formData.companyRegistrationNo} onChange={handleInputChange} />
                  </div>
                </div>
              </StyledCard>

              {/* Billing Address */}
              <StyledCard delay={0.3}>
                <StyledCardHeader title="Billing Address" subtitle="Canadian address details" />
                <div className="form">
                  <Field label="Street Address">
                    <AddressAutocompleteInput
                      id="billingAddressLine1"
                      placeholder="123 King St W"
                      value={formData.billingAddressLine1}
                      onValueChange={(value) => setFormData((prev) => ({ ...prev, billingAddressLine1: value }))}
                      onSelectAddress={(details) => {
                        setFormData((prev) => ({
                          ...prev,
                          billingAddressLine1: details.addressLine1 || details.formattedAddress || prev.billingAddressLine1,
                          city: details.city || prev.city,
                          state: normalizeProvinceName(details.state) || prev.state,
                          pincode: details.postalCode || prev.pincode,
                          country: details.country || prev.country,
                        }));
                        setFormErrors((prev) => {
                          const next = { ...prev };
                          delete next.pincode;
                          return next;
                        });
                      }}
                      className="input"
                      iconClassName="text-muted-foreground"
                    />
                  </Field>
                  <input
                    id="billingAddressLine2"
                    className="input"
                    placeholder="Suite 100 (Optional)"
                    value={formData.billingAddressLine2}
                    onChange={handleInputChange}
                    aria-label="Address line 2"
                  />
                  <div className="field-row">
                    <StyledInput label="City" id="city" placeholder="Toronto" value={formData.city} onChange={handleInputChange} />
                    {isCanadaCountry(formData.country) ? (
                      <StyledSelect
                        label="Province / Territory"
                        value={formData.state}
                        onValueChange={(val) => handleSelectChange("state", val)}
                        placeholder="Select Province"
                        options={provincesOfCanada.map((p) => ({ value: p, label: p }))}
                      />
                    ) : (
                      <StyledInput label="State / Region" id="state" placeholder="State or region" value={formData.state} onChange={handleInputChange} />
                    )}
                  </div>
                  <div className="field-row">
                    <StyledInput
                      label="Postal Code"
                      id="pincode"
                      placeholder={isCanadaCountry(formData.country) ? "M5V 2T6" : isUsCountry(formData.country) ? "90210" : "Postal code"}
                      value={formData.pincode}
                      onChange={handleInputChange}
                      style={{ textTransform: "uppercase" }}
                      error={formErrors.pincode}
                      onClearError={() => clearFormError("pincode")}
                    />
                    <Field label="Country">
                      <input
                        id="country"
                        className="input"
                        list="add-client-countries"
                        value={formData.country}
                        onChange={handleInputChange}
                        placeholder="Canada"
                        aria-label="Country"
                      />
                      <datalist id="add-client-countries">
                        {COUNTRY_SUGGESTIONS.map((country) => <option key={country} value={country} />)}
                      </datalist>
                    </Field>
                  </div>
                </div>
              </StyledCard>

              {/* Notes */}
              <StyledCard delay={0.4}>
                <StyledCardHeader title="Internal Notes" subtitle="Additional information" />
                <div className="form">
                  <Field label="Notes">
                    <textarea
                      id="notes"
                      className="input"
                      rows={5}
                      placeholder="Internal notes about this organization..."
                      value={formData.notes}
                      onChange={handleInputChange}
                      style={{ resize: "none" }}
                    />
                  </Field>
                </div>
              </StyledCard>
            </div>

            {/* RIGHT COLUMN */}
            <div className="lp-stack">
              {/* Primary Contact */}
              <StyledCard delay={0.2}>
                <StyledCardHeader title="Primary Contact" subtitle="Main point of contact" />
                <div className="form">
                  <StyledInput
                    label="Contact Name"
                    id="primaryContactName"
                    placeholder="e.g. Jane Doe"
                    value={formData.primaryContactName}
                    onChange={handleInputChange}
                    error={formErrors.primaryContactName}
                    onClearError={() => clearFormError("primaryContactName")}
                  />
                  <StyledInput label="Position" id="primaryContactDesignation" placeholder="e.g. VP Sales" value={formData.primaryContactDesignation} onChange={handleInputChange} />
                  <StyledInput
                    label="Direct Phone"
                    id="primaryContactPhone"
                    placeholder="+1 (555) 123-4567"
                    value={formData.primaryContactPhone}
                    onChange={handleInputChange}
                    error={formErrors.primaryContactPhone}
                    onClearError={() => clearFormError("primaryContactPhone")}
                  />
                  <StyledInput
                    label="Secondary Phone"
                    id="secondaryPhone"
                    placeholder="+1 (555) 123-4567"
                    value={formData.secondaryPhone}
                    onChange={handleInputChange}
                    error={formErrors.secondaryPhone}
                    onClearError={() => clearFormError("secondaryPhone")}
                  />
                </div>
              </StyledCard>

              {/* Financial Settings */}
              <StyledCard delay={0.3}>
                <StyledCardHeader title="Financial Settings" subtitle="Payment & credit terms" />
                <div className="form">
                  <StyledInput label="Credit Limit ($)" id="creditLimit" type="number" placeholder="0.00" value={formData.creditLimit ?? ""} onChange={handleNumberChange} />
                  <StyledSelect
                    label="Payment Terms"
                    value={String(formData.paymentTermsDays)}
                    onValueChange={(val) => setFormData({ ...formData, paymentTermsDays: parseInt(val) })}
                    placeholder="Select Terms"
                    options={[
                      { value: "0", label: "Due on Receipt" },
                      { value: "15", label: "Net 15" },
                      { value: "30", label: "Net 30" },
                      { value: "45", label: "Net 45" },
                      { value: "60", label: "Net 60" },
                    ]}
                  />
                  <StyledSelect
                    label="Currency"
                    value={formData.currency}
                    onValueChange={(val) => handleSelectChange("currency", val)}
                    options={[
                      { value: "CAD", label: "CAD ($)" },
                      { value: "USD", label: "USD ($)" },
                      { value: "EUR", label: "EUR (€)" },
                    ]}
                  />
                </div>
              </StyledCard>

              {/* Communication Preferences */}
              <StyledCard delay={0.35}>
                <StyledCardHeader title="Communication Preferences" subtitle="How and when this account prefers follow-up" />
                <div className="form">
                  <StyledSelect
                    label="Preferred Contact Method"
                    value={formData.preferredContactMethod}
                    onValueChange={(val) => handleSelectChange("preferredContactMethod", val)}
                    placeholder="Select"
                    options={[
                      { value: "Phone Call", label: "Phone Call" },
                      { value: "Text", label: "Text" },
                      { value: "Email", label: "Email" },
                    ]}
                  />
                  <StyledSelect
                    label="Best Time to Contact"
                    value={formData.bestTimeToContact}
                    onValueChange={(val) => handleSelectChange("bestTimeToContact", val)}
                    placeholder="Select"
                    options={[
                      { value: "Morning", label: "Morning" },
                      { value: "Afternoon", label: "Afternoon" },
                      { value: "Evening", label: "Evening" },
                      { value: "Anytime", label: "Anytime" },
                    ]}
                  />
                </div>
              </StyledCard>

              {/* Categorization */}
              <StyledCard delay={0.4}>
                <StyledCardHeader title="Categorization" subtitle="Organization classification" />
                <div className="form">
                  <StyledSelect
                    label="Lead Source"
                    value={formData.leadSource}
                    onValueChange={(val) => handleSelectChange("leadSource", val)}
                    placeholder="Select Source"
                    options={leadSources.map((s) => ({ value: s, label: s }))}
                  />
                  <StyledSelect
                    label="Organization Category"
                    value={formData.clientCategory}
                    onValueChange={(val) => handleSelectChange("clientCategory", val)}
                    options={[
                      { value: "VIP", label: "VIP" },
                      { value: "Regular", label: "Regular" },
                      { value: "New", label: "New" },
                    ]}
                  />
                  <StyledInput label="Tags" id="tags" placeholder="e.g. Tech, Retail" value={formData.tags} onChange={handleInputChange} />
                </div>
              </StyledCard>

              {/* Edit Mode Info Card */}
              {isEditMode && (
                <TplNotice tone="accent">
                  <strong>Editing Mode.</strong> You are editing an existing organization record. Click "Update Organization" to save your changes.
                </TplNotice>
              )}

              {/* Quick Tips */}
              <Card d={420}>
                <CardHead title="Quick tips" />
                <ul className="lp-rows">
                  {["Fields marked with * are required", "GST/HST format: 12345 6789 RT0001", "Canadian postal code format: A1A 1A1"].map((tip) => (
                    <li key={tip} className="lp-row">
                      <span className="lp-ic" style={{ "--kc": "var(--amber)", width: 26, height: 26, borderRadius: 8 } as React.CSSProperties}>
                        <TplIcon name="check" size={13} />
                      </span>
                      <span>{tip}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            </div>
          </div>

          {isMobile && (
            <div className="bulkbar lp-mobile-bulk">
              <button type="button" className="btn outline" style={{ flex: 1 }} onClick={() => void leavePage()}>
                <TplIcon name="close" size={15} /> Cancel
              </button>
              <button type="submit" className="btn accent" style={{ flex: 1 }} disabled={isLoading}>
                <TplIcon name={isLoading ? "refresh" : "check"} size={15} className={isLoading ? "spin" : undefined} />
                {isEditMode ? "Update" : "Save"}
              </button>
            </div>
          )}
        </form>

    </TplPage>
  );
};

export default AddClientPage;
