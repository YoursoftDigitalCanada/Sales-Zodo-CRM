// Ported from the Planora template (pages/Settings.jsx + pages/settings/Panels.jsx).
// The template's Profile, Appearance, Notifications, Team and Billing panels are
// kept in the template's order and markup, filled with the signed-in user's
// employee profile and the workspace's real settings. CRM-only sections
// (Company, Email, Security, General) follow in the same tab style; every
// field, permission check and save call of the old settings page is kept.
import { ChannelsAiPage } from "@/features/ai-rep/channels/ChannelsAiPage";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTheme } from "next-themes";
import { useLocation } from "react-router-dom";
import AddressAutocompleteInput from "@/components/address/AddressAutocompleteInput";
import Icon from "@/components/planora/tpl/Icon";
import { Avatar, Card, CardHead, Chip, CountUp, Empty, Field, Modal, PageHead, Progress, Ring, Segmented, Select, Toggle } from "@/components/planora/tpl/ui";
import { cx } from "@/components/planora/tpl/format";
import { hueFrom } from "@/components/planora/utils";
import { useToast } from "@/hooks/use-toast";
import { useHasPermission } from "@/hooks/usePermissionAccess";
import { logoutCurrentSession } from "@/features/auth/services/auth-service";
import { useUnsavedChangesGuard } from "@/hooks/useUnsavedChangesGuard";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { getMyEmployeeProfile, updateMyEmployeeProfile, type EmployeeProfileEntity } from "@/features/users";
import {
  cancelBillingSubscription,
  cancelPendingBillingChange,
  exportAuditLogs,
  getAuditLogs,
  getBillingInvoices,
  getBillingSettings,
  getCompanyProfile,
  getEmailSettings,
  getGeneralSettings,
  getNotificationSettings,
  getRoles,
  getSecuritySettings,
  getSessions,
  getTeamMembers,
  inviteUser,
  reactivateBillingSubscription,
  removeUser,
  revokeSession,
  sendTestEmail,
  updateCompanyProfile,
  updateBillingSettings,
  updateEmailTemplates,
  updateGeneralSettings,
  updateImapSettings,
  updateNotificationSettings,
  updateSecuritySettings,
  updateSmtpSettings,
  updateUserRole,
  uploadCompanyLogo,
  uploadEmailSignatureAsset,
  removeEmailSignatureAsset,
  type AuditLogItem,
  type BillingCycle,
  type BillingInvoice,
  type BillingPlanKey,
  type BillingSettings,
  type CompanyProfile,
  type DateFormatValue,
  type EmailSettings,
  type EmailTemplateId,
  type GeneralSettings,
  type NotificationSettings,
  type RoleOption,
  type SecuritySettings,
  type SessionInfo,
  type UserTeamMember,
  type WorkspaceTheme,
} from "@/features/settings/services/settings-service";
import { useWorkspaceBranding } from "@/features/settings/context/workspace-branding";
import { writeStoredNotificationPreferences } from "@/features/settings/lib/notification-preferences";
import { getUserLocalizationSnapshot } from "@/lib/user-localization";
import { isDeviceFollowingSystemTheme, setDeviceFollowsSystemTheme, syncLegacyThemeStorage } from "@/lib/workspace-theme";
import { ACCENTS, QUIET_HOURS, readAppearancePrefs, updateAppearancePrefs, type AppearancePrefs } from "@/lib/appearance-prefs";
import "./settings-planora.css";

type SettingsTab = "profile" | "appearance" | "notifications" | "team" | "billing" | "company" | "email" | "security" | "general" | "channels";
type WorkspaceNotificationSettings = NotificationSettings & { smsNotifications: boolean };

const withSmsNotificationSetting = (
  value: NotificationSettings,
  fallback = false,
): WorkspaceNotificationSettings => ({
  ...value,
  smsNotifications:
    (value as NotificationSettings & { smsNotifications?: boolean }).smsNotifications
    ?? fallback,
});

type NotificationItem = { key: keyof WorkspaceNotificationSettings; label: string; description: string };

// Grouped like the template's Email / Push / In-app groups.
const notificationGroups: Array<{ id: string; title: string; icon: string; items: NotificationItem[] }> = [
  {
    id: "assignments",
    title: "Assignments",
    icon: "mail",
    items: [
      { key: "emailNotifications", label: "Email notifications", description: "Email team members when leads and workflow items are assigned to them." },
      { key: "smsNotifications", label: "SMS notifications", description: "Text team members about lead assignments when their profile has a valid phone number." },
    ],
  },
  {
    id: "devices",
    title: "Devices",
    icon: "bell",
    items: [
      { key: "pushNotifications", label: "Push notifications", description: "Send push notifications to connected devices." },
      { key: "desktopNotifications", label: "Desktop notifications", description: "Show browser desktop notifications while signed in." },
    ],
  },
  {
    id: "digests",
    title: "Digests & news",
    icon: "grid",
    items: [
      { key: "weeklyDigest", label: "Weekly digest", description: "Send a weekly workspace summary." },
      { key: "productUpdates", label: "Product updates", description: "Receive release notes and product announcements." },
    ],
  },
];

interface SettingsTabItem {
  id: SettingsTab;
  label: string;
  description: string;
  icon: string;
}

// The template's five tabs first (its order, labels and icons), then the
// CRM-only sections in the same tab style.
const settingsTabs: SettingsTabItem[] = [
  { id: "profile", label: "Profile", description: "Name, avatar and contact", icon: "user" },
  { id: "appearance", label: "Appearance", description: "Workspace light or dark theme", icon: "palette" },
  { id: "notifications", label: "Notifications", description: "Email, SMS, push and desktop", icon: "bell" },
  { id: "team", label: "Team", description: "Members, roles and seats", icon: "users" },
  { id: "billing", label: "Billing", description: "Plan, usage and invoices", icon: "receipt" },
  { id: "company", label: "Company", description: "Branding and contact info", icon: "building" },
  { id: "email", label: "Email", description: "Personal mailbox, sync, and templates", icon: "mail" },
  { id: "channels", label: "Channels & AI", description: "WhatsApp, SMS, Twilio and AI calling", icon: "zap" },
  { id: "security", label: "Security", description: "Sessions, policies, and audit", icon: "shield" },
  { id: "general", label: "General", description: "Language, time and currency", icon: "sliders" },
];

// Settings that live on their own page, kept in the same nav.
const externalTabs = [
  { id: "integrations", label: "Integrations", description: "Connected apps and external tools", icon: "plug", path: "/integrations" },
];

const routeMap: Record<string, SettingsTab> = {
  "/settings": "profile",
  "/settings/profile": "profile",
  "/settings/appearance": "appearance",
  "/settings/general": "general",
  "/settings/company": "company",
  "/settings/billing": "billing",
  "/settings/email": "email",
  "/settings/security": "security",
  "/settings/notifications": "notifications",
  "/settings/team": "team",
  "/settings/channels": "channels",
};

const reverseRouteMap: Record<SettingsTab, string> = {
  profile: "/settings/profile",
  appearance: "/settings/appearance",
  general: "/settings/general",
  company: "/settings/company",
  billing: "/settings/billing",
  email: "/settings/email",
  security: "/settings/security",
  notifications: "/settings/notifications",
  team: "/settings/team",
  channels: "/settings/channels",
};

/** True when the browser recognises the time zone name (including legacy aliases). */
function isKnownTimeZone(zone: string | null | undefined): boolean {
  const name = String(zone || "").trim();
  if (!name) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

// Used only when the browser can't list every IANA zone (Intl.supportedValuesOf).
const FALLBACK_TIMEZONES = [
  "UTC",
  "America/Toronto", "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles",
  "America/Vancouver", "America/Edmonton", "America/Winnipeg", "America/Halifax", "America/St_Johns",
  "America/Mexico_City", "America/Sao_Paulo", "America/Bogota", "America/Argentina/Buenos_Aires",
  "Europe/London", "Europe/Dublin", "Europe/Paris", "Europe/Berlin", "Europe/Madrid", "Europe/Rome",
  "Europe/Amsterdam", "Europe/Zurich", "Europe/Stockholm", "Europe/Warsaw", "Europe/Istanbul", "Europe/Moscow",
  "Africa/Cairo", "Africa/Lagos", "Africa/Johannesburg", "Africa/Nairobi",
  "Asia/Dubai", "Asia/Karachi", "Asia/Kolkata", "Asia/Dhaka", "Asia/Bangkok", "Asia/Singapore",
  "Asia/Hong_Kong", "Asia/Shanghai", "Asia/Manila", "Asia/Seoul", "Asia/Tokyo",
  "Australia/Perth", "Australia/Adelaide", "Australia/Brisbane", "Australia/Sydney", "Pacific/Auckland",
];

const ALL_TIMEZONES: string[] = (() => {
  try {
    const supported = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf;
    const list = typeof supported === "function" ? supported("timeZone") : [];
    if (list.length) return ["UTC", ...list.filter((zone) => zone !== "UTC")];
  } catch {
    // Older browsers: use the short list below.
  }
  return FALLBACK_TIMEZONES;
})();

const languages = [
  { label: "English", value: "en" },
  { label: "French", value: "fr" },
  { label: "Spanish", value: "es" },
  { label: "German", value: "de" },
  { label: "Hindi", value: "hi" },
];

// The currencies the settings API accepts (backend settings.validators.ts currencySchema).
const currencies = ["CAD", "USD", "EUR", "GBP", "AUD", "INR", "JPY", "CNY"];
const dateFormats: DateFormatValue[] = ["YYYY-MM-DD", "DD-MM-YYYY", "MM-DD-YYYY", "DD/MM/YYYY", "MM/DD/YYYY"];
const emailEncryptions = ["SSL/TLS", "STARTTLS", "NONE"] as const;
const MAX_COMPANY_LOGO_SIZE_BYTES = 2 * 1024 * 1024;
const MAX_EMAIL_SIGNATURE_ASSET_SIZE_BYTES = 2 * 1024 * 1024;
const EMAIL_SIGNATURE_ASSET_TYPES = new Set(["image/svg+xml", "image/png", "image/jpeg", "image/jpg"]);

const THEMES: Array<{ value: WorkspaceTheme | "system"; label: string; icon: string }> = [
  { value: "light", label: "Light", icon: "sun" },
  { value: "dark", label: "Dark", icon: "moon" },
  { value: "system", label: "System", icon: "monitor" },
];

// Template "Motion & data" rows, each backed by a per-device preference.
const MOTION_ROWS: Array<{ key: "reduced" | "live" | "compact"; icon: string; title: string; body: string }> = [
  { key: "reduced", icon: "pause", title: "Reduce motion", body: "Turn off entrance animations, count-ups and chart draw-ins." },
  { key: "live", icon: "bolt", title: "Live data", body: "Keep notifications and menu badges refreshing in the background while you work." },
  { key: "compact", icon: "rows", title: "Compact density", body: "Tighter spacing so more fits on screen." },
];

function getErrorMessage(error: unknown): string {
  const maybeError = error as { response?: { data?: { message?: string } }; message?: string };
  return maybeError.response?.data?.message || maybeError.message || "Something went wrong.";
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DOMAIN_RE = /^(?:https?:\/\/)?(?!-)[a-z0-9-]+(?:\.[a-z0-9-]+)+\/?$/i;
const IPV4_RE = /^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const PASSWORD_MIN = { min: 8, max: 128 };
const SESSION_TIMEOUT = { min: 5, max: 1440 };

/** The sign-in check compares exact addresses, so only single IPv4/IPv6 addresses are valid (no ranges). */
function isValidIpAddress(value: string): boolean {
  const entry = value.trim();
  if (IPV4_RE.test(entry)) return true;
  if (!entry.includes(":") || !/^[0-9a-f:.]+$/i.test(entry)) return false;
  try {
    return new URL(`http://[${entry}]/`).hostname.length > 2;
  } catch {
    return false;
  }
}

const isValidPort = (port: number) => Number.isInteger(port) && port >= 1 && port <= 65535;
const inRange = (value: number, range: { min: number; max: number }) => Number.isInteger(value) && value >= range.min && value <= range.max;

type EmailPart = "smtp" | "imap" | "signature" | EmailTemplateId;

/* Saving one card on the Email tab only takes that card's values from the server reply,
   so unsaved edits in the other cards are kept. */
function mergeEmailPart(target: EmailSettings, next: EmailSettings, part: EmailPart): EmailSettings {
  const merged = { ...target, mailboxAddress: next.mailboxAddress };
  if (part === "smtp") return { ...merged, smtp: next.smtp };
  if (part === "imap") return { ...merged, imap: next.imap };
  if (part === "signature") {
    return {
      ...merged,
      smtp: { ...target.smtp, signatureLogoUrl: next.smtp.signatureLogoUrl, signatureImageUrl: next.smtp.signatureImageUrl },
    };
  }
  const saved = next.templates.find((template) => template.id === part);
  return { ...merged, templates: target.templates.map((template) => (template.id === part && saved ? saved : template)) };
}

const smtpEditable = (smtp: EmailSettings["smtp"]) =>
  JSON.stringify({ ...smtp, signatureLogoUrl: "", signatureImageUrl: "", configured: false });
const imapEditable = (imap: EmailSettings["imap"]) => JSON.stringify({ ...imap, configured: false });

function RequiredLabel({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <span className="st-req" aria-hidden="true">*</span>
    </>
  );
}

function normalizeSmtpEncryptionForPort(port: number, current: EmailSettings["smtp"]["encryption"]): EmailSettings["smtp"]["encryption"] {
  if (port === 465) return "SSL/TLS";
  if (port === 587 || port === 25) return current === "NONE" ? "NONE" : "STARTTLS";
  return current;
}

function getSmtpPortForEncryption(encryption: EmailSettings["smtp"]["encryption"], currentPort: number): number {
  if (encryption === "SSL/TLS") return 465;
  if (encryption === "STARTTLS" && currentPort === 465) return 587;
  return currentPort || 587;
}

function normalizeImapEncryptionForPort(port: number, current: EmailSettings["imap"]["encryption"]): EmailSettings["imap"]["encryption"] {
  if (port === 993) return "SSL/TLS";
  if (port === 143) return current === "NONE" ? "NONE" : "STARTTLS";
  return current;
}

function getImapPortForEncryption(encryption: EmailSettings["imap"]["encryption"], currentPort: number): number {
  if (encryption === "SSL/TLS") return 993;
  if (encryption === "STARTTLS" && currentPort === 993) return 143;
  return currentPort || 993;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[index]}`;
}

function formatMoney(value: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value);
}

function formatDateTime(value?: string | null): string {
  if (!value) return "Never";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

function formatPlanLimit(value: number | null, formatter?: (amount: number) => string): string {
  if (value === null) return "Unlimited";
  return formatter ? formatter(value) : String(value);
}

function formatBillingStatus(status: string): string {
  const normalized = status.trim().toUpperCase();
  if (normalized === "ACTIVE") return "Active";
  if (normalized === "TRIAL") return "Trial";
  if (normalized === "CANCELLED") return "Cancelled";
  return normalized.replace(/_/g, " ");
}

/* ---------------- template pieces ---------------- */

function ThemePreview({ kind }: { kind: string }) {
  return (
    <span className={cx("tp", kind)} aria-hidden="true">
      <i className="tp-band" />
      <span className="tp-body">
        <i className="tp-line w60" />
        <span className="tp-cards">
          <i />
          <i />
          <i />
        </span>
        <i className="tp-chart" />
      </span>
    </span>
  );
}

function SaveButton({
  onClick,
  loading,
  label = "Save changes",
  disabled = false,
}: {
  onClick: () => void;
  loading: boolean;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <button type="button" className="btn accent" onClick={onClick} disabled={loading || disabled}>
      <Icon name={loading ? "refresh" : "check"} size={16} stroke={2.4} className={loading ? "spin" : undefined} />
      {loading ? "Saving…" : label}
    </button>
  );
}

function AccessDeniedCard({ label }: { label: string }) {
  return (
    <Card className="st-card" d={120}>
      <Empty icon="lock" title="Access restricted" body={`You do not have permission to view ${label} for this workspace.`} />
    </Card>
  );
}

function LoadErrorCard({ label, onRetry, retrying }: { label: string; onRetry: () => void; retrying: boolean }) {
  return (
    <Card className="st-card" d={120}>
      <Empty
        icon="info"
        title={`Couldn't load ${label}`}
        body="The request failed (a server error or a dropped connection). This is not a permission problem."
        action={
          <button type="button" className="btn sm accent" onClick={onRetry} disabled={retrying}>
            <Icon name="refresh" size={14} className={retrying ? "spin" : undefined} /> {retrying ? "Retrying…" : "Try again"}
          </button>
        }
      />
    </Card>
  );
}

