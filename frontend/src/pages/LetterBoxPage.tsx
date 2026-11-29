// src/pages/LetterBox.tsx

import React, { useState, useMemo, useEffect, useRef, useCallback } from "react";
// import { Sidebar } from "@/components/Sidebar"; // Removed: global sidebar in App.tsx
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { CrmPageHeaderMeta } from "@/components/crm/CrmPageHeader";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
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
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { NotificationBell } from "@/components/NotificationBell";
import { useToast } from "@/components/ui/use-toast";
import { cn } from "@/lib/utils";
import useIsMobile from "@/hooks/useIsMobile";
import {
  sendEmail as apiSendEmail,
  saveDraft as apiSaveDraft,
  getEmails as apiGetEmails,
  fetchEmailsNow,
  toggleStar as apiToggleStar,
  toggleImportant as apiToggleImportant,
  setEmailLabels as apiSetEmailLabels,
  snoozeEmail as apiSnoozeEmail,
  updateReadStatus as apiUpdateReadStatus,
  moveToFolder as apiMoveToFolder,
  permanentlyDeleteEmail as apiPermanentlyDeleteEmail,
  getEmailLabels as apiGetEmailLabels,
  createEmailLabel as apiCreateEmailLabel,
  getMailAccounts,
  getMailAccountSettings,
  createMailAccount,
  updateMailAccount,
  setDefaultMailAccount,
  disconnectMailAccount,
  downloadEmailAttachment as apiDownloadEmailAttachment,
  type MailboxSettings,
  type MailAccountSummary,
  type UpdateMailboxSettingsPayload,
  type EmailResponse,
} from "@/features/emails/services/emails-service";
import { printEmailDocument } from "@/features/emails/utils/email-print";
import { sanitizeEmailHtmlForDisplay } from "@/features/emails/utils/email-html-sanitizer";
import { useHasPermission } from "@/hooks/usePermissionAccess";
import { isEditableElement } from "@/lib/app-shortcuts";
import "@/styles/sales-mail-workspace.css";
import {
  Bell,
  Search,
  Inbox,
  Send,
  FileText,
  Archive,
  Trash2,
  Edit,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Star,
  StarOff,
  Mail,
  MailOpen,
  MailPlus,
  Reply,
  ReplyAll,
  Forward,
  MoreVertical,
  MoreHorizontal,
  Paperclip,
  Image as ImageIcon,
  Link2,
  Smile,
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  AlignLeft,
  X,
  Check,
  CheckCheck,
  Clock,
  Calendar,
  Tag,
  Tags,
  Flag,
  AlertCircle,
  Circle,
  CircleDot,
  Folder,
  FolderPlus,
  Settings,
  RefreshCw,
  Filter,
  SlidersHorizontal,
  Download,
  Printer,
  ExternalLink,
  Eye,
  EyeOff,
  Volume2,
  VolumeX,
  Users,
  UserPlus,
  AtSign,
  Hash,
  Sparkles,
  Zap,
  ArrowUpRight,
  ArrowLeft,
  CornerUpLeft,
  CornerUpRight,
  Maximize2,
  Minimize2,
  Move,
  type LucideIcon,
} from "lucide-react";

// ============================================
// TYPES
// ============================================

interface Email {
  id: string;
  from: {
    name: string;
    email: string;
    avatar?: string;
  };
  to: {
    name: string;
    email: string;
  }[];
  cc?: {
    name: string;
    email: string;
  }[];
  bcc?: {
    name: string;
    email: string;
  }[];
  subject: string;
  preview: string;
  body: string;
  date: string;
  time: string;
  sortAt?: number;
  read: boolean;
  firstOpenedAt?: string | null;
  starred: boolean;
  important: boolean;
  hasAttachments: boolean;
  attachments?: Attachment[];
  labels: string[];
  folder: string;
  snoozedUntil?: string | null;
  threadId?: string;
  replyTo?: string;
}

interface Attachment {
  id: string;
  name: string;
  size: string;
  type: string;
}

interface Folder {
  id: string;
  name: string;
  icon: LucideIcon;
  count: number;
  color?: string;
}

interface EmailLabel {
  id: string;
  name: string;
  color: string;
}

// ============================================
// DUMMY DATA
// ============================================

const folders: Folder[] = [
  { id: "inbox", name: "Inbox", icon: Inbox, count: 24 },
  { id: "starred", name: "Starred", icon: Star, count: 8 },
  { id: "important", name: "Important", icon: Flag, count: 5 },
  { id: "sent", name: "Sent", icon: Send, count: 0 },
  { id: "drafts", name: "Drafts", icon: FileText, count: 3 },
  { id: "archive", name: "Archive", icon: Archive, count: 0 },
  { id: "spam", name: "Spam", icon: AlertCircle, count: 2 },
  { id: "trash", name: "Trash", icon: Trash2, count: 0 },
];

const DEFAULT_EMAIL_LABELS: EmailLabel[] = [
  { id: "work", name: "Work", color: "hsl(var(--info))" },
  { id: "personal", name: "Personal", color: "hsl(var(--primary))" },
  { id: "clients", name: "Clients", color: "hsl(var(--primary))" },
  { id: "finance", name: "Finance", color: "hsl(var(--success))" },
  { id: "urgent", name: "Urgent", color: "hsl(var(--destructive))" },
  { id: "social", name: "Social", color: "#EC4899" },
];

const NEW_LABEL_COLORS = ["hsl(var(--info))", "hsl(var(--primary))", "hsl(var(--primary))", "hsl(var(--success))", "hsl(var(--destructive))", "#EC4899", "hsl(var(--warning))", "hsl(var(--primary))"];

const initialEmails: Email[] = [
  {
    id: "email_001",
    from: {
      name: "Sarah Johnson",
      email: "sarah.johnson@company.com",
      avatar: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=100",
    },
    to: [{ name: "You", email: "admin@yoursoft.ca" }],
    subject: "Q4 Marketing Campaign - Final Review Required",
    preview: "Hi team, I've attached the final designs for our Q4 marketing campaign. Please review and provide feedback by EOD...",
    body: `<p>Hi team,</p>
<p>I've attached the final designs for our Q4 marketing campaign. Please review and provide feedback by EOD Friday.</p>
<p>Key highlights:</p>
<ul>
<li>New brand colors implemented</li>
<li>Updated messaging for holiday season</li>
<li>Social media assets included</li>
</ul>
<p>Let me know if you have any questions!</p>
<p>Best regards,<br/>Sarah</p>`,
    date: "Today",
    time: "10:45 AM",
    read: false,
    starred: true,
    important: true,
    hasAttachments: true,
    attachments: [
      { id: "att_1", name: "Q4_Campaign_Final.pdf", size: "2.4 MB", type: "pdf" },
      { id: "att_2", name: "Social_Assets.zip", size: "15.8 MB", type: "zip" },
    ],
    labels: ["work", "urgent"],
    folder: "inbox",
  },
  {
    id: "email_002",
    from: {
      name: "Michael Chen",
      email: "m.chen@techcorp.io",
      avatar: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100",
    },
    to: [{ name: "You", email: "admin@yoursoft.ca" }],
    subject: "Re: Project Proposal - Next Steps",
    preview: "Thanks for sending over the proposal. I've reviewed it with my team and we have a few questions regarding the timeline...",
    body: `<p>Thanks for sending over the proposal.</p>
<p>I've reviewed it with my team and we have a few questions regarding the timeline and deliverables. Would you be available for a call this week to discuss?</p>
<p>Our main concerns are:</p>
<ol>
<li>Phase 2 timeline seems aggressive</li>
<li>Resource allocation for testing</li>
<li>Integration requirements</li>
</ol>
<p>Let me know your availability.</p>
<p>Cheers,<br/>Michael</p>`,
    date: "Today",
    time: "9:30 AM",
    read: false,
    starred: false,
    important: false,
    hasAttachments: false,
    labels: ["clients"],
    folder: "inbox",
  },
  {
    id: "email_003",
    from: {
      name: "Stripe",
      email: "notifications@stripe.com",
    },
    to: [{ name: "You", email: "admin@yoursoft.ca" }],
    subject: "Your payment of $2,450.00 was successful",
    preview: "Your payment to Acme Corp has been processed successfully. Transaction ID: pi_3NxYz2ABC123...",
    body: `<p>Your payment was successful!</p>
<p><strong>Amount:</strong> $2,450.00<br/>
<strong>To:</strong> Acme Corp<br/>
<strong>Transaction ID:</strong> pi_3NxYz2ABC123</p>
<p>View your receipt in the Stripe Dashboard.</p>`,
    date: "Today",
    time: "8:15 AM",
    read: true,
    starred: false,
    important: false,
    hasAttachments: false,
    labels: ["finance"],
    folder: "inbox",
  },
  {
    id: "email_004",
    from: {
      name: "Emily Davis",
      email: "emily.d@design.co",
      avatar: "https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=100",
    },
    to: [{ name: "You", email: "admin@yoursoft.ca" }],
    subject: "Design System Updates - Version 2.0",
    preview: "Hey! I've just pushed the new design system updates to Figma. The component library now includes all the new...",
    body: `<p>Hey!</p>
<p>I've just pushed the new design system updates to Figma. The component library now includes all the new components we discussed.</p>
<p>New additions:</p>
<ul>
<li>Updated button variants</li>
<li>New card components</li>
<li>Form elements redesign</li>
<li>Dark mode support</li>
</ul>
<p>Check it out and let me know your thoughts!</p>
<p>- Emily</p>`,
    date: "Yesterday",
    time: "4:20 PM",
    read: true,
    starred: true,
    important: false,
    hasAttachments: true,
    attachments: [
      { id: "att_3", name: "DesignSystem_v2.fig", size: "8.2 MB", type: "figma" },
    ],
    labels: ["work"],
    folder: "inbox",
  },
  {
    id: "email_005",
    from: {
      name: "GitHub",
      email: "noreply@github.com",
    },
    to: [{ name: "You", email: "admin@yoursoft.ca" }],
    subject: "[yoursoft/crm] Pull request #142 merged",
    preview: "The pull request 'Feature: Add booking calendar integration' has been merged into main by @sarahjohnson...",
    body: `<p>Pull request merged!</p>
<p><strong>#142 Feature: Add booking calendar integration</strong></p>
<p>Merged by @sarahjohnson into main</p>
<p>Changes: +245 -32</p>`,
    date: "Yesterday",
    time: "2:45 PM",
    read: true,
    starred: false,
    important: false,
    hasAttachments: false,
    labels: ["work"],
    folder: "inbox",
  },
  {
    id: "email_006",
    from: {
      name: "David Wilson",
      email: "david.w@startup.io",
      avatar: "https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=100",
    },
    to: [{ name: "You", email: "admin@yoursoft.ca" }],
    subject: "Partnership Opportunity - Let's Connect!",
    preview: "Hi there! I came across your company and I'm really impressed with what you're building. I'd love to explore...",
    body: `<p>Hi there!</p>
<p>I came across your company and I'm really impressed with what you're building. I'd love to explore potential partnership opportunities.</p>
<p>We're a B2B SaaS startup focusing on customer success tools, and I think there could be great synergies between our products.</p>
<p>Would you be open to a quick 15-minute call next week?</p>
<p>Best,<br/>David Wilson<br/>CEO, Startup.io</p>`,
    date: "Oct 28",
    time: "11:30 AM",
    read: true,
    starred: false,
    important: true,
    hasAttachments: false,
    labels: ["clients"],
    folder: "inbox",
  },
  {
    id: "email_007",
    from: {
      name: "LinkedIn",
      email: "notifications@linkedin.com",
    },
    to: [{ name: "You", email: "admin@yoursoft.ca" }],
    subject: "You have 5 new connection requests",
    preview: "Sarah Johnson, Michael Chen, and 3 others want to connect with you on LinkedIn...",
    body: `<p>You have new connection requests!</p>
<p>Sarah Johnson, Michael Chen, and 3 others want to connect with you.</p>
<p>View and respond to your pending invitations.</p>`,
    date: "Oct 27",
    time: "9:00 AM",
    read: true,
    starred: false,
    important: false,
    hasAttachments: false,
    labels: ["social"],
    folder: "inbox",
  },
  {
    id: "email_008",
    from: {
      name: "You",
      email: "admin@yoursoft.ca",
    },
    to: [{ name: "Team", email: "team@yoursoft.ca" }],
    subject: "Weekly Team Sync - Agenda",
    preview: "Hi team, Here's the agenda for our weekly sync tomorrow at 10 AM...",
    body: `<p>Hi team,</p>
<p>Here's the agenda for our weekly sync tomorrow at 10 AM:</p>
<ol>
<li>Sprint review</li>
<li>Q4 priorities</li>
<li>Resource planning</li>
<li>Open discussion</li>
</ol>
<p>Please come prepared with your updates!</p>`,
    date: "Oct 26",
    time: "5:00 PM",
    read: true,
    starred: false,
    important: false,
    hasAttachments: false,
    labels: ["work"],
    folder: "sent",
  },
];

// ============================================
// UTILITY FUNCTIONS
// ============================================

const getInitials = (name: string) => {
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
};

const getAttachmentIcon = (type: string) => {
  const normalizedType = type.toLowerCase();

  if (normalizedType.includes("pdf")) {
      return "📄";
  }

  if (normalizedType.includes("zip") || normalizedType.includes("compressed")) {
      return "📦";
  }

  if (normalizedType.includes("figma")) {
      return "🎨";
  }

  if (normalizedType.includes("image")) {
      return "🖼️";
  }

  return "📎";
};

