import { useEffect, useMemo, useState, type InputHTMLAttributes } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Bot,
  Building2,
  Check,
  CheckCircle2,
  ClipboardList,
  FileText,
  Layers3,
  Loader2,
  ReceiptText,
  Settings2,
  Sparkles,
  Users2,
  X,
  Zap,
} from "lucide-react";

import { Card, CardHead, Chip, Field, Toggle } from "@/components/planora/tpl/ui";
import { Icon, TplAlert, TplEmpty, TplHead, TplKpis, TplLoading, TplPage } from "@/pages/workspace-tpl/parts";
import { useToast } from "@/components/ui/use-toast";
import { AUTH_STORAGE_KEYS, getAccessToken } from "@/features/auth/lib/auth-storage";
import {
  clearOnboardingData,
  isOnboardingRequired,
  normalizeEnabledFeatures,
  setAvailableFeatures,
  setEnabledFeatures,
  setOnboardingCompleted,
  type PlanKey,
} from "@/lib/enabled-features";
import {
  ANALYTICS_METRIC_OPTIONS,
  CURRENCY_OPTIONS,
  DATE_FORMAT_OPTIONS,
  ONBOARDING_MODULES,
  PROJECT_STATUS_OPTIONS,
  TASK_STATUS_OPTIONS,
  TEAM_ROLE_OPTIONS,
  getAllowedOnboardingModules,
  getDefaultOnboardingPayload,
  resolveEnabledFeaturePreview,
  type OnboardingModuleId,
  type OnboardingPayload,
  type TenantAccessPayload,
  type TenantOnboardingApiResponse,
} from "@/lib/onboarding-config";
import { cn } from "@/lib/utils";
import { completeTenantOnboarding, getTenantOnboarding } from "@/features/onboarding/services/onboarding-service";
import { logoutCurrentSession } from "@/features/auth/services/auth-service";
import { countryCodeFromValue, countryFlag, detectLocaleSettings, getSupportedTimezones, isValidTimezone } from "@/features/onboarding/onboarding-locale";