function SettingRow({ icon, tone, title, body, children, slim = false, i = 1 }: { icon?: string; tone?: string; title: ReactNode; body?: ReactNode; children?: ReactNode; slim?: boolean; i?: number }) {
  return (
    <div className={cx("st-row", slim ? "slim" : "rv")} style={slim ? undefined : { "--i": i }}>
      {icon ? (
        <span className={cx("st-row-ic", tone)}>
          <Icon name={icon} size={18} />
        </span>
      ) : null}
      <div>
        <strong>{title}</strong>
        {body ? <small>{body}</small> : null}
      </div>
      {children}
    </div>
  );
}

function StatusLine({ ok, okText, badText }: { ok: boolean; okText: string; badText: string }) {
  return (
    <Chip tone={ok ? "green" : "amber"} dot className="sm">
      {ok ? okText : badText}
    </Chip>
  );
}

const strOptions = (values: readonly string[]) => values.map((value) => ({ value, label: value }));

type ProfileForm = { firstName: string; lastName: string; email: string; position: string; phone: string; city: string };
const EMPTY_PROFILE_FORM: ProfileForm = { firstName: "", lastName: "", email: "", position: "", phone: "", city: "" };
const profileToForm = (profile: EmployeeProfileEntity): ProfileForm => ({
  firstName: profile.user?.firstName || "",
  lastName: profile.user?.lastName || "",
  email: profile.user?.email || "",
  position: profile.position || "",
  phone: profile.phone || "",
  city: profile.address?.city || "",
});

/** Keeps the signed-in user's cached name, email and phone in step (as the /profile page does). */
const persistProfileSession = (profile: EmployeeProfileEntity) => {
  try {
    const storedUser = JSON.parse(window.localStorage.getItem("user") || "{}");
    window.localStorage.setItem("user", JSON.stringify({
      ...storedUser,
      firstName: profile.user?.firstName || storedUser.firstName,
      lastName: profile.user?.lastName || storedUser.lastName,
      email: profile.user?.email || storedUser.email,
      avatar: profile.user?.avatar || storedUser.avatar,
      phone: profile.phone || storedUser.phone,
    }));
    const storedEmployee = JSON.parse(window.localStorage.getItem("employee") || "{}");
    window.localStorage.setItem("employee", JSON.stringify({ ...storedEmployee, position: profile.position }));
  } catch {
    // The profile is saved even if the cached session can't be updated.
  }
};


type LoadKey = "general" | "company" | "billing" | "invoices" | "email" | "security" | "notifications" | "sessions" | "audit" | "team" | "roles";

interface BillingDraftState {
  planType: BillingPlanKey;
  billingCycle: BillingCycle;
}