const formatFileSize = (size: string | number) => {
  if (typeof size === "string") {
    return size;
  }

  if (!Number.isFinite(size) || size <= 0) {
    return "0 B";
  }

  const units = ["B", "KB", "MB", "GB"];
  let value = size;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[unitIndex]}`;
};

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const plainTextToHtml = (value: string) => {
  const escaped = escapeHtml(value);
  if (!escaped.trim()) {
    return "";
  }

  return escaped
    .split("\n")
    .map((line) => (line ? line : "<br/>"))
    .join("<br/>");
};

const htmlToPlainText = (value: string) => {
  if (typeof window === "undefined") {
    return value.replace(/<[^>]+>/g, " ");
  }

  const temp = document.createElement("div");
  temp.innerHTML = value;
  return (temp.textContent || temp.innerText || "").replace(/\u00A0/g, " ");
};

const mapEmailResponseToEmail = (e: EmailResponse): Email => {
  const toArr = Array.isArray(e.toAddresses) ? e.toAddresses : [];
  const ccArr = Array.isArray(e.ccAddresses) ? e.ccAddresses : [];
  const bccArr = Array.isArray(e.bccAddresses) ? e.bccAddresses : [];
  const created = e.sentAt || e.receivedAt || e.createdAt;
  const d = created ? new Date(created) : new Date();
  const isToday = new Date().toDateString() === d.toDateString();
  const safeBodyHtml = sanitizeEmailHtmlForDisplay(e.bodyHtml || "");

  return {
    id: e.id,
    from: {
      name: e.fromName || e.fromAddress || "Unknown",
      email: e.fromAddress || "",
    },
    to: toArr.map((a: any) => ({ name: a.name || a.email || "", email: a.email || "" })),
    cc: ccArr.length > 0 ? ccArr.map((a: any) => ({ name: a.name || a.email || "", email: a.email || "" })) : undefined,
    bcc: bccArr.length > 0 ? bccArr.map((a: any) => ({ name: a.name || a.email || "", email: a.email || "" })) : undefined,
    subject: e.subject || "(No Subject)",
    preview: e.bodyText ? e.bodyText.slice(0, 120) : htmlToPlainText(safeBodyHtml).slice(0, 120),
    body: safeBodyHtml || plainTextToHtml(e.bodyText || "") || "",
    date: isToday ? "Today" : d.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
    time: d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true }),
    sortAt: d.getTime(),
    read: e.isRead ?? true,
    firstOpenedAt: e.firstOpenedAt,
    starred: e.isStarred ?? false,
    important: e.isImportant ?? false,
    hasAttachments: e.hasAttachments ?? false,
    attachments: Array.isArray(e.attachments)
      ? e.attachments.map((attachment) => ({
          id: attachment.id,
          name: attachment.filename || "Attachment",
          size: formatFileSize(typeof attachment.size === "number" ? attachment.size : Number(attachment.size || 0)),
          type: attachment.mimeType || "file",
        }))
      : [],
    labels: Array.isArray(e.labels) ? e.labels.map((label) => label.id) : [],
    folder: (e.folder || "INBOX").toLowerCase(),
    snoozedUntil: e.snoozedUntil ?? null,
  };
};

const isEmailSnoozed = (email: Pick<Email, "folder" | "snoozedUntil">) => {
  if (email.folder !== "inbox" || !email.snoozedUntil) {
    return false;
  }

  const snoozedUntil = new Date(email.snoozedUntil).getTime();
  return Number.isFinite(snoozedUntil) && snoozedUntil > Date.now();
};

const getTomorrowMorningIso = () => {
  const next = new Date();
  next.setDate(next.getDate() + 1);
  next.setHours(9, 0, 0, 0);
  return next.toISOString();
};

const folderToApiFolder = (folderId: string) => {
  switch (folderId) {
    case "inbox":
      return "INBOX";
    case "sent":
      return "SENT";
    case "drafts":
      return "DRAFTS";
    case "trash":
      return "TRASH";
    case "spam":
      return "SPAM";
    case "archive":
      return "ARCHIVE";
    default:
      return null;
  }
};

const mergeEmailCollections = (baseEmails: Email[], additionalEmails: Email[]) => {
  const byId = new Map<string, Email>();

  [...baseEmails, ...additionalEmails].forEach((email) => {
    byId.set(email.id, email);
  });

  return Array.from(byId.values()).sort((a, b) => (b.sortAt || 0) - (a.sortAt || 0));
};

const getInitialComposeValues = (
  replyTo?: Email,
  forwardEmail?: Email,
  preset?: {
    to?: string;
    cc?: string;
    bcc?: string;
    subject?: string;
    bodyHtml?: string;
  },
) => {
  if (preset) {
    return {
      to: preset.to || "",
      cc: preset.cc || "",
      bcc: preset.bcc || "",
      subject: preset.subject || "",
      bodyHtml: preset.bodyHtml || "",
    };
  }

  const forwardedText = forwardEmail
    ? `\n\n---------- Forwarded message ----------\nFrom: ${forwardEmail.from.name} <${forwardEmail.from.email}>\nDate: ${forwardEmail.date}\nSubject: ${forwardEmail.subject}\n\n${forwardEmail.preview}`
    : "";

  return {
    to: replyTo ? replyTo.from.email : "",
    cc: "",
    bcc: "",
    subject: replyTo ? `Re: ${replyTo.subject}` : forwardEmail ? `Fwd: ${forwardEmail.subject}` : "",
    bodyHtml: forwardedText ? plainTextToHtml(forwardedText) : "",
  };
};

// ============================================
// COMPOSE EMAIL DIALOG
// ============================================

const ComposeEmailDialog = ({
  isOpen,
  onClose,
  canSend,
  mailAccountId,
  senderAddress,
  replyTo,
  forwardEmail,
  preset,
}: {
  isOpen: boolean;
  onClose: () => void;
  canSend: boolean;
  mailAccountId: string;
  senderAddress: string;
  replyTo?: Email;
  forwardEmail?: Email;
  preset?: {
    to?: string;
    cc?: string;
    subject?: string;
    bodyHtml?: string;
  };
}) => {
  const { toast } = useToast();
  const editorRef = useRef<HTMLDivElement | null>(null);
  const [to, setTo] = useState(replyTo ? replyTo.from.email : "");
  const [cc, setCc] = useState("");
  const [bcc, setBcc] = useState("");
  const [subject, setSubject] = useState(
    replyTo ? `Re: ${replyTo.subject}` : forwardEmail ? `Fwd: ${forwardEmail.subject}` : ""
  );
  const [bodyHtml, setBodyHtml] = useState(getInitialComposeValues(replyTo, forwardEmail).bodyHtml);
  const [showCc, setShowCc] = useState(false);
  const [showBcc, setShowBcc] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [attachments, setAttachments] = useState<File[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [isEditorFocused, setIsEditorFocused] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    const initialValues = getInitialComposeValues(replyTo, forwardEmail, preset);
    setTo(initialValues.to);
    setCc(initialValues.cc || "");
    setBcc(initialValues.bcc || "");
    setSubject(initialValues.subject);
    setBodyHtml(initialValues.bodyHtml);
    setShowCc(Boolean(initialValues.cc));
    setShowBcc(Boolean(initialValues.bcc));
    setAttachments([]);
    setIsMinimized(false);
    setIsEditorFocused(false);

    requestAnimationFrame(() => {
      if (editorRef.current) {
        editorRef.current.innerHTML = initialValues.bodyHtml;
      }
    });
  }, [isOpen, replyTo, forwardEmail, preset]);

  const syncEditorState = useCallback(() => {
    setBodyHtml(editorRef.current?.innerHTML || "");
  }, []);

  const applyEditorCommand = useCallback((command: string, value?: string) => {
    editorRef.current?.focus();
    document.execCommand(command, false, value);
    syncEditorState();
  }, [syncEditorState]);

  const handleSend = async () => {
    if (!canSend) {
      onClose();
      return;
    }

    if (!to.trim() || !subject.trim()) {
      toast({
        title: "Missing Fields",
        description: "Please fill in recipient and subject.",
        variant: "destructive",
      });
      return;
    }

    setIsSending(true);
    try {
      const toAddresses = to.split(/[,;]/).map((email) => email.trim()).filter(Boolean).map((email) => ({ email }));
      const ccAddresses = cc ? cc.split(/[,;]/).map((email) => email.trim()).filter(Boolean).map((email) => ({ email })) : undefined;
      const bccAddresses = bcc ? bcc.split(/[,;]/).map((email) => email.trim()).filter(Boolean).map((email) => ({ email })) : undefined;
      const currentBodyHtml = (editorRef.current?.innerHTML || bodyHtml || "").trim();
      const bodyText = htmlToPlainText(currentBodyHtml).trim();

      await apiSendEmail({
        mailAccountId,
        toAddresses,
        ccAddresses,
        bccAddresses,
        subject,
        bodyHtml: currentBodyHtml,
        bodyText,
        attachments,
      });

      toast({
        title: "Email Sent ✅",
        description: `Your email to ${to} has been sent successfully via SMTP.`,
      });
      onClose();
    } catch (err: any) {
      const message = err?.response?.data?.message || err?.message || "Failed to send email.";
      toast({
        title: "Email Failed",
        description: message,
        variant: "destructive",
      });
    } finally {
      setIsSending(false);
    }
  };

  const handleSaveDraft = () => {
    if (!canSend) {
      onClose();
      return;
    }

    const saveDraft = async () => {
      try {
        const toAddresses = to.split(/[,;]/).map((email) => email.trim()).filter(Boolean).map((email) => ({ email }));
        const ccAddresses = cc ? cc.split(/[,;]/).map((email) => email.trim()).filter(Boolean).map((email) => ({ email })) : undefined;
        const bccAddresses = bcc ? bcc.split(/[,;]/).map((email) => email.trim()).filter(Boolean).map((email) => ({ email })) : undefined;
        const currentBodyHtml = (editorRef.current?.innerHTML || bodyHtml || "").trim();
        const bodyText = htmlToPlainText(currentBodyHtml).trim();

        await apiSaveDraft({
          mailAccountId,
          toAddresses,
          ccAddresses,
          bccAddresses,
          subject,
          bodyHtml: currentBodyHtml,
          bodyText,
          attachments,
        });

        toast({
          title: "Draft Saved",
          description: "Your email has been saved to drafts.",
        });
        onClose();
      } catch (err: any) {
        const message = err?.response?.data?.message || err?.message || "Could not save the draft.";
        toast({
          title: "Draft Save Failed",
          description: message,
          variant: "destructive",
        });
      }
    };

    void saveDraft();
  };

  const handleScheduleSend = () => {
    if (!canSend) {
      onClose();
      return;
    }

    const input = window.prompt("Schedule send for (YYYY-MM-DD HH:MM, 24-hour time)");
    if (!input) return;

    const normalized = input.trim().replace(" ", "T");
    const parsed = new Date(normalized);

    if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
      toast({
        title: "Invalid Schedule",
        description: "Enter a future date and time, for example 2026-04-02 09:00.",
        variant: "destructive",
      });
      return;
    }

    const scheduleDraft = async () => {
      try {
        const toAddresses = to.split(/[,;]/).map((email) => email.trim()).filter(Boolean).map((email) => ({ email }));
        const ccAddresses = cc ? cc.split(/[,;]/).map((email) => email.trim()).filter(Boolean).map((email) => ({ email })) : undefined;
        const bccAddresses = bcc ? bcc.split(/[,;]/).map((email) => email.trim()).filter(Boolean).map((email) => ({ email })) : undefined;
        const currentBodyHtml = (editorRef.current?.innerHTML || bodyHtml || "").trim();
        const bodyText = htmlToPlainText(currentBodyHtml).trim();

        await apiSaveDraft({
          mailAccountId,
          toAddresses,
          ccAddresses,
          bccAddresses,
          subject,
          bodyHtml: currentBodyHtml,
          bodyText,
          scheduledFor: parsed.toISOString(),
          attachments,
        });

        toast({
          title: "Email Scheduled",
          description: `Your email is scheduled for ${parsed.toLocaleString()}.`,
        });
        onClose();
      } catch (err: any) {
        const message = err?.response?.data?.message || err?.message || "Could not schedule the email.";
        toast({
          title: "Schedule Failed",
          description: message,
          variant: "destructive",
        });
      }
    };

    void scheduleDraft();
  };

  if (isMinimized) {
    return (
      <motion.div
        initial={{ y: 100, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        className="fixed bottom-0 right-6 w-72 bg-card rounded-t-xl shadow-card border border-border z-50"
      >
        <div
          className="flex items-center justify-between p-3 bg-background text-foreground rounded-t-xl cursor-pointer"
          onClick={() => setIsMinimized(false)}
        >
          <div className="flex items-center gap-2">
            <Edit size={16} />
            <span className="text-sm font-medium">New Message</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={(e) => {
                e.stopPropagation();
                setIsMinimized(false);
              }}
              className="p-1 hover:bg-brand-hover rounded"
            >
              <Maximize2 size={14} />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              className="p-1 hover:bg-brand-hover rounded"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      </motion.div>
    );
  }

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[700px] p-0 rounded-md overflow-hidden max-h-[90vh]">
        <DialogHeader className="sr-only">
          <DialogTitle>{replyTo ? "Reply" : forwardEmail ? "Forward" : "New Message"}</DialogTitle>
          <DialogDescription>Compose and send an email</DialogDescription>
        </DialogHeader>
        {/* Header */}
        <div className="flex items-center justify-between p-4 pr-16 bg-background text-foreground">
          <h2 className="font-semibold">
            {replyTo ? "Reply" : forwardEmail ? "Forward" : "New Message"}
          </h2>
          <div className="flex items-center gap-2 mr-3">
            <button
              onClick={() => setIsMinimized(true)}
              className="p-1.5 hover:bg-brand-hover rounded-md transition-colors"
              aria-label="Minimize compose"
            >
              <Minimize2 size={16} />
            </button>
          </div>
        </div>

        {/* Form */}
        <div className="p-4 space-y-3">
          <div className="flex items-center gap-3">
            <Label className="w-12 text-sm text-muted-foreground">From:</Label>
            <span className="text-sm text-foreground truncate" title={senderAddress}>{senderAddress}</span>
          </div>
          {/* To */}
          <div className="flex items-center gap-3">
            <Label className="w-12 text-sm text-muted-foreground">To:</Label>
            <div className="flex-1 flex items-center gap-2">
              <Input
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="recipient@email.com"
                className="flex-1 h-9 border-0 border-b border-border rounded-none px-0 focus-visible:ring-0 focus-visible:border-primary"
              />
              <div className="flex items-center gap-2">
                {!showCc && (
                  <button
                    type="button"
                    onClick={() => setShowCc(true)}
                    className="text-xs text-muted-foreground hover:text-primary"
                  >
                    Cc
                  </button>
                )}
                {!showBcc && (
                  <button
                    type="button"
                    onClick={() => setShowBcc(true)}
                    className="text-xs text-muted-foreground hover:text-primary"
                  >
                    Bcc
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Cc */}
          {showCc && (
            <div className="flex items-center gap-3">
              <Label className="w-12 text-sm text-muted-foreground">Cc:</Label>
              <div className="flex flex-1 items-center gap-2">
                <Input
                  value={cc}
                  onChange={(e) => setCc(e.target.value)}
                  placeholder="cc@email.com"
                  className="flex-1 h-9 border-0 border-b border-border rounded-none px-0 focus-visible:ring-0 focus-visible:border-primary"
                />
                <button
                  type="button"
                  onClick={() => {
                    setCc("");
                    setShowCc(false);
                  }}
                  className="text-xs text-muted-foreground hover:text-muted-foreground"
                  aria-label="Remove cc"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          )}

          {/* Bcc */}
          {showBcc && (
            <div className="flex items-center gap-3">
              <Label className="w-12 text-sm text-muted-foreground">Bcc:</Label>
              <div className="flex flex-1 items-center gap-2">
                <Input
                  value={bcc}
                  onChange={(e) => setBcc(e.target.value)}
                  placeholder="bcc@email.com"
                  className="flex-1 h-9 border-0 border-b border-border rounded-none px-0 focus-visible:ring-0 focus-visible:border-primary"
                />
                <button
                  type="button"
                  onClick={() => {
                    setBcc("");
                    setShowBcc(false);
                  }}
                  className="text-xs text-muted-foreground hover:text-muted-foreground"
                  aria-label="Remove bcc"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          )}

          {/* Subject */}
          <div className="flex items-center gap-3">
            <Label className="w-12 text-sm text-muted-foreground">Subject:</Label>
            <Input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Email subject"
              className="flex-1 h-9 border-0 border-b border-border rounded-none px-0 focus-visible:ring-0 focus-visible:border-primary"
            />
          </div>

          {/* Body */}
          <div className="pt-2 relative">
            {!isEditorFocused && !htmlToPlainText(bodyHtml).trim() && (
              <span className="pointer-events-none absolute left-0 top-0 text-muted-foreground">
                Write your message here...
              </span>
            )}
            <div
              ref={editorRef}
              contentEditable
              suppressContentEditableWarning
              onInput={syncEditorState}
              onFocus={() => setIsEditorFocused(true)}
              onBlur={() => {
                setIsEditorFocused(false);
                syncEditorState();
              }}
              className="min-h-[288px] w-full border-0 p-0 outline-none text-muted-foreground prose prose-sm max-w-none [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6 [&_p]:my-0"
            />
          </div>

          {/* Attachments */}
          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-2 border-t border-border">
              {attachments.map((file, index) => (
                <div
                  key={index}
                  className="flex items-center gap-2 px-3 py-1.5 bg-background rounded-md text-sm"
                >
                  <Paperclip size={14} className="text-muted-foreground" />
                  <span className="text-foreground">{file.name}</span>
                  <button
                    onClick={() =>
                      setAttachments((prev) => prev.filter((_, i) => i !== index))
                    }
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between p-4 border-t border-border bg-background">
          {/* Formatting Toolbar */}
          <div className="flex items-center gap-1">
            <TooltipProvider>
              {[
                { icon: Bold, label: "Bold", command: "bold" },
                { icon: Italic, label: "Italic", command: "italic" },
                { icon: Underline, label: "Underline", command: "underline" },
                { icon: List, label: "Bullet List", command: "insertUnorderedList" },
                { icon: ListOrdered, label: "Numbered List", command: "insertOrderedList" },
              ].map((tool) => (
                <Tooltip key={tool.label}>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => applyEditorCommand(tool.command)}
                      className="p-2 rounded-md hover:bg-border text-muted-foreground transition-colors"
                    >
                      <tool.icon size={16} />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>{tool.label}</p>
                  </TooltipContent>
                </Tooltip>
              ))}
              <Separator orientation="vertical" className="h-6 mx-1" />
              <Tooltip>
                <TooltipTrigger asChild>
                  <label className="p-2 rounded-md hover:bg-border text-muted-foreground transition-colors cursor-pointer">
                    <Paperclip size={16} />
                    <input
                      type="file"
                      className="hidden"
                      multiple
                      onChange={(e) => {
                        if (e.target.files) {
                          setAttachments((prev) => [...prev, ...Array.from(e.target.files!)]);
                        }
                      }}
                    />
                  </label>
                </TooltipTrigger>
                <TooltipContent>
                  <p>Attach Files</p>
                </TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => {
                      const url = window.prompt("Enter a link URL");
                      if (!url) return;
                      applyEditorCommand("createLink", url);
                    }}
                    className="p-2 rounded-md hover:bg-border text-muted-foreground transition-colors"
                  >
                    <Link2 size={16} />
                  </button>
                </TooltipTrigger>
                <TooltipContent>
                  <p>Insert Link</p>
                </TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => applyEditorCommand("insertText", "🙂")}
                    className="p-2 rounded-md hover:bg-border text-muted-foreground transition-colors"
                  >
                    <Smile size={16} />
                  </button>
                </TooltipTrigger>
                <TooltipContent>
                  <p>Insert Emoji</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              onClick={handleSaveDraft}
              className="rounded-md"
            >
              Save Draft
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md" onClick={handleSend} disabled={isSending}>
                  <Send size={16} className="mr-2" />
                  {isSending ? "Sending..." : "Send"}
                  <ChevronDown size={14} className="ml-2" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48 rounded-md">
                <DropdownMenuItem onClick={handleSend} className="rounded-md" disabled={isSending}>
                  <Send size={14} className="mr-2" />
                  {isSending ? "Sending..." : "Send Now"}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleScheduleSend} className="rounded-md">
                  <Clock size={14} className="mr-2" />
                  Schedule Send
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

// ============================================
// EMAIL LIST ITEM COMPONENT
// ============================================

const EmailListItem = ({
  email,
  labels,
  isSelected,
  isActive,
  isMobile = false,
  canDelete,
  onSelect,
  onClick,
  onStar,
  onMarkRead,
  onArchive,
  onDelete,
}: {
  email: Email;
  labels: EmailLabel[];
  isSelected: boolean;
  isActive: boolean;
  isMobile?: boolean;
  canDelete: boolean;
  onSelect: () => void;
  onClick: () => void;
  onStar: () => void;
  onMarkRead: () => void;
  onArchive: () => void;
  onDelete: () => void;
}) => {
  const emailLabels = labels.filter((l) => email.labels.includes(l.id));

  if (!isMobile) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        className={cn("sales-mail-row", isActive && "is-active", !email.read && "is-unread")}
        onClick={onClick}
        data-testid="sales-mail-row"
      >
        <div className="sales-mail-row-controls" onClick={(event) => event.stopPropagation()}>
          <Checkbox checked={isSelected} onCheckedChange={onSelect} aria-label={`Select email from ${email.from.name}`} />
          <button type="button" onClick={onStar} aria-label={email.starred ? "Unstar email" : "Star email"} title={email.starred ? "Unstar email" : "Star email"}>
            <Star size={15} className={email.starred ? "fill-warning text-warning" : "text-border"} />
          </button>
          {email.from.avatar ? <img src={email.from.avatar} alt="" className="sales-mail-row-avatar object-cover" /> : <span className="sales-mail-row-avatar">{getInitials(email.from.name)}</span>}
        </div>
        <span className="sales-mail-row-sender" title={email.from.name}>{email.from.name}</span>
        <span className="sales-mail-row-subject" title={`${email.subject} - ${email.preview}`}><strong>{email.subject}</strong><span> - {email.preview}</span></span>
        <span className="sales-mail-row-meta">
          {email.folder === "sent" ? <span title={email.firstOpenedAt ? `Open observed ${new Date(email.firstOpenedAt).toLocaleString()}` : "Sent; open not observed"} aria-label={email.firstOpenedAt ? "Open observed" : "Open not observed"}><Eye size={14} className={email.firstOpenedAt ? "text-primary" : "text-muted-foreground"} /></span> : null}
          {email.hasAttachments ? <Paperclip size={13} aria-label="Has attachments" /> : null}
          {emailLabels[0] ? <span className="sales-mail-row-label" style={{ backgroundColor: `${emailLabels[0].color}20`, color: emailLabels[0].color }}>{emailLabels[0].name}</span> : email.important ? <Flag size={13} className="text-destructive" aria-label="Important" /> : null}
          <time>{email.time || email.date}</time>
        </span>
        <span className="sales-mail-row-actions" onClick={(event) => event.stopPropagation()}>
          <button type="button" onClick={onMarkRead} title={email.read ? "Mark unread" : "Mark read"} aria-label={email.read ? "Mark unread" : "Mark read"}>{email.read ? <Mail size={15} /> : <MailOpen size={15} />}</button>
          <button type="button" onClick={onArchive} title="Archive" aria-label="Archive"><Archive size={15} /></button>
          {canDelete ? <button type="button" onClick={onDelete} title="Delete" aria-label="Delete"><Trash2 size={15} /></button> : null}
        </span>
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, x: -20 }}
      animate={{ opacity: 1, x: 0 }}
      className={cn(
        "flex items-center gap-3 px-4 py-3 cursor-pointer border-b border-border transition-all group",
        isActive
          ? "bg-primary/10 border-l-4 border-l-primary"
          : "hover:bg-background",
        !email.read && "bg-info/50"
      )}
      onClick={onClick}
    >
      {/* Checkbox & Star */}
      <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
        {!isMobile ? (
          <Checkbox
            checked={isSelected}
            onCheckedChange={onSelect}
            className="data-[state=checked]:bg-primary data-[state=checked]:border-primary"
          />
        ) : null}
        <button
          onClick={onStar}
          className="p-1 rounded-md hover:bg-border transition-colors"
        >
          {email.starred ? (
            <Star size={16} className="text-warning fill-warning" />
          ) : (
            <Star size={16} className="text-muted-foreground group-hover:text-muted-foreground" />
          )}
        </button>
        {email.important && (
          <Flag size={14} className="text-destructive fill-destructive" />
        )}
      </div>

      {/* Avatar */}
      {email.from.avatar ? (
        <img
          src={email.from.avatar}
          alt={email.from.name}
          className="w-10 h-10 rounded-full object-cover flex-shrink-0"
        />
      ) : (
        <div className="w-10 h-10 rounded-full bg-subtle flex items-center justify-center text-foreground text-sm font-bold flex-shrink-0">
          {getInitials(email.from.name)}
        </div>
      )}

      {/* Content */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-0.5">
          <span className={cn(
            "font-medium truncate",
            !email.read ? "text-foreground font-semibold" : "text-muted-foreground"
          )}>
            {email.from.name}
          </span>
          {!email.read && (
            <span className="w-2 h-2 rounded-full bg-primary flex-shrink-0" />
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className={cn(
            "truncate",
            !email.read ? "text-foreground font-medium" : "text-muted-foreground"
          )}>
            {email.subject}
          </span>
        </div>
        <p className="text-sm text-muted-foreground truncate">{email.preview}</p>
      </div>

      {/* Meta */}
      <div className="flex flex-col items-end gap-1 flex-shrink-0">
        <span className={cn(
          "text-xs",
          !email.read ? "text-primary font-semibold" : "text-muted-foreground"
        )}>
          {email.date}, {email.time}
        </span>
        <div className="flex items-center gap-1">
          {email.folder === "sent" ? <span title={email.firstOpenedAt ? `Open observed ${new Date(email.firstOpenedAt).toLocaleString()}` : "Sent; open not observed"} aria-label={email.firstOpenedAt ? "Open observed" : "Open not observed"}><Eye size={14} className={email.firstOpenedAt ? "text-primary" : "text-muted-foreground"} /></span> : null}
          {email.hasAttachments && (
            <Paperclip size={12} className="text-muted-foreground" />
          )}
          {emailLabels.slice(0, 2).map((label) => (
            <span
              key={label.id}
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: label.color }}
            />
          ))}
        </div>
      </div>

      {/* Quick Actions (on hover) */}
      {!isMobile ? (
      <div
        className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity"
        onClick={(e) => e.stopPropagation()}
      >
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                onClick={onArchive}
                className="p-1.5 rounded-md hover:bg-border text-muted-foreground transition-colors"
              >
                <Archive size={14} />
              </button>
            </TooltipTrigger>
            <TooltipContent>Archive</TooltipContent>
          </Tooltip>
          {canDelete ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={onDelete}
                  className="p-1.5 rounded-md hover:bg-destructive text-muted-foreground hover:text-destructive transition-colors"
                >
                  <Trash2 size={14} />
                </button>
              </TooltipTrigger>
              <TooltipContent>Delete</TooltipContent>
            </Tooltip>
          ) : null}
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                onClick={onMarkRead}
                className="p-1.5 rounded-md hover:bg-border text-muted-foreground transition-colors"
              >
                {email.read ? <Mail size={14} /> : <MailOpen size={14} />}
              </button>
            </TooltipTrigger>
            <TooltipContent>{email.read ? "Mark as Unread" : "Mark as Read"}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>
      ) : null}
    </motion.div>
  );
};

// ============================================
// EMAIL DETAIL VIEW COMPONENT
// ============================================

const EmailDetailView = ({
  email,
  labels,
  isMobile = false,
  canSend,
  canDelete,
  onClose,
  onReply,
  onReplyAll,
  onForward,
  onStar,
  onArchive,
  onDelete,
  onMoveToSpam,
  onDeletePermanently,
  onMarkRead,
  onPrint,
  onDownload,
  onDownloadAttachment,
  onToggleLabel,
  onToggleImportant,
  onSnooze,
}: {
  email: Email;
  labels: EmailLabel[];
  isMobile?: boolean;
  canSend: boolean;
  canDelete: boolean;
  onClose: () => void;
  onReply: () => void;
  onReplyAll: () => void;
  onForward: () => void;
  onStar: () => void;
  onArchive: () => void;
  onDelete: () => void;
  onMoveToSpam: () => void;
  onDeletePermanently: () => void;
  onMarkRead: () => void;
  onPrint: () => void;
  onDownload: () => void;
  onDownloadAttachment: (attachment: Attachment) => void;
  onToggleLabel: (labelId: string) => void;
  onToggleImportant: () => void;
  onSnooze: () => void;
}) => {
  const emailLabels = labels.filter((l) => email.labels.includes(l.id));
  const safeEmailBody = useMemo(() => sanitizeEmailHtmlForDisplay(email.body), [email.body]);

  return (
    <motion.div
      initial={{ opacity: 0, x: 50 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 50 }}
      className="h-full flex flex-col bg-card"
    >
      {/* Header */}
      <div className={cn("flex items-center justify-between border-b border-border", isMobile ? "p-3" : "p-4")}>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            className={cn("h-9 w-9 rounded-md", isMobile ? "inline-flex" : "lg:hidden")}
          >
            <ArrowLeft size={18} />
          </Button>
          <h2 className={cn("font-semibold text-foreground truncate", isMobile ? "max-w-[190px] text-base" : "max-w-[400px] text-lg")}>
            {email.subject}
          </h2>
        </div>

        <div className="flex items-center gap-1">
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={onArchive}
                  className="h-9 w-9 rounded-md"
                >
                  <Archive size={18} />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Archive</TooltipContent>
            </Tooltip>
            {canDelete ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={onDelete}
                    className="h-9 w-9 rounded-md text-destructive hover:text-destructive hover:bg-destructive"
                  >
                    <Trash2 size={18} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Delete</TooltipContent>
              </Tooltip>
            ) : null}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={onMarkRead}
                  className="h-9 w-9 rounded-md"
                >
                  {email.read ? <Mail size={18} /> : <MailOpen size={18} />}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{email.read ? "Mark as Unread" : "Mark as Read"}</TooltipContent>
            </Tooltip>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-9 w-9 rounded-md">
                  <MoreVertical size={18} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48 rounded-md">
                <DropdownMenuItem onClick={onPrint} className="rounded-md">
                  <Printer size={14} className="mr-2" />
                  Print
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onDownload} className="rounded-md">
                  <Download size={14} className="mr-2" />
                  Download
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger className="rounded-md">
                    <Tag size={14} className="mr-2" />
                    Labels
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="rounded-md">
                    {labels.map((label) => (
                      <DropdownMenuItem key={label.id} onClick={() => onToggleLabel(label.id)} className="rounded-md">
                        <span
                          className="w-3 h-3 rounded-full mr-2"
                          style={{ backgroundColor: label.color }}
                        />
                        {label.name}
                        {email.labels.includes(label.id) ? <Check size={14} className="ml-auto" /> : null}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={onMoveToSpam} className="rounded-md">
                  <AlertCircle size={14} className="mr-2" />
                  {email.folder === "spam" ? "Move to Inbox" : "Move to Spam"}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={onToggleImportant} className="rounded-md">
                  <Flag size={14} className="mr-2" />
                  {email.important ? "Remove Important" : "Mark as Important"}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onSnooze} className="rounded-md">
                  <Clock size={14} className="mr-2" />
                  Snooze
                </DropdownMenuItem>
                {email.folder === "trash" && canDelete ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={onDeletePermanently} className="rounded-md text-destructive focus:text-destructive">
                      <Trash2 size={14} className="mr-2" />
                      Delete Permanently
                    </DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </TooltipProvider>
        </div>
      </div>

      {/* Email Content */}
      <div className={cn("flex-1 overflow-y-auto", isMobile ? "p-4" : "p-6")}>
        {/* Sender Info */}
        <div className={cn("mb-6", isMobile ? "space-y-4" : "flex items-start justify-between")}>
          <div className="flex items-start gap-4">
            {email.from.avatar ? (
              <img
                src={email.from.avatar}
                alt={email.from.name}
                className="w-12 h-12 rounded-full object-cover"
              />
            ) : (
              <div className="w-12 h-12 rounded-full bg-subtle flex items-center justify-center text-foreground font-bold">
                {getInitials(email.from.name)}
              </div>
            )}
            <div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-foreground">{email.from.name}</span>
                <button onClick={onStar}>
                  {email.starred ? (
                    <Star size={16} className="text-warning fill-warning" />
                  ) : (
                    <Star size={16} className="text-muted-foreground hover:text-muted-foreground" />
                  )}
                </button>
              </div>
              <p className="text-sm text-muted-foreground">{email.from.email}</p>
              {email.folder === "sent" ? <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground"><Eye size={13} />{email.firstOpenedAt ? `Open observed ${new Date(email.firstOpenedAt).toLocaleString()}` : "Sent; open not observed"}</p> : null}
              <div className="flex items-center gap-2 mt-1">
                <span className="text-xs text-muted-foreground">to me</span>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button className="text-xs text-muted-foreground hover:text-muted-foreground">
                      <ChevronDown size={12} />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent className="w-64 rounded-md p-3">
                    <div className="space-y-2 text-sm">
                      <div>
                        <span className="text-muted-foreground">From:</span>{" "}
                        <span className="text-muted-foreground">{email.from.email}</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">To:</span>{" "}
                        <span className="text-muted-foreground">{email.to.map((t) => t.email).join(", ")}</span>
                      </div>
                      {email.cc && email.cc.length > 0 && (
                        <div>
                          <span className="text-muted-foreground">Cc:</span>{" "}
                          <span className="text-muted-foreground">{email.cc.map((recipient) => recipient.email).join(", ")}</span>
                        </div>
                      )}
                      {email.bcc && email.bcc.length > 0 && (
                        <div>
                          <span className="text-muted-foreground">Bcc:</span>{" "}
                          <span className="text-muted-foreground">{email.bcc.map((recipient) => recipient.email).join(", ")}</span>
                        </div>
                      )}
                      <div>
                        <span className="text-muted-foreground">Date:</span>{" "}
                        <span className="text-muted-foreground">{email.date} at {email.time}</span>
                      </div>
                    </div>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          </div>
          <div className={cn(isMobile ? "space-y-2" : "text-right")}>
            <span className="text-sm text-muted-foreground">{email.date}, {email.time}</span>
            <div className={cn("flex items-center gap-1 mt-2", isMobile ? "justify-start flex-wrap" : "justify-end")}>
              {emailLabels.map((label) => (
                <span
                  key={label.id}
                  className="px-2 py-0.5 rounded-md text-xs font-medium text-foreground"
                  style={{ backgroundColor: label.color }}
                >
                  {label.name}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Email Body */}
        <div
          className="prose prose-sm max-w-none text-muted-foreground"
          dangerouslySetInnerHTML={{ __html: safeEmailBody }}
        />

        {/* Attachments */}
        {email.hasAttachments && email.attachments && (
          <div className="mt-8 pt-6 border-t border-border">
            <h4 className="text-sm font-semibold text-foreground mb-3">
              Attachments ({email.attachments.length})
            </h4>
            <div className={cn("flex flex-wrap gap-3", isMobile && "flex-col")}>
              {email.attachments.map((attachment) => (
                <motion.div
                  key={attachment.id}
                  whileHover={{ y: -2 }}
                  onClick={() => onDownloadAttachment(attachment)}
                  className="flex items-center gap-3 px-4 py-3 bg-background rounded-md border border-border hover:border-primary/30 hover:shadow-md transition-all cursor-pointer group"
                >
                  <span className="text-2xl">{getAttachmentIcon(attachment.type)}</span>
                  <div>
                    <p className="text-sm font-medium text-foreground group-hover:text-primary transition-colors">
                      {attachment.name}
                    </p>
                    <p className="text-xs text-muted-foreground">{attachment.size}</p>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 rounded-md opacity-0 group-hover:opacity-100 transition-opacity"
                    onClick={(event) => {
                      event.stopPropagation();
                      onDownloadAttachment(attachment);
                    }}
                  >
                    <Download size={14} />
                  </Button>
                </motion.div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Reply Actions */}
      {canSend ? (
        <div className="p-4 border-t border-border bg-background">
          <div className={cn("flex items-center gap-3", isMobile && "grid grid-cols-1")}>
          <Button
            onClick={onReply}
            variant="outline"
            className="flex-1 rounded-md border-border hover:border-primary hover:text-primary"
          >
            <CornerUpLeft size={16} className="mr-2" />
            Reply
          </Button>
          <Button
            onClick={onReplyAll}
            variant="outline"
            className="flex-1 rounded-md border-border hover:border-primary hover:text-primary"
          >
            <ReplyAll size={16} className="mr-2" />
            Reply All
          </Button>
          <Button
            onClick={onForward}
            variant="outline"
            className="flex-1 rounded-md border-border hover:border-primary hover:text-primary"
          >
            <CornerUpRight size={16} className="mr-2" />
            Forward
          </Button>
          </div>
        </div>
      ) : null}
    </motion.div>
  );
};

// ============================================
// MAIN LETTERBOX PAGE COMPONENT
// ============================================

type MailboxFormState = {
  smtpHost: string;
  smtpPort: string;
  smtpUsername: string;
  smtpPassword: string;
  smtpEncryption: "SSL/TLS" | "STARTTLS" | "NONE";
  senderName: string;
  senderEmail: string;
  imapHost: string;
  imapPort: string;
  imapUsername: string;
  imapPassword: string;
  imapEncryption: "SSL/TLS" | "STARTTLS" | "NONE";
};

type DeleteConfirmationState = {
  ids: string[];
  count: number;
} | null;

const EMPTY_MAILBOX_FORM: MailboxFormState = {
  smtpHost: "",
  smtpPort: "587",
  smtpUsername: "",
  smtpPassword: "",
  smtpEncryption: "STARTTLS",
  senderName: "",
  senderEmail: "",
  imapHost: "",
  imapPort: "993",
  imapUsername: "",
  imapPassword: "",
  imapEncryption: "SSL/TLS",
};

function normalizeSmtpEncryption(portValue: string | number, encryption: MailboxFormState["smtpEncryption"]): MailboxFormState["smtpEncryption"] {
  const port = Number(portValue || 0);
  if (port === 465) {
    return "SSL/TLS";
  }
  if (port === 587 || port === 25) {
    return encryption === "NONE" ? "NONE" : "STARTTLS";
  }
  return encryption;
}

function smtpPortForEncryption(encryption: MailboxFormState["smtpEncryption"], currentPort: string): string {
  if (encryption === "SSL/TLS") {
    return "465";
  }
  if (encryption === "STARTTLS" && currentPort === "465") {
    return "587";
  }
  return currentPort || "587";
}

function normalizeImapEncryption(portValue: string | number, encryption: MailboxFormState["imapEncryption"]): MailboxFormState["imapEncryption"] {
  const port = Number(portValue || 0);
  if (port === 993) {
    return "SSL/TLS";
  }
  if (port === 143) {
    return encryption === "NONE" ? "NONE" : "STARTTLS";
  }
  return encryption;
}

function imapPortForEncryption(encryption: MailboxFormState["imapEncryption"], currentPort: string): string {
  if (encryption === "SSL/TLS") {
    return "993";
  }
  if (encryption === "STARTTLS" && currentPort === "993") {
    return "143";
  }
  return currentPort || "993";
}

function mapMailboxSettingsToForm(settings: MailboxSettings | null): MailboxFormState {
  if (!settings) {
    return { ...EMPTY_MAILBOX_FORM };
  }

  const smtpPort = String(settings.smtp.port || 587);
  const imapPort = String(settings.imap.port || 993);

  return {
    smtpHost: settings.smtp.host || "",
    smtpPort,
    smtpUsername: settings.smtp.username || "",
    smtpPassword: settings.smtp.passwordMasked || "",
    smtpEncryption: normalizeSmtpEncryption(smtpPort, settings.smtp.encryption || "STARTTLS"),
    senderName: settings.smtp.senderName || "",
    senderEmail: settings.smtp.senderEmail || "",
    imapHost: settings.imap.host || "",
    imapPort,
    imapUsername: settings.imap.username || "",
    imapPassword: settings.imap.passwordMasked || "",
    imapEncryption: normalizeImapEncryption(imapPort, settings.imap.encryption || "SSL/TLS"),
  };
}

type MailboxSettingsDialogProps = {
  open: boolean;
  isNew?: boolean;
  onOpenChange: (open: boolean) => void;
  form: MailboxFormState;
  onFormChange: (updater: (current: MailboxFormState) => MailboxFormState) => void;
  onSave: () => void;
  saving: boolean;
};

const MailboxSettingsDialog = ({
  open,
  isNew = false,
  onOpenChange,
  form,
  onFormChange,
  onSave,
  saving,
}: MailboxSettingsDialogProps) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>{isNew ? "Add Mail Account" : "Mail Account Settings"}</DialogTitle>
        <DialogDescription>
          Connect an email address with its SMTP and IMAP settings.
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-6 py-2 md:grid-cols-2">
        <div className="space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-foreground">SMTP</h3>
            <p className="text-xs text-muted-foreground">Used for sending emails from your own mailbox.</p>
          </div>
          <div className="space-y-2">
            <Label>SMTP Host</Label>
            <Input value={form.smtpHost} onChange={(event) => onFormChange((current) => ({ ...current, smtpHost: event.target.value }))} />
          </div>
          <div className="space-y-2">
            <Label>SMTP Port</Label>
            <Input
              type="number"
              value={form.smtpPort}
              onChange={(event) => onFormChange((current) => ({
                ...current,
                smtpPort: event.target.value,
                smtpEncryption: normalizeSmtpEncryption(event.target.value, current.smtpEncryption),
              }))}
            />
          </div>
          <div className="space-y-2">
            <Label>SMTP Username</Label>
            <Input value={form.smtpUsername} onChange={(event) => onFormChange((current) => ({ ...current, smtpUsername: event.target.value }))} />
          </div>
          <div className="space-y-2">
            <Label>SMTP Password</Label>
            <Input type="password" value={form.smtpPassword} onChange={(event) => onFormChange((current) => ({ ...current, smtpPassword: event.target.value }))} />
          </div>
          <div className="space-y-2">
            <Label>SMTP Encryption</Label>
            <Select
              value={form.smtpEncryption}
              onValueChange={(value) => onFormChange((current) => {
                const encryption = value as MailboxFormState["smtpEncryption"];
                return {
                  ...current,
                  smtpEncryption: encryption,
                  smtpPort: smtpPortForEncryption(encryption, current.smtpPort),
                };
              })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="SSL/TLS">SSL/TLS</SelectItem>
                <SelectItem value="STARTTLS">STARTTLS</SelectItem>
                <SelectItem value="NONE">NONE</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Sender Name</Label>
            <Input value={form.senderName} onChange={(event) => onFormChange((current) => ({ ...current, senderName: event.target.value }))} />
          </div>
          <div className="space-y-2">
            <Label>Sender Email</Label>
            <Input type="email" value={form.senderEmail} readOnly={!isNew} onChange={(event) => onFormChange((current) => ({ ...current, senderEmail: event.target.value }))} />
          </div>
        </div>
        <div className="space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-foreground">IMAP</h3>
            <p className="text-xs text-muted-foreground">Used for fetching incoming mail for this employee only.</p>
          </div>
          <div className="space-y-2">
            <Label>IMAP Host</Label>
            <Input value={form.imapHost} onChange={(event) => onFormChange((current) => ({ ...current, imapHost: event.target.value }))} />
          </div>
          <div className="space-y-2">
            <Label>IMAP Port</Label>
            <Input
              type="number"
              value={form.imapPort}
              onChange={(event) => onFormChange((current) => ({
                ...current,
                imapPort: event.target.value,
                imapEncryption: normalizeImapEncryption(event.target.value, current.imapEncryption),
              }))}
            />
          </div>
          <div className="space-y-2">
            <Label>IMAP Username</Label>
            <Input value={form.imapUsername} onChange={(event) => onFormChange((current) => ({ ...current, imapUsername: event.target.value }))} />
          </div>
          <div className="space-y-2">
            <Label>IMAP Password</Label>
            <Input type="password" value={form.imapPassword} onChange={(event) => onFormChange((current) => ({ ...current, imapPassword: event.target.value }))} />
          </div>
          <div className="space-y-2">
            <Label>IMAP Encryption</Label>
            <Select
              value={form.imapEncryption}
              onValueChange={(value) => onFormChange((current) => {
                const encryption = value as MailboxFormState["imapEncryption"];
                return {
                  ...current,
                  imapEncryption: encryption,
                  imapPort: imapPortForEncryption(encryption, current.imapPort),
                };
              })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="SSL/TLS">SSL/TLS</SelectItem>
                <SelectItem value="STARTTLS">STARTTLS</SelectItem>
                <SelectItem value="NONE">NONE</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button type="button" onClick={onSave} disabled={saving}>
          {saving ? "Saving..." : isNew ? "Connect Account" : "Save Account"}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
);

const LetterBoxPage = () => {
  const { isMobile } = useIsMobile();
  const { toast } = useToast();
  const canViewEmails = useHasPermission("emails.view");
  const canSendEmails = useHasPermission("emails.send");
  const canManageIntegrations = useHasPermission("settings.manage-integrations");
  const canDeleteEmails = useHasPermission("emails.delete");
  const canReadMailboxSettings = canViewEmails || canSendEmails;
  const canAccessMailboxSettings = canSendEmails || canManageIntegrations;

  // State
  const [emails, setEmails] = useState<Email[]>([]);
  const [availableLabels, setAvailableLabels] = useState<EmailLabel[]>(DEFAULT_EMAIL_LABELS);
  const [selectedFolder, setSelectedFolder] = useState("inbox");
  const [selectedLabelId, setSelectedLabelId] = useState<string | null>(null);
  const [selectedEmails, setSelectedEmails] = useState<string[]>([]);
  const [activeEmail, setActiveEmail] = useState<Email | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [sortPreference, setSortPreference] = useState<"date" | "sender" | "subject">("date");
  const [unreadFirst, setUnreadFirst] = useState(false);
  const [starredFirst, setStarredFirst] = useState(false);
  const [attachmentsOnly, setAttachmentsOnly] = useState(false);
  const [showCompose, setShowCompose] = useState(false);
  const [replyToEmail, setReplyToEmail] = useState<Email | undefined>(undefined);
  const [forwardEmail, setForwardEmail] = useState<Email | undefined>(undefined);
  const [composePreset, setComposePreset] = useState<{ to?: string; cc?: string; bcc?: string; subject?: string; bodyHtml?: string } | undefined>(undefined);
  const [emailsLoading, setEmailsLoading] = useState(true);
  const [emailConfigured, setEmailConfigured] = useState<{ smtp: boolean; imap: boolean; mailboxAddress: string | null } | null>(null);
  const [mailAccounts, setMailAccounts] = useState<MailAccountSummary[]>([]);
  const [selectedMailAccountId, setSelectedMailAccountId] = useState<string | null>(null);
  const [editingMailAccountId, setEditingMailAccountId] = useState<string | null>(null);
  const [accountsLoading, setAccountsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showMailboxSettings, setShowMailboxSettings] = useState(false);
  const [mailboxSettings, setMailboxSettings] = useState<MailboxSettings | null>(null);
  const [mailboxForm, setMailboxForm] = useState<MailboxFormState>({ ...EMPTY_MAILBOX_FORM });
  const [mailboxSaving, setMailboxSaving] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState<DeleteConfirmationState>(null);
  const [disconnectConfirmation, setDisconnectConfirmation] = useState<MailAccountSummary | null>(null);
  const autoSyncAttemptedRef = useRef(false);
  const mailLoadRef = useRef(0);

  const activeMailAccount = mailAccounts.find((account) => account.id === selectedMailAccountId) || null;

  const loadMailAccounts = useCallback(async (preferredId?: string | null) => {
    try {
      const accounts = await getMailAccounts();
      setMailAccounts(accounts);
      const persisted = preferredId ?? window.localStorage.getItem('zodo:selectedMailAccount');
      const next = accounts.find((account) => account.id === persisted) || accounts.find((account) => account.isDefault) || accounts[0];
      setSelectedMailAccountId(next?.id || null);
      if (next) window.localStorage.setItem('zodo:selectedMailAccount', next.id);
    } catch {
      setMailAccounts([]);
      setSelectedMailAccountId(null);
    } finally {
      setAccountsLoading(false);
    }
  }, []);

  useEffect(() => { void loadMailAccounts(); }, [loadMailAccounts]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      void getMailAccounts().then(setMailAccounts).catch(() => undefined);
    }, 30000);
    return () => window.clearInterval(interval);
  }, []);

  const selectMailAccount = (accountId: string) => {
    if (accountId === selectedMailAccountId) return;
    mailLoadRef.current += 1;
    setSelectedMailAccountId(accountId);
    window.localStorage.setItem('zodo:selectedMailAccount', accountId);
    setEmailConfigured(null);
    setMailboxSettings(null);
    setEmails([]);
    setActiveEmail(null);
    setSelectedEmails([]);
    setShowCompose(false);
    autoSyncAttemptedRef.current = false;
  };

  const guardPermission = useCallback((allowed: boolean, action: string) => {
    if (allowed) return true;

    toast({
      title: "Permission Required",
      description: `You do not have permission to ${action}.`,
      variant: "destructive",
    });
    return false;
  }, [toast]);

  const refreshMailboxState = useCallback(async () => {
    if (!canReadMailboxSettings || !selectedMailAccountId) return;

    try {
      const settings = await getMailAccountSettings(selectedMailAccountId);
      setEmailConfigured({
        smtp: settings.smtp.configured,
        imap: settings.imap.configured,
        mailboxAddress: settings.mailboxAddress,
      });
      setMailboxSettings(settings);
      setMailboxForm(mapMailboxSettingsToForm(settings));
    } catch {
      setEmailConfigured({ smtp: false, imap: false, mailboxAddress: null });
      setMailboxSettings(null);
      setMailboxForm({ ...EMPTY_MAILBOX_FORM });
    }
  }, [canReadMailboxSettings, selectedMailAccountId]);

  useEffect(() => {
    void refreshMailboxState();
  }, [refreshMailboxState]);

  const loadLabels = useCallback(async () => {
    if (!canViewEmails) return;

    try {
      const nextLabels = await apiGetEmailLabels();
      if (Array.isArray(nextLabels) && nextLabels.length > 0) {
        setAvailableLabels(nextLabels.map((label) => ({
          id: label.id,
          name: label.name,
          color: label.color || "hsl(var(--muted-foreground))",
        })));
      } else {
        setAvailableLabels(DEFAULT_EMAIL_LABELS);
      }
    } catch {
      setAvailableLabels(DEFAULT_EMAIL_LABELS);
    }
  }, [canViewEmails]);

  useEffect(() => {
    void loadLabels();
  }, [loadLabels]);

  const patchEmailInState = useCallback((emailId: string, updater: (email: Email) => Email) => {
    setEmails((prev) => prev.map((email) => (email.id === emailId ? updater(email) : email)));
    setActiveEmail((prev) => (prev?.id === emailId ? updater(prev) : prev));
  }, []);

  const mergeEmailResponse = useCallback((response: EmailResponse) => {
    const mapped = mapEmailResponseToEmail(response);

    setEmails((prev) =>
      prev.map((email) =>
        email.id === mapped.id
          ? {
              ...email,
              ...mapped,
              from: { ...email.from, ...mapped.from },
            }
          : email,
      ),
    );

    setActiveEmail((prev) =>
      prev?.id === mapped.id
        ? {
            ...prev,
            ...mapped,
            from: { ...prev.from, ...mapped.from },
          }
        : prev,
    );
  }, []);

  // Fetch emails from API
  const loadEmails = useCallback(async (silent = false) => {
    if (!canViewEmails || !selectedMailAccountId) {
      setEmails([]);
      setEmailsLoading(false);
      return;
    }

    const requestId = ++mailLoadRef.current;
    try {
      if (!silent) setEmailsLoading(true);
      const selectedApiFolder = folderToApiFolder(selectedFolder);
      const [allEmailsData, selectedFolderData] = await Promise.all([
        apiGetEmails({ mailAccountId: selectedMailAccountId, limit: 200 }),
        selectedApiFolder
          ? apiGetEmails({ mailAccountId: selectedMailAccountId, folder: selectedApiFolder, limit: 200 })
          : Promise.resolve([]),
      ]);
      const mappedAll: Email[] = (Array.isArray(allEmailsData) ? allEmailsData : []).map((email) =>
        mapEmailResponseToEmail(email as EmailResponse),
      );
      const mappedSelected: Email[] = (Array.isArray(selectedFolderData) ? selectedFolderData : []).map((email) =>
        mapEmailResponseToEmail(email as EmailResponse),
      );
      if (requestId === mailLoadRef.current) setEmails(mergeEmailCollections(mappedAll, mappedSelected));
    } catch (err) {
      console.error('Failed to load emails:', err);
    } finally {
      if (requestId === mailLoadRef.current) setEmailsLoading(false);
    }
  }, [canViewEmails, selectedFolder, selectedMailAccountId]);

  // Initial load
  useEffect(() => {
    void loadEmails();
  }, [loadEmails]);

  // Auto-refresh every 30 seconds (silent — no loading spinner)
  useEffect(() => {
    if (!canViewEmails) return;

    const interval = setInterval(() => {
      void loadEmails(true);
    }, 30000);
    return () => clearInterval(interval);
  }, [canViewEmails, loadEmails]);

  // If IMAP is configured but we have no imported emails yet, try one silent sync.
  useEffect(() => {
    if (!canViewEmails || !selectedMailAccountId || !emailConfigured?.imap || emailsLoading || emails.length > 0 || autoSyncAttemptedRef.current) {
      return;
    }

    autoSyncAttemptedRef.current = true;
    let cancelled = false;

    const syncMailbox = async () => {
      setIsRefreshing(true);
      try {
        const result = await fetchEmailsNow(selectedMailAccountId || undefined);
        if (cancelled) return;

        if (result.error) {
          toast({ title: "Inbox sync failed", description: result.error, variant: "destructive" });
          return;
        }

        await loadEmails(true);
        if (cancelled || result.fetched <= 0) return;

        toast({
          title: "Mailbox Synced",
          description: `${result.fetched} email(s) imported into Zodo Mail.`,
        });
      } catch (err) {
        console.error("Initial mailbox sync failed:", err);
      } finally {
        if (!cancelled) {
          setIsRefreshing(false);
        }
      }
    };

    void syncMailbox();

    return () => {
      cancelled = true;
    };
  }, [canViewEmails, selectedMailAccountId, emailConfigured, emailsLoading, emails.length, loadEmails, toast]);

  useEffect(() => {
    if (!canSendEmails) {
      setShowCompose(false);
      setReplyToEmail(undefined);
      setForwardEmail(undefined);
      setComposePreset(undefined);
    }

    if (!canViewEmails) {
      setEmails([]);
      setSelectedEmails([]);
      setActiveEmail(null);
      setEmailsLoading(false);
    }

    if (!canDeleteEmails) {
      setDeleteConfirmation(null);
    }

    if (!canAccessMailboxSettings) {
      setShowMailboxSettings(false);
    }
  }, [canAccessMailboxSettings, canDeleteEmails, canSendEmails, canViewEmails]);

  // Filtered emails
  const filteredEmails = useMemo(() => {
    let result = emails.filter((e) => {
      if (isEmailSnoozed(e)) return false;
      if (selectedFolder === "starred") return e.starred;
      if (selectedFolder === "important") return e.important;
      return e.folder === selectedFolder;
    });

    if (selectedLabelId) {
      result = result.filter((email) => email.labels.includes(selectedLabelId));
    }

    if (attachmentsOnly) {
      result = result.filter((email) => email.hasAttachments);
    }

    if (searchTerm) {
      result = result.filter(
        (e) =>
          e.subject.toLowerCase().includes(searchTerm.toLowerCase()) ||
          e.from.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
          e.preview.toLowerCase().includes(searchTerm.toLowerCase())
      );
    }

    return [...result].sort((a, b) => {
      if (unreadFirst && a.read !== b.read) {
        return Number(a.read) - Number(b.read);
      }

      if (starredFirst && a.starred !== b.starred) {
        return Number(b.starred) - Number(a.starred);
      }

      if (sortPreference === "sender") {
        return a.from.name.localeCompare(b.from.name);
      }

      if (sortPreference === "subject") {
        return a.subject.localeCompare(b.subject);
      }

      return (b.sortAt || 0) - (a.sortAt || 0);
    });
  }, [attachmentsOnly, emails, searchTerm, selectedFolder, selectedLabelId, sortPreference, starredFirst, unreadFirst]);

  // Unread count
  const unreadCount = useMemo(() => {
    return emails.filter((e) => !e.read && e.folder === "inbox" && !isEmailSnoozed(e)).length;
  }, [emails]);

  // Folder counts
  const folderCounts = useMemo(() => {
    return folders.map((f) => ({
      ...f,
      count:
        f.id === "inbox"
          ? unreadCount
          : f.id === "starred"
            ? emails.filter((e) => e.starred && !isEmailSnoozed(e)).length
            : f.id === "important"
              ? emails.filter((e) => e.important && !isEmailSnoozed(e)).length
              : emails.filter((e) => e.folder === f.id).length,
    }));
  }, [emails, unreadCount]);

  // Handlers
  const handleSelectEmail = (emailId: string) => {
    if (!guardPermission(canViewEmails, "select emails")) return;

    setSelectedEmails((prev) =>
      prev.includes(emailId)
        ? prev.filter((id) => id !== emailId)
        : [...prev, emailId]
    );
  };

  const handleSelectAll = () => {
    if (!guardPermission(canViewEmails, "select emails")) return;

    if (filteredEmails.length === 0 || selectedEmails.length === filteredEmails.length) {
      setSelectedEmails([]);
    } else {
      setSelectedEmails(filteredEmails.map((e) => e.id));
    }
  };

  const handleStarEmail = async (emailId: string) => {
    if (!guardPermission(canViewEmails, "star emails")) return;

    const email = emails.find((e) => e.id === emailId);
    if (!email) return;

    const newStarred = !email.starred;
    patchEmailInState(emailId, (current) => ({ ...current, starred: newStarred }));
    try {
      const updated = await apiToggleStar(emailId, newStarred);
      mergeEmailResponse(updated);
    } catch {
      patchEmailInState(emailId, (current) => ({ ...current, starred: email.starred }));
    }
  };

  const handleReadStatus = async (emailId: string, isRead: boolean) => {
    if (!guardPermission(canViewEmails, "update email read status")) return;

    const email = emails.find((entry) => entry.id === emailId);
    if (!email) return;

    patchEmailInState(emailId, (current) => ({ ...current, read: isRead }));
    try {
      const updated = await apiUpdateReadStatus(emailId, isRead);
      mergeEmailResponse(updated);
    } catch {
      patchEmailInState(emailId, (current) => ({ ...current, read: email.read }));
    }
  };

  const handleArchiveEmail = useCallback(async (emailId: string) => {
    if (!guardPermission(canViewEmails, "archive emails")) return;

    const email = emails.find((entry) => entry.id === emailId);
    if (!email) return;

    patchEmailInState(emailId, (current) => ({ ...current, folder: "archive" }));
    if (activeEmail?.id === emailId) {
      setActiveEmail(null);
    }
    try {
      const updated = await apiMoveToFolder(emailId, 'ARCHIVE');
      mergeEmailResponse(updated);
      toast({ title: "Email Archived", description: "The email has been moved to archive." });
    } catch {
      patchEmailInState(emailId, (current) => ({ ...current, folder: email.folder }));
      toast({ title: "Archive Failed", description: "Could not archive the email.", variant: "destructive" });
    }
  }, [activeEmail, canViewEmails, emails, guardPermission, mergeEmailResponse, patchEmailInState, toast]);

  const requestDeleteConfirmation = (ids: string[]) => {
    if (!guardPermission(canDeleteEmails, "delete emails")) return;

    const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
    if (uniqueIds.length === 0) return;
    setDeleteConfirmation({ ids: uniqueIds, count: uniqueIds.length });
  };

  const handleDeleteEmail = async (emailId: string) => {
    if (!guardPermission(canDeleteEmails, "delete emails")) return;

    const email = emails.find((entry) => entry.id === emailId);
    if (!email) return;
    const previousActiveEmail = activeEmail;

    if (email.folder === "trash") {
      requestDeleteConfirmation([emailId]);
      return;
    }

    patchEmailInState(emailId, (current) => ({ ...current, folder: "trash" }));
    if (activeEmail?.id === emailId && selectedFolder !== "trash") {
      setActiveEmail(null);
    }

    try {
      const updated = await apiMoveToFolder(emailId, "TRASH");
      mergeEmailResponse(updated);
      toast({
        title: "Moved to Trash",
        description: "The email has been moved to trash.",
      });
    } catch {
      patchEmailInState(emailId, (current) => ({ ...current, folder: email.folder }));
      setActiveEmail(previousActiveEmail);
      toast({
        title: "Delete Failed",
        description: "Could not move the email to trash.",
        variant: "destructive",
      });
    }
  };

  const handleMoveToSpam = async (emailId: string) => {
    if (!guardPermission(canViewEmails, "move emails between folders")) return;

    const email = emails.find((entry) => entry.id === emailId);
    if (!email) return;

    const targetFolder = email.folder === "spam" ? "inbox" : "spam";
    patchEmailInState(emailId, (current) => ({ ...current, folder: targetFolder }));
    if (activeEmail?.id === emailId && targetFolder !== selectedFolder) {
      setActiveEmail(null);
    }

    try {
      const updated = await apiMoveToFolder(emailId, targetFolder === "spam" ? "SPAM" : "INBOX");
      mergeEmailResponse(updated);
      toast({
        title: targetFolder === "spam" ? "Moved to Spam" : "Moved to Inbox",
        description: targetFolder === "spam"
          ? "The email has been moved to spam."
          : "The email has been removed from spam.",
      });
    } catch {
      patchEmailInState(emailId, (current) => ({ ...current, folder: email.folder }));
      toast({
        title: "Update Failed",
        description: targetFolder === "spam" ? "Could not move the email to spam." : "Could not move the email back to inbox.",
        variant: "destructive",
      });
    }
  };

  const handlePermanentlyDeleteEmail = (emailId: string) => {
    if (!guardPermission(canDeleteEmails, "permanently delete emails")) return;
    requestDeleteConfirmation([emailId]);
  };

  const confirmDeleteEmails = async () => {
    if (!guardPermission(canDeleteEmails, "permanently delete emails")) {
      setDeleteConfirmation(null);
      return;
    }

    const ids = deleteConfirmation?.ids || [];
    if (ids.length === 0) return;

    const previousEmails = emails;
    const previousActiveEmail = activeEmail;
    const previousSelectedEmails = selectedEmails;

    setEmails((prev) => prev.filter((email) => !ids.includes(email.id)));
    if (activeEmail && ids.includes(activeEmail.id)) {
      setActiveEmail(null);
    }
    setSelectedEmails((prev) => prev.filter((id) => !ids.includes(id)));
    setDeleteConfirmation(null);

    try {
      await Promise.all(ids.map((id) => apiPermanentlyDeleteEmail(id)));
      toast({
        title: ids.length === 1 ? "Email Deleted" : "Emails Deleted",
        description: ids.length === 1
          ? "The email has been permanently deleted and cannot be recovered."
          : `${ids.length} emails have been permanently deleted and cannot be recovered.`,
      });
    } catch {
      setEmails(previousEmails);
      setActiveEmail(previousActiveEmail);
      setSelectedEmails(previousSelectedEmails);
      toast({
        title: "Delete Failed",
        description: "Could not permanently delete the selected email.",
        variant: "destructive",
      });
      void loadEmails(true);
    }
  };

  const handleBulkAction = async (action: "archive" | "delete" | "read" | "unread" | "spam" | "inbox" | "permanentDelete") => {
    const isDeleteAction = action === "delete" || action === "permanentDelete";
    if (!guardPermission(
      isDeleteAction ? canDeleteEmails : canViewEmails,
      isDeleteAction ? "delete emails" : "update emails",
    )) return;

    const ids = [...selectedEmails];
    if (ids.length === 0) return;

    if (action === "permanentDelete") {
      requestDeleteConfirmation(ids);
      return;
    }

    if (action === "delete") {
      const selectedEntries = emails.filter((email) => ids.includes(email.id));
      const allInTrash = selectedEntries.length > 0 && selectedEntries.every((email) => email.folder === "trash");

      if (allInTrash) {
        requestDeleteConfirmation(ids);
        return;
      }

      const previousEmails = emails;
      const previousActiveEmail = activeEmail;

      setEmails((prev) => prev.map((email) => (
        ids.includes(email.id)
          ? { ...email, folder: "trash" }
          : email
      )));
      setSelectedEmails([]);
      if (activeEmail && ids.includes(activeEmail.id) && selectedFolder !== "trash") {
        setActiveEmail(null);
      }

      toast({
        title: "Moved to Trash",
        description: `${ids.length} email(s) moved to trash.`,
      });

      try {
        const updatedEmails = await Promise.all(ids.map((id) => apiMoveToFolder(id, "TRASH")));
        updatedEmails.forEach(mergeEmailResponse);
      } catch {
        setEmails(previousEmails);
        setActiveEmail(previousActiveEmail);
        toast({
          title: "Delete Failed",
          description: "Could not move the selected emails to trash.",
          variant: "destructive",
        });
        void loadEmails(true);
      }
      return;
    }

    // Optimistic local update
    setEmails((prev) => prev.map((e) => {
      if (!ids.includes(e.id)) return e;
      switch (action) {
        case "archive":
          return { ...e, folder: "archive" };
        case "spam":
          return { ...e, folder: "spam" };
        case "inbox":
          return { ...e, folder: "inbox" };
        case "read":
          return { ...e, read: true };
        case "unread":
          return { ...e, read: false };
        default:
          return e;
      }
    }));
    setSelectedEmails([]);
    toast({
      title: "Action Completed",
      description: `${ids.length} email(s) updated.`,
    });

    // Persist to backend
    try {
      await Promise.all(ids.map((id) => {
        switch (action) {
          case "archive": return apiMoveToFolder(id, 'ARCHIVE');
          case "spam": return apiMoveToFolder(id, 'SPAM');
          case "inbox": return apiMoveToFolder(id, 'INBOX');
          case "read": return apiUpdateReadStatus(id, true);
          case "unread": return apiUpdateReadStatus(id, false);
        }
      }));
    } catch {
      // If persisting fails, reload to get correct state
      void loadEmails(true);
    }
  };

  const handleBulkStarSelected = async () => {
    if (!guardPermission(canViewEmails, "star emails")) return;

    const ids = [...selectedEmails];
    if (ids.length === 0) return;

    setEmails((prev) => prev.map((email) => (
      ids.includes(email.id) ? { ...email, starred: true } : email
    )));

    try {
      await Promise.all(ids.map((id) => apiToggleStar(id, true)));
      toast({ title: "Emails Starred", description: `${ids.length} email(s) starred.` });
    } catch {
      void loadEmails(true);
      toast({ title: "Update Failed", description: "Could not star the selected emails.", variant: "destructive" });
    }
  };

  const handleBulkMarkImportant = async () => {
    if (!guardPermission(canViewEmails, "update email importance")) return;

    const ids = [...selectedEmails];
    if (ids.length === 0) return;

    setEmails((prev) => prev.map((email) => (
      ids.includes(email.id) ? { ...email, important: true } : email
    )));

    try {
      await Promise.all(ids.map((id) => apiToggleImportant(id, true)));
      toast({ title: "Emails Updated", description: `${ids.length} email(s) marked as important.` });
    } catch {
      void loadEmails(true);
      toast({ title: "Update Failed", description: "Could not update the selected emails.", variant: "destructive" });
    }
  };

  const handleOpenEmail = useCallback(async (email: Email) => {
    if (!guardPermission(canViewEmails, "read emails")) return;

    setActiveEmail(email);
    if (!email.read) {
      patchEmailInState(email.id, (current) => ({ ...current, read: true }));
      try {
        const updated = await apiUpdateReadStatus(email.id, true);
        mergeEmailResponse(updated);
      } catch {
        patchEmailInState(email.id, (current) => ({ ...current, read: email.read }));
      }
    }
  }, [canViewEmails, guardPermission, mergeEmailResponse, patchEmailInState]);

  const handleReply = useCallback(() => {
    if (!guardPermission(canSendEmails, "reply to emails")) return;

    if (activeEmail) {
      setComposePreset(undefined);
      setForwardEmail(undefined);
      setReplyToEmail(activeEmail);
      setActiveEmail(null);
      setShowCompose(true);
    }
  }, [activeEmail, canSendEmails, guardPermission]);

  const handleReplyAll = () => {
    if (!guardPermission(canSendEmails, "reply to emails")) return;

    if (!activeEmail) return;

    const ownAddresses = new Set(
      [emailConfigured?.mailboxAddress, mailboxForm.senderEmail]
        .filter(Boolean)
        .map((email) => String(email).trim().toLowerCase()),
    );

    const toRecipients = [activeEmail.from.email, ...activeEmail.to.map((recipient) => recipient.email)]
      .filter(Boolean)
      .filter((email) => !ownAddresses.has(email.trim().toLowerCase()));
    const uniqueToRecipients = Array.from(new Set(toRecipients));

    const ccRecipients = (activeEmail.cc || [])
      .map((recipient) => recipient.email)
      .filter(Boolean)
      .filter((email) => !ownAddresses.has(email.trim().toLowerCase()) && !uniqueToRecipients.includes(email));

    const quotedReply = plainTextToHtml(
      `\n\nOn ${activeEmail.date} at ${activeEmail.time}, ${activeEmail.from.name} <${activeEmail.from.email}> wrote:\n${htmlToPlainText(activeEmail.body)}`,
    );

    setReplyToEmail(undefined);
    setForwardEmail(undefined);
    setComposePreset({
      to: uniqueToRecipients.join(", "),
      cc: Array.from(new Set(ccRecipients)).join(", "),
      subject: `Re: ${activeEmail.subject}`,
      bodyHtml: quotedReply,
    });
    setActiveEmail(null);
    setShowCompose(true);
  };

  const handleForward = () => {
    if (!guardPermission(canSendEmails, "forward emails")) return;

    if (activeEmail) {
      setComposePreset(undefined);
      setReplyToEmail(undefined);
      setForwardEmail(activeEmail);
      setActiveEmail(null);
      setShowCompose(true);
    }
  };

  const handleToggleImportant = async (emailId: string) => {
    if (!guardPermission(canViewEmails, "update email importance")) return;

    const email = emails.find((entry) => entry.id === emailId);
    if (!email) return;

    const nextImportant = !email.important;
    patchEmailInState(emailId, (current) => ({ ...current, important: nextImportant }));

    try {
      const updated = await apiToggleImportant(emailId, nextImportant);
      mergeEmailResponse(updated);
      toast({
        title: nextImportant ? "Marked Important" : "Importance Removed",
        description: nextImportant ? "The email is now marked as important." : "The email is no longer marked as important.",
      });
    } catch {
      patchEmailInState(emailId, (current) => ({ ...current, important: email.important }));
      toast({ title: "Update Failed", description: "Could not update email importance.", variant: "destructive" });
    }
  };

  const handleToggleLabel = async (emailId: string, labelId: string) => {
    if (!guardPermission(canViewEmails, "update email labels")) return;

    const email = emails.find((entry) => entry.id === emailId);
    if (!email) return;

    const labelIds = email.labels.includes(labelId)
      ? email.labels.filter((id) => id !== labelId)
      : [...email.labels, labelId];

    patchEmailInState(emailId, (current) => ({ ...current, labels: labelIds }));

    try {
      const updated = await apiSetEmailLabels(emailId, labelIds);
      mergeEmailResponse(updated);
    } catch {
      patchEmailInState(emailId, (current) => ({ ...current, labels: email.labels }));
      toast({ title: "Label Update Failed", description: "Could not update email labels.", variant: "destructive" });
    }
  };

  const handleSnoozeEmail = async (emailId: string) => {
    if (!guardPermission(canViewEmails, "snooze emails")) return;

    const email = emails.find((entry) => entry.id === emailId);
    if (!email) return;

    const snoozedUntil = getTomorrowMorningIso();
    patchEmailInState(emailId, (current) => ({ ...current, snoozedUntil }));

    if (activeEmail?.id === emailId) {
      setActiveEmail(null);
    }

    try {
      const updated = await apiSnoozeEmail(emailId, snoozedUntil);
      mergeEmailResponse(updated);
      toast({
        title: "Email Snoozed",
        description: "The email will return to your inbox tomorrow morning.",
      });
    } catch {
      patchEmailInState(emailId, (current) => ({ ...current, snoozedUntil: email.snoozedUntil ?? null }));
      toast({ title: "Snooze Failed", description: "Could not snooze the email.", variant: "destructive" });
    }
  };

  const handlePrintEmail = useCallback((email: Email) => {
    if (!guardPermission(canViewEmails, "print emails")) return;

    void printEmailDocument({
      subject: email.subject,
      from: email.from,
      to: email.to,
      cc: email.cc,
      bcc: email.bcc,
      dateLabel: `${email.date} ${email.time}`,
      bodyHtml: email.body,
      attachments: (email.attachments || []).map((attachment) => ({
        name: attachment.name,
        size: attachment.size,
        type: attachment.type,
      })),
    }).catch(() => {
      toast({
        title: "Print Failed",
        description: "Could not open the email for printing.",
        variant: "destructive",
      });
    });
  }, [canViewEmails, guardPermission, toast]);

  const handleDownloadEmail = useCallback((email: Email) => {
    if (!guardPermission(canViewEmails, "download emails")) return;

    const html = `
      <html>
        <head><meta charset="utf-8" /><title>${escapeHtml(email.subject)}</title></head>
        <body>
          <h1>${escapeHtml(email.subject)}</h1>
          <p><strong>From:</strong> ${escapeHtml(email.from.name)} &lt;${escapeHtml(email.from.email)}&gt;</p>
          <p><strong>To:</strong> ${escapeHtml(email.to.map((recipient) => recipient.email).join(", "))}</p>
          <p><strong>Date:</strong> ${escapeHtml(`${email.date} ${email.time}`)}</p>
          <hr />
          <div>${sanitizeEmailHtmlForDisplay(email.body)}</div>
        </body>
      </html>
    `;

    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = window.URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${email.subject.replace(/[^a-z0-9-_]+/gi, "_").slice(0, 80) || "email"}.html`;
    anchor.click();
    window.URL.revokeObjectURL(url);
  }, [canViewEmails, guardPermission]);

  const handleDownloadAttachment = useCallback(async (email: Email, attachment: Attachment) => {
    if (!guardPermission(canViewEmails, "download email attachments")) return;

    try {
      await apiDownloadEmailAttachment(email.id, attachment.id, attachment.name);
    } catch {
      toast({
        title: "Attachment Download Failed",
        description: "The attachment could not be downloaded or is no longer available.",
        variant: "destructive",
      });
    }
  }, [canViewEmails, guardPermission, toast]);

  const handleCreateLabel = async () => {
    if (!guardPermission(canViewEmails, "create email labels")) return;

    const name = window.prompt("Enter a new label name");
    if (!name || !name.trim()) return;

    const color = NEW_LABEL_COLORS[availableLabels.length % NEW_LABEL_COLORS.length];

    try {
      const created = await apiCreateEmailLabel({ name: name.trim(), color });
      setAvailableLabels((prev) => [...prev, {
        id: created.id,
        name: created.name,
        color: created.color || color,
      }]);
      toast({ title: "Label Created", description: `${created.name} is now available in Zodo Mail.` });
    } catch {
      toast({ title: "Label Creation Failed", description: "Could not create the label.", variant: "destructive" });
    }
  };

  const handleRefresh = async () => {
    if (!guardPermission(canViewEmails && Boolean(selectedMailAccountId), "fetch emails")) return;

    setIsRefreshing(true);
    toast({ title: "Refreshing", description: "Fetching new emails from server..." });
    try {
      const result = await fetchEmailsNow(selectedMailAccountId || undefined);
      if (result.error) throw new Error(result.error);
      await loadEmails(true);
      if (result.fetched > 0) {
        toast({ title: "New Emails", description: `${result.fetched} new email(s) received.` });
      } else {
        toast({ title: "Up to Date", description: "No new emails found." });
      }
    } catch (error) {
      toast({ title: "Refresh Failed", description: error instanceof Error ? error.message : "Could not fetch emails.", variant: "destructive" });
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    const handleMailboxShortcuts = (event: KeyboardEvent) => {
      if (
        !canViewEmails ||
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.shiftKey ||
        isEditableElement(event.target) ||
        showCompose ||
        showMailboxSettings ||
        Boolean(deleteConfirmation)
      ) {
        return;
      }

      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (filteredEmails.length === 0) return;

        event.preventDefault();

        const currentIndex = activeEmail
          ? filteredEmails.findIndex((email) => email.id === activeEmail.id)
          : -1;
        const nextIndex = event.key === "ArrowDown"
          ? Math.min(currentIndex + 1, filteredEmails.length - 1)
          : currentIndex <= 0
            ? 0
            : currentIndex - 1;

        const nextEmail = filteredEmails[nextIndex];
        if (nextEmail) {
          void handleOpenEmail(nextEmail);
        }
        return;
      }

      const key = event.key.toLowerCase();

      if (key === "r" && activeEmail && canSendEmails) {
        event.preventDefault();
        handleReply();
        return;
      }

      if (key === "e" && activeEmail) {
        event.preventDefault();
        void handleArchiveEmail(activeEmail.id);
      }
    };

    window.addEventListener("keydown", handleMailboxShortcuts);
    return () => window.removeEventListener("keydown", handleMailboxShortcuts);
  }, [
    activeEmail,
    canSendEmails,
    canViewEmails,
    deleteConfirmation,
    filteredEmails,
    handleArchiveEmail,
    handleOpenEmail,
    handleReply,
    showCompose,
    showMailboxSettings,
  ]);

  const handleOpenCompose = () => {
    if (!guardPermission(canSendEmails && Boolean(selectedMailAccountId), "compose emails")) return;

    setComposePreset(undefined);
    setReplyToEmail(undefined);
    setForwardEmail(undefined);
    setShowCompose(true);
  };

  const handleOpenMailboxSettings = () => {
    if (!guardPermission(canAccessMailboxSettings, "access mailbox settings")) return;
    setEditingMailAccountId(selectedMailAccountId);
    setMailboxForm(mapMailboxSettingsToForm(mailboxSettings));
    setShowMailboxSettings(true);
  };

  const handleAddMailAccount = () => {
    if (!guardPermission(canAccessMailboxSettings, "add a mail account")) return;
    setEditingMailAccountId(null);
    setMailboxForm({ ...EMPTY_MAILBOX_FORM });
    setShowMailboxSettings(true);
  };

  const handleSaveMailboxSettings = async () => {
    if (!guardPermission(canAccessMailboxSettings, "update mailbox settings")) return;

    const smtpHost = mailboxForm.smtpHost.trim();
    const smtpUsername = mailboxForm.smtpUsername.trim();
    const senderEmail = mailboxForm.senderEmail.trim();
    const imapHost = mailboxForm.imapHost.trim();
    const imapUsername = mailboxForm.imapUsername.trim();

    if (!smtpHost || !smtpUsername) {
      toast({
        title: "Missing SMTP Fields",
        description: "SMTP host and username are required to send mail.",
        variant: "destructive",
      });
      return;
    }
    if (Boolean(imapHost) !== Boolean(imapUsername)) {
      toast({
        title: "Incomplete IMAP Settings",
        description: "Enter both IMAP host and username to sync incoming mail.",
        variant: "destructive",
      });
      return;
    }

    setMailboxSaving(true);
    try {
      const smtpPort = Number(mailboxForm.smtpPort || 587);
      const imapPort = Number(mailboxForm.imapPort || 993);
      const payload: UpdateMailboxSettingsPayload = {
        smtp: {
          host: smtpHost,
          port: smtpPort,
          username: smtpUsername,
          password: mailboxForm.smtpPassword,
          encryption: normalizeSmtpEncryption(smtpPort, mailboxForm.smtpEncryption),
          senderName: mailboxForm.senderName.trim(),
          senderEmail: senderEmail || smtpUsername,
        },
        ...(imapHost && imapUsername ? { imap: {
          host: imapHost,
          port: imapPort,
          username: imapUsername,
          password: mailboxForm.imapPassword,
          encryption: normalizeImapEncryption(imapPort, mailboxForm.imapEncryption),
        } } : {}),
      };

      const accountAddress = senderEmail || smtpUsername;
      let settings: MailboxSettings;
      let savedAccountId: string;
      if (editingMailAccountId) {
        settings = await updateMailAccount(editingMailAccountId, payload);
        savedAccountId = editingMailAccountId;
      } else {
        const created = await createMailAccount(accountAddress, payload);
        settings = created;
        savedAccountId = created.id;
      }
      setEditingMailAccountId(savedAccountId);
      if (savedAccountId !== selectedMailAccountId) {
        mailLoadRef.current += 1;
        setEmails([]);
        setActiveEmail(null);
        setSelectedEmails([]);
      }
      const connectionTest = (settings as any).connectionTest as { ok: boolean; error?: string } | undefined;
      await loadMailAccounts(savedAccountId);
      setMailboxSettings(settings);
      setMailboxForm(mapMailboxSettingsToForm(settings));
      setEmailConfigured({
        smtp: settings.smtp.configured,
        imap: settings.imap.configured,
        mailboxAddress: settings.mailboxAddress,
      });
      autoSyncAttemptedRef.current = false;
      if (!connectionTest || connectionTest.ok) {
        setShowMailboxSettings(false);
      }
      if (canViewEmails && settings.imap.configured && (!connectionTest || connectionTest.ok)) {
        const sync = await fetchEmailsNow(savedAccountId);
        if (sync.error) {
          toast({ title: "Inbox sync failed", description: sync.error, variant: "destructive" });
        }
      }
      if (connectionTest?.ok) {
        toast({
          title: "SMTP verified",
          description: "Mailbox settings were saved and the SMTP connection test passed.",
        });
      } else if (connectionTest && !connectionTest.ok) {
        toast({
          title: "SMTP saved, but connection failed",
          description: connectionTest.error || "Could not verify SMTP. Check host, port, encryption, username, and password.",
          variant: "destructive",
        });
      } else {
        toast({
          title: "Mailbox Connected",
          description: "Your personal Zodo Mail settings were saved successfully.",
        });
      }
      if (canViewEmails && editingMailAccountId && (!connectionTest || connectionTest.ok)) await loadEmails(true);
    } catch (err: any) {
      toast({
        title: "Mailbox Save Failed",
        description: err?.response?.data?.message || err?.message || "Could not save mailbox settings.",
        variant: "destructive",
      });
    } finally {
      setMailboxSaving(false);
    }
  };

  const handleSetDefaultMailAccount = async () => {
    if (!selectedMailAccountId) return;
    try {
      await setDefaultMailAccount(selectedMailAccountId);
      await loadMailAccounts(selectedMailAccountId);
      toast({ title: "Default account updated" });
    } catch {
      toast({ title: "Could not update default account", variant: "destructive" });
    }
  };

  const handleDisconnectMailAccount = async () => {
    if (!disconnectConfirmation) return;
    try {
      await disconnectMailAccount(disconnectConfirmation.id);
      window.localStorage.removeItem('zodo:selectedMailAccount');
      setDisconnectConfirmation(null);
      setEmailConfigured(null);
      setMailboxSettings(null);
      setEmails([]);
      await loadMailAccounts(null);
      toast({ title: "Account disconnected" });
    } catch {
      toast({ title: "Could not disconnect account", variant: "destructive" });
    }
  };

  const accountSwitcher = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="sales-mail-top-button max-w-[250px]" aria-label="Switch mail account" title="Switch mail account">
          <Mail size={15} />
          <span className="truncate">{activeMailAccount?.address || "Mail accounts"}</span>
          <ChevronDown size={14} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72 rounded-md">
        {mailAccounts.map((account) => (
          <DropdownMenuItem key={account.id} onClick={() => selectMailAccount(account.id)} className="flex items-center justify-between gap-3">
            <span className="min-w-0 flex flex-col">
              <span className="truncate">{account.address}{account.isDefault ? " (default)" : ""}</span>
              <span className="text-xs text-muted-foreground">{account.smtpConfigured && account.imapConfigured ? "Connected" : account.smtpConfigured ? "Sending only" : account.imapConfigured ? "Receiving only" : "Needs setup"}</span>
            </span>
            {account.unreadCount > 0 ? <span className="text-xs text-primary">{account.unreadCount}</span> : null}
          </DropdownMenuItem>
        ))}
        {canAccessMailboxSettings ? <DropdownMenuSeparator /> : null}
        {canAccessMailboxSettings ? <DropdownMenuItem onClick={handleAddMailAccount}><MailPlus size={15} className="mr-2" /> Add account</DropdownMenuItem> : null}
        {canAccessMailboxSettings && activeMailAccount ? <DropdownMenuItem onClick={handleOpenMailboxSettings}><Settings size={15} className="mr-2" /> Account settings</DropdownMenuItem> : null}
        {canAccessMailboxSettings && activeMailAccount && !activeMailAccount.isDefault ? <DropdownMenuItem onClick={() => void handleSetDefaultMailAccount()}>Set as default</DropdownMenuItem> : null}
        {canAccessMailboxSettings && activeMailAccount ? <DropdownMenuItem onClick={() => setDisconnectConfirmation(activeMailAccount)} className="text-destructive">Disconnect account</DropdownMenuItem> : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  // Config guard: show setup prompt if email not configured
  if (!accountsLoading && mailAccounts.length === 0) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-md w-full mx-4"
        >
          <div className="bg-card rounded-2xl shadow-card p-8 text-center">
            <div className="w-16 h-16 bg-primary/10 rounded-2xl flex items-center justify-center mx-auto mb-4">
              <Settings size={28} className="text-primary" />
            </div>
            <h2 className="text-xl font-bold text-foreground mb-2">Connect Your First Mail Account</h2>
            <p className="text-muted-foreground text-sm mb-6">
              Add an email address to send and receive mail in Zodo Mail.
            </p>
            <div className="space-y-3 text-left mb-6">
              {canSendEmails ? (
                <div className="flex items-center gap-3 px-4 py-3 bg-accent/5 rounded-lg border border-accent/20 text-sm text-accent">
                  <AlertCircle size={16} className="flex-shrink-0" />
                  <span>SMTP not configured — cannot send emails</span>
                </div>
              ) : null}
              {canViewEmails ? (
                <div className="flex items-center gap-3 px-4 py-3 bg-accent/5 rounded-lg border border-accent/20 text-sm text-accent">
                  <AlertCircle size={16} className="flex-shrink-0" />
                  <span>IMAP not configured — cannot receive emails</span>
                </div>
              ) : null}
            </div>
            {canAccessMailboxSettings ? (
              <button
                type="button"
                onClick={handleAddMailAccount}
                className="inline-flex items-center gap-2 px-6 py-3 bg-primary text-primary-foreground rounded-xl font-medium text-sm hover:bg-brand-active transition-colors"
              >
                <Settings size={16} />
                Add Mail Account
              </button>
            ) : (
              <p className="text-sm text-muted-foreground">Ask a team member with mail access to configure this mailbox.</p>
            )}
          </div>
        </motion.div>
        <MailboxSettingsDialog
          open={showMailboxSettings && canAccessMailboxSettings}
          isNew={!editingMailAccountId}
          onOpenChange={(open) => open ? handleAddMailAccount() : setShowMailboxSettings(false)}
          form={mailboxForm}
          onFormChange={(updater) => setMailboxForm((current) => updater(current))}
          onSave={() => void handleSaveMailboxSettings()}
          saving={mailboxSaving}
        />
      </div>
    );
  }

  return (
    <div className="sales-mail-workspace flex h-screen overflow-hidden bg-background" data-testid="sales-mail-workspace">

      <main
        className={cn(
          "flex-1 flex flex-col overflow-hidden transition-all duration-300"
        )}
      >
        {/* Header */}
        <header className={cn("crm-page-header sticky top-0 z-30 mx-4 mt-4 md:mx-5", !isMobile && canViewEmails && "hidden")}>
          <div>
            <div className="crm-toolbar-row gap-3">
              <CrmPageHeaderMeta page="/mail" />

              {/* Header Actions */}
              <div className={cn("crm-toolbar-actions", isMobile && "gap-2")}>
                {accountSwitcher}

                <Button
                  variant="outline"
                  onClick={handleOpenMailboxSettings}
                  className="crm-toolbar-button crm-toolbar-button-secondary hidden sm:inline-flex"
                >
                  <Settings size={16} className="mr-2" />
                  Account Settings
                </Button>

                <NotificationBell
                  buttonClassName={cn("border-0 bg-subtle hover:bg-border", isMobile ? "p-2" : "p-2.5")}
                  iconClassName="text-muted-foreground"
                  iconSize={isMobile ? 18 : 20}
                />

                <div className={cn("flex items-center gap-3 pl-3 border-l border-border", isMobile && "gap-2 pl-2")}>
                  <div className="h-10 w-10 rounded-md bg-subtle flex items-center justify-center text-foreground font-bold ">
                    SA
                  </div>
                  <div className="hidden sm:block">
                    <p className="text-sm font-semibold text-foreground">SAdmin</p>
                    <p className="text-xs text-muted-foreground">Administrator</p>
                  </div>
                  <ChevronDown size={16} className="text-muted-foreground" />
                </div>
              </div>
            </div>
          </div>
        </header>

        {!isMobile && canViewEmails ? (
          <header className="sales-mail-topbar">
            <div className="sales-mail-global-search">
              <Search size={16} aria-hidden="true" />
              <input type="search" value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="Search emails..." aria-label="Search emails" />
            </div>
            <div className="sales-mail-top-actions">
              {accountSwitcher}
              <button type="button" className="sales-mail-top-button" onClick={() => void handleRefresh()} disabled={isRefreshing} title="Refresh inbox">
                <RefreshCw size={15} className={isRefreshing ? "animate-spin" : ""} /> Refresh
              </button>
              {canAccessMailboxSettings ? <button type="button" className="sales-mail-top-button" onClick={handleOpenMailboxSettings} title="Mailbox settings"><Settings size={15} /> Mailbox</button> : null}
              {canSendEmails ? <button type="button" className="sales-mail-top-compose" onClick={handleOpenCompose}><Edit size={15} /> Compose</button> : null}
              <NotificationBell buttonClassName="sales-mail-notification" iconClassName="text-muted-foreground" iconSize={18} />
            </div>
          </header>
        ) : null}

        {/* Main Layout */}
        {!canViewEmails ? (
          <div className="flex flex-1 items-center justify-center bg-background p-6">
            <div className="w-full max-w-md rounded-card border border-border bg-card p-8 text-center shadow-card">
              <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-md bg-primary/10">
                <Send size={28} className="text-primary" />
              </div>
              <h2 className="text-xl font-semibold text-foreground">Send Email</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                You can compose and send email from your connected mailbox. Inbox access requires the View Emails permission.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-2">
                {canSendEmails ? (
                  <Button onClick={handleOpenCompose} className="rounded-md bg-primary text-primary-foreground hover:bg-brand-active">
                    <MailPlus size={16} className="mr-2" />
                    Compose
                  </Button>
                ) : null}
                <Button variant="outline" onClick={handleOpenMailboxSettings} className="rounded-md">
                  <Settings size={16} className="mr-2" />
                  Account Settings
                </Button>
              </div>
            </div>
          </div>
        ) : isMobile ? (
          <div className="flex flex-1 min-h-0 overflow-hidden">
            {activeEmail ? (
              <div className="flex-1 bg-card">
                <EmailDetailView
                  email={activeEmail}
                  labels={availableLabels}
                  isMobile
                  canSend={canSendEmails}
                  canDelete={canDeleteEmails}
                  onClose={() => setActiveEmail(null)}
                  onReply={handleReply}
                  onReplyAll={handleReplyAll}
                  onForward={handleForward}
                  onStar={() => handleStarEmail(activeEmail.id)}
                  onArchive={() => handleArchiveEmail(activeEmail.id)}
                  onDelete={() => handleDeleteEmail(activeEmail.id)}
                  onMoveToSpam={() => handleMoveToSpam(activeEmail.id)}
                  onDeletePermanently={() => handlePermanentlyDeleteEmail(activeEmail.id)}
                  onMarkRead={() => handleReadStatus(activeEmail.id, !activeEmail.read)}
                  onPrint={() => handlePrintEmail(activeEmail)}
                  onDownload={() => handleDownloadEmail(activeEmail)}
                  onDownloadAttachment={(attachment) => handleDownloadAttachment(activeEmail, attachment)}
                  onToggleLabel={(labelId) => handleToggleLabel(activeEmail.id, labelId)}
                  onToggleImportant={() => handleToggleImportant(activeEmail.id)}
                  onSnooze={() => handleSnoozeEmail(activeEmail.id)}
                />
              </div>
            ) : (
              <div className="flex flex-1 flex-col bg-card">
                <div className="space-y-3 border-b border-border p-3">
                  <div className="flex items-center gap-2">
                    <Select
                      value={selectedFolder}
                      onValueChange={(value) => {
                        setSelectedFolder(value);
                        setSelectedEmails([]);
                        setActiveEmail(null);
                      }}
                    >
                      <SelectTrigger className="h-10 flex-1 rounded-md border-border">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {folderCounts.map((folder) => (
                          <SelectItem key={folder.id} value={folder.id}>
                            {folder.name} {folder.count > 0 ? `(${folder.count})` : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={handleRefresh}
                      disabled={isRefreshing}
                      className="h-10 w-10 rounded-md border-border"
                    >
                      <RefreshCw size={16} className={isRefreshing ? "animate-spin" : ""} />
                    </Button>
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={handleOpenMailboxSettings}
                      className="h-10 w-10 rounded-md border-border"
                    >
                      <Settings size={16} />
                    </Button>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        value={searchTerm}
                        onChange={(event) => setSearchTerm(event.target.value)}
                        placeholder="Search emails..."
                        className="h-10 rounded-md border-border pl-9"
                      />
                    </div>
                    {canSendEmails ? (
                      <Button
                        className="h-10 rounded-md bg-primary px-4 text-primary-foreground hover:bg-brand-active"
                        onClick={handleOpenCompose}
                      >
                        <MailPlus size={16} className="mr-2" />
                        Compose
                      </Button>
                    ) : null}
                  </div>

                  {selectedEmails.length > 0 ? (
                    <div className="flex items-center gap-2 overflow-x-auto">
                      <span className="text-xs font-medium text-muted-foreground">{selectedEmails.length} selected</span>
                      <Button variant="outline" size="sm" onClick={() => handleBulkAction("archive")} className="rounded-md">
                        <Archive size={14} className="mr-1" />
                        Archive
                      </Button>
                      {canDeleteEmails ? (
                        <Button variant="outline" size="sm" onClick={() => handleBulkAction("delete")} className="rounded-md text-destructive border-destructive hover:bg-destructive">
                          <Trash2 size={14} className="mr-1" />
                          Delete
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <div className="flex-1 overflow-y-auto">
                  {filteredEmails.length > 0 ? (
                    <AnimatePresence>
                      {filteredEmails.map((email) => (
                        <EmailListItem
                          key={email.id}
                          email={email}
                          labels={availableLabels}
                          isSelected={selectedEmails.includes(email.id)}
                          isActive={activeEmail?.id === email.id}
                          isMobile
                          canDelete={canDeleteEmails}
                          onSelect={() => handleSelectEmail(email.id)}
                          onClick={() => void handleOpenEmail(email)}
                          onStar={() => handleStarEmail(email.id)}
                          onMarkRead={() => handleReadStatus(email.id, !email.read)}
                          onArchive={() => handleArchiveEmail(email.id)}
                          onDelete={() => handleDeleteEmail(email.id)}
                        />
                      ))}
                    </AnimatePresence>
                  ) : (
                    <motion.div
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="flex h-full flex-col items-center justify-center px-6 py-20 text-center"
                    >
                      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-subtle">
                        <Inbox size={30} className="text-muted-foreground" />
                      </div>
                      <h3 className="text-lg font-semibold text-foreground">
                        {searchTerm ? "No emails found" : "No emails here"}
                      </h3>
                      <p className="mt-2 max-w-xs text-sm text-muted-foreground">
                        {searchTerm
                          ? `No emails match "${searchTerm}". Try a different search.`
                          : `Your ${selectedFolder} is empty.`}
                      </p>
                    </motion.div>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
        <div className="sales-mail-desktop flex flex-1 min-h-0 overflow-hidden">
          {/* Folders Sidebar */}
          <aside className="sales-mail-folder-rail w-64 border-r border-border bg-card p-4 flex flex-col min-h-0 overflow-y-auto" aria-label="Mail folders">
            {/* Compose Button */}
            {canSendEmails ? (
              <Button
                onClick={handleOpenCompose}
                className="sales-mail-rail-compose w-full h-12 bg-primary hover:bg-brand-active text-primary-foreground rounded-md mb-6"
              >
                <MailPlus size={18} className="mr-2" />
                Compose
              </Button>
            ) : null}

            <div className="sales-mail-rail-art" aria-hidden="true"><Mail size={48} strokeWidth={1.5} /></div>

            {/* Folders */}
            <nav className="sales-mail-folder-nav flex-1 space-y-1">
              {folderCounts.map((folder) => (
                <motion.button
                  key={folder.id}
                  whileHover={{ x: 4 }}
                  onClick={() => {
                    setSelectedFolder(folder.id);
                    setActiveEmail(null);
                    setSelectedEmails([]);
                  }}
                  className={cn(
                    "sales-mail-folder w-full flex items-center justify-between px-4 py-3 rounded-md transition-all",
                    selectedFolder === folder.id
                      ? "bg-primary/10 text-primary"
                      : "text-muted-foreground hover:bg-background"
                  )}
                >
                  <div className="flex items-center gap-3">
                    <folder.icon
                      size={18}
                      className={selectedFolder === folder.id ? "text-primary" : "text-muted-foreground"}
                    />
                    <span className="font-medium">{folder.name}</span>
                  </div>
                  {folder.count > 0 && (
                    <span
                      className={cn(
                        "px-2 py-0.5 rounded-md text-xs font-semibold",
                        selectedFolder === folder.id
                          ? "bg-primary text-primary-foreground"
                          : folder.id === "inbox" && folder.count > 0
                            ? "bg-primary text-primary-foreground"
                            : "bg-subtle text-muted-foreground"
                      )}
                    >
                      {folder.count}
                    </span>
                  )}
                </motion.button>
              ))}
            </nav>

            {/* Labels */}
            <div className="sales-mail-labels pt-4 border-t border-border">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                  Labels
                </h3>
                <button onClick={() => void handleCreateLabel()} className="p-1 rounded-md hover:bg-brand-hover">
                  <FolderPlus size={14} className="text-muted-foreground" />
                </button>
              </div>
              <div className="space-y-1">
                {availableLabels.map((label) => (
                  <button
                    key={label.id}
                    onClick={() => setSelectedLabelId((current) => current === label.id ? null : label.id)}
                    className={cn(
                      "w-full flex items-center gap-3 px-3 py-2 rounded-md transition-colors",
                      selectedLabelId === label.id
                        ? "bg-primary/10 text-primary"
                        : "text-muted-foreground hover:bg-background",
                    )}
                  >
                    <span
                      className="w-3 h-3 rounded-full"
                      style={{ backgroundColor: label.color }}
                    />
                    <span className="text-sm">{label.name}</span>
                  </button>
                ))}
              </div>
            </div>

            {canAccessMailboxSettings ? (
              <button type="button" className="sales-mail-rail-settings" onClick={handleOpenMailboxSettings}>
                <Settings size={17} /> <span>Mailbox settings</span> <ChevronRight size={15} />
              </button>
            ) : null}
          </aside>

          {/* Email List */}
          <div
            className={cn(
              "sales-mail-list-pane flex-1 flex flex-col bg-card border-r border-border"
            )}
          >
            <section className="sales-mail-summary" aria-label="Mailbox overview">
              <div className="sales-mail-summary-heading">
                <div><h2>Mail overview</h2><p>{unreadCount === 0 ? "You are all caught up." : `${unreadCount} unread ${unreadCount === 1 ? "message" : "messages"} in your inbox.`}</p></div>
                <div className="sales-mail-summary-art" aria-hidden="true"><Mail size={37} strokeWidth={1.5} /></div>
              </div>
              <div className="sales-mail-summary-stats">
                <div><span className="sales-mail-stat-icon sales-mail-stat-inbox"><Inbox size={16} /></span><span>Inbox<strong>{folderCounts.find((folder) => folder.id === "inbox")?.count ?? 0}</strong></span></div>
                <div><span className="sales-mail-stat-icon sales-mail-stat-important"><Star size={16} /></span><span>Important<strong>{folderCounts.find((folder) => folder.id === "important")?.count ?? 0}</strong></span></div>
                <div><span className="sales-mail-stat-icon sales-mail-stat-sent"><Send size={16} /></span><span>Sent<strong>{folderCounts.find((folder) => folder.id === "sent")?.count ?? 0}</strong></span></div>
              </div>
            </section>
            {/* Toolbar */}
            <div className="sales-mail-list-toolbar flex items-center justify-between p-4 border-b border-border">
              <div className="flex items-center gap-3">
                <Checkbox
                  checked={
                    selectedEmails.length > 0 &&
                    selectedEmails.length === filteredEmails.length
                  }
                  onCheckedChange={handleSelectAll}
                  className="data-[state=checked]:bg-primary data-[state=checked]:border-primary"
                />
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={handleRefresh}
                  disabled={isRefreshing}
                  className="h-9 w-9 rounded-md"
                >
                  <RefreshCw size={16} className={isRefreshing ? 'animate-spin' : ''} />
                </Button>

                {selectedEmails.length > 0 && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="flex items-center gap-1 pl-2 border-l border-border"
                  >
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleBulkAction("archive")}
                      className="h-9 w-9 rounded-md"
                    >
                      <Archive size={16} />
                    </Button>
                    {canDeleteEmails ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleBulkAction("delete")}
                        className="h-9 w-9 rounded-md text-destructive hover:text-destructive hover:bg-destructive"
                      >
                        <Trash2 size={16} />
                      </Button>
                    ) : null}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-9 w-9 rounded-md">
                          <MoreHorizontal size={16} />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="w-48 rounded-md">
                        <DropdownMenuItem
                          onClick={() => handleBulkAction("read")}
                          className="rounded-md"
                        >
                          <MailOpen size={14} className="mr-2" />
                          Mark as Read
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => handleBulkAction("unread")}
                          className="rounded-md"
                        >
                          <Mail size={14} className="mr-2" />
                          Mark as Unread
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => void handleBulkStarSelected()} className="rounded-md">
                          <Star size={14} className="mr-2" />
                          Star Selected
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => void handleBulkMarkImportant()} className="rounded-md">
                          <Flag size={14} className="mr-2" />
                          Mark Important
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        {selectedFolder === "spam" ? (
                          <DropdownMenuItem onClick={() => handleBulkAction("inbox")} className="rounded-md">
                            <Inbox size={14} className="mr-2" />
                            Move to Inbox
                          </DropdownMenuItem>
                        ) : (
                          <DropdownMenuItem onClick={() => handleBulkAction("spam")} className="rounded-md">
                            <AlertCircle size={14} className="mr-2" />
                            Move to Spam
                          </DropdownMenuItem>
                        )}
                        {selectedFolder === "trash" && canDeleteEmails ? (
                          <DropdownMenuItem onClick={() => handleBulkAction("permanentDelete")} className="rounded-md text-destructive focus:text-destructive">
                            <Trash2 size={14} className="mr-2" />
                            Delete Permanently
                          </DropdownMenuItem>
                        ) : null}
                      </DropdownMenuContent>
                    </DropdownMenu>
                    <span className="text-sm text-muted-foreground ml-2">
                      {selectedEmails.length} selected
                    </span>
                  </motion.div>
                )}
              </div>

              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search emails..."
                    className="h-9 w-64 pl-9 rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20"
                  />
                  {searchTerm && (
                    <button
                      onClick={() => setSearchTerm("")}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md hover:bg-white/10"
                    >
                      <X size={12} className="text-muted-foreground" />
                    </button>
                  )}
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="h-9 w-9 rounded-md">
                      <SlidersHorizontal size={16} />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48 rounded-md">
                    <DropdownMenuItem onClick={() => setSortPreference("date")} className="rounded-md">
                      <Clock size={14} className="mr-2" />
                      Sort by Date {sortPreference === "date" ? "✓" : ""}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setSortPreference("sender")} className="rounded-md">
                      <AtSign size={14} className="mr-2" />
                      Sort by Sender {sortPreference === "sender" ? "✓" : ""}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setSortPreference("subject")} className="rounded-md">
                      <FileText size={14} className="mr-2" />
                      Sort by Subject {sortPreference === "subject" ? "✓" : ""}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => setUnreadFirst((current) => !current)} className="rounded-md">
                      <Mail size={14} className="mr-2" />
                      {unreadFirst ? "Disable Unread First" : "Unread First"}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setStarredFirst((current) => !current)} className="rounded-md">
                      <Star size={14} className="mr-2" />
                      {starredFirst ? "Disable Starred First" : "Starred First"}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setAttachmentsOnly((current) => !current)} className="rounded-md">
                      <Paperclip size={14} className="mr-2" />
                      {attachmentsOnly ? "Show All Emails" : "With Attachments"}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>

            {/* Email List */}
            <div className="sales-mail-message-list flex-1 overflow-y-auto">
              {emailsLoading ? (
                <div className="sales-mail-list-empty"><RefreshCw size={22} className="animate-spin" /><span>Loading mailbox...</span></div>
              ) : filteredEmails.length > 0 ? (
                <AnimatePresence>
                  {filteredEmails.map((email) => (
                    <EmailListItem
                      key={email.id}
                      email={email}
                      labels={availableLabels}
                      isSelected={selectedEmails.includes(email.id)}
                      isActive={activeEmail?.id === email.id}
                      canDelete={canDeleteEmails}
                      onSelect={() => handleSelectEmail(email.id)}
                      onClick={() => void handleOpenEmail(email)}
                      onStar={() => handleStarEmail(email.id)}
                      onMarkRead={() => handleReadStatus(email.id, !email.read)}
                      onArchive={() => handleArchiveEmail(email.id)}
                      onDelete={() => handleDeleteEmail(email.id)}
                    />
                  ))}
                </AnimatePresence>
              ) : (
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex flex-col items-center justify-center h-full py-20"
                >
                  <div className="w-20 h-20 rounded-md bg-subtle flex items-center justify-center mb-4">
                    <Inbox size={40} className="text-muted-foreground" />
                  </div>
                  <h3 className="text-lg font-semibold text-foreground mb-2">
                    {searchTerm ? "No emails found" : "No emails here"}
                  </h3>
                  <p className="text-sm text-muted-foreground text-center max-w-xs">
                    {searchTerm
                      ? `No emails match "${searchTerm}". Try a different search.`
                      : `Your ${selectedFolder} is empty.`}
                  </p>
                </motion.div>
              )}
            </div>

            {/* Pagination */}
            {filteredEmails.length > 0 && (
              <div className="flex items-center justify-between p-4 border-t border-border">
                <span className="text-sm text-muted-foreground">
                  1-{filteredEmails.length} of {filteredEmails.length}
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 rounded-md"
                    disabled
                  >
                    <ChevronLeft size={16} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 rounded-md"
                    disabled
                  >
                    <ChevronRight size={16} />
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* Email Detail View */}
          <aside className="sales-mail-reader-pane" aria-label="Email reader"><div className="sales-mail-reader-card">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="sales-mail-reader-empty flex-1 flex-col items-center justify-center bg-background"
              >
                <div className="text-center">
                  <div className="w-32 h-32 mx-auto mb-6 rounded-card bg-subtle flex items-center justify-center">
                    <Mail size={56} className="text-primary" />
                  </div>
                  <h3 className="text-xl font-semibold text-foreground mb-2">
                    Select an email to read
                  </h3>
                  <p className="text-muted-foreground max-w-sm">
                    Click on any email from the list to view its contents here.
                  </p>
                  <div className="flex items-center justify-center gap-4 mt-6">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <div className="w-8 h-8 rounded-md bg-subtle flex items-center justify-center">
                        <span className="text-xs font-bold">↑↓</span>
                      </div>
                      Navigate
                    </div>
                    {canSendEmails ? (
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <div className="w-8 h-8 rounded-md bg-subtle flex items-center justify-center">
                          <span className="text-xs font-bold">R</span>
                        </div>
                        Reply
                      </div>
                    ) : null}
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <div className="w-8 h-8 rounded-md bg-subtle flex items-center justify-center">
                        <span className="text-xs font-bold">E</span>
                      </div>
                      Archive
                    </div>
                  </div>
                </div>
              </motion.div>
          </div></aside>
        </div>
        )}
      </main>

      <Dialog open={!isMobile && Boolean(activeEmail)} onOpenChange={(open) => { if (!open) setActiveEmail(null); }}>
        {activeEmail && !isMobile ? (
          <DialogContent className="sales-mail-expanded-reader flex gap-0 overflow-hidden rounded-md p-0">
            <DialogTitle className="sr-only">{activeEmail.subject}</DialogTitle>
            <EmailDetailView
              email={activeEmail}
              labels={availableLabels}
              canSend={canSendEmails}
              canDelete={canDeleteEmails}
              onClose={() => setActiveEmail(null)}
              onReply={handleReply}
              onReplyAll={handleReplyAll}
              onForward={handleForward}
              onStar={() => handleStarEmail(activeEmail.id)}
              onArchive={() => handleArchiveEmail(activeEmail.id)}
              onDelete={() => handleDeleteEmail(activeEmail.id)}
              onMoveToSpam={() => handleMoveToSpam(activeEmail.id)}
              onDeletePermanently={() => handlePermanentlyDeleteEmail(activeEmail.id)}
              onMarkRead={() => handleReadStatus(activeEmail.id, !activeEmail.read)}
              onPrint={() => handlePrintEmail(activeEmail)}
              onDownload={() => handleDownloadEmail(activeEmail)}
              onDownloadAttachment={(attachment) => handleDownloadAttachment(activeEmail, attachment)}
              onToggleLabel={(labelId) => handleToggleLabel(activeEmail.id, labelId)}
              onToggleImportant={() => handleToggleImportant(activeEmail.id)}
              onSnooze={() => handleSnoozeEmail(activeEmail.id)}
            />
          </DialogContent>
        ) : null}
      </Dialog>

      <MailboxSettingsDialog
        open={showMailboxSettings && canAccessMailboxSettings}
        isNew={!editingMailAccountId}
        onOpenChange={(open) => open ? handleOpenMailboxSettings() : setShowMailboxSettings(false)}
        form={mailboxForm}
        onFormChange={(updater) => setMailboxForm((current) => updater(current))}
        onSave={() => void handleSaveMailboxSettings()}
        saving={mailboxSaving}
      />

      {/* Compose Email Dialog */}
      {canSendEmails ? (
        <ComposeEmailDialog
          isOpen={showCompose}
          canSend={canSendEmails}
          mailAccountId={selectedMailAccountId || ""}
          senderAddress={activeMailAccount?.address || ""}
          onClose={() => {
            setShowCompose(false);
            setReplyToEmail(undefined);
            setForwardEmail(undefined);
            setComposePreset(undefined);
            if (canViewEmails) void loadEmails();
          }}
          replyTo={replyToEmail}
          forwardEmail={forwardEmail}
          preset={composePreset}
        />
      ) : null}

      <AlertDialog open={Boolean(disconnectConfirmation)} onOpenChange={(open) => !open && setDisconnectConfirmation(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect {disconnectConfirmation?.address}?</AlertDialogTitle>
            <AlertDialogDescription>Mail will stop syncing and sending from this account. Its existing messages will be kept if you reconnect it.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleDisconnectMailAccount()} className="bg-destructive text-destructive-foreground hover:bg-destructive">Disconnect</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={canDeleteEmails && Boolean(deleteConfirmation)} onOpenChange={(open) => !open && setDeleteConfirmation(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleteConfirmation?.count === 1 ? "Delete this email permanently?" : `Delete ${deleteConfirmation?.count || 0} emails permanently?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleteConfirmation?.count === 1
                ? "Do you really want to delete this email? It cannot be recovered after this action and will be removed from Inbox, Spam, Trash, and every other folder."
                : `Do you really want to delete these ${deleteConfirmation?.count || 0} emails? They cannot be recovered after this action and will be removed from every folder.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                void confirmDeleteEmails();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive"
            >
              Yes, Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default LetterBoxPage;
