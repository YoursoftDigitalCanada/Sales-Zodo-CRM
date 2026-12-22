// Zodo Mail (/mail). Layout copied from the Planora template Inbox page
// (template-reference/src/pages/Inbox.jsx, styles/pages/inbox.css); data,
// permissions and every mailbox action come from the CRM mail service.

import React, { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useToast } from "@/components/ui/use-toast";
import Icon from "@/components/planora/tpl/Icon";
import {
  Avatar,
  Card,
  Checkbox as TplCheckbox,
  Chip,
  Empty,
  Field,
  Kbd,
  Menu,
  MenuItem,
  Modal,
  PageHead,
  Popover as TplPopover,
  Progress,
  SearchInput,
  Select as TplSelect,
} from "@/components/planora/tpl/ui";
import { DAYS, MONTHS, ago, ampm, cx, hhmm, hueOf } from "@/components/planora/tpl/format";
import { useMedia, useNow } from "@/components/planora/tpl/hooks";
import { tplPortalRoot } from "@/components/planora/tpl/portal";
import {
  sendEmail as apiSendEmail,
  saveDraft as apiSaveDraft,
  getEmailsPage as apiGetEmailsPage,
  getEmailById as apiGetEmailById,
  bulkEmailAction as apiBulkEmailAction,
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
  findContactByEmail,
  type MailboxSettings,
  type MailAccountSummary,
  type UpdateMailboxSettingsPayload,
  type EmailResponse,
} from "@/features/emails/services/emails-service";
import { printEmailDocument } from "@/features/emails/utils/email-print";
import { sanitizeEmailHtmlForDisplay } from "@/features/emails/utils/email-html-sanitizer";
import { useCanPerformAction, useHasPermission } from "@/hooks/usePermissionAccess";
import { isEditableElement } from "@/lib/app-shortcuts";
import { onLiveChange } from "@/lib/live-events";
import { HelpMeWrite, HelpMeWriteTrigger } from "@/features/emails/components/HelpMeWrite";
import { editorHtmlToText } from "@/features/emails/utils/editor-text";
import {
  invalidAddresses,
  normalizeLinkUrl,
  parseRecipients,
  validateMailboxForm,
  type MailboxFormErrors,
} from "@/features/emails/utils/mail-validation";
import "./LetterBoxPage.css";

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
  /** False for list rows: the body is loaded when the email is opened. */
  bodyLoaded?: boolean;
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
  icon: string;
  count: number;
}

interface EmailLabel {
  id: string;
  name: string;
  color: string;
}

// ============================================
// CONSTANTS
// ============================================

/* The template's four folders plus the CRM's Important, Snoozed, Drafts, Spam and Trash.
   Starred, Important and Snoozed are views over the loaded mail, not server folders. */
const folders: Folder[] = [
  { id: "inbox", name: "Inbox", icon: "inbox", count: 0 },
  { id: "starred", name: "Starred", icon: "star", count: 0 },
  { id: "important", name: "Important", icon: "flag", count: 0 },
  { id: "snoozed", name: "Snoozed", icon: "clock", count: 0 },
  { id: "sent", name: "Sent", icon: "send", count: 0 },
  { id: "drafts", name: "Drafts", icon: "file", count: 0 },
  { id: "archive", name: "Archive", icon: "archive", count: 0 },
  { id: "spam", name: "Spam", icon: "shield", count: 0 },
  { id: "trash", name: "Trash", icon: "trash", count: 0 },
];

const NEW_LABEL_COLORS = ["#3b82f6", "#6c5ce7", "#10b981", "#14b8a6", "#ef4444", "#ec4899", "#f59e0b", "#8b5cf6"];

/* Emoji offered by the compose toolbar. */
const EMOJIS = ["🙂", "😀", "😊", "😉", "😍", "🙏", "👍", "👏", "🎉", "✅", "🔥", "💡", "📅", "📞", "📎", "🚀"];

/* Shortcut modifier shown in hints: ⌘ on Apple devices, Ctrl elsewhere (both work). */
const SEND_SHORTCUT = typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || "") ? "⌘" : "Ctrl";

/* Template quick replies under the reply box. */
const QUICK = ["Thanks, sounds great!", "Let’s set up a call this week.", "I’ll get back to you shortly."];

const SORTS = [
  { id: "date", label: "Newest first", icon: "clock" },
  { id: "sender", label: "Sender A–Z", icon: "user" },
  { id: "subject", label: "Subject A–Z", icon: "file" },
] as const;

// ============================================
// UTILITY FUNCTIONS
// ============================================