export default function SettingsPage() {
  const location = useLocation();
  const { toast } = useToast();
  const { setTheme } = useTheme();
  const { updateBranding } = useWorkspaceBranding();
  const canViewSettings = useHasPermission("settings.view");
  const canUpdateSettings = useHasPermission("settings.update");
  // Plan, cycle, cancel and reactivate are guarded by tenants.manage-subscription on the backend.
  const canManageSubscription = useHasPermission("tenants.manage-subscription");
  const canManageEmailSettings = useHasPermission("settings.manage-integrations");
  const canViewEmails = useHasPermission("emails.view");
  const canSendEmails = useHasPermission("emails.send");
  const canViewNotifications = useHasPermission("notifications.view");
  const canManageNotifications = useHasPermission("notifications.manage");
  const canViewUsers = useHasPermission("users.view");
  const canCreateUsers = useHasPermission("users.create");
  const canUpdateUsers = useHasPermission("users.update");
  const canDeleteUsers = useHasPermission("users.delete");
  const canViewRoles = useHasPermission("roles.view");
  const canAssignRolePermissions = useHasPermission("roles.assign-permissions");
  const canViewAudit = useHasPermission("audit.view");
  const canExportAudit = useHasPermission("audit.export");
  const userLocalization = useMemo(() => getUserLocalizationSnapshot(), []);
  const [activeTab, setActiveTab] = useState<SettingsTab>(routeMap[location.pathname] || "profile");
  const [isLoading, setIsLoading] = useState(true);
  const [savingSection, setSavingSection] = useState<string | null>(null);

  const [general, setGeneral] = useState<GeneralSettings | null>(null);
  const [company, setCompany] = useState<CompanyProfile | null>(null);
  const [billing, setBilling] = useState<BillingSettings | null>(null);
  const [billingDraft, setBillingDraft] = useState<BillingDraftState | null>(null);
  const [billingInvoices, setBillingInvoices] = useState<BillingInvoice[]>([]);
  const [emailSettings, setEmailSettings] = useState<EmailSettings | null>(null);
  const [emailBase, setEmailBase] = useState<EmailSettings | null>(null);
  const [security, setSecurity] = useState<SecuritySettings | null>(null);
  const [securityBase, setSecurityBase] = useState<SecuritySettings | null>(null);
  const [notificationsBase, setNotificationsBase] = useState<WorkspaceNotificationSettings | null>(null);
  const [pendingPlan, setPendingPlan] = useState<BillingDraftState | null>(null);
  // Sections whose last load request failed (shown as an error with a retry, not "Access restricted").
  const [loadFailed, setLoadFailed] = useState<Partial<Record<LoadKey, boolean>>>({});
  const [retrying, setRetrying] = useState(false);
  const [tempPassword, setTempPassword] = useState<{ email: string; password: string } | null>(null);
  const [tempPasswordCopied, setTempPasswordCopied] = useState(false);
  const [notifications, setNotifications] = useState<WorkspaceNotificationSettings | null>(null);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [teamMembers, setTeamMembers] = useState<UserTeamMember[]>([]);
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [testEmailAddress, setTestEmailAddress] = useState("");
  const [selectedTemplateId, setSelectedTemplateId] = useState<EmailTemplateId>("TEAM_INVITE");
  const [logoPreviewUrl, setLogoPreviewUrl] = useState<string | null>(null);
  const [generalBase, setGeneralBase] = useState<GeneralSettings | null>(null);
  const [companyBase, setCompanyBase] = useState<CompanyProfile | null>(null);
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<{ id: string; name: string; invite: boolean } | null>(null);
  const [inviteForm, setInviteForm] = useState({
    email: "",
    firstName: "",
    lastName: "",
    phone: "",
    roleId: "",
  });
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const signatureLogoInputRef = useRef<HTMLInputElement | null>(null);
  const signatureImageInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setActiveTab(routeMap[location.pathname] || "profile");
  }, [location.pathname]);

  useEffect(() => {
    return () => {
      if (logoPreviewUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(logoPreviewUrl);
      }
    };
  }, [logoPreviewUrl]);

  const replaceLogoPreview = useCallback((nextUrl: string | null) => {
    setLogoPreviewUrl((current) => {
      if (current?.startsWith("blob:")) {
        URL.revokeObjectURL(current);
      }
      return nextUrl;
    });
  }, []);

  const activeTabItem = settingsTabs.find((tab) => tab.id === activeTab);
  const selectedTemplate = useMemo(
    () => emailSettings?.templates.find((template) => template.id === selectedTemplateId) || null,
    [emailSettings, selectedTemplateId]
  );

  const selectedBillingPlan = useMemo(
    () => billing?.availablePlans.find((plan) => plan.key === (billingDraft?.planType || billing?.key)) || null,
    [billing, billingDraft?.planType]
  );
  const billingIsDirty = Boolean(
    billingDraft && billing && (billingDraft.planType !== billing.key || billingDraft.billingCycle !== billing.billingCycle)
  );
  const billingStatus = billing?.status.trim().toUpperCase() || "";
  const billingIsCancelled = billingStatus === "CANCELLED";
  const canViewEmailSettings = canViewSettings || canManageEmailSettings || canViewEmails || canSendEmails;
  const canInviteUsers = canCreateUsers && canAssignRolePermissions && canViewRoles;
  const canChangeUserRoles = canUpdateUsers && canAssignRolePermissions && canViewRoles;

  // Profile panel: the signed-in user's own employee profile (same API as /profile).
  const [myProfile, setMyProfile] = useState<EmployeeProfileEntity | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileForm, setProfileForm] = useState<ProfileForm>(EMPTY_PROFILE_FORM);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getMyEmployeeProfile()
      .then((profile) => {
        if (cancelled) return;
        setMyProfile(profile);
        setProfileForm(profileToForm(profile));
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setProfileLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const profileBase = useMemo(() => (myProfile ? profileToForm(myProfile) : EMPTY_PROFILE_FORM), [myProfile]);
  const profileDirty = (Object.keys(profileBase) as Array<keyof ProfileForm>).some((key) => profileForm[key] !== profileBase[key]);
  const profileEmailOk = /^\S+@\S+\.\S+$/.test(profileForm.email);
  const profileNameOk = profileForm.firstName.trim().length > 0;

  const handleSaveProfile = async () => {
    if (!myProfile || !profileEmailOk || !profileNameOk) return;
    setSavingSection("profile");
    try {
      const next = await updateMyEmployeeProfile({
        firstName: profileForm.firstName.trim(),
        lastName: profileForm.lastName.trim(),
        email: profileForm.email.trim().toLowerCase(),
        phone: profileForm.phone.trim(),
        department: myProfile.department ?? null,
        position: profileForm.position.trim(),
        hireDate: myProfile.hireDate ?? null,
        employmentType: myProfile.employmentType,
        employmentStatus: myProfile.employmentStatus,
        isActive: myProfile.isActive,
        salary: myProfile.salary ?? null,
        skills: myProfile.skills ?? [],
        address: { ...(myProfile.address ?? {}), city: profileForm.city.trim() },
        emergencyContact: myProfile.emergencyContact ?? {},
      });
      setMyProfile(next);
      setProfileForm(profileToForm(next));
      persistProfileSession(next);
      toast({ title: "Profile saved", description: "Your changes are live across Zodo." });
    } catch (error) {
      toast({ title: "Save failed", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      setSavingSection(null);
    }
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    await logoutCurrentSession().catch(() => undefined);
    window.location.href = "/login";
  };

  // Appearance: the workspace theme applies and saves at once, like the template.
  const [followSystem, setFollowSystem] = useState(() => isDeviceFollowingSystemTheme());
  const [prefs, setPrefs] = useState<AppearancePrefs>(() => readAppearancePrefs());
  const [previewOn, setPreviewOn] = useState(true);
  const updatePrefs = (patch: Partial<AppearancePrefs>) => setPrefs(updateAppearancePrefs(patch));

  const handleThemeChange = async (theme: WorkspaceTheme | "system") => {
    if (theme === "system") {
      // Per device: follow the OS, and stop applying the workspace theme here.
      setDeviceFollowsSystemTheme(true);
      setFollowSystem(true);
      setTheme("system");
      toast({ title: "Following your system theme", description: "This device now matches your operating system." });
      return;
    }
    if (!general) return;
    if (general.theme === theme) {
      setDeviceFollowsSystemTheme(false);
      setFollowSystem(false);
      setTheme(theme);
      syncLegacyThemeStorage(theme);
      return;
    }
    if (!requireActionPermission(canUpdateSettings, "change the workspace theme")) return;
    setDeviceFollowsSystemTheme(false);
    setFollowSystem(false);
    const previous = general;
    setGeneral({ ...general, theme });
    setTheme(theme);
    syncLegacyThemeStorage(theme);
    setSavingSection("appearance");
    try {
      const next = await updateGeneralSettings({ ...(generalBase ?? general), theme });
      setGeneralBase(next);
      setGeneral((current) => (current ? { ...current, theme: next.theme } : next));
      toast({ title: `${theme === "dark" ? "Dark" : "Light"} theme on`, description: "Saved for this workspace." });
    } catch (error) {
      setGeneral(previous);
      setTheme(previous.theme);
      syncLegacyThemeStorage(previous.theme);
      toast({ title: "Save failed", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      setSavingSection(null);
    }
  };

  // Tabs the signed-in user can use (Profile is open to everyone).
  const tabAllowed: Record<SettingsTab, boolean> = {
    profile: true,
    appearance: canViewSettings,
    notifications: canViewNotifications,
    team: canViewUsers || canInviteUsers,
    billing: canViewSettings,
    company: canViewSettings,
    email: canViewEmailSettings,
    security: canViewSettings,
    general: canViewSettings,
    channels: canViewSettings,
  };

  const availableTimezones = useMemo(
    () => Array.from(new Set([userLocalization.timezone, ...ALL_TIMEZONES])).filter(Boolean),
    [userLocalization.timezone],
  );

  useEffect(() => {
    if (!billing) return;
    setBillingDraft({
      planType: billing.key,
      billingCycle: billing.billingCycle,
    });
  }, [billing]);

  const requireActionPermission = useCallback((allowed: boolean, action: string): boolean => {
    if (allowed) return true;
    toast({
      title: "Permission required",
      description: `You do not have permission to ${action}.`,
      variant: "destructive",
    });
    return false;
  }, [toast]);

  const refreshBillingData = useCallback(async () => {
    const [billingResult, invoicesResult] = await Promise.all([getBillingSettings(), getBillingInvoices()]);
    setBilling(billingResult);
    setBillingInvoices(invoicesResult);
    return billingResult;
  }, []);

  const loadSettingsData = useCallback(async (only?: LoadKey[]) => {
    // A retry reloads only the sections that failed, so drafts in the others are kept.
    const want = (key: LoadKey) => !only || only.includes(key);
    if (only) setRetrying(true);
    else setIsLoading(true);

    if (!only && !canViewSettings) {
      setGeneral(null);
      setCompany(null);
      setBilling(null);
      setBillingInvoices([]);
      setSecurity(null);
      setSessions([]);
    }
    if (!only) {
      if (!canViewEmailSettings) setEmailSettings(null);
      if (!canViewNotifications) setNotifications(null);
      if (!canViewAudit) setAuditLogs([]);
      if (!canViewUsers) setTeamMembers([]);
      if (!canViewRoles) setRoles([]);
    }

    const [
      generalResult,
      companyResult,
      billingResult,
      billingInvoicesResult,
      emailResult,
      securityResult,
      notificationResult,
      sessionsResult,
      auditResult,
      teamResult,
      rolesResult,
    ] = await Promise.allSettled([
      canViewSettings && want("general") ? getGeneralSettings() : Promise.resolve(null),
      canViewSettings && want("company") ? getCompanyProfile() : Promise.resolve(null),
      canViewSettings && want("billing") ? getBillingSettings() : Promise.resolve(null),
      canViewSettings && want("invoices") ? getBillingInvoices() : Promise.resolve(null),
      canViewEmailSettings && want("email") ? getEmailSettings() : Promise.resolve(null),
      canViewSettings && want("security") ? getSecuritySettings() : Promise.resolve(null),
      canViewNotifications && want("notifications") ? getNotificationSettings() : Promise.resolve(null),
      canViewSettings && want("sessions") ? getSessions() : Promise.resolve(null),
      canViewAudit && want("audit") ? getAuditLogs({ limit: 20 }) : Promise.resolve(null),
      canViewUsers && want("team") ? getTeamMembers() : Promise.resolve(null),
      canViewRoles && want("roles") ? getRoles() : Promise.resolve(null),
    ]);

    const results: Record<LoadKey, PromiseSettledResult<unknown>> = {
      general: generalResult,
      company: companyResult,
      billing: billingResult,
      invoices: billingInvoicesResult,
      email: emailResult,
      security: securityResult,
      notifications: notificationResult,
      sessions: sessionsResult,
      audit: auditResult,
      team: teamResult,
      roles: rolesResult,
    };
    setLoadFailed((current) => {
      const next = only ? { ...current } : {};
      (Object.keys(results) as LoadKey[]).forEach((key) => {
        if (want(key)) next[key] = results[key].status === "rejected";
      });
      return next;
    });

    if (generalResult.status === "fulfilled" && generalResult.value) {
      setGeneral(generalResult.value);
      setGeneralBase(generalResult.value);
      if (!isDeviceFollowingSystemTheme()) {
        setTheme(generalResult.value.theme);
        syncLegacyThemeStorage(generalResult.value.theme);
      }
    }
    if (companyResult.status === "fulfilled" && companyResult.value) {
      setCompany(companyResult.value);
      setCompanyBase(companyResult.value);
    }
    if (billingResult.status === "fulfilled" && billingResult.value) setBilling(billingResult.value);
    if (billingInvoicesResult.status === "fulfilled" && billingInvoicesResult.value) setBillingInvoices(billingInvoicesResult.value);
    if (emailResult.status === "fulfilled" && emailResult.value) {
      setEmailSettings(emailResult.value);
      setEmailBase(emailResult.value);
      setTestEmailAddress(emailResult.value.smtp.senderEmail || emailResult.value.smtp.username || emailResult.value.mailboxAddress || "");
    }
    if (securityResult.status === "fulfilled" && securityResult.value) {
      setSecurity(securityResult.value);
      setSecurityBase(securityResult.value);
    }
    if (notificationResult.status === "fulfilled" && notificationResult.value) {
      setNotifications(withSmsNotificationSetting(notificationResult.value));
      setNotificationsBase(withSmsNotificationSetting(notificationResult.value));
      writeStoredNotificationPreferences(notificationResult.value);
    }
    if (sessionsResult.status === "fulfilled" && sessionsResult.value) setSessions(sessionsResult.value);
    if (auditResult.status === "fulfilled" && auditResult.value) setAuditLogs(auditResult.value);
    if (teamResult.status === "fulfilled" && teamResult.value) setTeamMembers(teamResult.value);
    if (rolesResult.status === "fulfilled" && rolesResult.value) {
      setRoles(rolesResult.value);
      setInviteForm((current) => ({
        ...current,
        roleId: current.roleId || rolesResult.value.find((role) => role.isDefault)?.id || rolesResult.value[0]?.id || "",
      }));
    }

    setIsLoading(false);
    setRetrying(false);
  }, [
    canViewAudit,
    canViewEmailSettings,
    canViewNotifications,
    canViewRoles,
    canViewSettings,
    canViewUsers,
    setTheme,
  ]);

  useEffect(() => {
    void loadSettingsData();
  }, [loadSettingsData]);

  const retryFailedLoads = () => {
    const failed = (Object.keys(loadFailed) as LoadKey[]).filter((key) => loadFailed[key]);
    if (failed.length) void loadSettingsData(failed);
  };

  /** Error card with a retry when the section's load failed; otherwise the permission card. */
  const unavailableCard = (keys: LoadKey[], label: string) =>
    keys.some((key) => loadFailed[key]) ? (
      <LoadErrorCard label={label} onRetry={retryFailedLoads} retrying={retrying} />
    ) : (
      <AccessDeniedCard label={label} />
    );

  const handleSaveGeneral = async () => {
    if (!requireActionPermission(canUpdateSettings, "update general settings")) return;
    if (!general) return;
    if (!timezoneOk) {
      toast({ title: "Check the timezone", description: "Pick a timezone from the list, for example Europe/Paris.", variant: "destructive" });
      return;
    }
    setSavingSection("general");
    try {
      const next = await updateGeneralSettings(general);
      setGeneral(next);
      setGeneralBase(next);
      if (!isDeviceFollowingSystemTheme()) {
        setTheme(next.theme);
        syncLegacyThemeStorage(next.theme);
      }
      toast({ title: "General settings updated", description: "Workspace preferences saved successfully." });
    } catch (error) {
      toast({ title: "Save failed", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      setSavingSection(null);
    }
  };

  const handleSaveCompany = async () => {
    if (!requireActionPermission(canUpdateSettings, "update the company profile")) return;
    if (!company) return;
    if (!companyEmailOk || !companyDomainOk) {
      toast({ title: "Check the company details", description: "Enter a valid company email and a domain like example.com.", variant: "destructive" });
      return;
    }
    setSavingSection("company");
    try {
      const next = await updateCompanyProfile({
        companyName: company.companyName,
        domain: company.domain,
        email: company.email,
        phone: company.phone,
        taxId: company.taxId,
        address: company.address,
        city: company.city,
        province: company.province,
        postalCode: company.postalCode,
        country: company.country,
        invoiceDefaultFooter: company.invoiceDefaultFooter,
      });
      setCompany(next);
      setCompanyBase(next);
      updateBranding(next);
      // The organization name follows the company name: update the saved copy too, so General isn't left looking unsaved.
      if (next.companyName) {
        setGeneral((current) => (current ? { ...current, organizationName: next.companyName } : current));
        setGeneralBase((current) => (current ? { ...current, organizationName: next.companyName } : current));
      }
      toast({ title: "Company profile updated", description: "Branding and company details were saved." });
    } catch (error) {
      toast({ title: "Save failed", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      setSavingSection(null);
    }
  };

  const handleUploadLogo = async (file: File) => {
    if (!requireActionPermission(canUpdateSettings, "upload the company logo")) return;
    if (file.size > MAX_COMPANY_LOGO_SIZE_BYTES) {
      toast({
        title: "Upload failed",
        description: "Please upload a logo image smaller than 2MB.",
        variant: "destructive",
      });
      if (logoInputRef.current) {
        logoInputRef.current.value = "";
      }
      return;
    }

    const localPreviewUrl = URL.createObjectURL(file);
    replaceLogoPreview(localPreviewUrl);
    setSavingSection("logo");
    try {
      const next = await uploadCompanyLogo(file);
      setCompany((current) => (current ? { ...current, logoUrl: next.logoUrl } : next));
      updateBranding(next);
      toast({ title: "Logo uploaded", description: "Your workspace logo was updated." });
    } catch (error) {
      replaceLogoPreview(null);
      toast({ title: "Upload failed", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      if (logoInputRef.current) {
        logoInputRef.current.value = "";
      }
      setSavingSection(null);
    }
  };

  const handleSaveBilling = async (override?: BillingDraftState): Promise<boolean> => {
    if (!requireActionPermission(canManageSubscription, "update billing settings")) return false;
    const draft = override ?? billingDraft;
    if (!draft) return false;
    setSavingSection("billing");
    try {
      const next = await updateBillingSettings(draft);
      setBilling(next);
      await refreshBillingData();
      if (next.pendingChange) {
        toast({
          title: "Plan change requested",
          description: `${next.pendingChange.name} becomes active after payment is confirmed. Until then you keep ${next.name} and its modules.`,
        });
      } else {
        toast({ title: "Plan unchanged", description: `You are on ${next.name}. Any pending plan request was withdrawn.` });
      }
      return true;
    } catch (error) {
      toast({ title: "Billing update failed", description: getErrorMessage(error), variant: "destructive" });
      return false;
    } finally {
      setSavingSection(null);
    }
  };

  const handleWithdrawPendingPlan = async () => {
    if (!requireActionPermission(canManageSubscription, "withdraw the plan request")) return;
    setSavingSection("billing-pending");
    try {
      const next = await cancelPendingBillingChange();
      setBilling(next);
      await refreshBillingData();
      toast({ title: "Plan request withdrawn", description: `You stay on ${next.name}.` });
    } catch (error) {
      toast({ title: "Could not withdraw the request", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      setSavingSection(null);
    }
  };

  const handleCancelBilling = async () => {
    if (!requireActionPermission(canManageSubscription, "cancel subscription renewal")) return;
    if (!billing) return;
    setCancelConfirmOpen(false);
    setSavingSection("billing-cancel");
    try {
      const next = await cancelBillingSubscription();
      setBilling(next);
      await refreshBillingData();
      toast({ title: "Renewal cancelled", description: "Future billing renewals are now paused for this workspace." });
    } catch (error) {
      toast({ title: "Cancellation failed", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      setSavingSection(null);
    }
  };

  const handleReactivateBilling = async () => {
    if (!requireActionPermission(canManageSubscription, "reactivate the subscription")) return;
    setSavingSection("billing-reactivate");
    try {
      const next = await reactivateBillingSubscription();
      setBilling(next);
      await refreshBillingData();
      toast({ title: "Subscription reactivated", description: "Automatic renewals have been restored for this workspace." });
    } catch (error) {
      toast({ title: "Reactivation failed", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      setSavingSection(null);
    }
  };

  const handleSaveNotifications = async () => {
    if (!requireActionPermission(canManageNotifications, "update notification preferences")) return;
    if (!notifications) return;
    setSavingSection("notifications");
    try {
      if (
        notifications.desktopNotifications
        && typeof window !== "undefined"
        && "Notification" in window
        && Notification.permission === "default"
      ) {
        const permission = await Notification.requestPermission();

        if (permission !== "granted") {
          setNotifications((current) => (current ? { ...current, desktopNotifications: false } : current));
          toast({
            title: "Desktop notifications blocked",
            description: "Allow browser notifications to keep desktop alerts enabled.",
            variant: "destructive",
          });
          return;
        }
      }

      const response = await updateNotificationSettings(notifications);
      const next = withSmsNotificationSetting(response, notifications.smsNotifications);
      setNotifications(next);
      setNotificationsBase(next);
      writeStoredNotificationPreferences(next);
      toast({ title: "Notifications updated", description: "Your workspace notification preferences were saved." });
    } catch (error) {
      toast({ title: "Save failed", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      setSavingSection(null);
    }
  };

  const handleSaveSecurity = async () => {
    if (!requireActionPermission(canUpdateSettings, "update the security policy")) return;
    if (!security) return;
    if (!securityValid) {
      toast({ title: "Check the security policy", description: "Fix the highlighted fields before saving.", variant: "destructive" });
      return;
    }
    const whitelistChanged = JSON.stringify(security.ipWhitelist) !== JSON.stringify(securityBase?.ipWhitelist ?? []);
    if (whitelistChanged && security.ipWhitelist.length > 0) {
      const ok = await confirmDialog(
        `Only ${security.ipWhitelist.length === 1 ? "this IP address" : `these ${security.ipWhitelist.length} IP addresses`} will be able to use the workspace: ${security.ipWhitelist.join(", ")}. Everyone else, including you, is blocked when signing in from any other address. Make sure your own current address is on the list.`,
        { title: "Restrict access by IP address?", confirmLabel: "Save IP whitelist" },
      );
      if (!ok) return;
    }
    setSavingSection("security");
    try {
      const next = await updateSecuritySettings(security);
      setSecurity(next);
      setSecurityBase(next);
      toast({ title: "Security policy updated", description: "Security settings were saved for this workspace." });
    } catch (error) {
      toast({ title: "Save failed", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      setSavingSection(null);
    }
  };

  /* The top bar's "Save Changes" action saves the open tab with that tab's own save handler.
     Tabs without a single form save (appearance, billing, email, team) hide the top-bar button. */
  useEffect(() => {
    const deny = (action: string) =>
      toast({ title: "Access denied", description: `You do not have permission to ${action}.`, variant: "destructive" });
    const notReady = () => toast({ title: "Still loading", description: "These settings are still loading. Try again in a moment." });
    const onSave = () => {
      if (savingSection) return;
      switch (activeTab) {
        case "profile":
          if (!myProfile) return notReady();
          if (!profileNameOk || !profileEmailOk) {
            toast({ title: "Check your profile", description: "A first name and a valid email are required.", variant: "destructive" });
            return;
          }
          if (!profileDirty) {
            toast({ title: "No changes to save", description: "Your profile is already up to date." });
            return;
          }
          void handleSaveProfile();
          return;
        case "general":
          if (!canUpdateSettings) return deny("update general settings");
          if (!general) return notReady();
          void handleSaveGeneral();
          return;
        case "company":
          if (!canUpdateSettings) return deny("update the company profile");
          if (!company) return notReady();
          void handleSaveCompany();
          return;
        case "security":
          if (!canUpdateSettings) return deny("update the security policy");
          if (!security) return notReady();
          void handleSaveSecurity();
          return;
        case "notifications":
          if (!canManageNotifications) return deny("update notification preferences");
          if (!notifications) return notReady();
          void handleSaveNotifications();
          return;
        default:
          toast({
            title: "Nothing to save here",
            description: activeTab === "channels" ? "Each Channels card has its own Save button." : "Changes on this tab are saved by the actions on the page.",
          });
      }
    };
    window.addEventListener("zodo:settings-save", onSave);
    return () => window.removeEventListener("zodo:settings-save", onSave);
  });

  const applyEmailSave = (next: EmailSettings, part: EmailPart) => {
    setEmailSettings((current) => (current ? mergeEmailPart(current, next, part) : next));
    setEmailBase((current) => (current ? mergeEmailPart(current, next, part) : next));
  };

  const handleSaveSmtp = async () => {
    if (!requireActionPermission(canManageEmailSettings, "update SMTP configuration")) return;
    if (!emailSettings || !smtpValid) return;
    setSavingSection("smtp");
    try {
      const next = await updateSmtpSettings({
        host: emailSettings.smtp.host,
        port: emailSettings.smtp.port,
        username: emailSettings.smtp.username,
        password: emailSettings.smtp.passwordMasked === "••••••••" ? undefined : emailSettings.smtp.passwordMasked,
        encryption: emailSettings.smtp.encryption,
        senderName: emailSettings.smtp.senderName,
        senderEmail: emailSettings.smtp.senderEmail,
        signature: emailSettings.smtp.signature,
      });
      // connectionTest may be returned alongside the settings
      const connectionTest = (next as any).connectionTest as { ok: boolean; error?: string } | undefined;
      applyEmailSave(next, "smtp");
      if (connectionTest?.ok) {
        toast({ title: "SMTP verified ✅", description: "Settings saved and connection test passed. Your mailbox is ready to send." });
      } else if (connectionTest && !connectionTest.ok) {
        toast({ title: "SMTP saved, but connection failed", description: connectionTest.error || "Could not verify SMTP. Check credentials and try again.", variant: "destructive" });
      } else {
        toast({ title: "SMTP settings updated", description: "Your personal outgoing mailbox configuration was saved." });
      }
    } catch (error) {
      toast({ title: "Save failed", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      setSavingSection(null);
    }
  };

  const handleUploadSignatureAsset = async (kind: "logo" | "signature", file: File) => {
    if (!requireActionPermission(canManageEmailSettings, "update email signature assets")) return;
    const inputRef = kind === "logo" ? signatureLogoInputRef : signatureImageInputRef;
    const hasAllowedExtension = /\.(svg|png|jpe?g)$/i.test(file.name);
    if ((!EMAIL_SIGNATURE_ASSET_TYPES.has(file.type) && !hasAllowedExtension) || file.size > MAX_EMAIL_SIGNATURE_ASSET_SIZE_BYTES) {
      toast({
        title: "Upload failed",
        description: "Upload an SVG, PNG, JPG, or JPEG image smaller than 2MB.",
        variant: "destructive",
      });
      if (inputRef.current) inputRef.current.value = "";
      return;
    }

    setSavingSection(`signature-${kind}`);
    try {
      const next = await uploadEmailSignatureAsset(kind, file);
      applyEmailSave(next, "signature");
      toast({
        title: kind === "logo" ? "Signature logo uploaded" : "Signature image uploaded",
        description: "The image will be included in future personal emails.",
      });
    } catch (error) {
      toast({ title: "Upload failed", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      if (inputRef.current) inputRef.current.value = "";
      setSavingSection(null);
    }
  };

  const handleRemoveSignatureAsset = async (kind: "logo" | "signature") => {
    if (!requireActionPermission(canManageEmailSettings, "remove email signature assets")) return;
    setSavingSection(`signature-${kind}`);
    try {
      const next = await removeEmailSignatureAsset(kind);
      applyEmailSave(next, "signature");
      toast({
        title: kind === "logo" ? "Signature logo removed" : "Signature image removed",
        description: "Future personal emails will no longer include this image.",
      });
    } catch (error) {
      toast({ title: "Remove failed", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      setSavingSection(null);
    }
  };

  const handleSaveImap = async () => {
    if (!requireActionPermission(canManageEmailSettings, "update IMAP configuration")) return;
    if (!emailSettings || !imapValid) return;
    setSavingSection("imap");
    try {
      const next = await updateImapSettings({
        host: emailSettings.imap.host,
        port: emailSettings.imap.port,
        username: emailSettings.imap.username,
        password: emailSettings.imap.passwordMasked === "••••••••" ? undefined : emailSettings.imap.passwordMasked,
        encryption: emailSettings.imap.encryption,
      });
      applyEmailSave(next, "imap");
      toast({ title: "IMAP settings updated", description: "Your personal incoming mailbox configuration was saved." });
    } catch (error) {
      toast({ title: "Save failed", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      setSavingSection(null);
    }
  };

  const handleSaveTemplate = async () => {
    if (!requireActionPermission(canManageEmailSettings, "update email templates")) return;
    if (!selectedTemplate) return;
    if (!selectedTemplate.subject.trim()) {
      toast({ title: "Add a subject", description: "A template needs a subject line.", variant: "destructive" });
      return;
    }
    setSavingSection("template");
    try {
      const next = await updateEmailTemplates([selectedTemplate]);
      applyEmailSave(next, selectedTemplate.id);
      toast({ title: "Template updated", description: "Email template changes were saved." });
    } catch (error) {
      toast({ title: "Save failed", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      setSavingSection(null);
    }
  };

  const handleSendTestEmail = async () => {
    if (!requireActionPermission(canManageEmailSettings, "test the mailbox configuration")) return;
    setSavingSection("test-email");
    try {
      await sendTestEmail(testEmailAddress);
      toast({ title: "Test email sent", description: `A test email was sent to ${testEmailAddress}.` });
    } catch (error) {
      toast({ title: "Test failed", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      setSavingSection(null);
    }
  };

  const handleInviteUser = async () => {
    if (!requireActionPermission(canInviteUsers, "invite team members and assign roles")) return;
    if (!inviteEmailOk || !inviteForm.roleId) return;
    setSavingSection("invite");
    try {
      const result = await inviteUser({
        email: inviteForm.email.trim(),
        firstName: inviteForm.firstName || undefined,
        lastName: inviteForm.lastName || undefined,
        phone: inviteForm.phone || undefined,
        roleId: inviteForm.roleId,
      });
      setTeamMembers((current) => [result.user, ...current]);
      setInviteOpen(false);
      setInviteForm({
        email: "",
        firstName: "",
        lastName: "",
        phone: "",
        roleId: roles.find((role) => role.isDefault)?.id || roles[0]?.id || "",
      });
      if (result.inviteEmailSent) {
        toast({ title: "User invited", description: `${result.user.email} received an invitation email.` });
      } else {
        // The temporary password is shown once: keep it on screen until the admin closes it.
        setTempPassword({ email: result.user.email, password: result.temporaryPassword || "" });
      }
    } catch (error) {
      toast({ title: "Invite failed", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      setSavingSection(null);
    }
  };

  const handleRoleChange = async (member: UserTeamMember, roleId: string) => {
    if (!requireActionPermission(canChangeUserRoles, "change team member roles")) return;
    if (isSelf(member)) {
      toast({ title: "You can't change your own role", description: "Ask another owner or admin to change it.", variant: "destructive" });
      return;
    }
    const userId = member.id;
    const nextRole = roles.find((role) => role.id === roleId)?.name || "the new role";
    const ok = await confirmDialog(
      `Change ${member.fullName || member.email}'s role from ${member.role?.name || "Unassigned"} to ${nextRole}? Their access changes right away.`,
      { title: "Change role?", confirmLabel: "Change role" },
    );
    if (!ok) return;
    try {
      const updated = await updateUserRole(userId, roleId);
      setTeamMembers((current) => current.map((member) => (member.id === userId ? updated : member)));
      toast({ title: "Role updated", description: `${updated.fullName}'s role has been updated.` });
    } catch (error) {
      toast({ title: "Role update failed", description: getErrorMessage(error), variant: "destructive" });
    }
  };

  const handleRemoveUser = async (userId: string) => {
    if (!requireActionPermission(canDeleteUsers, "remove team members")) return;
    try {
      await removeUser(userId);
      setTeamMembers((current) => current.filter((member) => member.id !== userId));
      toast({ title: "User removed", description: "The user was removed from this workspace." });
    } catch (error) {
      toast({ title: "Remove failed", description: getErrorMessage(error), variant: "destructive" });
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    if (!requireActionPermission(canUpdateSettings, "revoke active sessions")) return;
    const ok = await confirmDialog("Revoke this session? That device is signed out and has to sign in again.", { title: "Revoke session?", confirmLabel: "Revoke session" });
    if (!ok) return;
    try {
      await revokeSession(sessionId);
      setSessions((current) => current.filter((session) => session.id !== sessionId));
      toast({ title: "Session revoked", description: "The selected session has been revoked." });
    } catch (error) {
      toast({ title: "Revoke failed", description: getErrorMessage(error), variant: "destructive" });
    }
  };

  const handleExportAudit = async () => {
    if (!requireActionPermission(canExportAudit, "export audit logs")) return;
    try {
      const blob = await exportAuditLogs();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast({ title: "Export failed", description: getErrorMessage(error), variant: "destructive" });
    }
  };

  // Keep the active tab visible in the sideways-scrolling mobile strip.
  useEffect(() => {
    const strip = document.querySelector<HTMLElement>(".st-mobile-tabs");
    const button = strip?.querySelector<HTMLElement>(`[data-key="${activeTab}"]`);
    if (strip && button && strip.scrollWidth > strip.clientWidth) {
      strip.scrollLeft = Math.max(0, button.offsetLeft - (strip.clientWidth - button.offsetWidth) / 2);
    }
  }, [activeTab]);

  // The nav highlight slides to the active tab, written to the DOM like the template.
  const tabList = useRef<HTMLDivElement | null>(null);
  const tabIndicator = useRef<HTMLSpanElement | null>(null);
  useLayoutEffect(() => {
    const place = () => {
      const button = tabList.current?.querySelector<HTMLElement>(`[data-tab="${activeTab}"]`);
      if (!button || !tabIndicator.current) return;
      tabIndicator.current.style.opacity = "1";
      tabIndicator.current.style.height = `${button.offsetHeight}px`;
      tabIndicator.current.style.transform = `translateY(${button.offsetTop}px)`;
    };
    place();
    if (typeof ResizeObserver === "undefined" || !tabList.current) return;
    const observer = new ResizeObserver(place);
    observer.observe(tabList.current);
    return () => observer.disconnect();
  }, [activeTab]);

  const generalDirty = Boolean(general && generalBase && JSON.stringify(general) !== JSON.stringify(generalBase));
  const companyDirty = Boolean(
    company && companyBase && JSON.stringify({ ...company, logoUrl: null }) !== JSON.stringify({ ...companyBase, logoUrl: null }),
  );
  // Any zone the browser accepts is fine, so aliases such as Asia/Calcutta (for Asia/Kolkata)
  // saved earlier don't block saving even though the browser's list only has the new name.
  const timezoneOk = Boolean(general && (availableTimezones.includes(general.timezone) || isKnownTimeZone(general.timezone)));
  const companyEmailOk = !company?.email?.trim() || EMAIL_RE.test(company.email.trim());
  const companyDomainOk = !company?.domain?.trim() || DOMAIN_RE.test(company.domain.trim());

  const securityDirty = Boolean(security && securityBase && JSON.stringify(security) !== JSON.stringify(securityBase));
  const invalidIps = security ? security.ipWhitelist.filter((entry) => !isValidIpAddress(entry)) : [];
  const passwordMinOk = Boolean(security && inRange(security.passwordMinLength, PASSWORD_MIN));
  const sessionTimeoutOk = Boolean(security && inRange(security.sessionTimeoutMinutes, SESSION_TIMEOUT));
  const securityValid = invalidIps.length === 0 && passwordMinOk && sessionTimeoutOk;

  const notificationsDirty = Boolean(notifications && notificationsBase && JSON.stringify(notifications) !== JSON.stringify(notificationsBase));

  const smtpDirty = Boolean(emailSettings && emailBase && smtpEditable(emailSettings.smtp) !== smtpEditable(emailBase.smtp));
  const imapDirty = Boolean(emailSettings && emailBase && imapEditable(emailSettings.imap) !== imapEditable(emailBase.imap));
  const smtpErrors = emailSettings
    ? {
        host: !emailSettings.smtp.host.trim(),
        port: !isValidPort(emailSettings.smtp.port),
        username: !emailSettings.smtp.username.trim(),
        senderEmail: Boolean(emailSettings.smtp.senderEmail.trim()) && !EMAIL_RE.test(emailSettings.smtp.senderEmail.trim()),
      }
    : { host: false, port: false, username: false, senderEmail: false };
  const smtpValid = !Object.values(smtpErrors).some(Boolean);
  const imapErrors = emailSettings
    ? { host: !emailSettings.imap.host.trim(), port: !isValidPort(emailSettings.imap.port), username: !emailSettings.imap.username.trim() }
    : { host: false, port: false, username: false };
  const imapValid = !Object.values(imapErrors).some(Boolean);
  const dirtyTemplateIds = new Set(
    (emailSettings?.templates ?? [])
      .filter((template) => {
        const saved = emailBase?.templates.find((item) => item.id === template.id);
        return !saved || JSON.stringify(saved) !== JSON.stringify(template);
      })
      .map((template) => template.id),
  );
  const selectedTemplateDirty = Boolean(selectedTemplate && dirtyTemplateIds.has(selectedTemplate.id));

  const inviteEmailOk = EMAIL_RE.test(inviteForm.email.trim());
  const myEmail = (myProfile?.user?.email || "").toLowerCase();
  const isSelf = (member: UserTeamMember) => Boolean(myEmail) && member.email.toLowerCase() === myEmail;
  const isOwner = (member: UserTeamMember) => member.role?.name === "Owner";

  // Unsaved edits on any tab: ask before leaving Settings (tab switches inside Settings keep them).
  const settingsDirty =
    profileDirty || generalDirty || companyDirty || securityDirty || notificationsDirty || smtpDirty || imapDirty || dirtyTemplateIds.size > 0 || billingIsDirty;
  const { navigate: guardedNavigate, confirmLeave } = useUnsavedChangesGuard(settingsDirty, {
    message: "You have unsaved settings changes. Leave Settings and discard them?",
  });
  const navigateToTab = (tabId: SettingsTab) => {
    setActiveTab(tabId);
    void guardedNavigate(reverseRouteMap[tabId]);
  };
  /** Leaves Settings (Integrations, help, employee profile), asking first when there are unsaved edits. */
  const leaveSettings = async (path: string) => {
    if (settingsDirty && !(await confirmLeave())) return;
    void guardedNavigate(path);
  };

  const billingCycleValue: BillingCycle = billingDraft?.billingCycle ?? billing?.billingCycle ?? "MONTHLY";
  const currentPlanOption = billing?.availablePlans.find((plan) => plan.key === billing.key) ?? null;
  const billingActive = billingStatus === "ACTIVE";
  const yearlySaving = currentPlanOption && currentPlanOption.monthlyRate > 0
    ? Math.round((1 - currentPlanOption.yearlyRate / (currentPlanOption.monthlyRate * 12)) * 100)
    : 0;
  const pendingMembers = teamMembers.filter((member) => member.membershipStatus === "invited");
  const notificationItems = notificationGroups.flatMap((group) => group.items);
  const notificationsOn = notifications ? notificationItems.filter((item) => notifications[item.key]).length : 0;
  const roleOptions = roles.map((role) => ({ value: role.id, label: role.name }));
  const setCycle = (cycle: BillingCycle) => {
    if (!billing || !canManageSubscription) return;
    setBillingDraft((current) => ({ planType: current?.planType ?? billing.key, billingCycle: cycle }));
  };

  const toggleNotification = async (key: keyof WorkspaceNotificationSettings, next: boolean) => {
    if (!canManageNotifications || !notifications) return;
    if (
      key === "desktopNotifications"
      && next
      && typeof window !== "undefined"
      && "Notification" in window
      && Notification.permission === "default"
    ) {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        toast({
          title: "Desktop notifications blocked",
          description: "Allow browser notifications to enable this setting.",
          variant: "destructive",
        });
        return;
      }
    }
    setNotifications({ ...notifications, [key]: next });
  };

  const updateTemplate = (patch: Partial<EmailSettings["templates"][number]>) => {
    if (!emailSettings || !selectedTemplate) return;
    setEmailSettings({
      ...emailSettings,
      templates: emailSettings.templates.map((template) => (template.id === selectedTemplate.id ? { ...template, ...patch } : template)),
    });
  };

  /* ---------------- Profile (template ProfilePanel) ---------------- */
  const renderProfile = () => {
    if (profileLoading) {
      return (
        <Card className="st-card" d={120}>
          <Empty icon="user" title="Loading your profile…" />
        </Card>
      );
    }
    if (!myProfile) {
      return (
        <Card className="st-card" d={120}>
          <Empty
            icon="user"
            title="Your profile could not be loaded"
            body="Open your employee profile to try again."
            action={
              <button type="button" className="btn sm accent" onClick={() => void leaveSettings("/profile")}>
                Open employee profile
              </button>
            }
          />
        </Card>
      );
    }
    const fullName = `${profileForm.firstName} ${profileForm.lastName}`.trim() || profileForm.email || "You";
    const setField = (key: keyof ProfileForm) => (event: React.ChangeEvent<HTMLInputElement>) =>
      setProfileForm((current) => ({ ...current, [key]: event.target.value }));
    return (
      <>
        <Card className="st-card" d={120}>
          <CardHead title="Profile" sub="How you appear to teammates and customers" />
          <form
            className="st-profile"
            onSubmit={(event) => {
              event.preventDefault();
              void handleSaveProfile();
            }}
          >
            <div className="st-avatar rv" style={{ "--i": 1 }}>
              {myProfile.user?.avatar ? (
                <span className="avatar st-photo" style={{ width: 104, height: 104 }}>
                  <img src={myProfile.user.avatar} alt={fullName} />
                </span>
              ) : (
                <Avatar name={fullName} hue={hueFrom(fullName)} size={104} />
              )}
              <span className="st-avatar-label">{myProfile.role?.name || "Team member"}</span>
              {myProfile.employeeNumber ? <small className="st-logo-hint">{myProfile.employeeNumber}</small> : null}
              <button type="button" className="btn soft sm" onClick={() => void leaveSettings("/profile")}>
                <Icon name="arrowUpRight" size={14} /> Full employee profile
              </button>
            </div>
            <div className="form st-fields rv" style={{ "--i": 2 }}>
              <div className="field-row">
                <Field label={<RequiredLabel>First name</RequiredLabel>} hint={!profileNameOk ? "First name is required" : null}>
                  <input className={cx("input", !profileNameOk && "invalid")} value={profileForm.firstName} onChange={setField("firstName")} required aria-invalid={!profileNameOk} />
                </Field>
                <Field label="Last name">
                  <input className="input" value={profileForm.lastName} onChange={setField("lastName")} />
                </Field>
              </div>
              <div className="field-row">
                <Field label={<RequiredLabel>Email</RequiredLabel>} hint={!profileEmailOk ? "Enter a valid email address" : null}>
                  <input className={cx("input", !profileEmailOk && "invalid")} type="email" value={profileForm.email} onChange={setField("email")} required aria-invalid={!profileEmailOk} />
                </Field>
                <Field label="Job title">
                  <input className="input" value={profileForm.position} onChange={setField("position")} />
                </Field>
              </div>
              <div className="field-row">
                <Field label="Phone">
                  <input className="input" type="tel" autoComplete="tel" value={profileForm.phone} onChange={setField("phone")} />
                </Field>
                <Field label="Location">
                  <input className="input" value={profileForm.city} onChange={setField("city")} placeholder="City" />
                </Field>
              </div>
              <div className="st-actions">
                <button type="button" className="btn ghost" disabled={!profileDirty} onClick={() => setProfileForm(profileBase)}>
                  Reset
                </button>
                <button type="submit" className="btn accent" disabled={!profileDirty || !profileEmailOk || !profileNameOk || savingSection === "profile"}>
                  <Icon name={savingSection === "profile" ? "refresh" : "check"} size={16} stroke={2.4} className={savingSection === "profile" ? "spin" : undefined} />
                  {savingSection === "profile" ? "Saving…" : "Save changes"}
                </button>
              </div>
            </div>
          </form>
        </Card>

        <Card className="st-card st-danger" d={200}>
          <CardHead title="Session & account" sub="Signed in on this browser" />
          <div className="st-row rv" style={{ "--i": 1 }}>
            <span className="st-row-ic">
              <Icon name="logout" size={18} />
            </span>
            <div>
              <strong>Log out</strong>
              <small>End your session on this device.</small>
            </div>
            <button type="button" className="btn soft" onClick={() => setLogoutOpen(true)}>
              Log out
            </button>
          </div>
        </Card>
      </>
    );
  };

  /* ---------------- Appearance (template AppearancePanel) ---------------- */
  const renderAppearance = () => {
    const currentTheme = followSystem ? "system" : general?.theme;
    return (
      <>
        <Card className="st-card" d={120}>
          <CardHead title="Theme" sub="Light and Dark set the workspace theme; System follows this device" />
          <div className="st-themes">
            {THEMES.map((t, i) => (
              <button
                key={t.value}
                type="button"
                className={cx("st-theme", currentTheme === t.value && "on")}
                onClick={() => void handleThemeChange(t.value)}
                style={{ "--i": i }}
                aria-pressed={currentTheme === t.value}
                disabled={t.value !== "system" && (!general || !canUpdateSettings || savingSection === "appearance")}
              >
                <ThemePreview kind={t.value} />
                <span className="st-theme-label">
                  <Icon name={t.icon} size={16} /> {t.label}
                  <span className="st-tick">
                    <Icon name="check" size={12} stroke={3} />
                  </span>
                </span>
              </button>
            ))}
          </div>
        </Card>

        <Card className="st-card" d={200}>
          <CardHead title="Accent colour" sub="Used for buttons, charts, the side band and highlights on this device" />
          <div className="st-accents rv" style={{ "--i": 1 }}>
            {ACCENTS.map((a) => (
              <button key={a.id} type="button" className={cx("st-swatch", prefs.accent === a.id && "on")} style={{ "--sw": a.hex }} onClick={() => updatePrefs({ accent: a.id })} aria-pressed={prefs.accent === a.id}>
                <span>
                  <Icon name="check" size={16} stroke={3} />
                </span>
                {a.label}
              </button>
            ))}
          </div>
          <div className="st-preview rv" style={{ "--i": 2 }}>
            <span className="eyebrow">Live preview</span>
            <div className="st-preview-row">
              <button type="button" className="btn accent sm">
                <Icon name="plus" size={14} stroke={2.6} /> Primary
              </button>
              <Chip tone="accent" dot>
                Proposal
              </Chip>
              <Toggle on={previewOn} onChange={setPreviewOn} size="sm" label="Preview toggle" />
              <span className="st-preview-prog">
                <Progress value={64} />
              </span>
              <Ring value={0.72} size={42} stroke={5}>
                <small className="st-ring-txt">72%</small>
              </Ring>
            </div>
          </div>
        </Card>

        <Card className="st-card" d={280}>
          <CardHead title="Motion & data" sub="Fine-tune how lively Zodo feels on this device" />
          {MOTION_ROWS.map((r, i) => (
            <div key={r.key} className="st-row rv" style={{ "--i": i + 1 }}>
              <span className="st-row-ic">
                <Icon name={r.icon} size={18} />
              </span>
              <div>
                <strong>{r.title}</strong>
                <small>{r.body}</small>
              </div>
              <Toggle
                on={!!prefs[r.key]}
                label={r.title}
                onChange={(on: boolean) => {
                  updatePrefs({ [r.key]: on });
                  toast({ title: `${r.title} ${on ? "on" : "off"}` });
                }}
              />
            </div>
          ))}
          <div className="st-row rv" style={{ "--i": 4 }}>
            <span className="st-row-ic">
              <Icon name="replay" size={18} />
            </span>
            <div>
              <strong>Intro animation</strong>
              <small>Watch the dashboard assemble itself again.</small>
            </div>
            <button type="button" className="btn soft" onClick={() => void leaveSettings("/dashboard")}>
              <Icon name="play" size={14} /> Replay intro
            </button>
          </div>
        </Card>
      </>
    );
  };

  /* ---------------- General ---------------- */
  const renderGeneral = () =>
    general ? (
      <>
        <Card className="st-card" d={200}>
          <CardHead title="General preferences" sub="Define the workspace language, time and currency defaults." />
          <fieldset className="st-fieldset" disabled={!canUpdateSettings}>
            <div className="form st-fields rv" style={{ "--i": 1 }}>
              <div className="field-row">
                <Field label="Organization name">
                  <input className="input" value={general.organizationName} onChange={(event) => setGeneral({ ...general, organizationName: event.target.value })} />
                </Field>
                <Field label="Language">
                  <Select block label="Language" value={general.language} options={languages} onChange={(value: string) => setGeneral({ ...general, language: value })} />
                </Field>
              </div>
              <div className="field-row">
                <Field label="Currency">
                  <Select block label="Currency" value={general.currency} options={strOptions(currencies.includes(general.currency) ? currencies : [general.currency, ...currencies])} onChange={(value: string) => setGeneral({ ...general, currency: value })} />
                </Field>
                <Field label="Date format">
                  <Select block label="Date format" value={general.dateFormat} options={strOptions(dateFormats)} onChange={(value: DateFormatValue) => setGeneral({ ...general, dateFormat: value })} />
                </Field>
              </div>
              <Field
                label="Timezone"
                hint={
                  timezoneOk
                    ? "Shared schedules and automations use this workspace timezone. Each signed-in user now sees app timestamps in their own local timezone automatically."
                    : "Pick a timezone from the list, for example Europe/Paris."
                }
              >
                <input
                  className={cx("input", !timezoneOk && "invalid")}
                  list="st-timezones"
                  value={general.timezone}
                  onChange={(event) => setGeneral({ ...general, timezone: event.target.value.trim() })}
                  placeholder="Start typing a city, e.g. Paris or Sydney"
                  aria-label="Timezone"
                  aria-invalid={!timezoneOk}
                  autoComplete="off"
                />
                <datalist id="st-timezones">
                  {availableTimezones.map((zone) => (
                    <option key={zone} value={zone} />
                  ))}
                </datalist>
              </Field>
              <div className="st-actions">
                <button type="button" className="btn ghost" disabled={!generalDirty} onClick={() => generalBase && setGeneral(generalBase)}>
                  Reset
                </button>
                <SaveButton onClick={handleSaveGeneral} loading={savingSection === "general"} disabled={!timezoneOk} />
              </div>
            </div>
          </fieldset>
        </Card>
      </>
    ) : (
      unavailableCard(["general"], "general workspace preferences")
    );

  /* ---------------- Company ---------------- */
  const renderCompany = () =>
    company ? (
      <Card className="st-card" d={120}>
        <CardHead title="Company profile" sub="Control how your workspace looks and how customers can contact you." />
        <fieldset className="st-fieldset" disabled={!canUpdateSettings}>
          <div className="st-profile">
            <div className="st-avatar rv" style={{ "--i": 1 }}>
              <span className="st-logo">
                {logoPreviewUrl || company.logoUrl ? (
                  <img src={logoPreviewUrl || company.logoUrl || ""} alt="Company logo" />
                ) : (
                  <Icon name="building" size={34} />
                )}
              </span>
              <span className="st-avatar-label">Company logo</span>
              <small className="st-logo-hint">PNG, JPG, WEBP, or SVG. Maximum 2MB.</small>
              <input
                ref={logoInputRef}
                type="file"
                hidden
                accept="image/png,image/jpeg,image/jpg,image/webp,image/svg+xml"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void handleUploadLogo(file);
                }}
              />
              <button type="button" className="btn soft sm" onClick={() => logoInputRef.current?.click()} disabled={savingSection === "logo"}>
                <Icon name={savingSection === "logo" ? "refresh" : "upload"} size={14} className={savingSection === "logo" ? "spin" : undefined} />
                {savingSection === "logo" ? "Uploading…" : "Upload logo"}
              </button>
            </div>
            <div className="form st-fields rv" style={{ "--i": 2 }}>
              <div className="field-row">
                <Field label="Company name">
                  <input className="input" value={company.companyName} onChange={(event) => setCompany({ ...company, companyName: event.target.value })} />
                </Field>
                <Field label="Primary domain" hint={!companyDomainOk ? "Enter a domain like example.com" : null}>
                  <input className={cx("input", !companyDomainOk && "invalid")} value={company.domain} onChange={(event) => setCompany({ ...company, domain: event.target.value })} placeholder="example.com" aria-invalid={!companyDomainOk} />
                </Field>
              </div>
              <div className="field-row">
                <Field label="Company email" hint={!companyEmailOk ? "Enter a valid email address" : null}>
                  <input className={cx("input", !companyEmailOk && "invalid")} type="email" value={company.email} onChange={(event) => setCompany({ ...company, email: event.target.value })} aria-invalid={!companyEmailOk} />
                </Field>
                <Field label="Phone">
                  <input className="input" type="tel" autoComplete="tel" value={company.phone} onChange={(event) => setCompany({ ...company, phone: event.target.value })} />
                </Field>
              </div>
              <div className="field-row">
                <Field label="Tax ID">
                  <input className="input" value={company.taxId} onChange={(event) => setCompany({ ...company, taxId: event.target.value })} />
                </Field>
                <Field label="Address">
                  <AddressAutocompleteInput
                    value={company.address}
                    onValueChange={(value) => setCompany({ ...company, address: value })}
                    onSelectAddress={(details) => setCompany({
                      ...company,
                      address: details.addressLine1 || details.formattedAddress || company.address,
                      city: details.city || "",
                      province: details.state || "",
                      postalCode: details.postalCode || "",
                      country: details.country || "Canada",
                    })}
                    className="input"
                    containerClassName="st-address"
                    iconClassName="st-address-ic"
                  />
                </Field>
              </div>
              <div className="field-row">
                <Field label="City">
                  <input className="input" value={company.city || ""} onChange={(event) => setCompany({ ...company, city: event.target.value })} />
                </Field>
                <Field label="Province / State">
                  <input className="input" value={company.province || ""} onChange={(event) => setCompany({ ...company, province: event.target.value })} />
                </Field>
              </div>
              <div className="field-row">
                <Field label="Postal code">
                  <input className="input" value={company.postalCode || ""} onChange={(event) => setCompany({ ...company, postalCode: event.target.value })} />
                </Field>
                <Field label="Country">
                  <input className="input" value={company.country || ""} onChange={(event) => setCompany({ ...company, country: event.target.value })} />
                </Field>
              </div>
              <Field
                label="Default invoice footer / payment instructions"
                hint="Saved per tenant and prefilled on every new invoice. Use this for bank details, e-transfer instructions, late fees, conditions, or any footer note."
              >
                <textarea
                  className="input st-tall"
                  value={company.invoiceDefaultFooter || ""}
                  onChange={(event) => setCompany({ ...company, invoiceDefaultFooter: event.target.value })}
                  placeholder="Example: Please send e-transfer payments to billing@example.com. Bank transfer details: Transit, institution, and account number. Late payments may be subject to fees."
                />
              </Field>
              <div className="st-actions">
                <button
                  type="button"
                  className="btn ghost"
                  disabled={!companyDirty}
                  onClick={() => companyBase && setCompany({ ...companyBase, logoUrl: company.logoUrl })}
                >
                  Reset
                </button>
                <SaveButton onClick={handleSaveCompany} loading={savingSection === "company"} disabled={!companyEmailOk || !companyDomainOk} />
              </div>
            </div>
          </div>
        </fieldset>
      </Card>
    ) : (
      unavailableCard(["company"], "company profile settings")
    );

  /* ---------------- Billing ---------------- */
  const renderBilling = () => {
    if (!billing) return unavailableCard(["billing"], "billing and plan details");
    const meters = [
      { label: "Users", icon: "users", used: billing.usage.users.used, max: billing.usage.users.limit, percent: billing.usage.users.percent, format: (value: number) => value.toLocaleString("en-US") },
      { label: "Contacts", icon: "user", used: billing.usage.contacts.used, max: billing.usage.contacts.limit, percent: billing.usage.contacts.percent, format: (value: number) => value.toLocaleString("en-US") },
      { label: "Storage", icon: "layers", used: billing.usage.storage.usedBytes, max: billing.usage.storage.limitBytes, percent: billing.usage.storage.percent, format: formatBytes },
      { label: "API calls", icon: "bolt", used: billing.usage.apiCalls.used, max: billing.usage.apiCalls.limit, percent: billing.usage.apiCalls.percent, format: (value: number) => value.toLocaleString("en-US") },
    ];
    const selectedPrice = billingCycleValue === "YEARLY"
      ? selectedBillingPlan?.yearlyRate ?? billing.yearlyRate
      : selectedBillingPlan?.monthlyRate ?? billing.monthlyRate;
    return (
      <>
        <div className="st-two st-billing-top">
          <Card className={cx("st-card st-plan", billingActive && "pro")} d={120}>
            <span className="st-plan-glow" aria-hidden="true" />
            <div className="st-plan-head rv" style={{ "--i": 0 }}>
              <span className="eyebrow">Current plan · {formatBillingStatus(billing.status)}</span>
              <Segmented
                size="sm"
                className="round"
                label="Billing cycle"
                items={[
                  { value: "MONTHLY", label: "Monthly" },
                  { value: "YEARLY", label: "Yearly" },
                ]}
                value={billingCycleValue}
                onChange={setCycle}
              />
            </div>
            <h3 className="rv" style={{ "--i": 1 }}>
              {billing.name}
              {billingActive ? <Icon name="crown" size={20} /> : null}
            </h3>
            <p className="st-plan-price rv" style={{ "--i": 2 }}>
              <strong>{formatMoney(billing.currentRate)}</strong>
              <span>{billing.billingCycle === "YEARLY" ? "billed yearly" : "billed monthly"}</span>
            </p>
            <ul className="st-plan-feat rv" style={{ "--i": 3 }}>
              {(currentPlanOption?.features ?? billing.features).slice(0, 4).map((feature) => (
                <li key={feature}>
                  <Icon name="check" size={14} stroke={2.6} /> {feature}
                </li>
              ))}
            </ul>
            <div className="st-plan-foot rv" style={{ "--i": 4 }}>
              <button type="button" className={cx("btn", billingActive ? "on-accent" : "accent")} onClick={() => setPlanModalOpen(true)}>
                <Icon name={billingActive ? "sliders" : "crown"} size={16} /> Change plan
              </button>
              {billingIsDirty ? (
                <>
                  <button type="button" className={cx("btn sm", billingActive ? "on-accent" : "accent")} onClick={() => billingDraft && setPendingPlan(billingDraft)} disabled={!canManageSubscription || savingSection === "billing"}>
                    <Icon name="check" size={14} stroke={2.4} /> Apply change
                  </button>
                  <button type="button" className="btn ghost sm" onClick={() => setBillingDraft({ planType: billing.key, billingCycle: billing.billingCycle })}>
                    Undo
                  </button>
                </>
              ) : null}
              <small>
                {billingIsDirty && selectedBillingPlan
                  ? `Not applied yet: ${selectedBillingPlan.name} ${billingCycleValue === "YEARLY" ? "yearly" : "monthly"} · ${formatMoney(selectedPrice)}`
                  : billingIsCancelled
                    ? "This workspace will not renew until you reactivate it."
                    : billing.nextBillingDate
                      ? `Renews on ${formatDateTime(billing.nextBillingDate)}`
                      : "No renewal is scheduled yet."}
              </small>
            </div>
            {billing.pendingChange ? (
              <div className="st-plan-pending" role="status" data-testid="billing-pending-change">
                <Icon name="clock" size={16} />
                <div>
                  <strong>
                    Waiting for payment: {billing.pendingChange.name}, {billing.pendingChange.billingCycle === "YEARLY" ? "billed yearly" : "billed monthly"} · {formatMoney(billing.pendingChange.rate)}
                  </strong>
                  <span>
                    {billing.pendingChange.name} and its modules become active after payment is confirmed. Until then this workspace stays on {billing.name}.
                  </span>
                </div>
                <button
                  type="button"
                  className={cx("btn sm", billingActive ? "on-accent" : "ghost")}
                  onClick={() => void handleWithdrawPendingPlan()}
                  disabled={!canManageSubscription || savingSection === "billing-pending"}
                >
                  Withdraw request
                </button>
              </div>
            ) : null}
          </Card>

          <Card className="st-card" d={200}>
            <CardHead title="Subscription" sub="Payments and renewal for this workspace" />
            <SettingRow icon="dollar" title={formatMoney(billing.totalPaid)} body="Total paid · lifetime subscription payments" />
            <SettingRow
              icon="calendar"
              i={2}
              title={billingIsCancelled ? formatDateTime(billing.cancelledAt) : billing.nextBillingDate ? formatDateTime(billing.nextBillingDate) : "Not scheduled"}
              body={billingIsCancelled ? "Cancelled on" : "Next billing date"}
            />
            <SettingRow icon="clock" i={3} title={billing.subscribedSince ? formatDateTime(billing.subscribedSince) : "Not started"} body="Subscribed since" />
            <div className="st-actions rv" style={{ "--i": 4 }}>
              {billingIsCancelled ? (
                <button type="button" className="btn soft sm" onClick={handleReactivateBilling} disabled={!canManageSubscription || savingSection === "billing-reactivate"}>
                  <Icon name="refresh" size={14} className={savingSection === "billing-reactivate" ? "spin" : undefined} />
                  {savingSection === "billing-reactivate" ? "Reactivating…" : "Reactivate"}
                </button>
              ) : (
                <button type="button" className="btn danger sm" onClick={() => setCancelConfirmOpen(true)} disabled={!canManageSubscription || savingSection === "billing-cancel"}>
                  <Icon name="close" size={14} />
                  {savingSection === "billing-cancel" ? "Cancelling…" : "Cancel renewal"}
                </button>
              )}
            </div>
          </Card>
        </div>

        <Card className="st-card" d={280}>
          <CardHead title="Usage" sub="Current workspace usage against your plan allowances" />
          <div className="st-meters">
            {meters.map((meter, index) => {
              const over = meter.max !== null && meter.used > meter.max;
              const percent = meter.max === null ? Math.min(meter.percent, 100) : Math.min(100, meter.percent);
              return (
                <div key={meter.label} className={cx("st-meter rv", over && "over")} style={{ "--i": index + 1 }}>
                  <div className="st-meter-top">
                    <span className="st-row-ic">
                      <Icon name={meter.icon} size={16} />
                    </span>
                    <strong>{meter.label}</strong>
                    <span className="st-meter-val">
                      {meter.format(meter.used)} / {meter.max === null ? "∞" : meter.format(meter.max)}
                    </span>
                  </div>
                  <Progress value={percent} color={over || percent > 90 ? "var(--red)" : percent > 70 ? "var(--amber)" : "var(--accent)"} />
                  {over ? (
                    <button type="button" className="st-over" onClick={() => setPlanModalOpen(true)}>
                      Over your plan limit — change plan <Icon name="arrowRight" size={13} />
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        </Card>

        <Card className="st-card" d={360}>
          <CardHead title="Invoices" sub="Recent subscription billing records for this workspace" />
          {loadFailed.invoices && !billingInvoices.length ? (
            <p className="muted st-none">
              Invoices could not be loaded.{" "}
              <button type="button" className="link-btn" onClick={retryFailedLoads} disabled={retrying}>Try again</button>
            </p>
          ) : billingInvoices.length ? (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Invoice</th>
                    <th>Date</th>
                    <th>Amount</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {billingInvoices.map((invoice, index) => (
                    <tr key={invoice.id} style={{ "--i": index }}>
                      <td>
                        <span className="st-inv">
                          <span className="st-row-ic">
                            <Icon name="receipt" size={16} />
                          </span>
                          <b>{invoice.label}</b>
                        </span>
                      </td>
                      <td>{invoice.status === "PAID" ? `Paid on ${formatDateTime(invoice.billedAt)}` : `Due ${formatDateTime(invoice.dueAt)}`}</td>
                      <td>
                        <b>{formatMoney(invoice.amount)}</b>
                      </td>
                      <td>
                        <Chip tone={invoice.status === "PAID" ? "green" : "amber"} dot className="sm">
                          {invoice.status === "PAID" ? "Paid" : "Upcoming"}
                        </Chip>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted st-none">No billing invoices are available yet for this workspace.</p>
          )}
        </Card>
      </>
    );
  };

  /* ---------------- Email ---------------- */
  const renderEmail = () => {
    if (!emailSettings) return unavailableCard(["email"], "email configuration");
    const signatureAssets = [
      { kind: "logo" as const, label: "Logo", description: "Brand mark shown above your signature.", url: emailSettings.smtp.signatureLogoUrl, inputRef: signatureLogoInputRef, icon: "image" },
      { kind: "signature" as const, label: "Signature", description: "Uploaded handwritten or designed sign-off.", url: emailSettings.smtp.signatureImageUrl, inputRef: signatureImageInputRef, icon: "pencil" },
    ];
    const smtp = emailSettings.smtp;
    const imap = emailSettings.imap;
    return (
      <>
        <Card className="st-card" d={120}>
          <CardHead
            title="Personal mailbox"
            sub="The SMTP and IMAP settings below are tied to your user account. Zodo Mail, lead/client quick-send, and test email all use this same mailbox."
          />
          <SettingRow
            icon="mail"
            title={emailSettings.mailboxAddress || "No personal mailbox is connected yet"}
            body={emailSettings.mailboxAddress ? "Your personal mailbox powers all email actions" : "Add your SMTP and IMAP details below to connect one."}
          >
            <span className="st-chips">
              <StatusLine ok={smtp.configured} okText="SMTP ready" badText="SMTP incomplete" />
              <StatusLine ok={imap.configured} okText="IMAP ready" badText="IMAP incomplete" />
            </span>
          </SettingRow>
        </Card>

        <Card className="st-card" d={200}>
          <CardHead title="Personal SMTP configuration" sub="Use your own mailbox for Zodo Mail sends, lead/client quick-send, and test email delivery.">
            <StatusLine ok={smtp.configured} okText="SMTP configured for your account" badText="SMTP incomplete for your account" />
          </CardHead>
          <fieldset className="st-fieldset" disabled={!canManageEmailSettings}>
            <div className="form st-fields rv" style={{ "--i": 1 }}>
              <div className="field-row">
                <Field label={<RequiredLabel>SMTP host</RequiredLabel>} hint={smtpDirty && smtpErrors.host ? "Enter the SMTP server, e.g. smtp.gmail.com" : null}>
                  <input className={cx("input", smtpDirty && smtpErrors.host && "invalid")} value={smtp.host} onChange={(event) => setEmailSettings({ ...emailSettings, smtp: { ...smtp, host: event.target.value } })} />
                </Field>
                <Field label={<RequiredLabel>Port</RequiredLabel>} hint={smtpDirty && smtpErrors.port ? "1 to 65535 (usually 465 or 587)" : null}>
                  <NumberInput
                    value={smtp.port}
                    min={1}
                    max={65535}
                    invalid={smtpDirty && smtpErrors.port}
                    label="SMTP port"
                    onChange={(port) => setEmailSettings({ ...emailSettings, smtp: { ...smtp, port, encryption: normalizeSmtpEncryptionForPort(port, smtp.encryption) } })}
                  />
                </Field>
              </div>
              <div className="field-row">
                <Field label={<RequiredLabel>Username</RequiredLabel>} hint={smtpDirty && smtpErrors.username ? "Enter the mailbox username" : null}>
                  <input className={cx("input", smtpDirty && smtpErrors.username && "invalid")} value={smtp.username} onChange={(event) => setEmailSettings({ ...emailSettings, smtp: { ...smtp, username: event.target.value } })} />
                </Field>
                <Field label="Password">
                  <input className="input" type="password" value={smtp.passwordMasked} onChange={(event) => setEmailSettings({ ...emailSettings, smtp: { ...smtp, passwordMasked: event.target.value } })} />
                </Field>
              </div>
              <div className="field-row">
                <Field label="Encryption">
                  <Select
                    block
                    label="SMTP encryption"
                    value={smtp.encryption}
                    options={strOptions(emailEncryptions)}
                    onChange={(encryption: EmailSettings["smtp"]["encryption"]) =>
                      setEmailSettings({ ...emailSettings, smtp: { ...smtp, encryption, port: getSmtpPortForEncryption(encryption, smtp.port) } })
                    }
                  />
                </Field>
                <Field label="Sender name">
                  <input className="input" value={smtp.senderName} onChange={(event) => setEmailSettings({ ...emailSettings, smtp: { ...smtp, senderName: event.target.value } })} />
                </Field>
              </div>
              <div className="field-row">
                <Field label="Sender email" hint={smtpErrors.senderEmail ? "Enter a valid email address" : null}>
                  <input className={cx("input", smtpErrors.senderEmail && "invalid")} type="email" value={smtp.senderEmail} onChange={(event) => setEmailSettings({ ...emailSettings, smtp: { ...smtp, senderEmail: event.target.value } })} />
                </Field>
                <span />
              </div>
              <Field label="Signature text" hint="Stored with your mailbox profile for future personal email defaults.">
                <textarea className="input" value={smtp.signature} onChange={(event) => setEmailSettings({ ...emailSettings, smtp: { ...smtp, signature: event.target.value } })} />
              </Field>
              <div className="field">
                <span className="field-label">Signature images</span>
                <small className="field-hint">Add a logo and handwritten signature. SVG, PNG, JPG, and JPEG files up to 2MB are supported.</small>
                <div className="st-sig">
                  {signatureAssets.map((asset) => {
                    const isUploading = savingSection === `signature-${asset.kind}`;
                    return (
                      <div key={asset.kind} className="st-sig-card">
                        <span className="st-sig-prev">
                          {asset.url ? <img src={asset.url} alt={`${asset.label} preview`} /> : <Icon name={asset.icon} size={26} />}
                        </span>
                        <span className="st-sig-txt">
                          <strong>{asset.label}</strong>
                          <small>{asset.description}</small>
                          <span className="st-sig-actions">
                            <button type="button" className="btn soft sm" disabled={isUploading} onClick={() => asset.inputRef.current?.click()}>
                              <Icon name={isUploading ? "refresh" : "upload"} size={14} className={isUploading ? "spin" : undefined} />
                              {asset.url ? "Replace" : "Upload"}
                            </button>
                            {asset.url ? (
                              <button type="button" className="btn ghost sm" disabled={isUploading} onClick={() => void handleRemoveSignatureAsset(asset.kind)}>
                                <Icon name="trash" size={14} /> Remove
                              </button>
                            ) : null}
                          </span>
                        </span>
                        <input
                          ref={asset.inputRef}
                          type="file"
                          hidden
                          accept=".svg,.png,.jpg,.jpeg,image/svg+xml,image/png,image/jpeg"
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) void handleUploadSignatureAsset(asset.kind, file);
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
              <p className="st-note blue">
                <Icon name="info" size={15} />
                Use port 465 with SSL/TLS, or port 587 with STARTTLS. Gmail needs an App Password, Microsoft 365 needs SMTP AUTH enabled, and some providers block SMTP from VPS servers until the server IP is allowed.
              </p>
              <p className="st-note amber">
                <Icon name="shield" size={15} />
                For reliable inbox delivery, the authenticated SMTP username is used as the From address. A different Sender email is used as Reply-To. Configure SPF, DKIM, and DMARC for your sending domain to reduce spam placement.
              </p>
              <div className="st-actions">
                {smtpDirty ? <Chip tone="amber" dot className="sm">Unsaved changes</Chip> : null}
                <SaveButton onClick={handleSaveSmtp} loading={savingSection === "smtp"} disabled={!smtpDirty || !smtpValid} />
              </div>
            </div>
          </fieldset>
        </Card>

        <Card className="st-card" d={280}>
          <CardHead title="Personal IMAP configuration" sub="Connect your mailbox for Zodo Mail inbox sync. Each user must connect their own mailbox.">
            <StatusLine ok={imap.configured} okText="IMAP configured for your account" badText="IMAP incomplete for your account" />
          </CardHead>
          <fieldset className="st-fieldset" disabled={!canManageEmailSettings}>
            <div className="form st-fields rv" style={{ "--i": 1 }}>
              <div className="field-row">
                <Field label={<RequiredLabel>IMAP host</RequiredLabel>} hint={imapDirty && imapErrors.host ? "Enter the IMAP server, e.g. imap.gmail.com" : null}>
                  <input className={cx("input", imapDirty && imapErrors.host && "invalid")} value={imap.host} onChange={(event) => setEmailSettings({ ...emailSettings, imap: { ...imap, host: event.target.value } })} />
                </Field>
                <Field label={<RequiredLabel>Port</RequiredLabel>} hint={imapDirty && imapErrors.port ? "1 to 65535 (usually 993)" : null}>
                  <NumberInput
                    value={imap.port}
                    min={1}
                    max={65535}
                    invalid={imapDirty && imapErrors.port}
                    label="IMAP port"
                    onChange={(port) => setEmailSettings({ ...emailSettings, imap: { ...imap, port, encryption: normalizeImapEncryptionForPort(port, imap.encryption) } })}
                  />
                </Field>
              </div>
              <div className="field-row">
                <Field label={<RequiredLabel>Username</RequiredLabel>} hint={imapDirty && imapErrors.username ? "Enter the mailbox username" : null}>
                  <input className={cx("input", imapDirty && imapErrors.username && "invalid")} value={imap.username} onChange={(event) => setEmailSettings({ ...emailSettings, imap: { ...imap, username: event.target.value } })} />
                </Field>
                <Field label="Password">
                  <input className="input" type="password" value={imap.passwordMasked} onChange={(event) => setEmailSettings({ ...emailSettings, imap: { ...imap, passwordMasked: event.target.value } })} />
                </Field>
              </div>
              <div className="field-row">
                <Field label="Encryption">
                  <Select
                    block
                    label="IMAP encryption"
                    value={imap.encryption}
                    options={strOptions(emailEncryptions)}
                    onChange={(encryption: EmailSettings["imap"]["encryption"]) =>
                      setEmailSettings({ ...emailSettings, imap: { ...imap, encryption, port: getImapPortForEncryption(encryption, imap.port) } })
                    }
                  />
                </Field>
                <span />
              </div>
              <div className="st-actions">
                {imapDirty ? <Chip tone="amber" dot className="sm">Unsaved changes</Chip> : null}
                <SaveButton onClick={handleSaveImap} loading={savingSection === "imap"} disabled={!imapDirty || !imapValid} />
              </div>
            </div>
          </fieldset>
        </Card>

        <Card className="st-card" d={360}>
          <CardHead title="Test email & templates" sub="Verify your own mailbox delivery and manage workspace email templates." />
          <div className="st-mail-split">
            <div className="st-mail-side rv" style={{ "--i": 1 }}>
              <fieldset className="st-fieldset" disabled={!canManageEmailSettings}>
                <div className="form">
                  <Field label="Send a test email">
                    <input className="input" type="email" value={testEmailAddress} onChange={(event) => setTestEmailAddress(event.target.value)} />
                  </Field>
                  <button type="button" className="btn soft block" onClick={handleSendTestEmail} disabled={savingSection === "test-email"}>
                    <Icon name={savingSection === "test-email" ? "refresh" : "send"} size={15} className={savingSection === "test-email" ? "spin" : undefined} />
                    {savingSection === "test-email" ? "Sending…" : "Send test email"}
                  </button>
                </div>
              </fieldset>
              <span className="field-label st-tpl-label">Templates</span>
              <div className="st-tpl-list">
                {emailSettings.templates.map((template) => (
                  <button
                    key={template.id}
                    type="button"
                    className={cx("st-tpl-item", selectedTemplateId === template.id && "on")}
                    onClick={() => setSelectedTemplateId(template.id)}
                  >
                    <strong>
                      {template.name}
                      {dirtyTemplateIds.has(template.id) ? <em className="st-you">Unsaved</em> : null}
                    </strong>
                    <small>{template.subject}</small>
                  </button>
                ))}
              </div>
            </div>
            {selectedTemplate ? (
              <fieldset className="st-fieldset" disabled={!canManageEmailSettings}>
                <div className="form rv" style={{ "--i": 2 }}>
                  <Field label={<RequiredLabel>Subject</RequiredLabel>} hint={!selectedTemplate.subject.trim() ? "A subject is required" : null}>
                    <input className={cx("input", !selectedTemplate.subject.trim() && "invalid")} value={selectedTemplate.subject} onChange={(event) => updateTemplate({ subject: event.target.value })} />
                  </Field>
                  <Field label="HTML body">
                    <textarea className="input st-tall" value={selectedTemplate.bodyHtml} onChange={(event) => updateTemplate({ bodyHtml: event.target.value })} />
                  </Field>
                  <Field label="Plain text body">
                    <textarea className="input st-tall" value={selectedTemplate.bodyText} onChange={(event) => updateTemplate({ bodyText: event.target.value })} />
                  </Field>
                  <div className="st-actions">
                    {dirtyTemplateIds.size > 1 ? (
                      <small className="muted">Other templates also have unsaved edits. Select each one to save it.</small>
                    ) : null}
                    <SaveButton onClick={handleSaveTemplate} loading={savingSection === "template"} label="Save template" disabled={!selectedTemplateDirty || !selectedTemplate.subject.trim()} />
                  </div>
                </div>
              </fieldset>
            ) : (
              <p className="muted st-none">Pick a template to edit it.</p>
            )}
          </div>
        </Card>
      </>
    );
  };

  /* ---------------- Security ---------------- */
  const renderSecurity = () =>
    security ? (
      <>
        <Card className="st-card" d={120}>
          <CardHead title="Security policy" sub="Set the authentication requirements and access guardrails for this workspace." />
          <fieldset className="st-fieldset" disabled={!canUpdateSettings}>
            <SettingRow icon="shield" title="Require two-factor authentication" body="Owners and admins can require 2FA for every member.">
              <Toggle on={security.enforce2FA} label="Require two-factor authentication" onChange={(next: boolean) => setSecurity({ ...security, enforce2FA: next })} />
            </SettingRow>
            <div className="form st-fields rv" style={{ "--i": 2 }}>
              <div className="field-row">
                <Field label="Password minimum length" hint={`${PASSWORD_MIN.min} to ${PASSWORD_MIN.max} characters`}>
                  <NumberInput
                    value={security.passwordMinLength}
                    min={PASSWORD_MIN.min}
                    max={PASSWORD_MIN.max}
                    invalid={!passwordMinOk}
                    label="Password minimum length"
                    onChange={(passwordMinLength) => setSecurity({ ...security, passwordMinLength })}
                  />
                </Field>
                <Field label="Session timeout (minutes)" hint={`${SESSION_TIMEOUT.min} to ${SESSION_TIMEOUT.max} minutes`}>
                  <NumberInput
                    value={security.sessionTimeoutMinutes}
                    min={SESSION_TIMEOUT.min}
                    max={SESSION_TIMEOUT.max}
                    invalid={!sessionTimeoutOk}
                    label="Session timeout in minutes"
                    onChange={(sessionTimeoutMinutes) => setSecurity({ ...security, sessionTimeoutMinutes })}
                  />
                </Field>
              </div>
              <Field
                label="IP whitelist"
                hint={
                  invalidIps.length
                    ? `Not a valid IP address: ${invalidIps.join(", ")}. Use exact addresses such as 203.0.113.10; ranges are not supported.`
                    : "One exact IP address per line (IPv4 or IPv6). Leave empty to allow all. Saving a list blocks every other address, including yours."
                }
              >
                <IpWhitelistInput
                  value={security.ipWhitelist}
                  invalid={invalidIps.length > 0}
                  onChange={(ipWhitelist) => setSecurity({ ...security, ipWhitelist })}
                />
              </Field>
              <div className="st-actions">
                {securityDirty ? <Chip tone="amber" dot className="sm">Unsaved changes</Chip> : null}
                <SaveButton onClick={handleSaveSecurity} loading={savingSection === "security"} disabled={!securityValid} />
              </div>
            </div>
          </fieldset>
        </Card>

        <Card className="st-card" d={200}>
          <CardHead title="Active sessions" sub="Current active sessions for your account." />
          {loadFailed.sessions && !sessions.length ? (
            <p className="muted st-none">
              Active sessions could not be loaded.{" "}
              <button type="button" className="link-btn" onClick={retryFailedLoads} disabled={retrying}>Try again</button>
            </p>
          ) : sessions.length ? (
            sessions.map((session, index) => (
              <SettingRow
                key={session.id}
                icon="monitor"
                i={index + 1}
                title={
                  <>
                    {session.device}
                    {session.current ? <em className="st-you">Current</em> : null}
                  </>
                }
                body={`${session.browser} · ${session.ip} · ${session.location} · Last active ${formatDateTime(session.lastActive)}`}
              >
                <button type="button" className="btn soft sm" disabled={session.current || !canUpdateSettings} onClick={() => void handleRevokeSession(session.id)}>
                  Revoke
                </button>
              </SettingRow>
            ))
          ) : (
            <p className="muted st-none">No active sessions were found.</p>
          )}
        </Card>

        {canViewAudit ? (
          <Card className="st-card" d={280}>
            <CardHead title="Audit log" sub="Recent profile, security, export, and access events for this workspace.">
              {canExportAudit ? (
                <button type="button" className="btn outline sm" onClick={handleExportAudit}>
                  <Icon name="download" size={14} /> Export CSV
                </button>
              ) : null}
            </CardHead>
            {loadFailed.audit && !auditLogs.length ? (
              <p className="muted st-none">
                The audit log could not be loaded.{" "}
                <button type="button" className="link-btn" onClick={retryFailedLoads} disabled={retrying}>Try again</button>
              </p>
            ) : auditLogs.length ? (
              <div className="table-wrap">
                <table className="table st-audit">
                  <thead>
                    <tr>
                      <th>Event</th>
                      <th>User</th>
                      <th>IP</th>
                      <th>When</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLogs.map((log, index) => (
                      <tr key={log.id} style={{ "--i": index }}>
                        <td>
                          <span className="st-audit-ev">
                            <b>{log.description}</b>
                            <small>
                              {log.module} · {log.action}
                            </small>
                          </span>
                        </td>
                        <td>{log.user ? `${log.user.firstName} ${log.user.lastName}` : "System"}</td>
                        <td>{log.ipAddress || "Unknown"}</td>
                        <td>{formatDateTime(log.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted st-none">No audit events have been recorded yet.</p>
            )}
          </Card>
        ) : (
          <AccessDeniedCard label="audit logs" />
        )}
      </>
    ) : (
      unavailableCard(["security"], "security settings")
    );

  /* ---------------- Notifications ---------------- */
  const renderNotifications = () =>
    notifications ? (
      <>
      <Card className="st-card" d={120}>
        <CardHead
          title="Notifications"
          sub={notificationsDirty ? "Toggles change only after you save" : `${notificationsOn} of ${notificationItems.length} alerts on`}
        >
          {notificationsDirty ? <Chip tone="amber" dot className="sm">Unsaved changes</Chip> : null}
        </CardHead>
        <fieldset className="st-fieldset" disabled={!canManageNotifications}>
          <div className="st-groups">
            {notificationGroups.map((group, groupIndex) => (
              <section key={group.id} className="st-group rv" style={{ "--i": groupIndex + 1 }}>
                <h5>
                  <Icon name={group.icon} size={16} /> {group.title}
                </h5>
                {group.items.map((item) => (
                  <SettingRow key={item.key} slim title={item.label} body={item.description}>
                    <Toggle on={Boolean(notifications[item.key])} label={item.label} onChange={(next: boolean) => void toggleNotification(item.key, next)} />
                  </SettingRow>
                ))}
              </section>
            ))}
          </div>
          {canManageNotifications ? (
            <div className="st-actions">
              <button type="button" className="btn ghost" disabled={!notificationsDirty} onClick={() => notificationsBase && setNotifications(notificationsBase)}>
                Reset
              </button>
              <SaveButton onClick={() => void handleSaveNotifications()} loading={savingSection === "notifications"} disabled={!notificationsDirty} />
            </div>
          ) : null}
        </fieldset>
      </Card>
      <Card className="st-card" d={200}>
        <CardHead title="Quiet hours" sub="Hold back desktop notifications on this device while you’re off the clock" />
        <div className="st-row rv" style={{ "--i": 1 }}>
          <span className="st-row-ic">
            <Icon name="moon" size={18} />
          </span>
          <div>
            <strong>Do not disturb</strong>
            <small>{prefs.quiet === "off" ? "Notifications arrive any time." : "Alerts still land in the bell; they just don’t pop up."}</small>
          </div>
          <Select value={prefs.quiet} onChange={(quiet: AppearancePrefs["quiet"]) => updatePrefs({ quiet })} align="end" label="Quiet hours" options={QUIET_HOURS} />
        </div>
      </Card>
      </>
    ) : (
      unavailableCard(["notifications"], "notification settings")
    );

  /* ---------------- Team ---------------- */
  const renderTeam = () => {
    if (!canViewUsers && !canInviteUsers) return <AccessDeniedCard label="team management" />;
    const seats = billing?.usage.users;
    return (
      <>
        <Card className="st-card" d={120}>
          <CardHead title="Team members" sub={canViewUsers ? `${teamMembers.length} ${teamMembers.length === 1 ? "person" : "people"} in your workspace` : "Invite new members and assign their role"}>
            {canInviteUsers ? (
              <button type="button" className="btn accent sm" onClick={() => setInviteOpen(true)}>
                <Icon name="userPlus" size={15} /> Invite
              </button>
            ) : null}
          </CardHead>
          {!canViewUsers ? (
            <p className="muted st-none">Your role can invite members but cannot view the team directory.</p>
          ) : loadFailed.team && teamMembers.length === 0 ? (
            <p className="muted st-none">
              The team list could not be loaded.{" "}
              <button type="button" className="link-btn" onClick={retryFailedLoads} disabled={retrying}>Try again</button>
            </p>
          ) : teamMembers.length === 0 ? (
            <p className="muted st-none">No workspace members were found.</p>
          ) : (
            <div className="table-wrap">
              <table className="table st-team">
                <thead>
                  <tr>
                    <th>Member</th>
                    <th>Role</th>
                    <th>Last login</th>
                    <th>Status</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {teamMembers.map((member, index) => {
                    const name = member.fullName || member.email;
                    const status = member.membershipStatus;
                    const self = isSelf(member);
                    const owner = isOwner(member);
                    return (
                      <tr key={member.id} style={{ "--i": index }}>
                        <td>
                          <span className="person">
                            <Avatar name={name} hue={hueFrom(name)} size={36} />
                            <span>
                              <strong>
                                {name}
                                {self ? <em className="st-you">You</em> : null}
                              </strong>
                              <small>{member.email}</small>
                            </span>
                          </span>
                        </td>
                        <td>
                          {canChangeUserRoles && !self ? (
                            <Select
                              className="st-role"
                              label={`Role for ${name}`}
                              value={member.role?.id || ""}
                              options={member.role ? roleOptions : [{ value: "", label: "Unassigned" }, ...roleOptions]}
                              onChange={(roleId: string) => {
                                if (roleId && roleId !== member.role?.id) void handleRoleChange(member, roleId);
                              }}
                            />
                          ) : (
                            <span title={self && canChangeUserRoles ? "You can't change your own role. Ask another owner or admin." : undefined}>
                              <Chip tone="accent">
                                <Icon name="shield" size={12} /> {member.role?.name || "Unassigned"}
                              </Chip>
                            </span>
                          )}
                        </td>
                        <td>{formatDateTime(member.lastLoginAt)}</td>
                        <td>
                          <Chip tone={status === "active" ? "green" : status === "invited" ? "amber" : "red"} dot className="sm">
                            {status.charAt(0).toUpperCase() + status.slice(1)}
                          </Chip>
                        </td>
                        <td className="st-td-act">
                          {/* You can't remove yourself or the workspace owner from here. */}
                          {canDeleteUsers && !self && !owner ? (
                            <button type="button" className="icon-btn sm st-del" onClick={() => setRemoveTarget({ id: member.id, name, invite: false })} aria-label={`Remove ${name}`} data-tip="Remove">
                              <Icon name="trash" size={16} />
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {canViewUsers ? (
          <div className="st-two">
            {seats ? (
              <Card className="st-card" d={200}>
                <CardHead title="Seats" sub={`Users included in your ${billing?.name ?? ""} plan`} />
                <div className="st-seats rv" style={{ "--i": 1 }}>
                  <Ring value={seats.limit ? Math.min(1, seats.used / seats.limit) : 0} size={86} stroke={9}>
                    <strong>
                      <CountUp value={seats.used} />
                      <small>/{seats.limit === null ? "∞" : seats.limit}</small>
                    </strong>
                  </Ring>
                  <p>
                    {seats.limit === null ? (
                      <>
                        <b>Unlimited seats</b> on your plan.
                      </>
                    ) : (
                      <>
                        <b>
                          {Math.max(0, seats.limit - seats.used)} seat{seats.limit - seats.used === 1 ? "" : "s"}
                        </b>{" "}
                        left on your plan. Invited members count once they join.
                      </>
                    )}
                  </p>
                </div>
              </Card>
            ) : null}
            <Card className="st-card" d={280}>
              <CardHead title="Pending invites" sub={pendingMembers.length ? `${pendingMembers.length} waiting to join` : "Everyone has joined"} />
              {pendingMembers.length ? (
                <ul className="st-invites">
                  {pendingMembers.map((member, index) => (
                    <li key={member.id} className="rv" style={{ "--i": index + 1 }}>
                      <span className="st-row-ic">
                        <Icon name="mail" size={16} />
                      </span>
                      <span>
                        <strong>{member.email}</strong>
                        <small>{member.role?.name || "No role"}</small>
                      </span>
                      {canDeleteUsers ? (
                        <button type="button" className="link-btn st-revoke" onClick={() => setRemoveTarget({ id: member.id, name: member.email, invite: true })}>
                          Revoke
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted st-none">No pending invites.</p>
              )}
            </Card>
          </div>
        ) : null}
      </>
    );
  };

  const panels: Record<SettingsTab, () => ReactNode> = {
    profile: renderProfile,
    appearance: renderAppearance,
    general: renderGeneral,
    company: renderCompany,
    billing: renderBilling,
    email: renderEmail,
    security: renderSecurity,
    notifications: renderNotifications,
    team: renderTeam,
    channels: () => <ChannelsAiPage />,
  };

  const navItems = [
    ...settingsTabs.filter((tab) => tabAllowed[tab.id]).map((tab) => ({ ...tab, path: reverseRouteMap[tab.id] })),
    ...(canViewSettings || canManageEmailSettings ? externalTabs : []),
  ];

  return (
    <div className="pl-tpl">
      <div className="st-page">
        <PageHead eyebrow="Workspace" title="Settings" sub="Manage workspace preferences, billing, email, security, and team operations." />

        <div className="st-mobile-tabs rv" style={{ "--i": 0 }}>
          <Segmented
            size="sm"
            label="Settings section"
            items={navItems.map((tab) => ({ value: tab.id, label: tab.label, icon: tab.icon }))}
            value={activeTab}
            onChange={(id: string) => {
              const item = navItems.find((tab) => tab.id === id);
              if (!item || item.id === activeTab) return;
              if (item.id in reverseRouteMap) navigateToTab(item.id as SettingsTab);
              else void leaveSettings(item.path);
            }}
          />
        </div>

        <div className="st-layout">
          <Card as="nav" className="st-nav" d={60} aria-label="Settings sections">
            <div className="st-tabs" ref={tabList}>
              <span className="st-ind" ref={tabIndicator} />
              {navItems.map((tab, index) => {
                const internal = tab.id in reverseRouteMap;
                const on = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    data-tab={tab.id}
                    className={cx("st-tab rv", on && "on")}
                    style={{ "--i": index }}
                    onClick={() => (internal ? navigateToTab(tab.id as SettingsTab) : void leaveSettings(tab.path))}
                    aria-current={on ? "page" : undefined}
                    title={`${tab.label}: ${tab.description}`}
                  >
                    <span className="st-tab-ic">
                      <Icon name={tab.icon} size={18} />
                    </span>
                    <span className="st-tab-txt">
                      <strong>{tab.label}</strong>
                      <small>{tab.description}</small>
                    </span>
                    {tab.id === "billing" && billing && !billingActive ? <em className="st-tab-badge">{formatBillingStatus(billing.status)}</em> : null}
                    {!internal ? <Icon name="arrowUpRight" size={15} className="st-tab-out" /> : null}
                  </button>
                );
              })}
            </div>
            <button type="button" className="st-help rv" style={{ "--i": navItems.length }} onClick={() => void leaveSettings("/help")}>
              <Icon name="help" size={18} />
              <span>
                <strong>Need a hand?</strong>
                <small>Open the help center</small>
              </span>
            </button>
          </Card>

          <div key={activeTab} className="st-panel">
            {isLoading && activeTab !== "profile" ? (
              <Card className="st-card" d={120}>
                <Empty icon="refresh" title="Loading workspace settings…" body={activeTabItem?.description} />
              </Card>
            ) : (
              panels[activeTab]()
            )}
          </div>
        </div>
      </div>

      <Modal
        open={Boolean(tempPassword)}
        onClose={() => {
          setTempPassword(null);
          setTempPasswordCopied(false);
        }}
        title="User invited"
        sub={tempPassword ? `No invitation email was sent to ${tempPassword.email}.` : undefined}
        icon="users"
        footer={
          <button
            type="button"
            className="btn accent"
            onClick={() => {
              setTempPassword(null);
              setTempPasswordCopied(false);
            }}
          >
            Done
          </button>
        }
      >
        {tempPassword?.password ? (
          <div className="form">
            <p className="muted">Share this temporary password with them securely. It is shown only once, so copy it before you close this window.</p>
            <div className="st-row" style={{ gap: 10 }}>
              <input className="input" readOnly value={tempPassword.password} aria-label="Temporary password" onFocus={(event) => event.currentTarget.select()} />
              <button
                type="button"
                className="btn soft"
                onClick={() => {
                  const fallback = () => {
                    // Clipboard API unavailable or refused: copy from the visible field instead.
                    const field = document.querySelector<HTMLInputElement>('input[aria-label="Temporary password"]');
                    field?.select();
                    setTempPasswordCopied(Boolean(field) && document.execCommand("copy"));
                  };
                  if (navigator.clipboard?.writeText) {
                    navigator.clipboard.writeText(tempPassword.password).then(() => setTempPasswordCopied(true), fallback);
                  } else {
                    fallback();
                  }
                }}
              >
                <Icon name={tempPasswordCopied ? "check" : "copy"} size={15} /> {tempPasswordCopied ? "Copied" : "Copy"}
              </button>
            </div>
          </div>
        ) : (
          <p className="muted">The server did not return a temporary password. Ask them to use “Forgot password” on the sign-in page.</p>
        )}
      </Modal>

      <Modal
        open={logoutOpen}
        onClose={() => setLogoutOpen(false)}
        title="Log out?"
        sub="You’ll need to sign in again to get back to your workspace."
        icon="logout"
        footer={
          <>
            <button type="button" className="btn ghost" onClick={() => setLogoutOpen(false)}>
              Stay signed in
            </button>
            <button type="button" className="btn accent" onClick={() => void handleLogout()} disabled={loggingOut}>
              <Icon name={loggingOut ? "refresh" : "logout"} size={15} className={loggingOut ? "spin" : undefined} /> Log out
            </button>
          </>
        }
      />

      {billing ? (
        <Modal
          open={planModalOpen}
          onClose={() => setPlanModalOpen(false)}
          title="Your plan"
          sub="Pick the plan that fits your team. Changes apply to this workspace."
          icon="crown"
          width={860}
          className="upgrade"
        >
          <div className="up-cycle">
            <Segmented
              className="round"
              label="Billing cycle"
              items={[
                { value: "MONTHLY", label: "Monthly" },
                { value: "YEARLY", label: "Yearly" },
              ]}
              value={billingCycleValue}
              onChange={setCycle}
            />
            {yearlySaving > 0 ? <span className="chip green">Save {yearlySaving}% yearly</span> : null}
          </div>
          <div className="plans">
            {billing.availablePlans.map((plan, index) => {
              const price = billingCycleValue === "YEARLY" ? plan.yearlyRate : plan.monthlyRate;
              const isCurrent = billing.key === plan.key && billing.billingCycle === billingCycleValue;
              const isPending = billing.pendingChange?.planType === plan.key && billing.pendingChange.billingCycle === billingCycleValue;
              const selected = (billingDraft?.planType ?? billing.key) === plan.key;
              return (
                <article key={plan.key} className={cx("plan", selected && "best")} style={{ "--i": index }}>
                  {billing.key === plan.key ? <span className="plan-flag">Current</span> : isPending ? <span className="plan-flag">Awaiting payment</span> : null}
                  <h4>{plan.name}</h4>
                  <p className="plan-blurb">{plan.description}</p>
                  <div className="plan-price">
                    <strong>{formatMoney(price)}</strong>
                    <span>{billingCycleValue === "YEARLY" ? "/ year" : "/ month"}</span>
                  </div>
                  <ul>
                    <li>
                      <Icon name="check" size={15} stroke={2.6} />
                      {formatPlanLimit(plan.limits.users)} users
                    </li>
                    <li>
                      <Icon name="check" size={15} stroke={2.6} />
                      {formatPlanLimit(plan.limits.contacts)} contacts
                    </li>
                    <li>
                      <Icon name="check" size={15} stroke={2.6} />
                      {formatPlanLimit(plan.limits.storageBytes, formatBytes)} storage
                    </li>
                    <li>
                      <Icon name="check" size={15} stroke={2.6} />
                      {formatPlanLimit(plan.limits.apiCalls)} API calls
                    </li>
                    {plan.features.map((feature) => (
                      <li key={feature}>
                        <Icon name="check" size={15} stroke={2.6} />
                        {feature}
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    className={cx("btn block", selected ? "accent" : "soft")}
                    disabled={!canManageSubscription || isCurrent || isPending || savingSection === "billing"}
                    onClick={() => {
                      // Ask first: show the new plan, price and cycle before anything is charged.
                      const draft = { planType: plan.key, billingCycle: billingCycleValue };
                      setBillingDraft(draft);
                      setPlanModalOpen(false);
                      setPendingPlan(draft);
                    }}
                  >
                    {savingSection === "billing" && selected ? <Icon name="refresh" size={16} className="spin" /> : null}
                    {isCurrent ? "Current plan" : isPending ? "Awaiting payment" : `Choose ${plan.name}`}
                  </button>
                </article>
              );
            })}
          </div>
        </Modal>
      ) : null}

      {billing && pendingPlan ? (() => {
        const plan = billing.availablePlans.find((item) => item.key === pendingPlan.planType);
        const yearly = pendingPlan.billingCycle === "YEARLY";
        const price = plan ? (yearly ? plan.yearlyRate : plan.monthlyRate) : null;
        const close = () => setPendingPlan(null);
        return (
          <Modal
            open
            onClose={close}
            title="Request a plan change?"
            sub="The new plan becomes active after payment is confirmed."
            icon="crown"
            footer={
              <>
                <button type="button" className="btn ghost" onClick={close}>
                  Keep current plan
                </button>
                <button
                  type="button"
                  className="btn accent"
                  disabled={savingSection === "billing"}
                  onClick={async () => {
                    if (await handleSaveBilling(pendingPlan)) close();
                  }}
                >
                  <Icon name={savingSection === "billing" ? "refresh" : "check"} size={15} className={savingSection === "billing" ? "spin" : undefined} />
                  {savingSection === "billing" ? "Saving…" : "Request change"}
                </button>
              </>
            }
          >
            <div className="form">
              <SettingRow icon="receipt" slim title={`Now: ${billing.name}, ${billing.billingCycle === "YEARLY" ? "billed yearly" : "billed monthly"}`} body={formatMoney(billing.currentRate)} />
              <SettingRow
                icon="crown"
                slim
                title={`New: ${plan?.name ?? pendingPlan.planType}, ${yearly ? "billed yearly" : "billed monthly"}`}
                body={price !== null ? `${formatMoney(price)} ${yearly ? "per year" : "per month"}` : undefined}
              />
              <p className="muted">
                Nothing changes yet. {plan?.name ?? "The new plan"} and its modules become active only after payment for it is confirmed. Until then this workspace keeps {billing.name} and the modules it has now.
              </p>
            </div>
          </Modal>
        );
      })() : null}

      <Modal
        open={cancelConfirmOpen}
        onClose={() => setCancelConfirmOpen(false)}
        title="Cancel renewal?"
        sub="Future subscription renewals for this workspace will stop."
        icon="close"
        footer={
          <>
            <button type="button" className="btn ghost" onClick={() => setCancelConfirmOpen(false)}>
              Keep renewing
            </button>
            <button type="button" className="btn danger" onClick={() => void handleCancelBilling()}>
              Cancel renewal
            </button>
          </>
        }
      >
        <p className="muted">You can reactivate the subscription from Billing &amp; Plans at any time.</p>
      </Modal>

      <Modal
        open={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        title={removeTarget?.invite ? "Revoke invite?" : "Remove team member?"}
        sub={removeTarget ? `${removeTarget.name} will lose access to this workspace.` : undefined}
        icon="trash"
        footer={
          <>
            <button type="button" className="btn ghost" onClick={() => setRemoveTarget(null)}>
              Keep
            </button>
            <button
              type="button"
              className="btn danger"
              onClick={() => {
                const target = removeTarget;
                setRemoveTarget(null);
                if (target) void handleRemoveUser(target.id);
              }}
            >
              {removeTarget?.invite ? "Revoke invite" : "Remove member"}
            </button>
          </>
        }
      />

      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite team member"
        sub="Invite a new member to this workspace and assign their role immediately."
        icon="userPlus"
        width={560}
        footer={
          <>
            <button type="button" className="btn ghost" onClick={() => setInviteOpen(false)}>
              Cancel
            </button>
            <button type="button" className="btn accent" onClick={handleInviteUser} disabled={savingSection === "invite" || !inviteEmailOk || !inviteForm.roleId}>
              <Icon name={savingSection === "invite" ? "refresh" : "userPlus"} size={15} className={savingSection === "invite" ? "spin" : undefined} />
              {savingSection === "invite" ? "Inviting…" : "Invite member"}
            </button>
          </>
        }
      >
        <div className="form">
          <div className="field-row">
            <Field label={<RequiredLabel>Email</RequiredLabel>} hint={inviteForm.email.trim() && !inviteEmailOk ? "Enter a valid email address" : null}>
              <input
                className={cx("input", inviteForm.email.trim() && !inviteEmailOk && "invalid")}
                type="email"
                required
                value={inviteForm.email}
                onChange={(event) => setInviteForm({ ...inviteForm, email: event.target.value })}
                aria-invalid={Boolean(inviteForm.email.trim()) && !inviteEmailOk}
              />
            </Field>
            <Field label={<RequiredLabel>Role</RequiredLabel>}>
              <Select block label="Role" value={inviteForm.roleId} options={roleOptions.length ? roleOptions : [{ value: "", label: "No roles available" }]} onChange={(roleId: string) => setInviteForm({ ...inviteForm, roleId })} />
            </Field>
          </div>
          <div className="field-row">
            <Field label="First name">
              <input className="input" value={inviteForm.firstName} onChange={(event) => setInviteForm({ ...inviteForm, firstName: event.target.value })} />
            </Field>
            <Field label="Last name">
              <input className="input" value={inviteForm.lastName} onChange={(event) => setInviteForm({ ...inviteForm, lastName: event.target.value })} />
            </Field>
          </div>
          <Field label="Phone">
            <input className="input" type="tel" autoComplete="tel" value={inviteForm.phone} onChange={(event) => setInviteForm({ ...inviteForm, phone: event.target.value })} />
          </Field>
        </div>
      </Modal>
    </div>
  );
}

/* The whitelist is edited as free text: the textarea keeps exactly what the
   user typed (new lines, spaces) and only the parsed list goes to settings. */
function parseIpWhitelist(text: string): string[] {
  return text.split("\n").map((value) => value.trim()).filter(Boolean);
}

function IpWhitelistInput({ value, onChange, invalid = false }: { value: string[]; onChange: (next: string[]) => void; invalid?: boolean }) {
  const [draft, setDraft] = useState(() => value.join("\n"));
  const joined = value.join("\n");
  useEffect(() => {
    // Follow outside changes (load, reset) without fighting the user's typing.
    setDraft((current) => (parseIpWhitelist(current).join("\n") === joined ? current : joined));
  }, [joined]);
  return (
    <textarea
      className={cx("input", invalid && "invalid")}
      aria-invalid={invalid}
      rows={4}
      value={draft}
      placeholder={"203.0.113.10\n198.51.100.0"}
      onChange={(event) => {
        setDraft(event.target.value);
        onChange(parseIpWhitelist(event.target.value));
      }}
    />
  );
}

/* A number box that may be empty while the user retypes: it keeps what was typed and only
   reports whole parsed numbers, so clearing it doesn't snap back to a default or to 0.
   An empty box goes back to the saved value when it loses focus. */
function NumberInput({
  value,
  onChange,
  min,
  max,
  invalid = false,
  label,
}: {
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  invalid?: boolean;
  label?: string;
}) {
  const [draft, setDraft] = useState(() => String(value));
  useEffect(() => {
    setDraft((current) => (current.trim() !== "" && Number(current) === value ? current : String(value)));
  }, [value]);
  return (
    <input
      className={cx("input", invalid && "invalid")}
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      step={1}
      value={draft}
      aria-label={label}
      aria-invalid={invalid}
      onChange={(event) => {
        const text = event.target.value;
        setDraft(text);
        if (text.trim() !== "" && Number.isFinite(Number(text))) onChange(Number(text));
      }}
      onBlur={() => {
        if (draft.trim() === "" || !Number.isFinite(Number(draft))) setDraft(String(value));
      }}
    />
  );
}