type StepId = "workspace" | "modules" | "pipeline" | "team" | "finance" | "documents" | "intelligence" | "review" | "complete";
type WizardStep = {
  id: StepId;
  title: string;
  subtitle: string;
  icon: typeof Layers3;
  optional?: boolean;
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const STEP_META: Record<Exclude<StepId, "complete">, WizardStep> = {
  workspace: {
    id: "workspace",
    title: "Workspace Profile",
    subtitle: "Set the company, industry, size, country, timezone, and currency for your sales team.",
    icon: Building2,
  },
  modules: {
    id: "modules",
    title: "Sales Modules",
    subtitle: "Choose the modules your Sales CRM workspace should launch with.",
    icon: Layers3,
  },
  pipeline: {
    id: "pipeline",
    title: "Pipeline Setup",
    subtitle: "Configure lead stages, deal stages, and task cadence for the sales process.",
    icon: ClipboardList,
  },
  team: {
    id: "team",
    title: "Team Setup",
    subtitle: "Record teammates for later invitations, or skip this step.",
    icon: Users2,
    optional: true,
  },
  finance: {
    id: "finance",
    title: "Billing Defaults",
    subtitle: "Set the invoice number prefix and payment due date.",
    icon: ReceiptText,
  },
  documents: {
    id: "documents",
    title: "Documents",
    subtitle: "Prepare file categories and document visibility defaults.",
    icon: FileText,
  },
  intelligence: {
    id: "intelligence",
    title: "AI & Analytics",
    subtitle: "Tune the assistant, lead scoring, reporting, and website analytics preferences.",
    icon: Bot,
    optional: true,
  },
  review: {
    id: "review",
    title: "Review & Finish",
    subtitle: "Confirm the workspace setup before entering the Sales CRM.",
    icon: CheckCircle2,
  },
};

const PLAN_ACCENTS: Record<PlanKey, { badge: string; tone: string }> = {
  basic: { badge: "Basic Plan", tone: "text-cyan-700" },
  standard: { badge: "Standard Plan", tone: "text-emerald-700" },
  premium: { badge: "Premium Plan", tone: "text-fuchsia-700" },
};

const MODULE_CARD_TONES = [
  "from-emerald-400 to-emerald-600",
  "from-violet-500 to-fuchsia-600",
  "from-sky-400 to-blue-600",
  "from-orange-400 to-orange-600",
  "from-indigo-400 to-blue-600",
  "from-lime-400 to-emerald-500",
  "from-cyan-400 to-teal-600",
  "from-purple-400 to-violet-600",
] as const;

const COMPANY_SIZE_OPTIONS = ["1-10", "11-50", "51-200", "201-500", "500+"];
const INDUSTRY_OPTIONS = [
  { value: "sales_crm", label: "Sales CRM" },
  { value: "b2b_saas", label: "B2B SaaS" },
  { value: "crm_sales", label: "CRM Sales" },
  { value: "professional_services", label: "Professional Services" },
];
const BUSINESS_TYPE_OPTIONS = [
  { value: "b2b_saas", label: "B2B SaaS" },
  { value: "inside_sales", label: "Inside Sales" },
  { value: "field_sales", label: "Field Sales" },
  { value: "hybrid_sales", label: "Hybrid Sales" },
];
const DEFAULT_LEAD_STAGE_OPTIONS = ["New", "Contacted", "Qualified", "Nurture"];
const DEFAULT_DEAL_STAGE_OPTIONS = ["Qualification", "Demo Scheduled", "Proposal Sent", "Negotiation", "Won", "Lost"];
const DEFAULT_FOLDER_OPTIONS = ["Proposals", "Contracts", "Invoices", "Receipts", "Client Files", "Reports", "Templates"];

const INVOICE_PREFIX_MAX = 20;
const PAYMENT_TERMS_MAX_DAYS = 365;
const ONBOARDING_DRAFT_KEY = "zodo:onboarding-draft";

type OnboardingDraft = { tenantId?: string; stepIndex: number; payload: OnboardingPayload };

function readDraft(tenantId?: string): OnboardingDraft | null {
  try {
    const raw = sessionStorage.getItem(ONBOARDING_DRAFT_KEY);
    if (!raw) return null;
    const draft = JSON.parse(raw) as OnboardingDraft;
    return draft && draft.tenantId === tenantId && draft.payload ? draft : null;
  } catch {
    return null;
  }
}

function writeDraft(draft: OnboardingDraft | null): void {
  try {
    if (draft) sessionStorage.setItem(ONBOARDING_DRAFT_KEY, JSON.stringify(draft));
    else sessionStorage.removeItem(ONBOARDING_DRAFT_KEY);
  } catch {
    /* storage blocked: the wizard still works, it just won't resume */
  }
}

function optionLabel(options: readonly { value: string; label: string }[], value: string | undefined, fallback: string): string {
  if (!value) return fallback;
  return options.find((option) => option.value === value)?.label || value;
}

function buildSteps(): WizardStep[] {
  return [
    STEP_META.workspace,
    STEP_META.modules,
    STEP_META.pipeline,
    STEP_META.team,
    STEP_META.finance,
    STEP_META.documents,
    STEP_META.intelligence,
    STEP_META.review,
    { id: "complete", title: "Workspace Ready", subtitle: "Your Sales CRM is configured and ready to use.", icon: CheckCircle2 },
  ];
}

function mergeIncomingPayload(plan: PlanKey, incoming?: OnboardingPayload, tenant?: TenantAccessPayload): OnboardingPayload {
  const defaults = getDefaultOnboardingPayload(plan);
  // A company country already saved on the unfinished workspace decides the currency and date
  // format too, so country and money never disagree (NEW-054 follow-up).
  const { country: detectedCountry, ...localeDefaults } = detectLocaleSettings(incoming?.companyProfile?.country || tenant?.country);
  return {
    ...defaults,
    ...(incoming || {}),
    modules: incoming?.modules?.length ? incoming.modules : defaults.modules,
    // Before onboarding is completed the server's settings are only seeded workspace defaults
    // (CAD, America/Toronto), so the detected locale wins over them and matches the detected
    // country (NEW-054). After completion the saved values win.
    settings: tenant?.onboardingCompleted
      ? { ...defaults.settings, ...localeDefaults, ...(incoming?.settings || {}) }
      : { ...defaults.settings, ...(incoming?.settings || {}), ...localeDefaults },
    companyProfile: {
      ...defaults.companyProfile,
      workspaceName: tenant?.name || "",
      country: detectedCountry,
      ...(incoming?.companyProfile || {}),
    },
    salesPreferences: { ...defaults.salesPreferences, ...(incoming?.salesPreferences || {}) },
    financePreferences: { ...defaults.financePreferences, ...(incoming?.financePreferences || {}) },
    documentPreferences: { ...defaults.documentPreferences, ...(incoming?.documentPreferences || {}) },
    teamInvites: incoming?.teamInvites?.length ? incoming.teamInvites : defaults.teamInvites,
    ...(plan !== "basic" ? { projectSettings: { ...defaults.projectSettings, ...(incoming?.projectSettings || {}) } } : {}),
    ...(plan === "premium" ? { aiSettings: { ...defaults.aiSettings, ...(incoming?.aiSettings || {}) }, analyticsSettings: { ...defaults.analyticsSettings, ...(incoming?.analyticsSettings || {}) } } : {}),
  };
}

function sanitizePayload(plan: PlanKey, payload: OnboardingPayload): OnboardingPayload {
  const modules = Array.from(new Set(payload.modules.filter((moduleId): moduleId is OnboardingModuleId => getAllowedOnboardingModules(plan).includes(moduleId))));
  const teamInvites = payload.teamInvites
    .map((invite) => ({ email: invite.email.trim().toLowerCase(), role: invite.role }))
    .filter((invite) => invite.email.length > 0 && EMAIL_REGEX.test(invite.email));

  return {
    modules,
    settings: {
      currency: payload.settings.currency,
      timezone: payload.settings.timezone.trim(),
      dateFormat: payload.settings.dateFormat,
    },
    companyProfile: {
      workspaceName: payload.companyProfile?.workspaceName?.trim() || "",
      website: payload.companyProfile?.website?.trim() || "",
      industry: payload.companyProfile?.industry || "sales_crm",
      businessType: payload.companyProfile?.businessType || "b2b_saas",
      companySize: payload.companyProfile?.companySize || "1-10",
      country: payload.companyProfile?.country?.trim() || "",
    },
    salesPreferences: {
      leadStages: payload.salesPreferences?.leadStages?.length ? payload.salesPreferences.leadStages : DEFAULT_LEAD_STAGE_OPTIONS,
      dealStages: payload.salesPreferences?.dealStages?.length ? payload.salesPreferences.dealStages : DEFAULT_DEAL_STAGE_OPTIONS,
      defaultPipeline: payload.salesPreferences?.defaultPipeline?.trim() || "Sales CRM Pipeline",
      taskCadence: payload.salesPreferences?.taskCadence || "daily",
    },
    financePreferences: {
      proposalPrefix: payload.financePreferences?.proposalPrefix?.trim() || "PROP-",
      invoicePrefix: payload.financePreferences?.invoicePrefix?.trim() || "INV-",
      paymentTermsDays: Math.trunc(Number(payload.financePreferences?.paymentTermsDays ?? 14)),
      defaultBillingCycle: payload.financePreferences?.defaultBillingCycle || "monthly",
    },
    documentPreferences: {
      defaultFolders: payload.documentPreferences?.defaultFolders?.length ? payload.documentPreferences.defaultFolders : DEFAULT_FOLDER_OPTIONS.slice(0, 4),
      requireFileCategories: payload.documentPreferences?.requireFileCategories !== false,
      enableClientVisibleFiles: payload.documentPreferences?.enableClientVisibleFiles === true,
    },
    teamInvites,
    ...(plan !== "basic" ? { projectSettings: { defaultProjectStatus: payload.projectSettings?.defaultProjectStatus || "not_started", taskStatuses: payload.projectSettings?.taskStatuses || ["pending", "in_progress", "done"] } } : {}),
    ...(plan === "premium" ? { aiSettings: { businessType: "saas", materialType: "Sales CRM", costingMethod: "subscription" }, analyticsSettings: { metrics: payload.analyticsSettings?.metrics || ["revenue", "leads", "projects", "performance"] } } : {}),
  };
}

function getStepError(stepId: StepId, payload: OnboardingPayload): string | null {
  if (stepId === "workspace") {
    if (!payload.companyProfile?.workspaceName?.trim()) return "Workspace name is required.";
    if (!payload.settings.currency || !payload.settings.timezone || !payload.settings.dateFormat) return "Currency, timezone, and date format are required.";
    if (!isValidTimezone(payload.settings.timezone)) return "Choose a valid timezone, for example America/Toronto.";
  }
  if (stepId === "modules" && payload.modules.length === 0) return "Select at least one module to continue.";
  if (stepId === "pipeline") {
    if (!payload.salesPreferences?.leadStages?.length) return "Select at least one lead stage.";
    if (!payload.salesPreferences?.dealStages?.length) return "Select at least one deal stage.";
  }
  if (stepId === "team") {
    const invalidInvite = payload.teamInvites.some((invite) => invite.email.trim().length > 0 && !EMAIL_REGEX.test(invite.email.trim()));
    return invalidInvite ? "Please fix invalid teammate email addresses." : null;
  }
  if (stepId === "finance") {
    const prefix = payload.financePreferences?.invoicePrefix?.trim() || "";
    if (!prefix) return "Enter an invoice prefix, for example INV-.";
    if (prefix.length > INVOICE_PREFIX_MAX) return `Keep the invoice prefix to ${INVOICE_PREFIX_MAX} characters or fewer.`;
    const days = payload.financePreferences?.paymentTermsDays;
    if (typeof days !== "number" || !Number.isInteger(days) || days < 0 || days > PAYMENT_TERMS_MAX_DAYS) {
      return `Payment terms must be a whole number of days from 0 to ${PAYMENT_TERMS_MAX_DAYS}.`;
    }
  }
  return null;
}

function updateStoredTenant(tenant: TenantAccessPayload): void {
  localStorage.setItem(AUTH_STORAGE_KEYS.tenant, JSON.stringify(tenant));
}

export default function OnboardingPage() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [tenant, setTenant] = useState<TenantAccessPayload | null>(null);
  const [payload, setPayload] = useState<OnboardingPayload | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [showValidation, setShowValidation] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const plan = tenant?.plan || "standard";
  const steps = useMemo(() => buildSteps(), []);
  const currentStep = steps[stepIndex] || steps[0];
  const progress = steps.length > 1 ? (stepIndex / (steps.length - 1)) * 100 : 0;
  const allowedModules = useMemo(() => getAllowedOnboardingModules(plan), [plan]);
  const selectedFeatures = useMemo(() => resolveEnabledFeaturePreview(payload?.modules || []), [payload?.modules]);
  const currentStepError = payload ? getStepError(currentStep.id, payload) : null;
  const accent = PLAN_ACCENTS[plan];

  useEffect(() => {
    if (!getAccessToken()) {
      navigate("/login", { replace: true });
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    setLoadError(null);
    const load = async () => {
      try {
        const response = await getTenantOnboarding();
        const data = response?.data as TenantOnboardingApiResponse | undefined;
        if (cancelled) return;
        if (!data?.tenant) {
          setLoadError(response?.message || "We couldn't find your workspace details.");
          return;
        }
        setTenant(data.tenant);
        // Resume where the user left off in this browser session (Back, reload, log out and in).
        const draft = data.tenant.onboardingCompleted ? null : readDraft(data.tenant.id);
        setPayload(draft?.payload || mergeIncomingPayload(data.tenant.plan, data.onboarding, data.tenant));
        if (draft) setStepIndex(Math.min(Math.max(draft.stepIndex, 0), buildSteps().length - 2));
        setAvailableFeatures(normalizeEnabledFeatures(data.tenant.availableFeatures));
        setOnboardingCompleted(data.tenant.onboardingCompleted === true);
        if (data.tenant.onboardingCompleted) {
          writeDraft(null);
          setEnabledFeatures(normalizeEnabledFeatures(data.tenant.enabledFeatures));
          updateStoredTenant(data.tenant);
          setStepIndex(buildSteps().length - 1);
        }
      } catch (error: any) {
        if (!cancelled) {
          setLoadError(error?.response?.data?.message || error?.message || "Please try again.");
          toast({
            title: "Unable to load onboarding",
            description: error?.response?.data?.message || error?.message || "Please refresh and try again.",
            variant: "destructive",
          });
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [navigate, toast, reloadKey]);

  useEffect(() => {
    if (!tenant || !payload || tenant.onboardingCompleted || currentStep.id === "complete") return;
    writeDraft({ tenantId: tenant.id, stepIndex, payload });
  }, [tenant, payload, stepIndex, currentStep.id]);

  const handleLogout = async () => {
    try { await logoutCurrentSession(); } catch { /* Local session is cleared even if the request fails. */ }
    navigate("/login", { replace: true });
  };

  const updatePayload = (updater: (current: OnboardingPayload) => OnboardingPayload) => setPayload((current) => (current ? updater(current) : current));

  const goNext = async () => {
    if (!payload || !tenant) return;
    if (currentStep.id !== "complete" && currentStepError) {
      setShowValidation(true);
      return;
    }
    if (stepIndex === steps.length - 2) {
      setIsSaving(true);
      try {
        const response = await completeTenantOnboarding(sanitizePayload(plan, payload));
        const data = response?.data as TenantOnboardingApiResponse | undefined;
        if (!data?.tenant) throw new Error(response?.message || "Onboarding could not be completed.");
        setTenant(data.tenant);
        setPayload(mergeIncomingPayload(data.tenant.plan, data.onboarding, data.tenant));
        setAvailableFeatures(normalizeEnabledFeatures(data.tenant.availableFeatures));
        setEnabledFeatures(normalizeEnabledFeatures(data.tenant.enabledFeatures));
        clearOnboardingData();
        writeDraft(null);
        setOnboardingCompleted(true);
        updateStoredTenant(data.tenant);
        setShowValidation(false);
        setStepIndex(steps.length - 1);
        toast({ title: "Workspace ready", description: "Your Sales CRM is configured and ready to go." });
      } catch (error: any) {
        toast({
          title: "Could not finish onboarding",
          description: error?.response?.data?.message || error?.message || "Please try again.",
          variant: "destructive",
        });
      } finally {
        setIsSaving(false);
      }
      return;
    }
    setShowValidation(false);
    setStepIndex((current) => Math.min(current + 1, steps.length - 1));
  };

  const goBack = () => {
    setShowValidation(false);
    setStepIndex((current) => Math.max(current - 1, 0));
  };

  if (!isLoading && loadError && (!tenant || !payload)) {
    return (
      <TplPage rootClass="wtp-onboarding st-page">
        <Card className="wtp-card-sm">
          <TplAlert
            action={
              <>
                <button type="button" className="btn primary" onClick={() => setReloadKey((key) => key + 1)}>
                  Try again
                </button>
                <button type="button" className="btn outline" onClick={() => void handleLogout()}>
                  Log out
                </button>
              </>
            }
          >
            <strong>Unable to load your workspace setup.</strong> {loadError}
          </TplAlert>
        </Card>
      </TplPage>
    );
  }

  if (isLoading || !tenant || !payload) {
    return (
      <TplPage rootClass="wtp-onboarding st-page">
        <Card className="wtp-card-sm"><TplLoading label="Loading your workspace setup..." /></Card>
      </TplPage>
    );
  }

  const stepCountLabel = currentStep.id === "complete" ? "Complete" : `Step ${Math.min(stepIndex + 1, steps.length - 1)} of ${steps.length - 1}`;
  const countryLabel = payload.companyProfile?.country || tenant.country || "";
  const flag = countryFlag(countryCodeFromValue(countryLabel));
  const setupStepCount = steps.length - 1;
  const completedSteps = currentStep.id === "complete" ? setupStepCount : stepIndex;
  const timezoneOptions = getSupportedTimezones();
  const paymentTermsDays = payload.financePreferences?.paymentTermsDays;

  return (
    <TplPage rootClass="wtp-onboarding st-page">
      <TplHead
        page="/onboarding"
        title="Configure your workspace"
        eyebrow={countryLabel ? `${payload.companyProfile?.workspaceName || tenant.name} · ${flag} ${countryLabel}` : payload.companyProfile?.workspaceName || tenant.name}
        sub={<><Chip tone="amber">{accent.badge}</Chip> <span className="wtp-muted">Upgrade anytime · {stepCountLabel}</span></>}
      >
        {/* While setup is still required the App onboarding lock sends every route back here, so Close would just bounce. */}
        {!isOnboardingRequired() ? (
          <button type="button" className="btn outline" onClick={() => navigate("/dashboard", { replace: true })} aria-label="Close setup">
            <Icon name="close" size={16} /> Close
          </button>
        ) : (
          <button type="button" className="btn outline" onClick={() => void handleLogout()} aria-label="Log out and finish setup later">
            Log out
          </button>
        )}
      </TplHead>

      <TplKpis
        tiles={[
          { id: "progress", label: "Progress", value: Math.round(progress), unit: "%", ring: progress / 100, ringLabel: `${Math.round(progress)}%`, tone: "accent", note: stepCountLabel },
          { id: "ready", label: "Steps completed", value: completedSteps, icon: "sparkle", tone: "green", note: `of ${setupStepCount} setup steps` },
          { id: "modules", label: "Modules selected", value: payload.modules.length, icon: "layers", tone: "blue", note: `${allowedModules.length} available on your plan` },
          { id: "features", label: "Features enabled", value: selectedFeatures.length, icon: "checkCircle", tone: "teal", note: "turned on when you finish" },
        ]}
      />

      <div className="st-layout">
        <Card as="nav" className="st-nav" d={60} aria-label="Setup steps">
          <div className="st-tabs">
            {/* The final "Workspace Ready" screen is not a setup step, so the list matches "Step x of 8". */}
            {steps.slice(0, setupStepCount).map((step, index) => {
              const StepIcon = step.icon;
              const isActive = index === stepIndex;
              const isPast = index < stepIndex;
              return (
                <div key={step.id} className={cn("st-tab rv", isActive && "on")} style={{ "--i": index }} aria-current={isActive ? "step" : undefined}>
                  <span className="st-tab-ic">
                    {isPast ? <Icon name="check" size={17} stroke={2.4} /> : <StepIcon size={17} strokeWidth={2} />}
                  </span>
                  <span className="st-tab-txt">
                    <strong>{step.title}</strong>
                    <small>{step.subtitle}</small>
                  </span>
                  {step.optional ? <em className="st-tab-badge">Optional</em> : null}
                </div>
              );
            })}
          </div>
        </Card>

        <div className="st-panel">
          <Card d={120} key={currentStep.id}>
            <CardHead title={currentStep.title} sub={currentStep.subtitle} />

            {currentStep.id === "workspace" ? (
              <div className="wtp-form">
                <TextInput label="Workspace Name *" value={payload.companyProfile?.workspaceName || ""} placeholder="Zodo Sales" onChange={(value) => updatePayload((current) => ({ ...current, companyProfile: { ...current.companyProfile, workspaceName: value } }))} />
                <TextInput label="Website / Domain" value={payload.companyProfile?.website || ""} placeholder="zodo.ca" onChange={(value) => updatePayload((current) => ({ ...current, companyProfile: { ...current.companyProfile, website: value } }))} />
                <SelectInput label="Industry" value={payload.companyProfile?.industry || "sales_crm"} options={INDUSTRY_OPTIONS} onChange={(value) => updatePayload((current) => ({ ...current, companyProfile: { ...current.companyProfile, industry: value } }))} />
                <SelectInput label="Business Type" value={payload.companyProfile?.businessType || "b2b_saas"} options={BUSINESS_TYPE_OPTIONS} onChange={(value) => updatePayload((current) => ({ ...current, companyProfile: { ...current.companyProfile, businessType: value } }))} />
                <SelectInput label="Company Size" value={payload.companyProfile?.companySize || "1-10"} options={COMPANY_SIZE_OPTIONS.map((value) => ({ value, label: value }))} onChange={(value) => updatePayload((current) => ({ ...current, companyProfile: { ...current.companyProfile, companySize: value } }))} />
                <TextInput label="Country" value={payload.companyProfile?.country || ""} placeholder="e.g. Canada" onChange={(value) => updatePayload((current) => ({ ...current, companyProfile: { ...current.companyProfile, country: value } }))} />
                <SelectInput label="Currency" value={payload.settings.currency} options={CURRENCY_OPTIONS} onChange={(value) => updatePayload((current) => ({ ...current, settings: { ...current.settings, currency: value as OnboardingPayload["settings"]["currency"] } }))} />
                <SelectInput label="Date Format" value={payload.settings.dateFormat} options={DATE_FORMAT_OPTIONS} onChange={(value) => updatePayload((current) => ({ ...current, settings: { ...current.settings, dateFormat: value as OnboardingPayload["settings"]["dateFormat"] } }))} />
                <div className="full">
                  {timezoneOptions.length ? (
                    <SelectInput
                      label="Timezone"
                      value={payload.settings.timezone}
                      options={(timezoneOptions.includes(payload.settings.timezone) ? timezoneOptions : [payload.settings.timezone, ...timezoneOptions]).map((zone) => ({ value: zone, label: zone.replace(/_/g, " ") }))}
                      onChange={(value) => updatePayload((current) => ({ ...current, settings: { ...current.settings, timezone: value } }))}
                    />
                  ) : (
                    <TextInput label="Timezone" value={payload.settings.timezone} placeholder="America/Toronto" invalid={showValidation && !isValidTimezone(payload.settings.timezone)} onChange={(value) => updatePayload((current) => ({ ...current, settings: { ...current.settings, timezone: value } }))} />
                  )}
                </div>
              </div>
            ) : null}

            {currentStep.id === "modules" ? (
              <div className="wtp-grid" style={{ gap: 12 }}>
                {allowedModules.map((moduleId) => {
                  const module = ONBOARDING_MODULES[moduleId];
                  const enabled = payload.modules.includes(moduleId);
                  return (
                    <button
                      key={moduleId}
                      type="button"
                      aria-pressed={enabled}
                      onClick={() => updatePayload((current) => ({ ...current, modules: enabled ? current.modules.filter((value) => value !== moduleId) : [...current.modules, moduleId] }))}
                      className={cn("wtp-item wtp-item-btn wtp-option", enabled && "on")}
                    >
                      <span className="st-row-ic"><Icon name="layers" size={17} /></span>
                      <div><strong>{module.label}</strong><small>{module.description}</small></div>
                      {enabled ? <Icon name="checkCircle" size={18} stroke={2.2} /> : null}
                    </button>
                  );
                })}
              </div>
            ) : null}

            {currentStep.id === "pipeline" ? (
              <div className="wtp-stack">
                <TextInput label="Default Pipeline" value={payload.salesPreferences?.defaultPipeline || ""} placeholder="Sales CRM Pipeline" onChange={(value) => updatePayload((current) => ({ ...current, salesPreferences: { ...current.salesPreferences, defaultPipeline: value } }))} />
                <OptionCards title="Lead Stages" values={DEFAULT_LEAD_STAGE_OPTIONS} selected={payload.salesPreferences?.leadStages || []} onToggle={(value) => updatePayload((current) => ({ ...current, salesPreferences: { ...current.salesPreferences, leadStages: toggleValue(current.salesPreferences?.leadStages || [], value) } }))} />
                <OptionCards title="Deal Stages" values={DEFAULT_DEAL_STAGE_OPTIONS} selected={payload.salesPreferences?.dealStages || []} onToggle={(value) => updatePayload((current) => ({ ...current, salesPreferences: { ...current.salesPreferences, dealStages: toggleValue(current.salesPreferences?.dealStages || [], value) } }))} />
                <SelectInput label="Task Follow-up Cadence" value={payload.salesPreferences?.taskCadence || "daily"} options={[{ value: "daily", label: "Daily" }, { value: "every_2_days", label: "Every 2 days" }, { value: "weekly", label: "Weekly" }]} onChange={(value) => updatePayload((current) => ({ ...current, salesPreferences: { ...current.salesPreferences, taskCadence: value } }))} />
                {plan !== "basic" ? (
                  <div className="wtp-grid">
                    <SelectInput label="Default Deal Status" value={payload.projectSettings?.defaultProjectStatus || "not_started"} options={PROJECT_STATUS_OPTIONS} onChange={(value) => updatePayload((current) => ({ ...current, projectSettings: { defaultProjectStatus: value as any, taskStatuses: current.projectSettings?.taskStatuses || ["pending", "in_progress", "done"] } }))} />
                    <OptionCards compact title="Task Statuses" values={TASK_STATUS_OPTIONS.map((option) => option.value)} labels={Object.fromEntries(TASK_STATUS_OPTIONS.map((option) => [option.value, option.label]))} selected={payload.projectSettings?.taskStatuses || []} onToggle={(value) => updatePayload((current) => ({ ...current, projectSettings: { defaultProjectStatus: current.projectSettings?.defaultProjectStatus || "not_started", taskStatuses: toggleValue(current.projectSettings?.taskStatuses || [], value as any) } }))} />
                  </div>
                ) : null}
              </div>
            ) : null}

            {currentStep.id === "team" ? (
              <div className="wtp-stack">
                <TplAlert tone="accent">Teammate details are saved for setup. No invitation email is sent here; invite teammates from Users after setup.</TplAlert>
                {payload.teamInvites.map((invite, index) => {
                  const showInviteError = showValidation && invite.email.trim().length > 0 && !EMAIL_REGEX.test(invite.email.trim());
                  return (
                    <div key={`${index}-${invite.role}`} className="wtp-form wtp-box wtp-invite-row">
                      <Field label="Teammate Email" hint={showInviteError ? "Enter a valid email address." : undefined} className={cn(showInviteError && "invalid")}>
                        <input className="input" value={invite.email} onChange={(event) => updatePayload((current) => ({ ...current, teamInvites: current.teamInvites.map((item, rowIndex) => rowIndex === index ? { ...item, email: event.target.value } : item) }))} placeholder="name@zodo.ca" aria-invalid={showInviteError || undefined} />
                      </Field>
                      <SelectInput label="Role" value={invite.role} options={TEAM_ROLE_OPTIONS} onChange={(value) => updatePayload((current) => ({ ...current, teamInvites: current.teamInvites.map((item, rowIndex) => rowIndex === index ? { ...item, role: value as typeof invite.role } : item) }))} />
                      <button
                        type="button"
                        className="btn ghost sm wtp-invite-remove"
                        onClick={() => updatePayload((current) => ({ ...current, teamInvites: current.teamInvites.filter((_, rowIndex) => rowIndex !== index) }))}
                        aria-label={invite.email.trim() ? `Remove teammate ${invite.email.trim()}` : `Remove teammate row ${index + 1}`}
                        title="Remove teammate"
                      >
                        <X size={16} />
                      </button>
                    </div>
                  );
                })}
                <div>
                  <button type="button" className="btn outline" onClick={() => updatePayload((current) => ({ ...current, teamInvites: [...current.teamInvites, { email: "", role: "employee" }] }))}>
                    <Icon name="userPlus" size={16} /> Add teammate
                  </button>
                </div>
              </div>
            ) : null}

            {currentStep.id === "finance" ? (
              <div className="wtp-form">
                <TextInput label="Invoice Prefix *" value={payload.financePreferences?.invoicePrefix || ""} placeholder="INV-" maxLength={INVOICE_PREFIX_MAX} invalid={showValidation && !payload.financePreferences?.invoicePrefix?.trim()} onChange={(value) => updatePayload((current) => ({ ...current, financePreferences: { ...current.financePreferences, invoicePrefix: value } }))} />
                {/* Empty stays empty while typing (NaN), and Continue explains the 0-365 rule. */}
                <TextInput label="Payment Terms (days) *" type="number" min={0} max={PAYMENT_TERMS_MAX_DAYS} step={1} inputMode="numeric" value={typeof paymentTermsDays === "number" && Number.isFinite(paymentTermsDays) ? String(paymentTermsDays) : ""} invalid={showValidation && currentStepError !== null && currentStepError.startsWith("Payment terms")} onChange={(value) => updatePayload((current) => ({ ...current, financePreferences: { ...current.financePreferences, paymentTermsDays: value === "" ? Number.NaN : Number(value) } }))} />
              </div>
            ) : null}

            {currentStep.id === "documents" ? (
              <div className="wtp-stack">
                <OptionCards title="Default Document Folders" values={DEFAULT_FOLDER_OPTIONS} selected={payload.documentPreferences?.defaultFolders || []} onToggle={(value) => updatePayload((current) => ({ ...current, documentPreferences: { ...current.documentPreferences, defaultFolders: toggleValue(current.documentPreferences?.defaultFolders || [], value) } }))} />
                <div>
                  <TogglePanel label="Require document categories" checked={payload.documentPreferences?.requireFileCategories !== false} onChange={(checked) => updatePayload((current) => ({ ...current, documentPreferences: { ...current.documentPreferences, requireFileCategories: checked } }))} />
                  <TogglePanel label="Allow client-visible files" checked={payload.documentPreferences?.enableClientVisibleFiles === true} onChange={(checked) => updatePayload((current) => ({ ...current, documentPreferences: { ...current.documentPreferences, enableClientVisibleFiles: checked } }))} />
                </div>
              </div>
            ) : null}

            {currentStep.id === "intelligence" ? (
              <div className="wtp-stack">
                <div>
                  <TogglePanel label="AI Sales Assistant" checked={payload.modules.includes("aiAssistant")} onChange={(checked) => updatePayload((current) => ({ ...current, modules: checked ? Array.from(new Set([...current.modules, "aiAssistant" as OnboardingModuleId])) : current.modules.filter((module) => module !== "aiAssistant") }))} />
                  <TogglePanel label="Advanced Analytics" checked={payload.modules.includes("analytics")} onChange={(checked) => updatePayload((current) => ({ ...current, modules: checked ? Array.from(new Set([...current.modules, "analytics" as OnboardingModuleId])) : current.modules.filter((module) => module !== "analytics") }))} />
                </div>
                {plan === "premium" ? <OptionCards title="Analytics Focus" values={ANALYTICS_METRIC_OPTIONS.map((option) => option.value)} labels={Object.fromEntries(ANALYTICS_METRIC_OPTIONS.map((option) => [option.value, option.label]))} selected={payload.analyticsSettings?.metrics || []} onToggle={(value) => updatePayload((current) => ({ ...current, analyticsSettings: { metrics: toggleValue(current.analyticsSettings?.metrics || [], value as any) } }))} /> : null}
              </div>
            ) : null}

            {currentStep.id === "review" ? <ReviewPanel payload={payload} selectedFeatures={selectedFeatures.length} /> : null}

            {currentStep.id === "complete" ? (
              <TplEmpty
                icon="checkCircle"
                title="Your Sales CRM is ready"
                body="Your modules, pipeline, team defaults, billing preferences, documents, AI, and analytics setup are ready."
                action={<button type="button" className="btn accent" onClick={() => navigate("/dashboard", { replace: true })}>Go to dashboard</button>}
              />
            ) : null}

            {showValidation && currentStepError ? <div style={{ marginTop: 16 }}><TplAlert>{currentStepError}</TplAlert></div> : null}

            {currentStep.id !== "complete" ? (
              <div className="st-actions" style={{ justifyContent: "space-between", marginTop: 22 }}>
                <button type="button" className="btn outline" onClick={goBack} disabled={stepIndex === 0 || isSaving}>
                  <Icon name="arrowLeft" size={16} /> Back
                </button>
                <button type="button" className="btn accent" onClick={goNext} disabled={isSaving}>
                  {isSaving ? <Icon name="refresh" size={16} className="wtp-spin" /> : null}
                  {stepIndex === steps.length - 2 ? "Finish setup" : "Continue"}
                  {!isSaving ? <Icon name="arrowRight" size={16} /> : null}
                </button>
              </div>
            ) : null}
          </Card>
        </div>
      </div>
    </TplPage>
  );
}

function toggleValue<T extends string>(values: T[], value: T): T[] {
  return values.includes(value) ? values.filter((item) => item !== value) : [...values, value];
}

function TextInput({
  label,
  value,
  placeholder,
  type = "text",
  invalid,
  onChange,
  ...inputProps
}: {
  label: string;
  value: string;
  placeholder?: string;
  type?: string;
  invalid?: boolean;
  onChange: (value: string) => void;
} & Pick<InputHTMLAttributes<HTMLInputElement>, "min" | "max" | "step" | "maxLength" | "inputMode">) {
  return (
    <Field label={label} className={cn(invalid && "invalid")}>
      <input className="input" type={type} value={value} placeholder={placeholder} aria-invalid={invalid || undefined} onChange={(event) => onChange(event.target.value)} {...inputProps} />
    </Field>
  );
}

function SelectInput({ label, value, options, onChange }: { label: string; value: string; options: readonly { value: string; label: string }[]; onChange: (value: string) => void }) {
  return (
    <Field label={label}>
      <select className="input" value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </Field>
  );
}

function OptionCards({ title, values, labels, selected, compact, onToggle }: { title: string; values: string[]; labels?: Record<string, string>; selected: string[]; compact?: boolean; onToggle: (value: string) => void }) {
  return (
    <div className="field">
      <span className="field-label">{title}</span>
      <div className={cn("wtp-row", compact && "wtp-col")}>
        {values.map((value) => {
          const active = selected.includes(value);
          return (
            <button key={value} type="button" aria-pressed={active} onClick={() => onToggle(value)} className={cn("btn sm", active ? "accent" : "outline")}>
              {active ? <Icon name="check" size={14} stroke={2.4} /> : null}
              {labels?.[value] || value}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function TogglePanel({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <div className="st-row">
      <div><strong>{label}</strong></div>
      <Toggle on={checked} onChange={onChange} label={label} />
    </div>
  );
}

function ReviewPanel({ payload, selectedFeatures }: { payload: OnboardingPayload; selectedFeatures: number }) {
  const rows = [
    ["Workspace", payload.companyProfile?.workspaceName || "Sales CRM"],
    ["Industry", optionLabel(INDUSTRY_OPTIONS, payload.companyProfile?.industry, "Sales CRM")],
    ["Business Type", optionLabel(BUSINESS_TYPE_OPTIONS, payload.companyProfile?.businessType, "B2B SaaS")],
    ["Country", payload.companyProfile?.country || "Not set"],
    ["Currency", optionLabel(CURRENCY_OPTIONS, payload.settings.currency, "USD")],
    ["Company Size", payload.companyProfile?.companySize || "1-10"],
    ["Modules", `${payload.modules.length} selected`],
    ["Enabled Features", `${selectedFeatures} features`],
    ["Pipeline", payload.salesPreferences?.defaultPipeline || "Sales CRM Pipeline"],
    ["Deal Stages", `${payload.salesPreferences?.dealStages?.length || 0} stages`],
    ["Teammates", `${payload.teamInvites.filter((invite) => invite.email.trim()).length} saved, invitations not sent`],
    ["Billing", `${payload.financePreferences?.invoicePrefix?.trim() || "INV-"} · ${payload.financePreferences?.paymentTermsDays ?? 14} day terms`],
    ["Documents", `${payload.documentPreferences?.defaultFolders?.length || 0} folders`],
  ];
  return (
    <div className="wtp-stack">
      <div className="wtp-grid" style={{ gap: 12 }}>
        {rows.map(([label, value]) => (
          <div key={label} className="wtp-item">
            <div>
              <small>{label}</small>
              <strong>{value}</strong>
            </div>
          </div>
        ))}
      </div>
      <TplAlert tone="green">When you finish, the CRM will enable selected modules and store these Sales CRM setup preferences for your tenant.</TplAlert>
    </div>
  );
}