const stamp = (ts?: number) => {
  if (!ts) return "";
  const d = new Date(ts);
  return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} · ${ampm(hhmm(d))}`;
};

/* The person shown for a row: the recipients for sent mail and drafts, the sender otherwise. */
const counterpart = (email: Email) => {
  if (email.folder === "sent" || email.folder === "drafts") {
    const names = email.to.map((recipient) => recipient.name || recipient.email).filter(Boolean);
    return names.length ? names.join(", ") : "No recipient";
  }
  return email.from.name;
};

const attachmentIcon = (type: string) => {
  const t = type.toLowerCase();
  if (t.includes("image")) return "image";
  if (t.includes("zip") || t.includes("compressed")) return "layers";
  return "file";
};

// (helpers kept from the CRM page)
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
  const bodyOmitted = Boolean(e.bodyOmitted);
  // Summary rows have no body to sanitize; that work now happens once, when an email is opened.
  const safeBodyHtml = bodyOmitted ? "" : sanitizeEmailHtmlForDisplay(e.bodyHtml || "");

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
    preview: typeof e.preview === "string"
      ? e.preview.slice(0, 120)
      : e.bodyText ? e.bodyText.slice(0, 120) : htmlToPlainText(safeBodyHtml).slice(0, 120),
    body: safeBodyHtml || plainTextToHtml(e.bodyText || "") || "",
    bodyLoaded: !bodyOmitted,
    date: d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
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

/* Rows per request; older mail is fetched page by page with "Load older emails". */
const MAIL_PAGE_SIZE = 200;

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

  let forwardedHtml = "";
  if (forwardEmail) {
    const recipients = forwardEmail.to.map((r) => (r.name && r.name !== r.email ? `${r.name} <${r.email}>` : r.email)).filter(Boolean).join(", ");
    const header = `\n\n---------- Forwarded message ----------\nFrom: ${forwardEmail.from.name} <${forwardEmail.from.email}>\nDate: ${forwardEmail.date}${forwardEmail.time ? ` at ${forwardEmail.time}` : ""}\nSubject: ${forwardEmail.subject}${recipients ? `\nTo: ${recipients}` : ""}`;
    // Forward the full (already sanitized) body; the 120-char preview is only a fallback when no body is available.
    const originalBody = forwardEmail.body || plainTextToHtml(forwardEmail.preview);
    forwardedHtml = `${plainTextToHtml(header)}<br/><br/>${originalBody}`;
  }

  return {
    to: replyTo ? replyTo.from.email : "",
    cc: "",
    bcc: "",
    subject: replyTo ? `Re: ${replyTo.subject}` : forwardEmail ? `Fwd: ${forwardEmail.subject}` : "",
    bodyHtml: forwardedHtml,
  };
};

// ============================================
// COMPOSE EMAIL (template "New email" modal)
// ============================================

type ForwardedAttachment = { messageId: string; attachmentId: string; name: string; size: string };

// The original message's attachments travel with a Forward as server-side references (no re-upload).
const getInitialForwardedAttachments = (forwardEmail?: Email, preset?: unknown): ForwardedAttachment[] =>
  forwardEmail && !preset
    ? (forwardEmail.attachments || []).map((attachment) => ({
        messageId: forwardEmail.id,
        attachmentId: attachment.id,
        name: attachment.name,
        size: attachment.size,
      }))
    : [];

const toLocalInputValue = (date: Date) => {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

/* A red asterisk after a field label; the input also gets aria-required. */
const Req = () => (
  <span className="ib-req" aria-hidden="true">
    *
  </span>
);

const FieldError = ({ id, message }: { id: string; message?: string }) =>
  message ? (
    <small className="ib-err" id={id} role="alert">
      {message}
    </small>
  ) : null;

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
  const scheduleRef = useRef<HTMLButtonElement | null>(null);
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
  const [forwardedAttachments, setForwardedAttachments] = useState<ForwardedAttachment[]>(() => getInitialForwardedAttachments(forwardEmail, preset));
  const [isSending, setIsSending] = useState(false);
  // Save draft / Schedule in flight: blocks double clicks that would create duplicates.
  const [pending, setPending] = useState<"draft" | "schedule" | null>(null);
  const [tried, setTried] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkTried, setLinkTried] = useState(false);
  const linkRangeRef = useRef<Range | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const emojiRef = useRef<HTMLButtonElement | null>(null);
  const closeEmoji = useCallback(() => setEmojiOpen(false), []);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleAt, setScheduleAt] = useState("");
  const [helpOpen, setHelpOpen] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const closeSchedule = useCallback(() => setScheduleOpen(false), []);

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
    setForwardedAttachments(getInitialForwardedAttachments(forwardEmail, preset));
    setIsMinimized(false);
    setTried(false);
    setScheduleOpen(false);
    setHelpOpen(false);
    setConfirmDiscard(false);
    setPending(null);
    setLinkOpen(false);
    setEmojiOpen(false);

    requestAnimationFrame(() => {
      if (editorRef.current) {
        editorRef.current.innerHTML = initialValues.bodyHtml;
      }
    });
  }, [isOpen, replyTo, forwardEmail, preset]);

  // The editor unmounts while minimized; put the draft back when it returns.
  useEffect(() => {
    if (!isOpen || isMinimized) return;
    requestAnimationFrame(() => {
      if (editorRef.current && editorRef.current.innerHTML !== bodyHtml) {
        editorRef.current.innerHTML = bodyHtml;
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMinimized]);

  const syncEditorState = useCallback(() => {
    setBodyHtml(editorRef.current?.innerHTML || "");
  }, []);

  const applyEditorCommand = useCallback((command: string, value?: string) => {
    editorRef.current?.focus();
    document.execCommand(command, false, value);
    syncEditorState();
  }, [syncEditorState]);

  const buildPayload = () => {
    const currentBodyHtml = (editorRef.current?.innerHTML || bodyHtml || "").trim();
    return {
      mailAccountId,
      // "Name <a@b>" is sent as { email: "a@b", name: "Name" }; the API rejects the raw string (UX-531).
      toAddresses: parseRecipients(to),
      ccAddresses: cc ? parseRecipients(cc) : undefined,
      bccAddresses: bcc ? parseRecipients(bcc) : undefined,
      subject,
      bodyHtml: currentBodyHtml,
      bodyText: htmlToPlainText(currentBodyHtml).trim(),
      attachments,
      ...(forwardedAttachments.length
        ? { forwardAttachments: forwardedAttachments.map(({ messageId, attachmentId }) => ({ messageId, attachmentId })) }
        : {}),
    };
  };

  const addressErrors = {
    to: !to.trim() ? "Add at least one recipient." : invalidAddresses(to).length ? `Not a valid address: ${invalidAddresses(to).join(", ")}` : "",
    cc: invalidAddresses(cc).length ? `Not a valid address: ${invalidAddresses(cc).join(", ")}` : "",
    bcc: invalidAddresses(bcc).length ? `Not a valid address: ${invalidAddresses(bcc).join(", ")}` : "",
    subject: !subject.trim() ? "Add a subject." : "",
  };

  // To and Subject are required and every address must look like one before mail goes out.
  const checkRecipients = () => {
    const firstError = addressErrors.to || addressErrors.cc || addressErrors.bcc || addressErrors.subject;
    if (!firstError) return true;
    setTried(true);
    if (addressErrors.cc) setShowCc(true);
    if (addressErrors.bcc) setShowBcc(true);
    toast({
      title: "Check the email",
      description: firstError,
      variant: "destructive",
    });
    return false;
  };

  const handleSend = async () => {
    if (!canSend) {
      onClose();
      return;
    }

    if (pending || !checkRecipients()) return;

    setIsSending(true);
    try {
      await apiSendEmail(buildPayload());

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
    if (pending || isSending) return;

    const saveDraft = async () => {
      setPending("draft");
      try {
        await apiSaveDraft(buildPayload());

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
      } finally {
        setPending(null);
      }
    };

    void saveDraft();
  };

  const handleScheduleSend = () => {
    if (!canSend) {
      onClose();
      return;
    }
    if (pending || isSending) return;
    if (!checkRecipients()) {
      setScheduleOpen(false);
      return;
    }

    const parsed = new Date(scheduleAt);

    if (!scheduleAt || Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
      toast({
        title: "Invalid Schedule",
        description: "Pick a future date and time.",
        variant: "destructive",
      });
      return;
    }

    const scheduleDraft = async () => {
      setPending("schedule");
      try {
        await apiSaveDraft({ ...buildPayload(), scheduledFor: parsed.toISOString() });

        toast({
          title: "Email Scheduled",
          description: `Your email is scheduled for ${parsed.toLocaleString()}.`,
        });
        setScheduleOpen(false);
        onClose();
      } catch (err: any) {
        const message = err?.response?.data?.message || err?.message || "Could not schedule the email.";
        toast({
          title: "Schedule Failed",
          description: message,
          variant: "destructive",
        });
      } finally {
        setPending(null);
      }
    };

    void scheduleDraft();
  };

  // True when the user has typed or attached anything beyond what the compose window opened with.
  const hasDraftChanges = () => {
    const initial = getInitialComposeValues(replyTo, forwardEmail, preset);
    const currentBody = editorRef.current ? editorRef.current.innerHTML : bodyHtml;
    return (
      attachments.length > 0
      || forwardedAttachments.length !== getInitialForwardedAttachments(forwardEmail, preset).length
      || to.trim() !== initial.to.trim()
      || cc.trim() !== (initial.cc || "").trim()
      || bcc.trim() !== (initial.bcc || "").trim()
      || subject.trim() !== initial.subject.trim()
      || htmlToPlainText(currentBody).trim() !== htmlToPlainText(initial.bodyHtml).trim()
    );
  };

  // Escape, the backdrop, X, Discard and the minimized close button all come through here.
  const requestClose = () => {
    // Escape inside the Schedule popover also reaches the modal's Escape handler: close only the popover.
    if (scheduleOpen) {
      setScheduleOpen(false);
      return;
    }
    // The discard confirmation handles its own Escape/Cancel.
    if (confirmDiscard || linkOpen) return;
    if (isSending || pending) return;
    if (hasDraftChanges()) {
      setConfirmDiscard(true);
      return;
    }
    onClose();
  };
  const requestCloseRef = useRef(requestClose);
  requestCloseRef.current = requestClose;
  const stableRequestClose = useCallback(() => requestCloseRef.current(), []);
  const keepEditing = useCallback(() => setConfirmDiscard(false), []);

  if (!isOpen) return null;

  const title = replyTo ? "Reply" : forwardEmail ? "Forward" : "New email";

  const discardConfirmation = confirmDiscard ? (
    <Modal
      open
      onClose={keepEditing}
      icon="trash"
      title="Discard this draft?"
      sub="Your changes to this email will be lost. Save it as a draft instead if you want to finish it later."
      footer={
        <>
          <button type="button" className="btn ghost" onClick={keepEditing}>
            Keep editing
          </button>
          {canSend ? (
            <button
              type="button"
              className="btn outline"
              disabled={Boolean(pending)}
              onClick={() => {
                setConfirmDiscard(false);
                handleSaveDraft();
              }}
            >
              <Icon name="file" size={16} /> Save draft
            </button>
          ) : null}
          <button
            type="button"
            className="btn danger"
            onClick={() => {
              setConfirmDiscard(false);
              onClose();
            }}
          >
            <Icon name="trash" size={16} /> Discard
          </button>
        </>
      }
    />
  ) : null;

  const linkHref = normalizeLinkUrl(linkUrl);
  const closeLink = () => {
    setLinkOpen(false);
    requestAnimationFrame(() => editorRef.current?.focus());
  };
  const insertLink = () => {
    setLinkTried(true);
    if (!linkHref) return;
    setLinkOpen(false);
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    const selection = window.getSelection();
    const range = linkRangeRef.current;
    if (selection && range) {
      selection.removeAllRanges();
      selection.addRange(range);
    }
    if (selection && range && !range.collapsed) {
      applyEditorCommand("createLink", linkHref);
    } else {
      // Nothing selected: insert the address itself as the link text.
      applyEditorCommand("insertHTML", `<a href="${escapeHtml(linkHref)}">${escapeHtml(linkUrl.trim())}</a>`);
    }
  };
  const linkDialog = linkOpen ? (
    <Modal
      open
      onClose={closeLink}
      icon="link"
      title="Insert link"
      sub={linkRangeRef.current && !linkRangeRef.current.collapsed ? "The selected text becomes the link." : "The address is added as the link text."}
      width={420}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={closeLink}>
            Cancel
          </button>
          <button type="submit" form="compose-link-form" className="btn accent">
            <Icon name="link" size={16} /> Insert link
          </button>
        </>
      }
    >
      <form
        id="compose-link-form"
        className="form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          insertLink();
        }}
      >
        <Field label={<>Link address <Req /></>} hint="For example example.com, https://example.com or name@example.com">
          <input
            className={cx("input", linkTried && !linkHref && "invalid")}
            value={linkUrl}
            onChange={(event) => setLinkUrl(event.target.value)}
            placeholder="https://"
            autoFocus
            aria-required="true"
            aria-invalid={linkTried && !linkHref ? true : undefined}
          />
          {linkTried && !linkHref ? <FieldError id="compose-err-link" message="Enter a web address or an email address." /> : null}
        </Field>
      </form>
    </Modal>
  ) : null;

  if (isMinimized) {
    return createPortal(
      <div className="ib-mini" role="group" aria-label="Minimized email draft">
        {discardConfirmation}
        <button type="button" className="ib-mini-main" onClick={() => setIsMinimized(false)}>
          <Icon name="edit" size={16} />
          <span>{subject.trim() || title}</span>
        </button>
        <button type="button" className="icon-btn sm" onClick={() => setIsMinimized(false)} aria-label="Restore draft">
          <Icon name="chevUp" size={16} />
        </button>
        <button type="button" className="icon-btn sm" onClick={stableRequestClose} aria-label="Close draft">
          <Icon name="close" size={16} />
        </button>
      </div>,
      tplPortalRoot(),
    );
  }

  const tools = [
    { label: "Bold", command: "bold", glyph: <b>B</b> },
    { label: "Italic", command: "italic", glyph: <i>I</i> },
    { label: "Underline", command: "underline", glyph: <u>U</u> },
    { label: "Bullet list", command: "insertUnorderedList", glyph: <Icon name="list" size={16} /> },
    { label: "Numbered list", command: "insertOrderedList", glyph: <span className="ib-ol">1.</span> },
  ];

  return (
    <Modal open={isOpen} onClose={stableRequestClose} title={title} sub={senderAddress ? `From ${senderAddress}` : ""} icon="send" width={640} className="ib-compose-modal">
      <form
        className="form"
        id="compose-form"
        onSubmit={(event) => {
          event.preventDefault();
          void handleSend();
        }}
      >
        <button type="button" className="icon-btn sm ib-minimize" onClick={() => setIsMinimized(true)} aria-label="Minimize compose" data-tip="Minimize">
          <Icon name="minus" size={16} />
        </button>
        <Field label={<>To <Req /></>}>
          <span className="ib-to">
            <input
              className={cx("input", tried && addressErrors.to && "invalid")}
              value={to}
              onChange={(event) => setTo(event.target.value)}
              placeholder="recipient@email.com"
              aria-label="To"
              aria-required="true"
              aria-invalid={tried && addressErrors.to ? true : undefined}
              aria-describedby={tried && addressErrors.to ? "compose-err-to" : undefined}
            />
            {!showCc ? (
              <button type="button" className="btn ghost sm" onClick={() => setShowCc(true)}>
                Cc
              </button>
            ) : null}
            {!showBcc ? (
              <button type="button" className="btn ghost sm" onClick={() => setShowBcc(true)}>
                Bcc
              </button>
            ) : null}
          </span>
          {tried ? <FieldError id="compose-err-to" message={addressErrors.to} /> : null}
        </Field>
        {showCc ? (
          <Field label="Cc">
            <span className="ib-to">
              <input className={cx("input", tried && addressErrors.cc && "invalid")} value={cc} onChange={(event) => setCc(event.target.value)} placeholder="cc@email.com" aria-label="Cc" aria-invalid={tried && addressErrors.cc ? true : undefined} />
              <button
                type="button"
                className="icon-btn sm"
                onClick={() => {
                  setCc("");
                  setShowCc(false);
                }}
                aria-label="Remove cc"
              >
                <Icon name="close" size={15} />
              </button>
            </span>
            {tried ? <FieldError id="compose-err-cc" message={addressErrors.cc} /> : null}
          </Field>
        ) : null}
        {showBcc ? (
          <Field label="Bcc">
            <span className="ib-to">
              <input className={cx("input", tried && addressErrors.bcc && "invalid")} value={bcc} onChange={(event) => setBcc(event.target.value)} placeholder="bcc@email.com" aria-label="Bcc" aria-invalid={tried && addressErrors.bcc ? true : undefined} />
              <button
                type="button"
                className="icon-btn sm"
                onClick={() => {
                  setBcc("");
                  setShowBcc(false);
                }}
                aria-label="Remove bcc"
              >
                <Icon name="close" size={15} />
              </button>
            </span>
            {tried ? <FieldError id="compose-err-bcc" message={addressErrors.bcc} /> : null}
          </Field>
        ) : null}
        <Field label={<>Subject <Req /></>}>
          <input
            className={cx("input", tried && addressErrors.subject && "invalid")}
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            placeholder="Quick follow-up"
            aria-label="Subject"
            aria-required="true"
            aria-invalid={tried && addressErrors.subject ? true : undefined}
          />
          {tried ? <FieldError id="compose-err-subject" message={addressErrors.subject} /> : null}
        </Field>
        <HelpMeWrite
          open={helpOpen}
          onClose={() => setHelpOpen(false)}
          context={{
            to,
            replyTo: replyTo
              ? {
                  from: replyTo.from.name ? `${replyTo.from.name} <${replyTo.from.email}>` : replyTo.from.email,
                  subject: replyTo.subject,
                  date: replyTo.date,
                  text: editorHtmlToText(replyTo.body || "") || replyTo.preview,
                }
              : undefined,
          }}
          subject={subject}
          setSubject={setSubject}
          keepSubject={Boolean(replyTo)}
          quotedHtml={forwardEmail ? getInitialComposeValues(undefined, forwardEmail).bodyHtml : ""}
          getBodyHtml={() => editorRef.current?.innerHTML || bodyHtml}
          setBodyHtml={(html) => {
            setBodyHtml(html);
            if (editorRef.current) editorRef.current.innerHTML = html;
          }}
        />
        <div className="field">
          <span className="field-label">Message</span>
          <div className="ib-editor-wrap">
            <div className="ib-editor-tools" role="toolbar" aria-label="Formatting">
              {tools.map((tool) => (
                <button key={tool.label} type="button" className="icon-btn sm" onClick={() => applyEditorCommand(tool.command)} aria-label={tool.label} data-tip={tool.label}>
                  {tool.glyph}
                </button>
              ))}
              <span className="ib-editor-sep" />
              <label className="icon-btn sm" aria-label="Attach files" data-tip="Attach">
                <Icon name="paperclip" size={16} />
                <input
                  type="file"
                  hidden
                  multiple
                  onChange={(event) => {
                    const files = event.target.files;
                    if (files) {
                      setAttachments((prev) => [...prev, ...Array.from(files)]);
                    }
                    event.target.value = "";
                  }}
                />
              </label>
              <button
                type="button"
                className="icon-btn sm"
                onClick={() => {
                  // Remember the selected text: focus moves to the link dialog.
                  const selection = window.getSelection();
                  const range = selection && selection.rangeCount ? selection.getRangeAt(0) : null;
                  linkRangeRef.current = range && editorRef.current?.contains(range.commonAncestorContainer) ? range.cloneRange() : null;
                  setLinkUrl("");
                  setLinkTried(false);
                  setLinkOpen(true);
                }}
                aria-label="Insert link"
                data-tip="Link"
              >
                <Icon name="link" size={16} />
              </button>
              <button
                ref={emojiRef}
                type="button"
                className={cx("icon-btn sm", emojiOpen && "on")}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setEmojiOpen((current) => !current)}
                aria-label="Insert emoji"
                aria-haspopup="dialog"
                aria-expanded={emojiOpen}
                data-tip="Emoji"
              >
                <Icon name="smile" size={16} />
              </button>
              <TplPopover open={emojiOpen} onClose={closeEmoji} anchor={emojiRef} align="start" width={232}>
                <div className="ib-emoji" role="group" aria-label="Emoji">
                  {EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        applyEditorCommand("insertText", emoji);
                        setEmojiOpen(false);
                      }}
                      aria-label={`Insert ${emoji}`}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </TplPopover>
              <span className="ib-foot-grow" />
              {!helpOpen ? <HelpMeWriteTrigger onClick={() => setHelpOpen(true)} /> : null}
            </div>
            <div
              ref={editorRef}
              className="input ib-editor"
              contentEditable
              suppressContentEditableWarning
              role="textbox"
              aria-multiline="true"
              aria-label="Message"
              data-placeholder="Write your message here…"
              data-empty={htmlToPlainText(bodyHtml).trim() ? undefined : "1"}
              onInput={syncEditorState}
              onBlur={syncEditorState}
            />
          </div>
        </div>
        {attachments.length || forwardedAttachments.length ? (
          <div className="ib-files">
            {forwardedAttachments.map((attachment) => (
              <Chip key={`fwd-${attachment.messageId}-${attachment.attachmentId}`} tone="muted" className="sm">
                <Icon name="paperclip" size={12} /> {attachment.name}
                {attachment.size ? ` (${attachment.size})` : null}
                <button
                  type="button"
                  onClick={() => setForwardedAttachments((prev) => prev.filter((item) => item.attachmentId !== attachment.attachmentId || item.messageId !== attachment.messageId))}
                  aria-label={`Remove ${attachment.name}`}
                >
                  <Icon name="close" size={12} />
                </button>
              </Chip>
            ))}
            {attachments.map((file, index) => (
              <Chip key={`${file.name}-${index}`} tone="muted" className="sm">
                <Icon name="paperclip" size={12} /> {file.name}
                <button type="button" onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== index))} aria-label={`Remove ${file.name}`}>
                  <Icon name="close" size={12} />
                </button>
              </Chip>
            ))}
          </div>
        ) : null}
      </form>
      <footer className="modal-foot flush">
        <button type="button" className="btn ghost" onClick={stableRequestClose}>
          Discard
        </button>
        <span className="ib-foot-grow" />
        <button type="button" className="btn outline" onClick={handleSaveDraft} disabled={Boolean(pending) || isSending}>
          <Icon name={pending === "draft" ? "refresh" : "file"} size={17} className={pending === "draft" ? "spin" : ""} /> {pending === "draft" ? "Saving…" : "Save draft"}
        </button>
        <button
          ref={scheduleRef}
          type="button"
          className="btn soft"
          onClick={() => {
            if (!scheduleAt) setScheduleAt(toLocalInputValue(new Date(Date.now() + 3600000)));
            setScheduleOpen((open) => !open);
          }}
          aria-haspopup="dialog"
          aria-expanded={scheduleOpen}
          disabled={Boolean(pending) || isSending}
        >
          <Icon name={pending === "schedule" ? "refresh" : "clock"} size={17} className={pending === "schedule" ? "spin" : ""} /> {pending === "schedule" ? "Scheduling…" : "Schedule"}
        </button>
        <button type="submit" form="compose-form" className="btn accent" disabled={isSending || Boolean(pending)}>
          <Icon name={isSending ? "refresh" : "send"} size={17} className={isSending ? "spin" : ""} /> {isSending ? "Sending…" : "Send email"}
        </button>
      </footer>
      <TplPopover open={scheduleOpen} onClose={closeSchedule} anchor={scheduleRef} align="end" width={260}>
        <div className="pop-head">Schedule send</div>
        <div className="ib-sched">
          <input
            type="datetime-local"
            className="input"
            value={scheduleAt}
            min={toLocalInputValue(new Date())}
            onChange={(event) => setScheduleAt(event.target.value)}
            aria-label="Send at"
          />
          <button type="button" className="btn accent sm block" onClick={handleScheduleSend} disabled={Boolean(pending)}>
            <Icon name="clock" size={15} /> {pending === "schedule" ? "Scheduling…" : "Schedule email"}
          </button>
        </div>
      </TplPopover>
      {linkDialog}
      {discardConfirmation}
    </Modal>
  );
};

// ============================================
// SENDER AVATAR + READING PANE
// ============================================

function Sender({ email, size = 42 }: { email: Email; size?: number }) {
  const name = counterpart(email);
  if (email.from.avatar && email.folder !== "sent" && email.folder !== "drafts") {
    return <img src={email.from.avatar} alt="" className="ib-photo" style={{ width: size, height: size }} />;
  }
  return <Avatar name={name} hue={hueOf(name)} size={size} />;
}

const normalizeSubject = (subject: string) => subject.replace(/^\s*((re|fw|fwd)\s*:\s*)+/i, "").trim().toLowerCase();

const addressesOf = (email: Email) =>
  new Set([email.from.email, ...email.to.map((r) => r.email), ...(email.cc || []).map((r) => r.email)].filter(Boolean).map((a) => a.toLowerCase()));

/* Other real messages of the same conversation: same subject (ignoring Re:/Fwd:) and a shared address. */
const conversationOf = (email: Email, all: Email[]) => {
  const key = normalizeSubject(email.subject);
  if (!key) return [];
  const mine = addressesOf(email);
  return all
    .filter((other) => other.id !== email.id && other.folder !== "trash" && other.folder !== "spam" && normalizeSubject(other.subject) === key)
    .filter((other) => [...addressesOf(other)].some((address) => mine.has(address)))
    .sort((a, b) => (a.sortAt || 0) - (b.sortAt || 0));
};

type ReaderProps = {
  email: Email;
  thread: Email[];
  labels: EmailLabel[];
  narrow: boolean;
  canSend: boolean;
  canDelete: boolean;
  canCreateDeals: boolean;
  onBack: () => void;
  onOpenThreadEmail: (email: Email) => void;
  onInlineReply: (text: string, files: File[]) => Promise<boolean>;
  onReply: () => void;
  onReplyAll: () => void;
  onForward: () => void;
  onCompose: () => void;
  onCreateDeal: () => void;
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
  bodyState: "loading" | "error" | "ready";
  onRetryBody: () => void;
};

function Reader({
  email,
  thread,
  labels,
  narrow,
  canSend,
  canDelete,
  canCreateDeals,
  onBack,
  onOpenThreadEmail,
  onInlineReply,
  onReply,
  onReplyAll,
  onForward,
  onCompose,
  onCreateDeal,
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
  bodyState,
  onRetryBody,
}: ReaderProps) {
  const now = useNow(30000);
  const [draft, setDraft] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const [labelsOpen, setLabelsOpen] = useState(false);
  const box = useRef<HTMLTextAreaElement | null>(null);
  const labelsBtn = useRef<HTMLButtonElement | null>(null);
  const closeLabels = useCallback(() => setLabelsOpen(false), []);
  const safeEmailBody = useMemo(() => sanitizeEmailHtmlForDisplay(email.body), [email.body]);
  const emailLabels = labels.filter((label) => email.labels.includes(label.id));
  const outgoing = email.folder === "sent" || email.folder === "drafts";
  const name = counterpart(email);
  const first = (outgoing ? email.to[0]?.name || email.to[0]?.email || "" : email.from.name).split(" ")[0] || "them";

  const send = async (text?: string) => {
    const value = (text ?? draft).trim();
    if (!value || sending) return;
    setSending(true);
    const ok = await onInlineReply(value, files);
    setSending(false);
    if (ok) {
      setDraft("");
      setFiles([]);
    }
  };

  const menu = [
    ...(canSend
      ? [
          { label: "Reply in full editor", icon: "reply", run: onReply },
          { label: "Reply all", icon: "users", run: onReplyAll },
          { label: "Forward", icon: "send", run: onForward },
        ]
      : []),
    ...(canCreateDeals && !outgoing ? [{ label: "Create deal", icon: "board", run: onCreateDeal }] : []),
    "divider",
    { label: email.important ? "Remove important" : "Mark as important", icon: "flag", run: onToggleImportant },
    isEmailSnoozed(email)
      ? { label: "Unsnooze (back to Inbox)", icon: "inbox", run: onSnooze }
      : { label: "Snooze until tomorrow", icon: "clock", run: onSnooze },
    { label: email.folder === "spam" ? "Move to Inbox" : "Move to Spam", icon: email.folder === "spam" ? "inbox" : "shield", run: onMoveToSpam },
    "divider",
    { label: "Print", icon: "file", run: onPrint },
    { label: "Download", icon: "download", run: onDownload },
    ...(canSend ? [{ label: "New email", icon: "edit", run: onCompose }] : []),
    ...(email.folder === "trash" && canDelete ? ["divider", { label: "Delete permanently", icon: "trash", tone: "danger", run: onDeletePermanently }] : []),
  ].filter((item, index, list) => !(item === "divider" && (index === 0 || list[index - 1] === "divider")));

  return (
    <div className="ib-reader" key={email.id} data-testid="sales-mail-reader">
      <header className="ib-rhead">
        {narrow ? (
          <button type="button" className="icon-btn sm" onClick={onBack} aria-label="Back to list">
            <Icon name="arrowLeft" size={18} />
          </button>
        ) : null}
        <div className="ib-rtools">
          {canSend ? (
            <button type="button" className="icon-btn sm" onClick={() => box.current?.focus()} aria-label="Reply" data-tip="Reply">
              <Icon name="reply" size={18} />
            </button>
          ) : null}
          <button type="button" className={cx("icon-btn sm ib-star", email.starred && "on")} onClick={onStar} aria-label={email.starred ? "Unstar" : "Star"} aria-pressed={email.starred} data-tip={email.starred ? "Starred" : "Star"}>
            <Icon name="star" size={18} />
          </button>
          {email.folder !== "archive" ? (
            <button type="button" className="icon-btn sm" onClick={onArchive} aria-label="Archive" data-tip="Archive">
              <Icon name="archive" size={18} />
            </button>
          ) : null}
          <button type="button" className="icon-btn sm" onClick={onMarkRead} aria-label={email.read ? "Mark as unread" : "Mark as read"} data-tip={email.read ? "Mark unread" : "Mark read"}>
            <Icon name={email.read ? "mail" : "checkCircle"} size={18} />
          </button>
          <button ref={labelsBtn} type="button" className={cx("icon-btn sm", labelsOpen && "on")} onClick={() => setLabelsOpen((open) => !open)} aria-label="Labels" aria-haspopup="menu" aria-expanded={labelsOpen} data-tip="Labels">
            <Icon name="tag" size={18} />
          </button>
          {canDelete ? (
            <button type="button" className="icon-btn sm danger" onClick={onDelete} aria-label="Delete" data-tip="Delete">
              <Icon name="trash" size={18} />
            </button>
          ) : null}
        </div>
        <Menu items={menu} />
        <TplPopover open={labelsOpen} onClose={closeLabels} anchor={labelsBtn} align="start" width={220}>
          <div className="pop-label">Labels</div>
          {labels.length === 0 ? (
            <p className="muted" style={{ fontSize: 12.5, padding: "4px 10px 8px", margin: 0 }}>
              No labels yet. Create one with the + next to Labels in the mail sidebar.
            </p>
          ) : null}
          {labels.map((label) => (
            <MenuItem key={label.id} active={email.labels.includes(label.id)} onClick={() => onToggleLabel(label.id)}>
              <span className="ib-dot" style={{ "--lt": label.color }} /> {label.name}
            </MenuItem>
          ))}
        </TplPopover>
      </header>

      <div className="ib-rbody">
        <h2 className="ib-subject">{email.subject}</h2>
        {emailLabels.length || email.important || email.hasAttachments ? (
          <div className="ib-rlabels">
            {email.important ? (
              <Chip tone="red" className="sm" dot>
                Important
              </Chip>
            ) : null}
            {emailLabels.map((label) => (
              <span key={label.id} className="chip sm ib-lchip" style={{ "--lt": label.color }}>
                <i className="chip-dot" />
                {label.name}
              </span>
            ))}
          </div>
        ) : null}

        <article className="ib-msg">
          <div className="ib-from">
            <Sender email={email} size={44} />
            <div>
              <strong>{outgoing ? `You → ${name}` : name}</strong>
              <small>{outgoing ? email.to.map((r) => r.email).join(", ") : email.from.email}</small>
            </div>
            <time>
              {stamp(email.sortAt)}
              <em>{email.sortAt ? ago(email.sortAt, now) : `${email.date} ${email.time}`}</em>
            </time>
          </div>
          <dl className="ib-recips">
            <div>
              <dt>From</dt>
              <dd>{email.from.name && email.from.name !== email.from.email ? `${email.from.name} <${email.from.email}>` : email.from.email}</dd>
            </div>
            <div>
              <dt>To</dt>
              <dd>{email.to.map((r) => r.email).join(", ") || "—"}</dd>
            </div>
            {email.cc?.length ? (
              <div>
                <dt>Cc</dt>
                <dd>{email.cc.map((r) => r.email).join(", ")}</dd>
              </div>
            ) : null}
            {email.bcc?.length ? (
              <div>
                <dt>Bcc</dt>
                <dd>{email.bcc.map((r) => r.email).join(", ")}</dd>
              </div>
            ) : null}
            {email.folder === "sent" ? (
              <div>
                <dt>Tracking</dt>
                <dd>
                  <Chip tone={email.firstOpenedAt ? "green" : "muted"} className="sm" dot>
                    {email.firstOpenedAt ? `Opened ${new Date(email.firstOpenedAt).toLocaleString()}` : "Sent; open not observed"}
                  </Chip>
                </dd>
              </div>
            ) : null}
          </dl>
          {bodyState === "loading" ? (
            <div className="ib-text ib-body-state" role="status">
              <Icon name="refresh" size={16} className="spin" /> Loading the message…
            </div>
          ) : bodyState === "error" ? (
            <div className="ib-text ib-body-state err" role="alert">
              <Icon name="info" size={16} /> This message couldn’t be loaded.
              <button type="button" className="btn soft sm" onClick={onRetryBody}>
                <Icon name="refresh" size={15} /> Try again
              </button>
            </div>
          ) : (
            <div className="ib-text ib-html" dangerouslySetInnerHTML={{ __html: safeEmailBody }} />
          )}
          {email.hasAttachments && email.attachments?.length ? (
            <div className="ib-atts">
              <p className="ib-sec">Attachments ({email.attachments.length})</p>
              <div className="ib-att-list">
                {email.attachments.map((attachment) => (
                  <button key={attachment.id} type="button" className="ib-att" onClick={() => onDownloadAttachment(attachment)} aria-label={`Download ${attachment.name}`}>
                    <span>
                      <Icon name={attachmentIcon(attachment.type)} size={17} />
                    </span>
                    <span>
                      <strong>{attachment.name}</strong>
                      <small>{attachment.size}</small>
                    </span>
                    <Icon name="download" size={16} />
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {canCreateDeals && !outgoing ? (
            <button type="button" className="ib-deal" onClick={onCreateDeal}>
              <span>
                <Icon name="sparkle" size={16} />
              </span>
              <span>
                <strong>Turn this into a deal</strong>
                <small>Start a deal for {email.from.name}, linked to their contact when they’re in the CRM</small>
              </span>
              <Icon name="arrowRight" size={16} />
            </button>
          ) : null}
        </article>

        {thread.map((message, i) => {
          const mine = message.folder === "sent" || message.folder === "drafts";
          return (
            <article
              key={message.id}
              className={cx("ib-msg reply", mine && "mine")}
              style={{ "--i": i }}
              role="button"
              tabIndex={0}
              onClick={() => onOpenThreadEmail(message)}
              onKeyDown={(event) => (event.key === "Enter" || event.key === " ") && (event.preventDefault(), onOpenThreadEmail(message))}
            >
              <div className="ib-from">
                <Sender email={message} size={34} />
                <div>
                  <strong>{mine ? "You" : message.from.name}</strong>
                  <small>{mine ? message.from.email || message.to.map((r) => r.email).join(", ") : message.from.email}</small>
                </div>
                <time>{message.sortAt ? ago(message.sortAt, now) : message.date}</time>
              </div>
              <div className="ib-text">
                <p>{message.preview || htmlToPlainText(message.body).slice(0, 240)}</p>
              </div>
            </article>
          );
        })}

        {sending ? (
          <div className="ib-typing">
            <Sender email={email} size={28} />
            <span className="ib-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <small>Sending your reply to {first}…</small>
          </div>
        ) : null}
      </div>

      {canSend ? (
        <form
          className="ib-compose"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <div className="ib-quick">
            {QUICK.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => {
                  // Puts the reply in the box to review or edit; it is sent only with Send.
                  setDraft((current) => (current.trim() ? `${current.trimEnd()}\n${q}` : q));
                  box.current?.focus();
                }}
                disabled={sending}
                title="Add to your reply"
              >
                {q}
              </button>
            ))}
          </div>
          <div className="ib-box">
            <textarea
              ref={box}
              rows={2}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault();
                  void send();
                }
              }}
              placeholder={`Reply to ${first}…`}
              aria-label={`Reply to ${name}`}
            />
            {files.length ? (
              <div className="ib-files">
                {files.map((file, index) => (
                  <Chip key={`${file.name}-${index}`} tone="muted" className="sm">
                    <Icon name="paperclip" size={12} /> {file.name}
                    <button type="button" onClick={() => setFiles((prev) => prev.filter((_, i) => i !== index))} aria-label={`Remove ${file.name}`}>
                      <Icon name="close" size={12} />
                    </button>
                  </Chip>
                ))}
              </div>
            ) : null}
            <div className="ib-box-foot">
              <span className="ib-box-tools">
                <label className="icon-btn sm" aria-label="Attach a file" data-tip="Attach">
                  <Icon name="paperclip" size={17} />
                  <input
                    type="file"
                    hidden
                    multiple
                    onChange={(event) => {
                      const picked = event.target.files;
                      if (picked) setFiles((prev) => [...prev, ...Array.from(picked)]);
                      event.target.value = "";
                    }}
                  />
                </label>
                <small>{SEND_SHORTCUT} + Enter to send</small>
              </span>
              <button type="submit" className="btn accent sm" disabled={!draft.trim() || sending}>
                <Icon name={sending ? "refresh" : "send"} size={15} className={sending ? "spin" : ""} /> Send
              </button>
            </div>
          </div>
        </form>
      ) : null}
    </div>
  );
}

// ============================================
// MAILBOX ACCOUNT SETTINGS (template modal)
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

const ENCRYPTION_OPTIONS = [
  { value: "SSL/TLS", label: "SSL/TLS" },
  { value: "STARTTLS", label: "STARTTLS" },
  { value: "NONE", label: "NONE" },
];

const MailboxSettingsDialog = ({
  open,
  isNew = false,
  onOpenChange,
  form,
  onFormChange,
  onSave,
  saving,
}: MailboxSettingsDialogProps) => {
  // The form as it was when the dialog opened: closing with changes asks first.
  const [initialForm, setInitialForm] = useState("");
  const [tried, setTried] = useState(false);
  useEffect(() => {
    if (open) {
      setInitialForm(JSON.stringify(form));
      setTried(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  if (!open) return null;
  const dirty = Boolean(initialForm) && JSON.stringify(form) !== initialForm;
  const errors: MailboxFormErrors = tried ? validateMailboxForm(form, isNew) : {};
  const text = (key: keyof MailboxFormState) => (event: React.ChangeEvent<HTMLInputElement>) =>
    onFormChange((current) => ({ ...current, [key]: event.target.value }));
  const check = (key: keyof MailboxFormErrors, required = false) => ({
    className: cx("input", errors[key] && "invalid"),
    "aria-invalid": errors[key] ? true : undefined,
    "aria-describedby": errors[key] ? `mb-err-${key}` : undefined,
    "aria-required": required || undefined,
  });

  return (
    <Modal
      open={open}
      onClose={() => onOpenChange(false)}
      dirty={dirty && !saving}
      confirmMessage="Close without saving? Your mail account changes will be lost."
      title={isNew ? "Add mail account" : "Mail account settings"}
      sub="Connect an email address with its SMTP and IMAP settings. Fields marked * are required."
      icon="mail"
      width={720}
    >
      <form
        className="form"
        id="mailbox-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setTried(true);
          const found = validateMailboxForm(form, isNew);
          const first = Object.keys(found)[0];
          if (first) {
            requestAnimationFrame(() => document.querySelector<HTMLElement>(`[aria-describedby="mb-err-${first}"]`)?.focus());
            return;
          }
          onSave();
        }}
      >
        <div className="ib-mb-cols">
          <section className="ib-mb-col">
            <header>
              <strong>SMTP</strong>
              <small>Used for sending emails from your own mailbox.</small>
            </header>
            <Field label={<>SMTP host <Req /></>}>
              <input {...check("smtpHost", true)} value={form.smtpHost} onChange={text("smtpHost")} />
              <FieldError id="mb-err-smtpHost" message={errors.smtpHost} />
            </Field>
            <div className="field-row">
              <Field label={<>SMTP port <Req /></>}>
                <input
                  {...check("smtpPort", true)}
                  type="number"
                  min={1}
                  max={65535}
                  value={form.smtpPort}
                  onChange={(event) => onFormChange((current) => ({
                    ...current,
                    smtpPort: event.target.value,
                    smtpEncryption: normalizeSmtpEncryption(event.target.value, current.smtpEncryption),
                  }))}
                />
                <FieldError id="mb-err-smtpPort" message={errors.smtpPort} />
              </Field>
              <div className="field">
                <span className="field-label">SMTP encryption</span>
                <TplSelect
                  block
                  value={form.smtpEncryption}
                  options={ENCRYPTION_OPTIONS}
                  label="SMTP encryption"
                  onChange={(value: string) => onFormChange((current) => {
                    const encryption = value as MailboxFormState["smtpEncryption"];
                    return { ...current, smtpEncryption: encryption, smtpPort: smtpPortForEncryption(encryption, current.smtpPort) };
                  })}
                />
              </div>
            </div>
            <Field label={<>SMTP username <Req /></>}>
              <input {...check("smtpUsername", true)} value={form.smtpUsername} onChange={text("smtpUsername")} autoComplete="off" />
              <FieldError id="mb-err-smtpUsername" message={errors.smtpUsername} />
            </Field>
            <Field label={isNew ? <>SMTP password <Req /></> : "SMTP password"} hint={isNew ? undefined : "Leave as is to keep the saved password."}>
              <input {...check("smtpPassword", isNew)} type="password" value={form.smtpPassword} onChange={text("smtpPassword")} autoComplete="new-password" />
              <FieldError id="mb-err-smtpPassword" message={errors.smtpPassword} />
            </Field>
            <Field label="Sender name">
              <input className="input" value={form.senderName} onChange={text("senderName")} />
            </Field>
            <Field label="Sender email" hint={isNew ? "Defaults to the SMTP username." : "The account address can’t be changed."}>
              <input {...check("senderEmail")} type="email" value={form.senderEmail} readOnly={!isNew} onChange={text("senderEmail")} />
              <FieldError id="mb-err-senderEmail" message={errors.senderEmail} />
            </Field>
          </section>
          <section className="ib-mb-col">
            <header>
              <strong>IMAP</strong>
              <small>Optional. Used for fetching incoming mail for this employee only.</small>
            </header>
            <Field label="IMAP host">
              <input {...check("imapHost")} value={form.imapHost} onChange={text("imapHost")} />
              <FieldError id="mb-err-imapHost" message={errors.imapHost} />
            </Field>
            <div className="field-row">
              <Field label="IMAP port">
                <input
                  {...check("imapPort")}
                  type="number"
                  min={1}
                  max={65535}
                  value={form.imapPort}
                  onChange={(event) => onFormChange((current) => ({
                    ...current,
                    imapPort: event.target.value,
                    imapEncryption: normalizeImapEncryption(event.target.value, current.imapEncryption),
                  }))}
                />
                <FieldError id="mb-err-imapPort" message={errors.imapPort} />
              </Field>
              <div className="field">
                <span className="field-label">IMAP encryption</span>
                <TplSelect
                  block
                  value={form.imapEncryption}
                  options={ENCRYPTION_OPTIONS}
                  label="IMAP encryption"
                  onChange={(value: string) => onFormChange((current) => {
                    const encryption = value as MailboxFormState["imapEncryption"];
                    return { ...current, imapEncryption: encryption, imapPort: imapPortForEncryption(encryption, current.imapPort) };
                  })}
                />
              </div>
            </div>
            <Field label="IMAP username">
              <input {...check("imapUsername")} value={form.imapUsername} onChange={text("imapUsername")} autoComplete="off" />
              <FieldError id="mb-err-imapUsername" message={errors.imapUsername} />
            </Field>
            <Field label="IMAP password">
              <input {...check("imapPassword")} type="password" value={form.imapPassword} onChange={text("imapPassword")} autoComplete="new-password" />
              <FieldError id="mb-err-imapPassword" message={errors.imapPassword} />
            </Field>
          </section>
        </div>
      </form>
      <footer className="modal-foot flush">
        <button type="button" className="btn ghost" onClick={() => onOpenChange(false)}>
          Cancel
        </button>
        <button type="submit" form="mailbox-form" className="btn accent" disabled={saving}>
          <Icon name={saving ? "refresh" : "check"} size={17} className={saving ? "spin" : ""} /> {saving ? "Saving…" : isNew ? "Connect account" : "Save account"}
        </button>
      </footer>
    </Modal>
  );
};

const LetterBoxPage = () => {
  const { toast } = useToast();
  const canViewEmails = useHasPermission("emails.view");
  const canSendEmails = useHasPermission("emails.send");
  const canManageIntegrations = useHasPermission("settings.manage-integrations");
  const canDeleteEmails = useHasPermission("emails.delete");
  const canReadMailboxSettings = canViewEmails || canSendEmails;
  const canAccessMailboxSettings = canSendEmails || canManageIntegrations;

  // State
  const [emails, setEmails] = useState<Email[]>([]);
  // Only labels that exist on the server: applying a made-up id would fail or store nothing.
  const [availableLabels, setAvailableLabels] = useState<EmailLabel[]>([]);
  const [labelsError, setLabelsError] = useState(false);
  const [selectedFolder, setSelectedFolder] = useState("inbox");
  const [selectedLabelId, setSelectedLabelId] = useState<string | null>(null);
  const [selectedEmails, setSelectedEmails] = useState<string[]>([]);
  const [activeEmail, setActiveEmail] = useState<Email | null>(null);
  // Bodies loaded on open survive the 30s list refresh (which returns rows without bodies).
  const emailBodyCacheRef = useRef(new Map<string, { body: string; attachments?: Attachment[] }>());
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
  const [loadError, setLoadError] = useState<string | null>(null);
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
  const [disconnecting, setDisconnecting] = useState(false);
  const [labelDialogOpen, setLabelDialogOpen] = useState(false);
  const [labelName, setLabelName] = useState("");
  const [labelTried, setLabelTried] = useState(false);
  const [labelSaving, setLabelSaving] = useState(false);
  // Opened emails whose body failed to load (the reader offers a retry).
  const [bodyErrorIds, setBodyErrorIds] = useState<string[]>([]);
  const autoSyncAttemptedRef = useRef(false);
  const mailLoadRef = useRef(0);
  // Older pages fetched with "Load older emails": kept through the 30s refresh, which only reloads page 1.
  const olderIdsRef = useRef(new Set<string>());
  const olderPageRef = useRef(1);
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const selectedAccountRef = useRef<string | null>(null);

  selectedAccountRef.current = selectedMailAccountId;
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
    // Account status (sync errors, unread totals) changes slowly; check every minute while visible.
    const interval = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void getMailAccounts().then(setMailAccounts).catch(() => undefined);
    }, 60000);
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
    setLoadError(null);
    olderIdsRef.current = new Set();
    olderPageRef.current = 1;
    setHasOlder(false);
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
      setAvailableLabels((Array.isArray(nextLabels) ? nextLabels : []).map((label) => ({
        id: label.id,
        name: label.name,
        color: label.color || "hsl(var(--muted-foreground))",
      })));
      setLabelsError(false);
    } catch {
      setLabelsError(true);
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
  // Resolves false when the list could not be reloaded, so Refresh can say so (NEW-052).
  const loadEmails = useCallback(async (silent = false): Promise<boolean> => {
    if (!canViewEmails || !selectedMailAccountId) {
      setEmails([]);
      setEmailsLoading(false);
      return true;
    }

    const requestId = ++mailLoadRef.current;
    try {
      if (!silent) setEmailsLoading(true);
      const selectedApiFolder = folderToApiFolder(selectedFolder);
      // view=summary: rows without bodies (a fraction of the size); the open email loads its body.
      const [allPage, folderPage] = await Promise.all([
        apiGetEmailsPage({ mailAccountId: selectedMailAccountId, page: 1, limit: MAIL_PAGE_SIZE, view: "summary" }),
        selectedApiFolder
          ? apiGetEmailsPage({ mailAccountId: selectedMailAccountId, folder: selectedApiFolder, page: 1, limit: MAIL_PAGE_SIZE, view: "summary" })
          : Promise.resolve(null),
      ]);
      const allEmailsData = allPage.data;
      const selectedFolderData = folderPage ? folderPage.data : [];
      const withCachedBody = (email: Email): Email => {
        const cached = emailBodyCacheRef.current.get(email.id);
        return cached ? { ...email, body: cached.body, attachments: cached.attachments, bodyLoaded: true } : email;
      };
      const mappedAll: Email[] = (Array.isArray(allEmailsData) ? allEmailsData : []).map((email) =>
        withCachedBody(mapEmailResponseToEmail(email as EmailResponse)),
      );
      const mappedSelected: Email[] = (Array.isArray(selectedFolderData) ? selectedFolderData : []).map((email) =>
        withCachedBody(mapEmailResponseToEmail(email as EmailResponse)),
      );
      if (requestId === mailLoadRef.current) {
        const fresh = mergeEmailCollections(mappedAll, mappedSelected);
        const freshIds = new Set(fresh.map((email) => email.id));
        setEmails((prev) => mergeEmailCollections(prev.filter((email) => olderIdsRef.current.has(email.id) && !freshIds.has(email.id)), fresh));
        if (olderPageRef.current === 1) setHasOlder((folderPage ?? allPage).hasNextPage);
        setLoadError(null);
      }
      return true;
    } catch (err: any) {
      console.error('Failed to load emails:', err);
      // A background refresh keeps the rows already shown; a full load says what went wrong.
      if (requestId === mailLoadRef.current && !silent) {
        setLoadError(err?.response?.data?.message || err?.message || "The mailbox could not be loaded.");
      }
      return false;
    } finally {
      if (requestId === mailLoadRef.current) setEmailsLoading(false);
    }
  }, [canViewEmails, selectedFolder, selectedMailAccountId]);

  const loadOlderEmails = async () => {
    if (!canViewEmails || !selectedMailAccountId || loadingOlder) return;
    const accountId = selectedMailAccountId;
    const apiFolder = folderToApiFolder(selectedFolder);
    const nextPage = olderPageRef.current + 1;
    setLoadingOlder(true);
    try {
      const result = await apiGetEmailsPage({
        mailAccountId: accountId,
        ...(apiFolder ? { folder: apiFolder } : {}),
        page: nextPage,
        limit: MAIL_PAGE_SIZE,
        view: "summary",
      });
      if (accountId !== selectedAccountRef.current) return;
      const older = result.data.map((email) => mapEmailResponseToEmail(email));
      older.forEach((email) => olderIdsRef.current.add(email.id));
      olderPageRef.current = nextPage;
      setHasOlder(result.hasNextPage);
      setEmails((prev) => mergeEmailCollections(older, prev));
    } catch (err: any) {
      toast({ title: "Could not load older emails", description: err?.response?.data?.message || "Please try again.", variant: "destructive" });
    } finally {
      setLoadingOlder(false);
    }
  };

  // Initial load
  useEffect(() => {
    void loadEmails();
  }, [loadEmails]);

  // Auto-refresh every 30 seconds (silent — no loading spinner)
  useEffect(() => {
    if (!canViewEmails) return;

    const interval = setInterval(() => {
      if (document.visibilityState === "visible") void loadEmails(true);
    }, 30000);
    // Coming back to the tab catches up at once instead of waiting for the next tick.
    const onVisible = () => {
      if (document.visibilityState === "visible") void loadEmails(true);
    };
    document.addEventListener("visibilitychange", onVisible);
    // New or changed mail in this mailbox arrives as a live signal.
    const stopLive = onLiveChange(["emails"], () => void loadEmails(true));
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      stopLive();
    };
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
      if (selectedFolder === "snoozed") return isEmailSnoozed(e);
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
              : f.id === "snoozed"
                ? emails.filter((e) => isEmailSnoozed(e)).length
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
      toast({ title: "Update Failed", description: newStarred ? "Could not star the email." : "Could not unstar the email.", variant: "destructive" });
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
      toast({ title: "Update Failed", description: isRead ? "Could not mark the email as read." : "Could not mark the email as unread.", variant: "destructive" });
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

      try {
        await apiBulkEmailAction(ids, "move", "TRASH");
        toast({
          title: "Moved to Trash",
          description: `${ids.length} email(s) moved to trash.`,
        });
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

    // Optimistic local update; the success toast waits for the server.
    const previousEmails = emails;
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

    const done: Record<typeof action, string> = {
      archive: "archived",
      spam: "moved to spam",
      inbox: "moved to inbox",
      read: "marked as read",
      unread: "marked as unread",
    };

    // Persist to backend
    try {
      switch (action) {
        case "archive": await apiBulkEmailAction(ids, "move", "ARCHIVE"); break;
        case "spam": await apiBulkEmailAction(ids, "move", "SPAM"); break;
        case "inbox": await apiBulkEmailAction(ids, "move", "INBOX"); break;
        case "read": await apiBulkEmailAction(ids, "read"); break;
        case "unread": await apiBulkEmailAction(ids, "unread"); break;
      }
      toast({
        title: "Emails Updated",
        description: `${ids.length} email(s) ${done[action]}.`,
      });
    } catch (err: any) {
      // Put the rows back and say so, then reload to be sure the list matches the server.
      setEmails(previousEmails);
      setSelectedEmails(ids);
      toast({
        title: "Update Failed",
        description: err?.response?.data?.message || `Could not update the selected email(s). Nothing was ${done[action]}.`,
        variant: "destructive",
      });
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
      await apiBulkEmailAction(ids, "star");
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
      await apiBulkEmailAction(ids, "important");
      toast({ title: "Emails Updated", description: `${ids.length} email(s) marked as important.` });
    } catch {
      void loadEmails(true);
      toast({ title: "Update Failed", description: "Could not update the selected emails.", variant: "destructive" });
    }
  };

  const handleOpenEmail = useCallback(async (email: Email) => {
    if (!guardPermission(canViewEmails, "read emails")) return;

    setActiveEmail(email);
    if (!email.bodyLoaded) {
      setBodyErrorIds((ids) => ids.filter((id) => id !== email.id));
      void apiGetEmailById(email.id)
        .then((detail) => {
          const full = mapEmailResponseToEmail(detail);
          emailBodyCacheRef.current.set(email.id, { body: full.body, attachments: full.attachments });
          patchEmailInState(email.id, (current) => ({
            ...current,
            body: full.body,
            attachments: full.attachments,
            preview: current.preview || full.preview,
            bodyLoaded: true,
          }));
        })
        .catch(() => {
          setBodyErrorIds((ids) => (ids.includes(email.id) ? ids : [...ids, email.id]));
        });
    }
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
    setShowCompose(true);
  };

  const handleForward = async () => {
    if (!guardPermission(canSendEmails, "forward emails")) return;

    if (activeEmail) {
      let source = activeEmail;
      // List rows only carry a 120-char preview; forward the full message body.
      if (!source.bodyLoaded) {
        const cached = emailBodyCacheRef.current.get(source.id);
        if (cached) {
          source = { ...source, body: cached.body, attachments: cached.attachments, bodyLoaded: true };
        } else {
          try {
            const full = mapEmailResponseToEmail(await apiGetEmailById(source.id));
            emailBodyCacheRef.current.set(source.id, { body: full.body, attachments: full.attachments });
            source = { ...source, body: full.body, attachments: full.attachments, bodyLoaded: true };
          } catch {
            toast({ title: "Could not load this email", description: "The full message is needed to forward it. Please try again.", variant: "destructive" });
            return;
          }
        }
      }
      setComposePreset(undefined);
      setReplyToEmail(undefined);
      setForwardEmail(source);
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

    // A snoozed email is un-snoozed (back to the Inbox now); any other is snoozed until tomorrow.
    const unsnooze = isEmailSnoozed(email);
    const snoozedUntil = unsnooze ? null : getTomorrowMorningIso();
    patchEmailInState(emailId, (current) => ({ ...current, snoozedUntil }));

    if (activeEmail?.id === emailId) {
      setActiveEmail(null);
    }

    try {
      const updated = await apiSnoozeEmail(emailId, snoozedUntil);
      mergeEmailResponse(updated);
      toast(unsnooze
        ? { title: "Back in Inbox", description: "The email is no longer snoozed." }
        : { title: "Email Snoozed", description: "It will return to your Inbox tomorrow morning. Find it under Snoozed until then." });
    } catch {
      patchEmailInState(emailId, (current) => ({ ...current, snoozedUntil: email.snoozedUntil ?? null }));
      toast({ title: unsnooze ? "Unsnooze Failed" : "Snooze Failed", description: unsnooze ? "Could not un-snooze the email." : "Could not snooze the email.", variant: "destructive" });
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
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    // Revoking at once can cancel the download in Safari and Firefox.
    window.setTimeout(() => window.URL.revokeObjectURL(url), 60000);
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

  const handleCreateLabel = () => {
    if (!guardPermission(canViewEmails, "create email labels")) return;
    setLabelName("");
    setLabelTried(false);
    setLabelDialogOpen(true);
  };

  const labelNameError = !labelName.trim()
    ? "Enter a label name."
    : labelName.trim().length > 40
      ? "Use 40 characters or fewer."
      : availableLabels.some((label) => label.name.toLowerCase() === labelName.trim().toLowerCase())
        ? "A label with this name already exists."
        : "";

  const submitCreateLabel = async () => {
    setLabelTried(true);
    if (labelNameError || labelSaving) return;
    const name = labelName;
    const color = NEW_LABEL_COLORS[availableLabels.length % NEW_LABEL_COLORS.length];

    setLabelSaving(true);
    try {
      const created = await apiCreateEmailLabel({ name: name.trim(), color });
      setAvailableLabels((prev) => [...prev, {
        id: created.id,
        name: created.name,
        color: created.color || color,
      }]);
      setLabelsError(false);
      setLabelDialogOpen(false);
      toast({ title: "Label Created", description: `${created.name} is now available in Zodo Mail.` });
    } catch (err: any) {
      toast({ title: "Label Creation Failed", description: err?.response?.data?.message || "Could not create the label.", variant: "destructive" });
    } finally {
      setLabelSaving(false);
    }
  };

  const handleRefresh = async () => {
    if (!guardPermission(canViewEmails && Boolean(selectedMailAccountId), "fetch emails")) return;

    setIsRefreshing(true);
    toast({ title: "Refreshing", description: "Fetching new emails from server..." });
    try {
      const result = await fetchEmailsNow(selectedMailAccountId || undefined);
      if (result.error) throw new Error(result.error);
      const reloaded = await loadEmails(true);
      if (!reloaded) throw new Error("New mail was checked, but the inbox list could not be reloaded. Try again.");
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
        // Only when focus is in the email list. With nothing focused the arrow keys scroll
        // the page as usual; buttons and menus keep their own arrow-key behaviour.
        const target = event.target as HTMLElement | null;
        if (!target?.closest?.(".ib-items")) return;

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

    const formErrors = validateMailboxForm(mailboxForm, !editingMailAccountId);
    const firstError = Object.values(formErrors)[0];
    if (firstError) {
      toast({ title: "Check the mail account form", description: firstError, variant: "destructive" });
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
    if (!disconnectConfirmation || disconnecting) return;
    setDisconnecting(true);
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
    } finally {
      setDisconnecting(false);
    }
  };


  const handleMarkAllRead = async () => {
    if (!guardPermission(canViewEmails, "update emails")) return;

    const unread = emails.filter((email) => email.folder === "inbox" && !email.read && !isEmailSnoozed(email));
    if (!unread.length) return;

    unread.forEach((email) => patchEmailInState(email.id, (current) => ({ ...current, read: true })));
    const results = await Promise.allSettled(unread.map((email) => apiUpdateReadStatus(email.id, true)));
    results.forEach((result) => {
      if (result.status === "fulfilled") mergeEmailResponse(result.value);
    });
    if (results.some((result) => result.status === "rejected")) {
      void loadEmails(true);
      toast({ title: "Update Failed", description: "Some emails could not be marked as read.", variant: "destructive" });
      return;
    }
    toast({ title: "All caught up", description: "Every inbox email is marked as read." });
  };

  const handleInlineReply = async (text: string, files: File[]) => {
    if (!activeEmail || !guardPermission(canSendEmails && Boolean(selectedMailAccountId), "reply to emails")) return false;

    const outgoing = activeEmail.folder === "sent" || activeEmail.folder === "drafts";
    const toAddresses = (outgoing ? activeEmail.to.map((recipient) => recipient.email) : [activeEmail.from.email])
      .filter(Boolean)
      .map((email) => ({ email }));
    if (!toAddresses.length) {
      toast({ title: "Missing Fields", description: "This email has no address to reply to.", variant: "destructive" });
      return false;
    }

    const subject = /^\s*re\s*:/i.test(activeEmail.subject) ? activeEmail.subject : `Re: ${activeEmail.subject}`;
    const quoted = plainTextToHtml(
      `\n\nOn ${activeEmail.date} at ${activeEmail.time}, ${activeEmail.from.name} <${activeEmail.from.email}> wrote:\n${htmlToPlainText(activeEmail.body)}`,
    );

    try {
      await apiSendEmail({
        mailAccountId: selectedMailAccountId || "",
        toAddresses,
        subject,
        bodyHtml: `${plainTextToHtml(text)}${quoted}`,
        bodyText: text,
        attachments: files,
      });
      toast({ title: "Reply sent", description: `To ${toAddresses.map((address) => address.email).join(", ")}` });
      void loadEmails(true);
      return true;
    } catch (err: any) {
      toast({
        title: "Email Failed",
        description: err?.response?.data?.message || err?.message || "Failed to send email.",
        variant: "destructive",
      });
      return false;
    }
  };

  // The top bar's "Compose" action (route-actions.ts) fires this event.
  const openComposeRef = useRef(handleOpenCompose);
  openComposeRef.current = handleOpenCompose;
  useEffect(() => {
    const onCompose = () => openComposeRef.current();
    window.addEventListener("zodo:mail-compose", onCompose);
    return () => window.removeEventListener("zodo:mail-compose", onCompose);
  }, []);

  const navigate = useNavigate();
  const canCreateDeals = useCanPerformAction("projects", "create");
  const narrow = useMedia("(max-width: 860px)");
  const now = useNow(30000);
  const [accountOpen, setAccountOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [starPop, setStarPop] = useState<string | null>(null);
  const accountRef = useRef<HTMLButtonElement | null>(null);
  const sortRef = useRef<HTMLButtonElement | null>(null);
  const closeAccount = useCallback(() => setAccountOpen(false), []);
  const closeSort = useCallback(() => setSortOpen(false), []);

  // Opens the new-deal form linked to the sender when the sender is a CRM contact with an account.
  const handleCreateDeal = async (email: Email) => {
    let match: Awaited<ReturnType<typeof findContactByEmail>> = null;
    try {
      match = await findContactByEmail(email.from.email);
    } catch {
      match = null;
    }
    if (match?.companyId) {
      navigate(`/deals?create=1&contactId=${encodeURIComponent(match.id)}`);
      return;
    }
    toast({
      title: "No matching contact",
      description: `${email.from.email || email.from.name} isn’t a contact with an account yet, so the deal form opens empty.`,
    });
    navigate("/deals?create=1");
  };

  const thread = useMemo(() => (activeEmail ? conversationOf(activeEmail, emails) : []), [activeEmail, emails]);

  const changeFolder = (folderId: string) => {
    olderPageRef.current = 1;
    setSelectedFolder(folderId);
    setSelectedLabelId(null);
    setActiveEmail(null);
    setSelectedEmails([]);
  };

  const starWithPop = (emailId: string) => {
    void handleStarEmail(emailId);
    setStarPop(emailId);
    window.setTimeout(() => setStarPop(null), 500);
  };

  const accountStatus = (account: MailAccountSummary) =>
    account.smtpConfigured && account.imapConfigured
      ? "Connected"
      : account.smtpConfigured
        ? "Sending only"
        : account.imapConfigured
          ? "Receiving only"
          : "Needs setup";

  const accountSwitcher = (
    <>
      <button
        ref={accountRef}
        type="button"
        className={cx("btn outline ib-account", accountOpen && "on")}
        onClick={() => setAccountOpen((open) => !open)}
        aria-label="Switch mail account"
        aria-haspopup="menu"
        aria-expanded={accountOpen}
      >
        <Icon name="mail" size={17} />
        <span>{activeMailAccount?.address || "Mail accounts"}</span>
        <Icon name="chevDown" size={15} />
      </button>
      <TplPopover open={accountOpen} onClose={closeAccount} anchor={accountRef} align="end" width={300}>
        <div className="pop-label">Mail accounts</div>
        {mailAccounts.map((account) => (
          <MenuItem
            key={account.id}
            icon="mail"
            active={account.id === selectedMailAccountId}
            onClick={() => {
              closeAccount();
              selectMailAccount(account.id);
            }}
          >
            <span className="ib-acct">
              <strong>
                {account.address}
                {account.isDefault ? " (default)" : ""}
              </strong>
              <small>
                {accountStatus(account)}
                {account.unreadCount > 0 ? ` · ${account.unreadCount} unread` : ""}
              </small>
            </span>
          </MenuItem>
        ))}
        {canAccessMailboxSettings ? <hr /> : null}
        {canAccessMailboxSettings ? (
          <MenuItem icon="plus" onClick={() => { closeAccount(); handleAddMailAccount(); }}>
            Add account
          </MenuItem>
        ) : null}
        {canAccessMailboxSettings && activeMailAccount ? (
          <MenuItem icon="gear" onClick={() => { closeAccount(); handleOpenMailboxSettings(); }}>
            Account settings
          </MenuItem>
        ) : null}
        {canAccessMailboxSettings && activeMailAccount && !activeMailAccount.isDefault ? (
          <MenuItem icon="check" onClick={() => { closeAccount(); void handleSetDefaultMailAccount(); }}>
            Set as default
          </MenuItem>
        ) : null}
        {canAccessMailboxSettings && activeMailAccount ? (
          <MenuItem icon="logout" tone="danger" onClick={() => { closeAccount(); setDisconnectConfirmation(activeMailAccount); }}>
            Disconnect account
          </MenuItem>
        ) : null}
      </TplPopover>
    </>
  );

  const mailboxDialog = (
    <MailboxSettingsDialog
      open={showMailboxSettings && canAccessMailboxSettings}
      isNew={!editingMailAccountId}
      onOpenChange={(open) => (open ? handleOpenMailboxSettings() : setShowMailboxSettings(false))}
      form={mailboxForm}
      onFormChange={(updater) => setMailboxForm((current) => updater(current))}
      onSave={() => void handleSaveMailboxSettings()}
      saving={mailboxSaving}
    />
  );

  // No mailbox connected yet: keep the template's three-column inbox and put the
  // setup prompt in the reader, so the page looks the same before and after setup.
  const noMailbox = !accountsLoading && mailAccounts.length === 0;
  const composeOrConnect = noMailbox ? handleAddMailAccount : handleOpenCompose;
  // The top bar's Compose follows the same rule.
  openComposeRef.current = composeOrConnect;

  const counts = Object.fromEntries(folderCounts.map((folder) => [folder.id, folder.count])) as Record<string, number>;
  const inboxTotal = emails.filter((email) => email.folder === "inbox" && !isEmailSnoozed(email)).length;
  const readPct = inboxTotal ? ((inboxTotal - unreadCount) / inboxTotal) * 100 : 100;
  const folderLabel = folders.find((folder) => folder.id === selectedFolder)?.name ?? "Inbox";
  const activeLabel = availableLabels.find((label) => label.id === selectedLabelId);
  const inFolder = (email: Email) => {
    if (selectedFolder === "snoozed") return isEmailSnoozed(email);
    if (isEmailSnoozed(email)) return false;
    if (selectedFolder === "starred") return email.starred;
    if (selectedFolder === "important") return email.important;
    return email.folder === selectedFolder;
  };
  const selecting = selectedEmails.length > 0;
  const allSelected = filteredEmails.length > 0 && selectedEmails.length === filteredEmails.length;
  const showList = !narrow || !activeEmail;
  const showReader = !narrow || !!activeEmail;
  const filtersOn = sortPreference !== "date" || unreadFirst || starredFirst || attachmentsOnly;

  const sub = !canViewEmails
    ? "Compose and send email from your connected mailbox."
    : unreadCount
      ? `${unreadCount} unread email${unreadCount === 1 ? "" : "s"} waiting for you`
      : "Inbox zero — nicely done.";

  return (
    <div className="pl-tpl">
      <div className="ib-page" data-testid="sales-mail-workspace">
        <PageHead eyebrow="Zodo Mail" title="Inbox" sub={sub}>
          {accountSwitcher}
          {canViewEmails ? (
            <button type="button" className="btn outline" onClick={() => void handleRefresh()} disabled={isRefreshing} aria-label="Refresh inbox">
              <Icon name="refresh" size={17} className={isRefreshing ? "spin" : ""} /> {narrow ? null : "Refresh"}
            </button>
          ) : null}
          {canViewEmails ? (
            <button type="button" className="btn outline" onClick={() => void handleMarkAllRead()} disabled={!unreadCount}>
              <Icon name="checkCircle" size={17} /> Mark all read
            </button>
          ) : null}
          {canSendEmails ? (
            <button type="button" className="btn accent" onClick={composeOrConnect}>
              <Icon name="edit" size={17} /> Compose
            </button>
          ) : null}
        </PageHead>

        {!canViewEmails ? (
          <Card className="ib-setup" d={0}>
            <Empty
              icon="send"
              title="Send email"
              body="You can compose and send email from your connected mailbox. Inbox access requires the View Emails permission."
              action={
                <div className="ib-none-btns">
                  {canSendEmails ? (
                    <button type="button" className="btn accent" onClick={composeOrConnect}>
                      <Icon name="edit" size={17} /> Compose
                    </button>
                  ) : null}
                  {canAccessMailboxSettings ? (
                    <button type="button" className="btn soft" onClick={handleOpenMailboxSettings}>
                      <Icon name="gear" size={17} /> Account settings
                    </button>
                  ) : null}
                </div>
              }
            />
          </Card>
        ) : (
          <div className={cx("ib", narrow && activeEmail && "reading")}>
            <Card className="ib-folders" d={0}>
              {canSendEmails ? (
                <button type="button" className="btn accent block rv" style={{ "--i": 0 }} onClick={composeOrConnect}>
                  <Icon name="edit" size={17} /> New email
                </button>
              ) : null}
              <nav className="ib-fnav" aria-label="Folders">
                {folders.map((folder, i) => (
                  <button
                    key={folder.id}
                    type="button"
                    className={cx("ib-folder rv", selectedFolder === folder.id && "on")}
                    style={{ "--i": i + 1 }}
                    onClick={() => changeFolder(folder.id)}
                    aria-current={selectedFolder === folder.id ? "page" : undefined}
                  >
                    <Icon name={folder.icon} size={18} />
                    <span>{folder.name}</span>
                    {counts[folder.id] ? <em className={cx(folder.id === "inbox" && "hot")}>{counts[folder.id]}</em> : null}
                  </button>
                ))}
              </nav>
              <p className="ib-sec ib-sec-row rv" style={{ "--i": 9 }}>
                Labels
                <button type="button" className="ib-sec-add" onClick={handleCreateLabel} aria-label="Create label" data-tip="New label">
                  <Icon name="plus" size={14} stroke={2.4} />
                </button>
              </p>
              <div className="ib-labels">
                {!availableLabels.length ? (
                  labelsError ? (
                    <p className="ib-labels-note">
                      Labels couldn’t be loaded.{" "}
                      <button type="button" onClick={() => void loadLabels()}>
                        Try again
                      </button>
                    </p>
                  ) : (
                    <p className="ib-labels-note">
                      No labels yet.{" "}
                      <button type="button" onClick={handleCreateLabel}>
                        Create one
                      </button>
                    </p>
                  )
                ) : null}
                {availableLabels.map((label, i) => (
                  <button
                    key={label.id}
                    type="button"
                    className={cx("ib-label rv", selectedLabelId === label.id && "on")}
                    style={{ "--i": 10 + i, "--lt": label.color }}
                    onClick={() => setSelectedLabelId((current) => (current === label.id ? null : label.id))}
                    aria-pressed={selectedLabelId === label.id}
                  >
                    <i />
                    <span>{label.name}</span>
                    <em>{emails.filter((email) => inFolder(email) && email.labels.includes(label.id)).length}</em>
                  </button>
                ))}
              </div>
              <div className="ib-health rv" style={{ "--i": 18 }}>
                <div>
                  <small>Inbox zero</small>
                  <strong>{Math.round(readPct)}%</strong>
                </div>
                <Progress value={readPct} color="var(--green)" />
              </div>
              {canAccessMailboxSettings ? (
                <button type="button" className="ib-folder ib-settings rv" style={{ "--i": 19 }} onClick={handleOpenMailboxSettings}>
                  <Icon name="gear" size={18} />
                  <span>Mailbox settings</span>
                  <Icon name="chevRight" size={15} />
                </button>
              ) : null}
            </Card>

            {showList ? (
              <Card className={cx("ib-list", selecting && "selecting")} d={80}>
                <header className="ib-lhead rv" style={{ "--i": 0 }}>
                  <div>
                    <h3>{activeLabel ? `${folderLabel} · ${activeLabel.name}` : folderLabel}</h3>
                    <small>
                      {filteredEmails.length} conversation{filteredEmails.length === 1 ? "" : "s"}
                      {isRefreshing ? " · syncing…" : ""}
                    </small>
                  </div>
                  <div className="ib-fsel">
                    {/* Below 1083px the side column is hidden: this picker carries the folders and the labels. */}
                    <TplSelect
                      value={activeLabel ? `label:${activeLabel.id}` : selectedFolder}
                      onChange={(value: string) => {
                        if (value.startsWith("label:")) setSelectedLabelId(value.slice(6));
                        else changeFolder(value);
                      }}
                      options={[
                        ...folders.map((folder) => ({ value: folder.id, label: `${folder.name}${counts[folder.id] ? ` (${counts[folder.id]})` : ""}`, icon: folder.icon })),
                        ...availableLabels.map((label) => ({ value: `label:${label.id}`, label: `${folderLabel} · ${label.name}`, icon: "tag" })),
                      ]}
                      label="Folder or label"
                      align="end"
                    />
                  </div>
                  <button
                    ref={sortRef}
                    type="button"
                    className={cx("dots-btn", (sortOpen || filtersOn) && "on")}
                    onClick={() => setSortOpen((open) => !open)}
                    aria-label="Sort and filter"
                    aria-haspopup="menu"
                    aria-expanded={sortOpen}
                  >
                    <Icon name="sliders" size={18} />
                  </button>
                  <TplPopover open={sortOpen} onClose={closeSort} anchor={sortRef} align="end" width={230}>
                    <div className="pop-label">Sort by</div>
                    {SORTS.map((sort) => (
                      <MenuItem key={sort.id} icon={sort.icon} active={sortPreference === sort.id} onClick={() => setSortPreference(sort.id)}>
                        {sort.label}
                      </MenuItem>
                    ))}
                    <hr />
                    <div className="pop-label">Show</div>
                    <MenuItem icon="mail" active={unreadFirst} onClick={() => setUnreadFirst((current) => !current)}>
                      Unread first
                    </MenuItem>
                    <MenuItem icon="star" active={starredFirst} onClick={() => setStarredFirst((current) => !current)}>
                      Starred first
                    </MenuItem>
                    <MenuItem icon="paperclip" active={attachmentsOnly} onClick={() => setAttachmentsOnly((current) => !current)}>
                      With attachments
                    </MenuItem>
                  </TplPopover>
                  <Menu
                    items={[
                      { label: allSelected ? "Clear selection" : "Select all", icon: "checkCircle", run: handleSelectAll },
                      { label: "Mark all as read", icon: "check", run: () => void handleMarkAllRead() },
                      { label: "Refresh", icon: "refresh", run: () => void handleRefresh() },
                      ...(canSendEmails ? [{ label: "Compose", icon: "edit", run: handleOpenCompose }] : []),
                      { label: "New label", icon: "tag", run: handleCreateLabel },
                      ...(canAccessMailboxSettings ? [{ label: "Mailbox settings", icon: "gear", run: handleOpenMailboxSettings }] : []),
                    ]}
                  />
                </header>
                <SearchInput value={searchTerm} onChange={setSearchTerm} placeholder="Search mail…" className="rv ib-search" />

                {selecting ? (
                  <div className="bulkbar ib-bulk">
                    <TplCheckbox checked={allSelected} mixed={!allSelected} onChange={handleSelectAll} label={allSelected ? "Clear selection" : "Select all"} />
                    <span>{selectedEmails.length} selected</span>
                    <span className="grow" />
                    <button type="button" className="icon-btn sm" onClick={() => void handleBulkAction("archive")} aria-label="Archive selected" data-tip="Archive">
                      <Icon name="archive" size={16} />
                    </button>
                    {canDeleteEmails ? (
                      <button type="button" className="icon-btn sm danger" onClick={() => void handleBulkAction("delete")} aria-label="Delete selected" data-tip="Delete">
                        <Icon name="trash" size={16} />
                      </button>
                    ) : null}
                    <Menu
                      label="More bulk actions"
                      items={[
                        { label: "Mark as read", icon: "checkCircle", run: () => void handleBulkAction("read") },
                        { label: "Mark as unread", icon: "mail", run: () => void handleBulkAction("unread") },
                        "divider",
                        { label: "Star selected", icon: "star", run: () => void handleBulkStarSelected() },
                        { label: "Mark important", icon: "flag", run: () => void handleBulkMarkImportant() },
                        "divider",
                        selectedFolder === "spam"
                          ? { label: "Move to Inbox", icon: "inbox", run: () => void handleBulkAction("inbox") }
                          : { label: "Move to Spam", icon: "shield", run: () => void handleBulkAction("spam") },
                        ...(selectedFolder === "trash" && canDeleteEmails
                          ? [{ label: "Delete permanently", icon: "trash", tone: "danger", run: () => void handleBulkAction("permanentDelete") }]
                          : []),
                      ]}
                    />
                    <button type="button" className="icon-btn sm" onClick={() => setSelectedEmails([])} aria-label="Clear selection">
                      <Icon name="close" size={16} />
                    </button>
                  </div>
                ) : null}

                {emailsLoading ? (
                  <Empty icon="refresh" title="Loading mailbox…" body="Fetching the latest conversations." />
                ) : loadError && !emails.length ? (
                  <Empty
                    icon="info"
                    title="Couldn’t load your mailbox"
                    body={loadError}
                    action={
                      <button type="button" className="btn soft" onClick={() => void loadEmails()}>
                        <Icon name="refresh" size={16} /> Try again
                      </button>
                    }
                  />
                ) : (
                  <>
                    {loadError ? (
                      <p className="ib-load-err" role="alert">
                        <Icon name="info" size={15} />
                        <span>Couldn’t refresh this folder. The list may be out of date.</span>
                        <button type="button" className="btn ghost sm" onClick={() => void loadEmails()}>
                          Try again
                        </button>
                      </p>
                    ) : null}
                    <ul className="ib-items">
                      {filteredEmails.map((email, i) => {
                        const emailLabels = availableLabels.filter((label) => email.labels.includes(label.id));
                        const picked = selectedEmails.includes(email.id);
                        return (
                          <li key={email.id} style={{ "--i": Math.min(i, 20) }}>
                            <div
                              role="button"
                              tabIndex={0}
                              className={cx("ib-item", !email.read && "unread", activeEmail?.id === email.id && "on", picked && "picked")}
                              onClick={() => void handleOpenEmail(email)}
                              onKeyDown={(event) => (event.key === "Enter" || event.key === " ") && (event.preventDefault(), void handleOpenEmail(email))}
                              data-testid="sales-mail-row"
                            >
                              <span className="ib-av">
                                <Sender email={email} size={40} />
                                <span className="ib-pick">
                                  <TplCheckbox checked={picked} onChange={() => handleSelectEmail(email.id)} label={`Select email from ${email.from.name}`} />
                                </span>
                              </span>
                              <div className="ib-item-main">
                                <div className="ib-row1">
                                  <strong>{email.folder === "sent" || email.folder === "drafts" ? `To: ${counterpart(email)}` : email.from.name}</strong>
                                  <time>{email.sortAt ? ago(email.sortAt, now) : email.date}</time>
                                </div>
                                <p className="ib-subj">{email.subject}</p>
                                <p className="ib-prev">{email.preview}</p>
                                <div className="ib-meta">
                                  {email.important ? (
                                    <Chip tone="red" className="sm">
                                      Important
                                    </Chip>
                                  ) : null}
                                  {emailLabels.slice(0, 2).map((label) => (
                                    <span key={label.id} className="chip sm ib-lchip" style={{ "--lt": label.color }}>
                                      {label.name}
                                    </span>
                                  ))}
                                  {isEmailSnoozed(email) && email.snoozedUntil ? (
                                    <span className="ib-count" title={`Snoozed until ${new Date(email.snoozedUntil).toLocaleString()}`}>
                                      <Icon name="clock" size={12} /> {stamp(new Date(email.snoozedUntil).getTime())}
                                    </span>
                                  ) : null}
                                  {email.folder === "sent" ? (
                                    <span className={cx("ib-count ib-open", email.firstOpenedAt && "seen")} title={email.firstOpenedAt ? `Open observed ${new Date(email.firstOpenedAt).toLocaleString()}` : "No open observed yet"}>
                                      <Icon name="eye" size={12} /> {email.firstOpenedAt ? "Opened" : "Not opened"}
                                    </span>
                                  ) : null}
                                  {email.hasAttachments ? (
                                    <span className="ib-count" aria-label="Has attachments">
                                      <Icon name="paperclip" size={12} /> {email.attachments?.length || ""}
                                    </span>
                                  ) : null}
                                  <button
                                    type="button"
                                    className={cx("ib-star", email.starred && "on", starPop === email.id && "pop")}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      starWithPop(email.id);
                                    }}
                                    aria-label={email.starred ? "Unstar email" : "Star email"}
                                    aria-pressed={email.starred}
                                  >
                                    <Icon name="star" size={16} />
                                  </button>
                                </div>
                              </div>
                              <span className="ib-quick-acts">
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    void handleReadStatus(email.id, !email.read);
                                  }}
                                  aria-label={email.read ? "Mark unread" : "Mark read"}
                                  data-tip={email.read ? "Mark unread" : "Mark read"}
                                >
                                  <Icon name={email.read ? "mail" : "checkCircle"} size={15} />
                                </button>
                                {email.folder !== "archive" ? (
                                  <button
                                    type="button"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      void handleArchiveEmail(email.id);
                                    }}
                                    aria-label="Archive"
                                    data-tip="Archive"
                                  >
                                    <Icon name="archive" size={15} />
                                  </button>
                                ) : null}
                                {canDeleteEmails ? (
                                  <button
                                    type="button"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      void handleDeleteEmail(email.id);
                                    }}
                                    aria-label="Delete"
                                    data-tip="Delete"
                                  >
                                    <Icon name="trash" size={15} />
                                  </button>
                                ) : null}
                              </span>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                    {hasOlder ? (
                      <div className="ib-older">
                        {searchTerm ? <small>Search only covers the emails loaded so far.</small> : null}
                        <button type="button" className="btn ghost sm" onClick={() => void loadOlderEmails()} disabled={loadingOlder}>
                          <Icon name={loadingOlder ? "refresh" : "chevDown"} size={15} className={loadingOlder ? "spin" : ""} />
                          {loadingOlder ? "Loading…" : "Load older emails"}
                        </button>
                      </div>
                    ) : null}
                    {!filteredEmails.length ? (
                      <Empty
                        icon={searchTerm ? "search" : "inbox"}
                        title={searchTerm ? `No results for “${searchTerm}”` : "Nothing here"}
                        body={searchTerm ? "Try a name, company or subject." : `Your ${folderLabel.toLowerCase()} is empty.`}
                      />
                    ) : null}
                  </>
                )}
              </Card>
            ) : null}

            {showReader ? (
              <Card className="ib-read" d={160}>
                {activeEmail ? (
                  <Reader
                    key={activeEmail.id}
                    email={activeEmail}
                    thread={thread}
                    labels={availableLabels}
                    narrow={narrow}
                    canSend={canSendEmails}
                    canDelete={canDeleteEmails}
                    canCreateDeals={canCreateDeals}
                    onBack={() => setActiveEmail(null)}
                    onOpenThreadEmail={(email) => void handleOpenEmail(email)}
                    onInlineReply={handleInlineReply}
                    onReply={handleReply}
                    onReplyAll={handleReplyAll}
                    onForward={handleForward}
                    onCompose={handleOpenCompose}
                    onCreateDeal={() => void handleCreateDeal(activeEmail)}
                    onStar={() => starWithPop(activeEmail.id)}
                    onArchive={() => void handleArchiveEmail(activeEmail.id)}
                    onDelete={() => void handleDeleteEmail(activeEmail.id)}
                    onMoveToSpam={() => void handleMoveToSpam(activeEmail.id)}
                    onDeletePermanently={() => handlePermanentlyDeleteEmail(activeEmail.id)}
                    onMarkRead={() => void handleReadStatus(activeEmail.id, !activeEmail.read)}
                    onPrint={() => handlePrintEmail(activeEmail)}
                    onDownload={() => handleDownloadEmail(activeEmail)}
                    onDownloadAttachment={(attachment) => void handleDownloadAttachment(activeEmail, attachment)}
                    onToggleLabel={(labelId) => void handleToggleLabel(activeEmail.id, labelId)}
                    onToggleImportant={() => void handleToggleImportant(activeEmail.id)}
                    onSnooze={() => void handleSnoozeEmail(activeEmail.id)}
                    bodyState={activeEmail.bodyLoaded ? "ready" : bodyErrorIds.includes(activeEmail.id) ? "error" : "loading"}
                    onRetryBody={() => void handleOpenEmail(activeEmail)}
                  />
                ) : (
                  <div className="ib-none">
                    <span className="ib-none-art rv" style={{ "--i": 0 }}>
                      <Icon name="inbox" size={34} />
                      <i />
                    </span>
                    <h3 className="rv" style={{ "--i": 1 }}>
                      {noMailbox ? "Connect your first mail account" : "Select an email to read"}
                    </h3>
                    <p className="rv" style={{ "--i": 2 }}>
                      {noMailbox
                        ? canAccessMailboxSettings
                          ? "Add an email address to send and receive mail in Zodo Mail."
                          : "Ask a team member with mail access to connect a mailbox."
                        : unreadCount
                        ? `You have ${unreadCount} unread email${unreadCount === 1 ? "" : "s"} from customers and your team.`
                        : "You’re all caught up. New mail will land right here."}
                    </p>
                    <div className="ib-none-btns rv" style={{ "--i": 3 }}>
                      {unreadCount ? (
                        <button
                          type="button"
                          className="btn accent"
                          onClick={() => {
                            const next = emails
                              .filter((email) => email.folder === "inbox" && !email.read && !isEmailSnoozed(email))
                              .sort((a, b) => (b.sortAt || 0) - (a.sortAt || 0))[0];
                            if (next) {
                              if (selectedFolder !== "inbox") changeFolder("inbox");
                              void handleOpenEmail(next);
                            }
                          }}
                        >
                          <Icon name="mail" size={17} /> Read latest unread
                        </button>
                      ) : null}
                      {noMailbox ? (
                        canAccessMailboxSettings ? (
                          <button type="button" className="btn accent" onClick={handleAddMailAccount}>
                            <Icon name="gear" size={17} /> Add mail account
                          </button>
                        ) : null
                      ) : canSendEmails ? (
                        <button type="button" className="btn soft" onClick={handleOpenCompose}>
                          <Icon name="edit" size={17} /> Compose
                        </button>
                      ) : null}
                    </div>
                    <p className="ib-keys rv" style={{ "--i": 4 }}>
                      <span>
                        <Kbd>↑</Kbd>
                        <Kbd>↓</Kbd> Navigate
                      </span>
                      {canSendEmails ? (
                        <span>
                          <Kbd>R</Kbd> Reply
                        </span>
                      ) : null}
                      <span>
                        <Kbd>E</Kbd> Archive
                      </span>
                    </p>
                  </div>
                )}
              </Card>
            ) : null}
          </div>
        )}
      </div>

      {mailboxDialog}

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
            // Background refresh: the list stays on screen instead of flashing the loader.
            if (canViewEmails) void loadEmails(true);
          }}
          replyTo={replyToEmail}
          forwardEmail={forwardEmail}
          preset={composePreset}
        />
      ) : null}

      {labelDialogOpen ? (
        <Modal
          open
          onClose={() => {
            if (!labelSaving) setLabelDialogOpen(false);
          }}
          icon="tag"
          title="New label"
          sub="Labels group emails across folders."
          width={420}
          footer={
            <>
              <button type="button" className="btn ghost" onClick={() => setLabelDialogOpen(false)} disabled={labelSaving}>
                Cancel
              </button>
              <button type="submit" form="mail-label-form" className="btn accent" disabled={labelSaving}>
                <Icon name={labelSaving ? "refresh" : "plus"} size={16} className={labelSaving ? "spin" : ""} /> {labelSaving ? "Creating…" : "Create label"}
              </button>
            </>
          }
        >
          <form
            id="mail-label-form"
            className="form"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              void submitCreateLabel();
            }}
          >
            <Field label={<>Label name <Req /></>}>
              <input
                className={cx("input", labelTried && labelNameError && "invalid")}
                value={labelName}
                onChange={(event) => setLabelName(event.target.value)}
                maxLength={60}
                autoFocus
                aria-required="true"
                aria-invalid={labelTried && labelNameError ? true : undefined}
              />
              {labelTried ? <FieldError id="mail-label-err" message={labelNameError} /> : null}
            </Field>
          </form>
        </Modal>
      ) : null}

      {disconnectConfirmation ? (
        <Modal
          open
          onClose={() => {
            if (!disconnecting) setDisconnectConfirmation(null);
          }}
          icon="logout"
          title={`Disconnect ${disconnectConfirmation.address}?`}
          sub="Mail will stop syncing and sending from this account. Its existing messages will be kept if you reconnect it."
          footer={
            <>
              <button type="button" className="btn ghost" onClick={() => setDisconnectConfirmation(null)} disabled={disconnecting}>
                Cancel
              </button>
              <button type="button" className="btn danger" onClick={() => void handleDisconnectMailAccount()} disabled={disconnecting}>
                <Icon name={disconnecting ? "refresh" : "logout"} size={16} className={disconnecting ? "spin" : ""} /> {disconnecting ? "Disconnecting…" : "Disconnect"}
              </button>
            </>
          }
        />
      ) : null}

      {canDeleteEmails && deleteConfirmation ? (
        <Modal
          open
          onClose={() => setDeleteConfirmation(null)}
          icon="trash"
          title={deleteConfirmation.count === 1 ? "Delete this email permanently?" : `Delete ${deleteConfirmation.count} emails permanently?`}
          sub={
            deleteConfirmation.count === 1
              ? "Do you really want to delete this email? It cannot be recovered after this action and will be removed from Inbox, Spam, Trash, and every other folder."
              : `Do you really want to delete these ${deleteConfirmation.count} emails? They cannot be recovered after this action and will be removed from every folder.`
          }
          footer={
            <>
              <button type="button" className="btn ghost" onClick={() => setDeleteConfirmation(null)}>
                Cancel
              </button>
              <button type="button" className="btn danger" onClick={() => void confirmDeleteEmails()}>
                <Icon name="trash" size={16} /> Yes, Delete
              </button>
            </>
          }
        />
      ) : null}
    </div>
  );
};

export default LetterBoxPage;
