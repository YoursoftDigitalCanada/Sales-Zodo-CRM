import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useToast } from "@/components/ui/use-toast";
import { getEmailConfigStatus, sendEmail as apiSendEmail } from "@/features/emails/services/emails-service";
import { generateEmail } from "@/features/sales-ai";
import { AlertTriangle, Bold, Italic, Link2, List, ListOrdered, Loader2, Mail, Paperclip, Send, Settings, Smile, Sparkles, Underline, X } from "lucide-react";

function plainTextToHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;")
    .split("\n")
    .map((line) => (line ? line : "<br/>"))
    .join("<br/>");
}

function htmlToPlainText(value: string) {
  if (typeof window === "undefined") {
    return value.replace(/<[^>]+>/g, " ");
  }

  const temp = document.createElement("div");
  temp.innerHTML = value;
  return (temp.textContent || temp.innerText || "").replace(/\u00A0/g, " ");
}

export function ComposeEmailSheet({
  isOpen,
  onClose,
  defaultRecipientEmail,
  defaultRecipientName,
  defaultSubject,
  initialAttachments,
  prefillInProgress = false,
  prefillStatusText,
  clientId,
  leadId,
  onSent,
}: {
  isOpen: boolean;
  onClose: () => void;
  defaultRecipientEmail?: string | null;
  defaultRecipientName?: string | null;
  defaultSubject?: string | null;
  initialAttachments?: File[];
  prefillInProgress?: boolean;
  prefillStatusText?: string | null;
  clientId?: string | number;
  leadId?: string | number;
  onSent?: () => void;
}) {
  const { toast } = useToast();
  const navigate = useNavigate();
  const editorRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const openedRef = useRef(false);

  const [to, setTo] = useState("");
  const [cc, setCc] = useState("");
  const [bcc, setBcc] = useState("");
  const [subject, setSubject] = useState("");
  const [bodyHtml, setBodyHtml] = useState("");
  const [attachments, setAttachments] = useState<File[]>([]);
  const [showCc, setShowCc] = useState(false);
  const [showBcc, setShowBcc] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationGoal, setGenerationGoal] = useState("");
  const [isEditorFocused, setIsEditorFocused] = useState(false);
  const [mailboxStatus, setMailboxStatus] = useState<{
    smtpConfigured: boolean;
    imapConfigured: boolean;
    mailboxAddress: string | null;
  } | null>(null);
  const [isCheckingMailbox, setIsCheckingMailbox] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      openedRef.current = false;
      return;
    }

    if (openedRef.current) return;
    openedRef.current = true;

    setTo(defaultRecipientEmail || "");
    setCc("");
    setBcc("");
    setSubject(defaultSubject || (defaultRecipientName ? `Regarding ${defaultRecipientName}` : ""));
    setBodyHtml("");
    setGenerationGoal("");
    setAttachments(initialAttachments || []);
    setShowCc(false);
    setShowBcc(false);
    setIsEditorFocused(false);

    requestAnimationFrame(() => {
      if (editorRef.current) {
        editorRef.current.innerHTML = "";
      }
    });
  }, [defaultRecipientEmail, defaultRecipientName, defaultSubject, initialAttachments, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    setAttachments(initialAttachments || []);
  }, [initialAttachments, isOpen]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    let cancelled = false;
    setIsCheckingMailbox(true);

    getEmailConfigStatus()
      .then((status) => {
        if (!cancelled) {
          setMailboxStatus(status);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setMailboxStatus(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsCheckingMailbox(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  const syncEditorState = useCallback(() => {
    setBodyHtml(editorRef.current?.innerHTML || "");
  }, []);

  const applyEditorCommand = useCallback((command: string, value?: string) => {
    editorRef.current?.focus();
    document.execCommand(command, false, value);
    syncEditorState();
  }, [syncEditorState]);

  const handleGenerateEmail = async () => {
    setIsGenerating(true);
    try {
      const generated = await generateEmail({
        leadId: leadId != null ? String(leadId) : undefined,
        clientId: clientId != null ? String(clientId) : undefined,
        templateType: "sales follow-up",
        tone: "Professional",
        goal: generationGoal.trim() || "Write a personalized follow-up based on the current CRM record and move the conversation to the best next step.",
      });
      const nextSubject = String(generated?.subject || "").trim();
      const nextBody = String(generated?.body || "").trim();
      const nextBodyHtml = plainTextToHtml(nextBody);

      setSubject(nextSubject);
      setBodyHtml(nextBodyHtml);
      if (editorRef.current) editorRef.current.innerHTML = nextBodyHtml;
      toast({
        title: "Email generated",
        description: "Subject and message are ready. You can edit them before sending.",
      });
    } catch (err: any) {
      toast({
        title: "Could not generate email",
        description: err?.response?.data?.message || err?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSend = async () => {
    if (mailboxStatus && !mailboxStatus.smtpConfigured) {
      toast({
        title: "Mailbox Not Configured",
        description: "Set up your personal mailbox in Settings > Email before sending from lead, client, or Zodo Mail screens.",
        variant: "destructive",
      });
      return;
    }

    if (!to.trim() || !subject.trim()) {
      toast({
        title: "Missing Fields",
        description: "Please fill in the recipient and subject before sending.",
        variant: "destructive",
      });
      return;
    }

    const currentBodyHtml = (editorRef.current?.innerHTML || bodyHtml || "").trim();
    const bodyText = htmlToPlainText(currentBodyHtml).trim();
    if (!bodyText && attachments.length === 0) {
      toast({
        title: "Missing Message",
        description: "Please write a message or attach a file.",
        variant: "destructive",
      });
      return;
    }

    setIsSending(true);
    try {
      const toAddresses = to
        .split(/[,;]/)
        .map((email) => email.trim())
        .filter(Boolean)
        .map((email) => ({ email }));
      const ccAddresses = cc
        ? cc
            .split(/[,;]/)
            .map((email) => email.trim())
            .filter(Boolean)
            .map((email) => ({ email }))
        : undefined;
      const bccAddresses = bcc
        ? bcc
            .split(/[,;]/)
            .map((email) => email.trim())
            .filter(Boolean)
            .map((email) => ({ email }))
        : undefined;

      await apiSendEmail({
        toAddresses,
        ccAddresses,
        bccAddresses,
        subject,
        bodyHtml: currentBodyHtml || plainTextToHtml(bodyText),
        bodyText,
        clientId: clientId != null ? String(clientId) : undefined,
        leadId: leadId != null ? String(leadId) : undefined,
        attachments,
      });

      toast({
        title: "Email Sent",
        description: defaultRecipientName
          ? `Your email to ${defaultRecipientName} has been sent.`
          : "Your email has been sent.",
      });
      onSent?.();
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

  return (
    <Sheet open={isOpen} onOpenChange={onClose}>
      <SheetContent side="right" showCloseButton={false} className="w-full sm:max-w-2xl p-0 flex flex-col">
        <SheetHeader className="px-6 py-5 border-b border-border">
          <div className="flex items-start justify-between gap-4">
            <div>
              <SheetTitle className="flex items-center gap-2 text-foreground">
                <Mail className="h-5 w-5 text-primary" />
                Compose Email
              </SheetTitle>
              <SheetDescription>
                {defaultRecipientName
                  ? `Send an email to ${defaultRecipientName} from your configured mailbox${mailboxStatus?.mailboxAddress ? ` (${mailboxStatus.mailboxAddress})` : ""}.`
                  : `Send an email from your configured mailbox${mailboxStatus?.mailboxAddress ? ` (${mailboxStatus.mailboxAddress})` : ""}.`}
              </SheetDescription>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-sm p-1 text-muted-foreground transition-colors hover:bg-background hover:text-muted-foreground"
              aria-label="Close compose email"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </SheetHeader>

        {!isCheckingMailbox && mailboxStatus && !mailboxStatus.smtpConfigured ? (
          <div className="mx-6 mt-4 rounded-md border border-destructive/10 bg-destructive/10 p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <AlertTriangle size={18} className="mt-0.5 text-destructive" />
                <div>
                  <p className="text-sm font-medium text-destructive">Your personal mailbox is not configured</p>
                  <p className="mt-1 text-sm text-destructive">
                    Zodo Mail, lead/client quick-send, and manual email composer all use the same personal mailbox settings.
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="shrink-0"
                onClick={() => {
                  onClose();
                  navigate("/settings/email");
                }}
              >
                <Settings size={14} className="mr-1" />
                Open Settings
              </Button>
            </div>
          </div>
        ) : null}

        {prefillInProgress ? (
          <div className="mx-6 mt-4 rounded-md border border-info/10 bg-info/10 p-4">
            <div className="flex items-start gap-3">
              <Loader2 size={18} className="mt-0.5 animate-spin text-info" />
              <div>
                <p className="text-sm font-medium text-info">Preparing email</p>
                <p className="mt-1 text-sm text-info">
                  {prefillStatusText || "Generating and attaching the latest document."}
                </p>
              </div>
            </div>
          </div>
        ) : null}

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          <div className="flex items-center gap-3">
            <Label className="w-14 text-sm text-muted-foreground">To</Label>
            <div className="flex-1 flex items-center gap-2">
              <Input
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="recipient@email.com"
                className="h-10 border-0 border-b border-border rounded-none px-0 focus-visible:ring-0 focus-visible:border-primary"
              />
              <div className="flex items-center gap-2">
                {!showCc && (
                  <button
                    type="button"
                    onClick={() => setShowCc(true)}
                    className="text-xs font-medium text-primary hover:text-primary"
                  >
                    Cc
                  </button>
                )}
                {!showBcc && (
                  <button
                    type="button"
                    onClick={() => setShowBcc(true)}
                    className="text-xs font-medium text-primary hover:text-primary"
                  >
                    Bcc
                  </button>
                )}
              </div>
            </div>
          </div>

          {showCc && (
            <div className="flex items-center gap-3">
              <Label className="w-14 text-sm text-muted-foreground">Cc</Label>
              <div className="flex flex-1 items-center gap-2">
                <Input
                  value={cc}
                  onChange={(e) => setCc(e.target.value)}
                  placeholder="cc@email.com"
                  className="flex-1 h-10 border-0 border-b border-border rounded-none px-0 focus-visible:ring-0 focus-visible:border-primary"
                />
                <button
                  type="button"
                  onClick={() => {
                    setCc("");
                    setShowCc(false);
                  }}
                  className="text-muted-foreground hover:text-muted-foreground"
                  aria-label="Remove cc"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          )}

          {showBcc && (
            <div className="flex items-center gap-3">
              <Label className="w-14 text-sm text-muted-foreground">Bcc</Label>
              <div className="flex flex-1 items-center gap-2">
                <Input
                  value={bcc}
                  onChange={(e) => setBcc(e.target.value)}
                  placeholder="bcc@email.com"
                  className="flex-1 h-10 border-0 border-b border-border rounded-none px-0 focus-visible:ring-0 focus-visible:border-primary"
                />
                <button
                  type="button"
                  onClick={() => {
                    setBcc("");
                    setShowBcc(false);
                  }}
                  className="text-muted-foreground hover:text-muted-foreground"
                  aria-label="Remove bcc"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          )}

          <div className="flex items-center gap-3">
            <Label className="w-14 text-sm text-muted-foreground">Subject</Label>
            <Input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Email subject"
              className="flex-1 h-10 border-0 border-b border-border rounded-none px-0 focus-visible:ring-0 focus-visible:border-primary"
            />
          </div>

          <div className="rounded-xl border border-success/10 bg-success/10 p-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="flex-1">
                <Label htmlFor="email-generation-goal" className="text-sm text-brand-active">What do you need?</Label>
                <Input
                  id="email-generation-goal"
                  value={generationGoal}
                  onChange={(event) => setGenerationGoal(event.target.value)}
                  placeholder="Example: follow up after our call and ask for a meeting"
                  className="mt-1.5 h-10 border-success/30 bg-card"
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !isGenerating) void handleGenerateEmail();
                  }}
                />
              </div>
              <Button
                type="button"
                onClick={() => void handleGenerateEmail()}
                disabled={isGenerating}
                className="gap-2 bg-brand-active text-primary-foreground hover:bg-success sm:self-end"
              >
                {isGenerating ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
                {isGenerating ? "Generating..." : "Generate Email"}
              </Button>
            </div>
            <p className="mt-2 text-xs text-brand-active">
              Uses the linked CRM record to write the subject, greeting, and message automatically.
            </p>
          </div>

          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between">
              <Label className="text-sm text-muted-foreground">Message</Label>
              <TooltipProvider>
                <div className="flex items-center gap-1">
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
                          className="p-2 rounded-md hover:bg-subtle text-muted-foreground transition-colors"
                        >
                          <tool.icon size={15} />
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
                      <button
                        type="button"
                        onClick={() => {
                          const url = window.prompt("Enter a link URL");
                          if (!url) return;
                          applyEditorCommand("createLink", url);
                        }}
                        className="p-2 rounded-md hover:bg-subtle text-muted-foreground transition-colors"
                      >
                        <Link2 size={15} />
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
                        className="p-2 rounded-md hover:bg-subtle text-muted-foreground transition-colors"
                      >
                        <Smile size={15} />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent>
                      <p>Insert Emoji</p>
                    </TooltipContent>
                  </Tooltip>
                </div>
              </TooltipProvider>
            </div>

            <div className="relative rounded-card border border-border bg-card min-h-[320px] p-4">
              {!isEditorFocused && !htmlToPlainText(bodyHtml).trim() && (
                <span className="pointer-events-none absolute left-4 top-4 text-muted-foreground text-sm">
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
                className="min-h-[288px] w-full outline-none text-muted-foreground prose prose-sm max-w-none [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6 [&_p]:my-0"
              />
            </div>
          </div>

          {attachments.length > 0 && (
            <div className="space-y-2">
              <Label className="text-sm text-muted-foreground">Attachments</Label>
              <div className="flex flex-wrap gap-2">
                {attachments.map((file, index) => (
                  <div key={`${file.name}-${index}`} className="flex items-center gap-2 px-3 py-2 rounded-lg bg-background border border-border">
                    <Paperclip size={14} className="text-muted-foreground" />
                    <span className="text-sm text-foreground">{file.name}</span>
                    <button
                      type="button"
                      onClick={() => setAttachments((prev) => prev.filter((_, fileIndex) => fileIndex !== index))}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-border bg-background px-6 py-4 flex items-center justify-between gap-3">
          <div>
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              multiple
              onChange={(e) => {
                if (e.target.files) {
                  setAttachments((prev) => [...prev, ...Array.from(e.target.files || [])]);
                  e.target.value = "";
                }
              }}
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => fileInputRef.current?.click()}
              className="gap-2"
            >
              <Paperclip size={15} />
              Attach Files
            </Button>
          </div>

          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="button"
              className="bg-primary hover:bg-primary text-primary-foreground gap-2"
              onClick={handleSend}
              disabled={
                isSending ||
                isGenerating ||
                prefillInProgress ||
                (!isCheckingMailbox && Boolean(mailboxStatus) && !mailboxStatus.smtpConfigured)
              }
            >
              <Send size={15} />
              {isSending ? "Sending..." : "Send Email"}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
