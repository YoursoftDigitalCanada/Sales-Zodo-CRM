// Team chat, laid out as the Planora template's Messages page
// (template-reference/src/pages/Messages.jsx, styles/pages/messages.css),
// fed by the CRM chat API. CRM extras (groups, archive, starred messages,
// attachments, edit/forward/delete, pin/mute) live in template-styled parts.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { AxiosError } from "axios";
import {
  NewChatDialog,
  formatLastSeen,
  type Attachment,
  type Conversation,
  type Message,
  type User,
} from "@/components/chat";
import {
  createConversation as createConversationApi,
  deleteConversation as deleteConversationApi,
  deleteMessage as deleteMessageApi,
  getChatDirectory,
  getConversationById,
  getConversations,
  getMessages,
  sendMessage as sendMessageApi,
  updateConversationSettings as updateConversationSettingsApi,
  updateMessage as updateMessageApi,
  type ChatParticipantEntity,
  type ConversationEntity,
  type MessageAttachmentEntity,
  type MessageEntity,
} from "@/features/chat";
import {
  getMyEmployeeProfile,
  type EmployeeProfileEntity,
} from "@/features/users/services/users-service";
import { useHasPermission } from "@/hooks/usePermissionAccess";
import Icon from "@/components/planora/tpl/Icon";
import {
  Avatar,
  Card,
  Empty,
  Field,
  Menu,
  MenuItem,
  Modal,
  PageHead,
  Popover,
  SearchInput,
  Segmented,
} from "@/components/planora/tpl/ui";
import { addDays, ago, ampm, cx, hhmm, hueOf, isoDay, sameDay, weekdayDate } from "@/components/planora/tpl/format";
import { useMedia, useNow } from "@/components/planora/tpl/hooks";
import { copyText } from "@/components/planora/tpl/files";
import { onLiveChange } from "@/lib/live-events";
import "./Chat.css";

const CONVERSATION_POLL_INTERVAL_MS = 8000;
const MESSAGE_POLL_INTERVAL_MS = 5000;
const EMOJIS = ["😀", "😂", "😍", "🙌", "👍", "🎉", "🔥", "👀", "🚀", "💯", "🙏", "✅"];
const REACTS = ["👍", "❤️", "😂", "🎉", "👀"];
const GROUP_GAP = 5 * 60000;
const STARTERS = ["Hey! Got a minute? 👋", "Can you review the proposal?", "Great work today 🙌"];

type ListFilter = "all" | "unread" | "groups";

/* ============================================================
   CRM data mapping (unchanged from the previous chat page)
   ============================================================ */
function sanitizePhone(phone?: string | null): string | null {
  if (!phone) return null;
  const normalized = phone.replace(/[^\d+]/g, "");
  return normalized || null;
}

function formatEmployeeName(firstName?: string | null, lastName?: string | null, fallback?: string | null): string {
  const fullName = `${firstName || ""} ${lastName || ""}`.trim();
  return fullName || fallback || "Employee";
}

function resolveStatus(lastSeen?: string | null, isActive = true): User["status"] {
  if (!isActive || !lastSeen) return "offline";
  const lastSeenDate = new Date(lastSeen);
  if (Number.isNaN(lastSeenDate.getTime())) return "offline";
  const elapsedMs = Date.now() - lastSeenDate.getTime();
  if (elapsedMs <= 5 * 60 * 1000) return "online";
  if (elapsedMs <= 60 * 60 * 1000) return "away";
  return "offline";
}

function buildLocation(profile?: EmployeeProfileEntity["address"]): string | undefined {
  if (!profile) return undefined;
  const pieces = [profile.city, profile.state, profile.country].filter(Boolean);
  return pieces.length > 0 ? pieces.join(", ") : undefined;
}

function toChatUserFromEmployee(employee: any): User {
  const lastSeen = employee?.user?.lastLoginAt || null;
  return {
    id: String(employee.id),
    name: formatEmployeeName(employee?.user?.firstName, employee?.user?.lastName, employee?.user?.email || employee?.email),
    avatar: employee?.user?.avatar || undefined,
    email: employee?.user?.email || employee?.email || "unknown@zodo.ca",
    phone: employee?.phone || employee?.user?.phone || undefined,
    company: employee?.department || undefined,
    role: employee?.position || employee?.role?.name || "Employee",
    location: buildLocation(employee?.address),
    status: resolveStatus(lastSeen, employee?.isActive !== false),
    lastSeen: lastSeen ? new Date(lastSeen) : undefined,
  };
}

function toChatUserFromParticipant(participant: ChatParticipantEntity): User {
  return {
    id: participant.employeeId,
    name: participant.name,
    avatar: participant.avatar || undefined,
    email: participant.email,
    phone: participant.phone || undefined,
    company: participant.department || undefined,
    role: participant.position || participant.role || "Employee",
    status: participant.status,
    lastSeen: participant.lastSeen ? new Date(participant.lastSeen) : undefined,
  };
}

function toAttachment(entity: MessageAttachmentEntity): Attachment {
  const type = entity.type === "image" ? "image" : "file";
  return {
    id: entity.id || `att-${Date.now()}`,
    type,
    name: entity.name || (type === "image" ? "Photo" : "Attachment"),
    url: entity.url,
    preview: type === "image" ? entity.url : undefined,
    size: entity.size,
  };
}

function toMessage(entity: MessageEntity, isStarred: boolean): Message {
  return {
    id: entity.id,
    senderId: entity.senderId || "",
    senderName: entity.senderName || undefined,
    senderAvatar: entity.senderAvatar || undefined,
    content: entity.content || "",
    timestamp: new Date(entity.createdAt),
    status: "delivered",
    attachments: (entity.attachments || []).map(toAttachment),
    isEdited: entity.isEdited,
    isStarred,
  };
}

function toConversation(entity: ConversationEntity, starredMessageIds: Record<string, string[]>): Conversation {
  const conversationId = entity.id;
  return {
    id: entity.id,
    type: entity.isGroup ? "group" : "direct",
    name: entity.name || undefined,
    participants: entity.participants.map(toChatUserFromParticipant),
    lastMessage: entity.lastMessage
      ? toMessage(entity.lastMessage, (starredMessageIds[conversationId] || []).includes(entity.lastMessage.id))
      : undefined,
    unreadCount: entity.unreadCount || 0,
    isPinned: entity.isPinned || false,
    isMuted: entity.isMuted || false,
    isArchived: entity.isArchived || false,
    createdAt: new Date(entity.createdAt),
    updatedAt: new Date(entity.lastMessageAt || entity.updatedAt),
  };
}

function readStarredMessages(employeeId: string | null): Record<string, string[]> {
  if (!employeeId) return {};
  try {
    const raw = window.localStorage.getItem(`chat-starred:${employeeId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function persistStarredMessages(employeeId: string | null, value: Record<string, string[]>) {
  if (!employeeId) return;
  window.localStorage.setItem(`chat-starred:${employeeId}`, JSON.stringify(value));
}

function downloadAttachment(attachment: Attachment) {
  const link = document.createElement("a");
  link.href = attachment.url;
  link.download = attachment.name || "attachment";
  link.target = "_blank";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function getApiErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof AxiosError) {
    const data = error.response?.data as { message?: string; errors?: Record<string, string[] | string> } | undefined;
    if (typeof data?.message === "string" && data.message.trim()) return data.message;
    if (data?.errors && typeof data.errors === "object") {
      const firstError = Object.values(data.errors)[0];
      if (Array.isArray(firstError) && firstError.length > 0) return String(firstError[0]);
      if (typeof firstError === "string" && firstError.trim()) return firstError;
    }
  }
  if (error instanceof Error && error.message.trim()) return error.message;
  return fallback;
}

function removeConversationParam(searchParams: URLSearchParams, setSearchParams: ReturnType<typeof useSearchParams>[1]) {
  const nextParams = new URLSearchParams(searchParams);
  nextParams.delete("conversationId");
  setSearchParams(nextParams);
}

function readFileAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

/* ============================================================
   Template helpers
   ============================================================ */
const otherOf = (conversation: Conversation | null, meId: string): User | null =>
  conversation ? conversation.participants.find((p) => p.id !== meId) || conversation.participants[0] || null : null;

const titleOf = (conversation: Conversation, meId: string) =>
  conversation.type === "group" ? conversation.name || "Unnamed group" : otherOf(conversation, meId)?.name || "Conversation";

const statusLabel = (user: User | null) => {
  if (!user) return "";
  if (user.status === "online") return "Online";
  if (user.status === "away") return "Away";
  if (user.status === "busy") return "Busy";
  return formatLastSeen(user.lastSeen) || "Offline";
};

const firstName = (name: string) => name.split(" ")[0] || name;

/** Day separators + runs of messages from the same person. */
function groupMessages(msgs: Message[]) {
  const blocks: any[] = [];
  let day: string | null = null;
  let group: any = null;
  msgs.forEach((m) => {
    const time = m.timestamp.getTime();
    const d = isoDay(m.timestamp);
    if (d !== day) {
      blocks.push({ type: "day", key: `d-${d}`, time });
      day = d;
      group = null;
    }
    const lastTime = group ? group.items[group.items.length - 1].timestamp.getTime() : 0;
    if (group && group.from === m.senderId && time - lastTime < GROUP_GAP) {
      group.items.push(m);
    } else {
      group = { type: "group", key: `g-${m.id}`, from: m.senderId, name: m.senderName, items: [m] };
      blocks.push(group);
    }
  });
  return blocks;
}

const dayLabel = (ts: number, now: number) => {
  const d = new Date(ts);
  const n = new Date(now);
  if (sameDay(d, n)) return "Today";
  if (sameDay(d, addDays(n, -1))) return "Yesterday";
  return weekdayDate(ts);
};

function NewChat({ users, conversations, meId, canCreate, onPick, onGroup }: any) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const anchor = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  const term = q.trim().toLowerCase();
  const list = (users as User[]).filter((u) => !term || `${u.name} ${u.email} ${u.role || ""}`.toLowerCase().includes(term));
  if (!canCreate) return null;
  return (
    <>
      <button ref={anchor} type="button" className="btn accent" onClick={() => setOpen((o) => !o)} aria-haspopup="menu">
        <Icon name="plus" size={17} stroke={2.4} /> New message
      </button>
      <Popover open={open} onClose={close} anchor={anchor} width={270} className="ms-new-pop">
        <MenuItem
          icon="users"
          onClick={() => {
            close();
            onGroup();
          }}
        >
          New group chat
        </MenuItem>
        <hr />
        <p className="pop-label">Message a teammate</p>
        {users.length > 6 ? <SearchInput value={q} onChange={setQ} placeholder="Search teammates…" className="ch-pick-search" /> : null}
        <div className="ch-pick-list">
          {list.map((t) => (
            <button
              key={t.id}
              type="button"
              className="ms-pick"
              onClick={() => {
                close();
                onPick(t);
              }}
            >
              <Avatar name={t.name} hue={hueOf(t.name)} size={34} online={t.status === "online"} />
              <span>
                <strong>{t.name}</strong>
                <small>{t.role}</small>
              </span>
              {(conversations as Conversation[]).some((c) => c.type === "direct" && otherOf(c, meId)?.id === t.id) ? null : <em>New</em>}
            </button>
          ))}
          {!list.length ? <p className="ch-pick-empty">{users.length ? "No teammates match." : "No teammates in your directory yet."}</p> : null}
        </div>
      </Popover>
    </>
  );
}

function EmojiPicker({ onPick, disabled }: any) {
  const [open, setOpen] = useState(false);
  const anchor = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={cx("icon-btn sm", open && "on")}
        onClick={() => setOpen((o) => !o)}
        aria-label="Insert emoji"
        aria-haspopup="menu"
        disabled={disabled}
      >
        <Icon name="smile" size={19} />
      </button>
      <Popover open={open} onClose={close} anchor={anchor} align="start" className="ms-emoji-pop">
        <div className="ms-emojis">
          {EMOJIS.map((e, i) => (
            <button
              key={e}
              type="button"
              style={{ "--i": i }}
              onClick={() => {
                onPick(e);
                close();
              }}
              aria-label={`Insert ${e}`}
            >
              {e}
            </button>
          ))}
        </div>
      </Popover>
    </>
  );
}

function ChatSearch({ value, onChange }: any) {
  const [open, setOpen] = useState(false);
  const anchor = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={cx("icon-btn sm", (open || value) && "on")}
        onClick={() => setOpen((o) => !o)}
        aria-label="Search this chat"
        data-tip="Search"
      >
        <Icon name="search" size={18} />
      </button>
      <Popover open={open} onClose={close} anchor={anchor} width={280} className="ch-search-pop">
        <p className="pop-label">Search this chat</p>
        <SearchInput value={value} onChange={onChange} placeholder="Words or file names…" autoFocus />
      </Popover>
    </>
  );
}

/* ============================================================
   Page
   ============================================================ */
export default function ChatPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const canViewChat = useHasPermission("chat.view");
  const canCreateChat = useHasPermission("chat.create");
  const canDeleteChat = useHasPermission("chat.delete");
  const now = useNow(30000);
  const narrow = useMedia("(max-width: 860px)");
  const wide = useMedia("(min-width: 1181px)");

  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [directoryUsers, setDirectoryUsers] = useState<User[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(searchParams.get("conversationId"));
  const selectedConversationIdRef = useRef(selectedConversationId);
  selectedConversationIdRef.current = selectedConversationId;
  const [messages, setMessages] = useState<Message[]>([]);
  const [info, setInfo] = useState(true);
  const [showNewChatDialog, setShowNewChatDialog] = useState(false);
  const [newChatTab, setNewChatTab] = useState<"direct" | "group">("direct");
  const [showArchived, setShowArchived] = useState(false);
  const [showStarredOnly, setShowStarredOnly] = useState(false);
  const [chatSearchTerm, setChatSearchTerm] = useState("");
  const [loading, setLoading] = useState(true);
  const [starredMessageIds, setStarredMessageIds] = useState<Record<string, string[]>>({});
  const [q, setQ] = useState("");
  const [listFilter, setListFilter] = useState<ListFilter>("all");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [reactions, setReactions] = useState<Record<string, Record<string, boolean>>>({});
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [forwarding, setForwarding] = useState<Message | null>(null);
  const [forwardQ, setForwardQ] = useState("");
  const [insert, setInsert] = useState<{ kind: "location" | "contact"; a: string; b: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Conversation | null>(null);
  const [showAllFiles, setShowAllFiles] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [settled, setSettled] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setSettled(true), 1400);
    return () => window.clearTimeout(t);
  }, []);

  const meId = currentUser?.id || "";
  const selectedConversation = useMemo(
    () => conversations.find((conversation) => conversation.id === selectedConversationId) || null,
    [conversations, selectedConversationId],
  );

  const visibleMessages = useMemo(() => {
    let next = messages;
    if (showStarredOnly && selectedConversationId) {
      const starredIds = new Set(starredMessageIds[selectedConversationId] || []);
      next = next.filter((message) => starredIds.has(message.id));
    }
    if (chatSearchTerm.trim()) {
      const term = chatSearchTerm.trim().toLowerCase();
      next = next.filter((message) => {
        const attachmentText = (message.attachments || [])
          .map((attachment) => `${attachment.name || ""} ${attachment.size || ""}`.trim())
          .join(" ");
        return `${message.content} ${attachmentText}`.toLowerCase().includes(term);
      });
    }
    return next;
  }, [chatSearchTerm, messages, selectedConversationId, showStarredOnly, starredMessageIds]);

  const upsertConversation = useCallback((conversation: Conversation) => {
    setConversations((prev) => [conversation, ...prev.filter((entry) => entry.id !== conversation.id)]);
  }, []);

  /* ---------- loading ---------- */
  const loadDirectory = useCallback(async () => {
    if (!canViewChat) return;
    const [profile, employees] = await Promise.all([getMyEmployeeProfile(), getChatDirectory()]);
    const me = toChatUserFromEmployee(profile);
    setCurrentUser(me);
    setDirectoryUsers(
      (employees as any[])
        .filter((employee) => employee?.isActive !== false)
        .filter((employee) => employee?.user?.email || employee?.email)
        .filter((employee) => String(employee.id) !== me.id)
        .map(toChatUserFromEmployee),
    );
    setStarredMessageIds(readStarredMessages(me.id));
  }, [canViewChat]);

  const fetchConversationsList = useCallback(async () => {
    if (!canViewChat || !currentUser) return;
    const data = await getConversations({ archived: showArchived });
    const normalized = data.map((conversation) => toConversation(conversation, starredMessageIds));
    setConversations(normalized);
    if (selectedConversationId && !normalized.some((conversation) => conversation.id === selectedConversationId)) {
      if (!showArchived) setSelectedConversationId(null);
    }
  }, [canViewChat, currentUser, selectedConversationId, showArchived, starredMessageIds]);

  const ensureConversationLoaded = useCallback(async (conversationId: string) => {
    if (!canViewChat || !currentUser) return;
    try {
      const conversation = await getConversationById(conversationId);
      const normalized = toConversation(conversation, starredMessageIds);
      if (normalized.isArchived && !showArchived) setShowArchived(true);
      upsertConversation(normalized);
    } catch {
      toast.error("Unable to open that conversation.");
    }
  }, [canViewChat, currentUser, showArchived, starredMessageIds, upsertConversation]);

  const fetchConversationMessages = useCallback(async (conversationId: string) => {
    if (!canViewChat) return;
    const data = await getMessages(conversationId, { limit: 200 });
    const starredIds = new Set(starredMessageIds[conversationId] || []);
    setMessages(data.map((message) => toMessage(message, starredIds.has(message.id))));
    setConversations((prev) =>
      prev.map((conversation) => (conversation.id === conversationId ? { ...conversation, unreadCount: 0 } : conversation)),
    );
  }, [canViewChat, starredMessageIds]);

  useEffect(() => {
    if (!canViewChat) {
      setLoading(false);
      return;
    }
    let mounted = true;
    setLoading(true);
    loadDirectory()
      .catch((error) => toast.error(getApiErrorMessage(error, "Failed to load your employee chat directory.")))
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [canViewChat, loadDirectory]);

  /* The top bar's "New Chat" action. */
  useEffect(() => {
    const onNewChat = () => {
      if (!canCreateChat) {
        toast.error("You do not have permission to start chats.");
        return;
      }
      setNewChatTab("direct");
      setShowNewChatDialog(true);
    };
    window.addEventListener("zodo:chats-new", onNewChat);
    return () => window.removeEventListener("zodo:chats-new", onNewChat);
  }, [canCreateChat]);

  useEffect(() => {
    if (!canViewChat || !currentUser) return;
    fetchConversationsList().catch(() => toast.error("Failed to load conversations."));
    const interval = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      fetchConversationsList().catch(() => undefined);
    }, CONVERSATION_POLL_INTERVAL_MS);
    return () => window.clearInterval(interval);
  }, [canViewChat, currentUser, fetchConversationsList]);

  // A message in one of my rooms arrives as a live signal: refresh at once.
  useEffect(() => {
    if (!canViewChat || !currentUser) return undefined;
    return onLiveChange(["chat"], () => {
      fetchConversationsList().catch(() => undefined);
      const roomId = selectedConversationIdRef.current;
      if (roomId) fetchConversationMessages(roomId).catch(() => undefined);
    });
  }, [canViewChat, currentUser, fetchConversationMessages, fetchConversationsList]);

  // Read through a ref: the 8s conversation refresh must not restart the message poll.
  const conversationsRef = useRef(conversations);
  conversationsRef.current = conversations;

  useEffect(() => {
    if (!canCreateChat) setShowNewChatDialog(false);
  }, [canCreateChat]);

  useEffect(() => {
    setSelectedConversationId(searchParams.get("conversationId"));
  }, [searchParams]);

  useEffect(() => {
    if (!canViewChat || !selectedConversationId || !currentUser) {
      setMessages([]);
      return;
    }
    if (!conversationsRef.current.some((conversation) => conversation.id === selectedConversationId)) {
      ensureConversationLoaded(selectedConversationId).catch(() => undefined);
    }
    fetchConversationMessages(selectedConversationId).catch(() => {
      setMessages([]);
      toast.error("Failed to load messages for this conversation.");
    });
    const interval = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      fetchConversationMessages(selectedConversationId).catch(() => undefined);
    }, MESSAGE_POLL_INTERVAL_MS);
    return () => window.clearInterval(interval);
  }, [canViewChat, currentUser, ensureConversationLoaded, fetchConversationMessages, selectedConversationId]);

  useEffect(() => {
    persistStarredMessages(currentUser?.id || null, starredMessageIds);
  }, [currentUser?.id, starredMessageIds]);

  /* keep the newest message in view */
  const msgCount = visibleMessages.length;
  useEffect(() => {
    const el = body.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: msgCount > 0 ? "smooth" : "auto" });
  }, [selectedConversationId, msgCount]);

  useEffect(() => {
    setReplyingTo(null);
    setShowAllFiles(false);
  }, [selectedConversationId]);

  useEffect(() => () => recognitionRef.current?.stop?.(), []);

  /* ---------- actions ---------- */
  const handleSelectConversation = useCallback((conversation: Conversation) => {
    if (!canViewChat) return;
    setSelectedConversationId(conversation.id);
    setChatSearchTerm("");
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("conversationId", conversation.id);
    setSearchParams(nextParams);
    if (!narrow) window.setTimeout(() => input.current?.focus(), 60);
  }, [canViewChat, narrow, searchParams, setSearchParams]);

  const handleCreateDirectChat = useCallback(async (user: User) => {
    if (!canCreateChat) {
      toast.error("You do not have permission to start chats.");
      return;
    }
    const existing = conversations.find((c) => c.type === "direct" && otherOf(c, meId)?.id === user.id);
    if (existing) {
      handleSelectConversation(existing);
      setShowNewChatDialog(false);
      return;
    }
    try {
      const conversation = await createConversationApi({ participantIds: [user.id], isGroup: false });
      const normalized = toConversation(conversation, starredMessageIds);
      upsertConversation(normalized);
      setShowArchived(false);
      handleSelectConversation(normalized);
      setShowNewChatDialog(false);
    } catch (error) {
      toast.error(getApiErrorMessage(error, "Failed to start a direct chat."));
    }
  }, [canCreateChat, conversations, handleSelectConversation, meId, starredMessageIds, upsertConversation]);

  const handleCreateGroupChat = useCallback(async (name: string, users: User[]) => {
    if (!canCreateChat) {
      toast.error("You do not have permission to create group chats.");
      return;
    }
    try {
      const conversation = await createConversationApi({ name, isGroup: true, participantIds: users.map((user) => user.id) });
      const normalized = toConversation(conversation, starredMessageIds);
      upsertConversation(normalized);
      setShowArchived(false);
      handleSelectConversation(normalized);
      setShowNewChatDialog(false);
    } catch (error) {
      toast.error(getApiErrorMessage(error, "Failed to create the group chat."));
    }
  }, [canCreateChat, handleSelectConversation, starredMessageIds, upsertConversation]);

  const handleSendMessage = useCallback(async (content: string, attachments?: Attachment[]) => {
    if (!canCreateChat) {
      toast.error("You do not have permission to send chat messages.");
      return;
    }
    if (!selectedConversationId || !currentUser) return;
    if (!content.trim() && !(attachments || []).length) return;

    const optimisticMessage: Message = {
      id: `temp-${Date.now()}`,
      senderId: currentUser.id,
      senderName: currentUser.name,
      senderAvatar: currentUser.avatar,
      content: content.trim(),
      timestamp: new Date(),
      status: "sent",
      attachments,
    };

    setMessages((prev) => [...prev, optimisticMessage]);
    setConversations((prev) =>
      prev.map((conversation) =>
        conversation.id === selectedConversationId
          ? { ...conversation, lastMessage: optimisticMessage, updatedAt: new Date(), unreadCount: 0 }
          : conversation,
      ),
    );

    try {
      const sent = await sendMessageApi(selectedConversationId, {
        content: content.trim(),
        attachments: (attachments || []).map((attachment) => ({
          id: attachment.id,
          type: attachment.type === "image" ? "image" : "file",
          name: attachment.name,
          url: attachment.url,
          size: attachment.size,
        })),
      });
      const isStarred = (starredMessageIds[selectedConversationId] || []).includes(sent.id);
      const savedMessage = toMessage(sent, isStarred);
      setMessages((prev) => prev.map((message) => (message.id === optimisticMessage.id ? savedMessage : message)));
      setConversations((prev) =>
        prev.map((conversation) =>
          conversation.id === selectedConversationId
            ? { ...conversation, lastMessage: savedMessage, updatedAt: savedMessage.timestamp }
            : conversation,
        ),
      );
      fetchConversationsList().catch(() => undefined);
    } catch {
      setMessages((prev) => prev.filter((message) => message.id !== optimisticMessage.id));
      toast.error("Failed to send your message.");
    }
  }, [canCreateChat, currentUser, fetchConversationsList, selectedConversationId, starredMessageIds]);

  const handleDeleteMessage = useCallback(async (messageId: string) => {
    if (!canDeleteChat) {
      toast.error("You do not have permission to delete chat messages.");
      return;
    }
    if (!selectedConversationId) return;
    const existingMessages = messages;
    setMessages((prev) => prev.filter((message) => message.id !== messageId));
    try {
      await deleteMessageApi(selectedConversationId, messageId);
      fetchConversationsList().catch(() => undefined);
    } catch {
      setMessages(existingMessages);
      toast.error("Failed to delete that message.");
    }
  }, [canDeleteChat, fetchConversationsList, messages, selectedConversationId]);

  const saveEdit = useCallback(async () => {
    if (!editing || !selectedConversationId) return;
    if (!canCreateChat) {
      toast.error("You do not have permission to edit chat messages.");
      return;
    }
    if (!editing.text.trim()) {
      toast.error("Message content cannot be empty.");
      return;
    }
    try {
      const updated = await updateMessageApi(selectedConversationId, editing.id, { content: editing.text.trim() });
      const isStarred = (starredMessageIds[selectedConversationId] || []).includes(updated.id);
      const normalized = toMessage(updated, isStarred);
      setMessages((prev) => prev.map((message) => (message.id === editing.id ? normalized : message)));
      setEditing(null);
      fetchConversationsList().catch(() => undefined);
    } catch {
      toast.error("Failed to update that message.");
    }
  }, [canCreateChat, editing, fetchConversationsList, selectedConversationId, starredMessageIds]);

  const handleStarMessage = useCallback((message: Message) => {
    if (!selectedConversationId) return;
    setStarredMessageIds((prev) => {
      const current = new Set(prev[selectedConversationId] || []);
      if (current.has(message.id)) current.delete(message.id);
      else current.add(message.id);
      setMessages((existing) =>
        existing.map((entry) => (entry.id === message.id ? { ...entry, isStarred: current.has(message.id) } : entry)),
      );
      return { ...prev, [selectedConversationId]: Array.from(current) };
    });
  }, [selectedConversationId]);

  const react = useCallback((messageId: string, emoji: string) => {
    if (!canCreateChat) {
      toast.error("You do not have permission to react to chat messages.");
      return;
    }
    setReactions((prev) => {
      const r = { ...(prev[messageId] ?? {}) };
      if (r[emoji]) delete r[emoji];
      else r[emoji] = true;
      return { ...prev, [messageId]: r };
    });
  }, [canCreateChat]);

  const forwardTo = useCallback(async (user: User) => {
    const message = forwarding;
    if (!message) return;
    if (!canCreateChat) {
      toast.error("You do not have permission to forward chat messages.");
      return;
    }
    try {
      const conversation = await createConversationApi({ participantIds: [user.id], isGroup: false });
      await sendMessageApi(conversation.id, {
        content: message.content,
        attachments: (message.attachments || []).map((attachment) => ({
          id: attachment.id,
          type: attachment.type === "image" ? "image" : "file",
          name: attachment.name,
          url: attachment.url,
          size: attachment.size,
        })),
      });
      toast.success(`Message forwarded to ${user.name}.`);
      setForwarding(null);
      setForwardQ("");
      fetchConversationsList().catch(() => undefined);
    } catch {
      toast.error("Failed to forward that message.");
    }
  }, [canCreateChat, fetchConversationsList, forwarding]);

  const handleDownloadAttachment = useCallback((attachmentId: string) => {
    const attachment = messages.flatMap((message) => message.attachments || []).find((entry) => entry.id === attachmentId);
    if (!attachment) {
      toast.error("Attachment not found.");
      return;
    }
    downloadAttachment(attachment);
  }, [messages]);

  const handleToggleConversationSetting = useCallback(async (
    conversationId: string,
    data: { isPinned?: boolean; isMuted?: boolean; isArchived?: boolean },
    successMessage?: string,
  ) => {
    if (!canCreateChat) {
      toast.error("You do not have permission to update chat settings.");
      return;
    }
    try {
      const updated = await updateConversationSettingsApi(conversationId, data);
      const normalized = toConversation(updated, starredMessageIds);
      if (normalized.isArchived !== showArchived) {
        setConversations((prev) => prev.filter((conversation) => conversation.id !== conversationId));
      } else {
        upsertConversation(normalized);
      }
      if (data.isArchived && selectedConversationId === conversationId && !showArchived) {
        setSelectedConversationId(null);
        setMessages([]);
        removeConversationParam(searchParams, setSearchParams);
      }
      if (successMessage) toast.success(successMessage);
    } catch {
      toast.error("Could not update that chat.");
    }
  }, [canCreateChat, searchParams, selectedConversationId, setSearchParams, showArchived, starredMessageIds, upsertConversation]);

  const handlePinConversation = useCallback((conversationId: string) => {
    if (!canCreateChat) return;
    const conversation = conversations.find((entry) => entry.id === conversationId);
    if (!conversation) return;
    handleToggleConversationSetting(conversationId, { isPinned: !conversation.isPinned }, conversation.isPinned ? "Chat unpinned." : "Chat pinned.");
  }, [canCreateChat, conversations, handleToggleConversationSetting]);

  const handleMuteConversation = useCallback((conversationId: string) => {
    if (!canCreateChat) return;
    const conversation = conversations.find((entry) => entry.id === conversationId);
    if (!conversation) return;
    handleToggleConversationSetting(conversationId, { isMuted: !conversation.isMuted }, conversation.isMuted ? "Notifications unmuted." : "Notifications muted.");
  }, [canCreateChat, conversations, handleToggleConversationSetting]);

  const handleArchiveConversation = useCallback((conversationId: string, archive = true) => {
    if (!canCreateChat) return;
    handleToggleConversationSetting(conversationId, { isArchived: archive }, archive ? "Chat archived." : "Chat moved back to your inbox.");
  }, [canCreateChat, handleToggleConversationSetting]);

  const handleDeleteConversation = useCallback(async (conversationId: string) => {
    if (!canDeleteChat) {
      toast.error("You do not have permission to delete chats.");
      return;
    }
    try {
      await deleteConversationApi(conversationId);
      setConversations((prev) => prev.filter((conversation) => conversation.id !== conversationId));
      if (selectedConversationId === conversationId) {
        setSelectedConversationId(null);
        setMessages([]);
        removeConversationParam(searchParams, setSearchParams);
      }
      toast.success("Chat removed from your list.");
    } catch {
      toast.error("Could not remove that chat.");
    }
  }, [canDeleteChat, searchParams, selectedConversationId, setSearchParams]);

  const handleToggleArchivedView = useCallback(() => {
    setShowArchived((prev) => !prev);
    setSelectedConversationId(null);
    setMessages([]);
    removeConversationParam(searchParams, setSearchParams);
  }, [searchParams, setSearchParams]);

  const handleVoiceCall = useCallback((user: User | undefined | null) => {
    const phone = sanitizePhone(user?.phone);
    if (!phone) {
      toast.info("This employee does not have a phone number on file.");
      return;
    }
    window.location.href = `tel:${phone}`;
  }, []);

  const handleVideoCall = useCallback((user: User | undefined | null) => {
    window.open("https://meet.google.com/new", "_blank", "noopener,noreferrer");
    if (user?.email) toast.success(`Opened a video call room for ${user.name}. Invite them at ${user.email}.`);
  }, []);

  const handleEmailUser = useCallback((user: User | undefined | null) => {
    if (!user?.email) {
      toast.info("This employee does not have an email address on file.");
      return;
    }
    window.location.href = `mailto:${encodeURIComponent(user.email)}`;
  }, []);

  const backToList = () => {
    setSelectedConversationId(null);
    setMessages([]);
    removeConversationParam(searchParams, setSearchParams);
  };

  /* ---------- composer ---------- */
  const chat = selectedConversation;
  const draft = (chat && drafts[chat.id]) ?? "";
  const setDraft = (text: string) => chat && setDrafts((d) => ({ ...d, [chat.id]: text }));
  const send = () => {
    const text = draft.trim();
    if (!text || !chat) return;
    setDrafts((d) => ({ ...d, [chat.id]: "" }));
    setReplyingTo(null);
    handleSendMessage(text);
  };

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || !canCreateChat) {
      event.target.value = "";
      return;
    }
    try {
      const attachments: Attachment[] = await Promise.all(
        Array.from(files).map(async (file, index) => {
          const isImage = file.type.startsWith("image/");
          const dataUrl = await readFileAsDataUrl(file);
          return {
            id: `att-${Date.now()}-${index}`,
            type: isImage ? "image" : "file",
            name: file.name,
            url: dataUrl,
            size: `${(file.size / 1024 / 1024).toFixed(2)} MB`,
            preview: isImage ? dataUrl : undefined,
          } as Attachment;
        }),
      );
      handleSendMessage("", attachments);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not attach the selected file.");
    } finally {
      event.target.value = "";
    }
  };

  const applyInsert = () => {
    if (!insert) return;
    const a = insert.a.trim();
    const b = insert.b.trim();
    if (insert.kind === "location") {
      if (!a) return;
      const mapsUrl = `https://maps.google.com/?q=${encodeURIComponent(a)}`;
      setDraft(`${draft}${draft ? " " : ""}${a} ${mapsUrl}`.trim());
    } else {
      if (!a || !b) return;
      setDraft(`${draft}${draft ? "\n" : ""}Contact: ${a} - ${b}`.trim());
    }
    setInsert(null);
    window.setTimeout(() => input.current?.focus(), 60);
  };

  const handleVoiceInput = () => {
    if (!canCreateChat || !chat) return;
    const SpeechRecognitionCtor =
      typeof window !== "undefined" ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition : undefined;
    if (!SpeechRecognitionCtor) {
      toast.info("Voice input is not available in this browser.");
      return;
    }
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
      setIsRecording(false);
      return;
    }
    const id = chat.id;
    const recognition = new SpeechRecognitionCtor();
    recognition.lang = navigator.language || "en-US";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onstart = () => setIsRecording(true);
    recognition.onend = () => {
      recognitionRef.current = null;
      setIsRecording(false);
    };
    recognition.onerror = () => {
      recognitionRef.current = null;
      setIsRecording(false);
      toast.error("Voice input stopped. Check your microphone permission.");
    };
    recognition.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim();
      if (transcript) setDrafts((d) => ({ ...d, [id]: `${d[id] || ""}${d[id] ? " " : ""}${transcript}` }));
    };
    recognitionRef.current = recognition;
    recognition.start();
  };

  /* ---------- derived ---------- */
  const term = q.trim().toLowerCase();
  const counts = {
    all: conversations.length,
    unread: conversations.filter((c) => c.unreadCount > 0).length,
    groups: conversations.filter((c) => c.type === "group").length,
  };
  const list = conversations
    .filter((c) => !showStarredOnly || (starredMessageIds[c.id] || []).length > 0)
    .filter((c) => (listFilter === "unread" ? c.unreadCount > 0 : listFilter === "groups" ? c.type === "group" : true))
    .filter((c) => {
      if (!term) return true;
      const names = [titleOf(c, meId), ...c.participants.map((p) => p.name)].join(" ").toLowerCase();
      return names.includes(term) || (c.lastMessage?.content || "").toLowerCase().includes(term);
    })
    .sort((a, b) => Number(!!b.isPinned) - Number(!!a.isPinned) || b.updatedAt.getTime() - a.updatedAt.getTime());
  const online = directoryUsers.filter((u) => u.status === "online");
  const unreadTotal = conversations.reduce((s, c) => s + (c.id === selectedConversationId ? 0 : c.unreadCount || 0), 0);

  const person = otherOf(chat, meId);
  const isGroup = chat?.type === "group";
  const chatTitle = chat ? titleOf(chat, meId) : "";
  const peopleById = useMemo(() => {
    const map = new Map<string, User>();
    directoryUsers.forEach((u) => map.set(u.id, u));
    chat?.participants.forEach((u) => map.set(u.id, u));
    return map;
  }, [chat, directoryUsers]);
  const blocks = chat ? groupMessages(visibleMessages) : [];
  const allAttachments = messages.flatMap((m) => (m.attachments || []).map((a) => ({ ...a, at: m.timestamp })));
  const shownFiles = showAllFiles ? allAttachments : allAttachments.slice(-4).reverse();
  const starredCount = chat ? (starredMessageIds[chat.id] || []).length : 0;
  const showList = !narrow || !chat;
  const showPane = !narrow || !!chat;
  const withInfo = wide && info && !!chat;
  const forwardList = directoryUsers.filter((u) => !forwardQ.trim() || `${u.name} ${u.email}`.toLowerCase().includes(forwardQ.trim().toLowerCase()));

  const pageSub = showArchived
    ? `${conversations.length} archived chat${conversations.length === 1 ? "" : "s"}`
    : unreadTotal
      ? `${unreadTotal} unread message${unreadTotal === 1 ? "" : "s"} from your team`
      : `${online.length} teammate${online.length === 1 ? "" : "s"} online right now`;

  const headMenu = chat
    ? [
        ...(canCreateChat
          ? [
              { label: chat.isPinned ? "Unpin chat" : "Pin chat", icon: "pin", run: () => handlePinConversation(chat.id) },
              { label: chat.isMuted ? "Unmute notifications" : "Mute notifications", icon: "bell", run: () => handleMuteConversation(chat.id) },
            ]
          : []),
        { label: showStarredOnly ? "Show all messages" : "Starred messages", icon: "star", run: () => setShowStarredOnly((v) => !v) },
        ...(!isGroup && person ? [{ label: "Email", icon: "mail", run: () => handleEmailUser(person) }] : []),
        ...(canCreateChat
          ? [{ label: chat.isArchived ? "Move to inbox" : "Archive chat", icon: "archive", run: () => handleArchiveConversation(chat.id, !chat.isArchived) }]
          : []),
        ...(canDeleteChat ? ["divider", { label: "Delete chat", icon: "trash", tone: "danger", run: () => setConfirmDelete(chat) }] : []),
      ]
    : [];

  const pageMenu = [
    { label: showArchived ? "Back to inbox" : "Archived chats", icon: showArchived ? "inbox" : "archive", run: handleToggleArchivedView },
    { label: showStarredOnly ? "Show all chats" : "Starred messages only", icon: "star", run: () => setShowStarredOnly((v) => !v) },
    {
      label: "Chat settings",
      icon: "gear",
      run: () => {
        if (!chat) {
          toast.info("Open a conversation first to view its chat settings.");
          return;
        }
        setInfo(true);
      },
    },
  ];

  /* ---------- render ---------- */
  if (!canViewChat || loading || !currentUser) {
    return (
      <div className="pl-tpl">
        <div className="main quick settled">
          <div className="ms-page">
            <PageHead title="Chats" sub={!canViewChat ? "Team conversations" : "Loading your conversations…"} />
            <Card className="ch-state">
              {!canViewChat ? (
                <Empty icon="lock" title="You do not have permission to view chats." body="Ask an admin to give your role chat access." />
              ) : loading ? (
                <Empty icon="chat" title="Loading chat…" />
              ) : (
                <Empty icon="chat" title="Chat is unavailable" body="We couldn't load your employee profile for chat." />
              )}
            </Card>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="pl-tpl">
      <div className={cx("main quick", settled && "settled")} style={{ "--base": "0ms", "--stagger": 0.32 }}>
        <div className="ms-page">
          <PageHead title="Chats" sub={pageSub}>
            <Menu items={pageMenu} icon="sliders" label="Chat views" className="ch-page-menu" />
            <NewChat
              users={directoryUsers}
              conversations={conversations}
              meId={meId}
              canCreate={canCreateChat}
              onPick={handleCreateDirectChat}
              onGroup={() => {
                setNewChatTab("group");
                setShowNewChatDialog(true);
              }}
            />
          </PageHead>

          <div className={cx("ms", withInfo && "with-info")}>
            {showList ? (
              <Card className="ms-list" d={0}>
                {showArchived || showStarredOnly ? (
                  <div className="ch-mode rv" style={{ "--i": 0 }}>
                    <Icon name={showArchived ? "archive" : "star"} size={15} />
                    <span>{showArchived && showStarredOnly ? "Archived · starred" : showArchived ? "Archived chats" : "Chats with starred messages"}</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (showArchived) handleToggleArchivedView();
                        setShowStarredOnly(false);
                      }}
                    >
                      Back to all
                    </button>
                  </div>
                ) : null}
                <div className="ms-online rv" style={{ "--i": 0 }}>
                  <small>Online now</small>
                  <div className="ms-online-row">
                    {online.map((t, i) => (
                      <button key={t.id} type="button" onClick={() => handleCreateDirectChat(t)} style={{ "--i": i }} data-tip={t.name} disabled={!canCreateChat}>
                        <Avatar name={t.name} hue={hueOf(t.name)} size={40} online />
                        <span>{firstName(t.name)}</span>
                      </button>
                    ))}
                    {!online.length ? <p className="ch-none">No teammates online right now.</p> : null}
                  </div>
                </div>
                <SearchInput value={q} onChange={setQ} placeholder="Search people or messages…" className="rv ms-search" />
                <Segmented
                  size="sm"
                  className="rv ch-filter"
                  label="Filter chats"
                  value={listFilter}
                  onChange={setListFilter}
                  items={[
                    { value: "all", label: "All", count: counts.all },
                    { value: "unread", label: "Unread", count: counts.unread },
                    { value: "groups", label: "Groups", count: counts.groups },
                  ]}
                />
                <ul className="ms-convs">
                  {list.map((c, i) => {
                    const other = otherOf(c, meId);
                    const name = titleOf(c, meId);
                    const last = c.lastMessage;
                    const unread = c.id === selectedConversationId ? 0 : c.unreadCount || 0;
                    const lastText = last
                      ? `${last.senderId === meId ? "You: " : c.type === "group" && last.senderName ? `${firstName(last.senderName)}: ` : ""}${
                          last.content || ((last.attachments || []).length ? "📎 Attachment" : "")
                        }`
                      : c.type === "group"
                        ? `${c.participants.length} members`
                        : "Say hello 👋";
                    const rowMenu = [
                      ...(canCreateChat
                        ? [
                            { label: c.isPinned ? "Unpin" : "Pin", icon: "pin", run: () => handlePinConversation(c.id) },
                            { label: c.isMuted ? "Unmute" : "Mute", icon: "bell", run: () => handleMuteConversation(c.id) },
                            { label: c.isArchived ? "Move to inbox" : "Archive", icon: "archive", run: () => handleArchiveConversation(c.id, !c.isArchived) },
                          ]
                        : []),
                      ...(canDeleteChat ? [{ label: "Delete chat", icon: "trash", tone: "danger", run: () => setConfirmDelete(c) }] : []),
                    ];
                    return (
                      <li key={c.id} style={{ "--i": i }} className="ch-conv-li">
                        <button
                          type="button"
                          className={cx("ms-conv", c.id === selectedConversationId && "on", unread && "unread")}
                          onClick={() => handleSelectConversation(c)}
                          aria-current={c.id === selectedConversationId ? "true" : undefined}
                        >
                          <Avatar name={name} hue={hueOf(name)} size={44} online={c.type === "group" ? undefined : other?.status === "online"} />
                          <span className="ms-conv-main">
                            <span className="ms-conv-top">
                              <strong>
                                {name}
                                {c.isPinned ? <Icon name="pin" size={12} className="ch-flag" title="Pinned" /> : null}
                                {c.isMuted ? <Icon name="bell" size={12} className="ch-flag muted" title="Muted" /> : null}
                              </strong>
                              <time>{last ? ago(last.timestamp.getTime(), now) : ""}</time>
                            </span>
                            <span className="ms-conv-bot">
                              <small>{lastText}</small>
                              {unread ? <em>{unread}</em> : null}
                            </span>
                          </span>
                        </button>
                        {rowMenu.length ? <span className="ch-conv-menu"><Menu items={rowMenu} size={16} label={`Actions for ${name}`} /></span> : null}
                      </li>
                    );
                  })}
                </ul>
                {!list.length ? (
                  q ? (
                    <Empty icon="search" title={`No chats match “${q}”`} body="Try a teammate’s name." />
                  ) : (
                    <Empty
                      icon="chat"
                      title={showArchived ? "No archived chats" : "No conversations found"}
                      body={showArchived ? "Archived chats show up here." : "Start a new chat to get going."}
                    />
                  )
                ) : null}
              </Card>
            ) : null}

            {showPane ? (
              <Card className="ms-chat" d={80}>
                {chat ? (
                  <>
                    <header className="ms-head">
                      {narrow ? (
                        <button type="button" className="icon-btn sm" onClick={backToList} aria-label="Back to conversations">
                          <Icon name="arrowLeft" size={18} />
                        </button>
                      ) : null}
                      <Avatar name={chatTitle} hue={hueOf(chatTitle)} size={44} online={isGroup ? undefined : person?.status === "online"} />
                      <div className="ms-head-txt">
                        <strong>{chatTitle}</strong>
                        <small className={cx(!isGroup && person?.status === "online" && "on")}>
                          {isGroup
                            ? `${chat.participants.length} members · ${chat.participants.map((p) => firstName(p.name)).slice(0, 4).join(", ")}`
                            : `${person?.role || "Employee"} · ${statusLabel(person)}`}
                        </small>
                      </div>
                      <div className="ms-head-acts">
                        {!isGroup ? (
                          <>
                            <button type="button" className="icon-btn sm" onClick={() => handleVoiceCall(person)} aria-label="Voice call" data-tip="Call">
                              <Icon name="phone" size={18} />
                            </button>
                            <button type="button" className="icon-btn sm" onClick={() => handleVideoCall(person)} aria-label="Video call" data-tip="Video">
                              <Icon name="video" size={18} />
                            </button>
                          </>
                        ) : null}
                        <ChatSearch value={chatSearchTerm} onChange={setChatSearchTerm} />
                        {wide ? (
                          <button
                            type="button"
                            className={cx("icon-btn sm", info && "on")}
                            onClick={() => setInfo((v) => !v)}
                            aria-label="Toggle details"
                            aria-pressed={info}
                            data-tip="Details"
                          >
                            <Icon name="info" size={18} />
                          </button>
                        ) : null}
                        <Menu icon="dotsV" items={headMenu} />
                      </div>
                    </header>

                    <div className="ms-body" ref={body} key={chat.id}>
                      {chatSearchTerm || showStarredOnly ? (
                        <div className="ch-filterbar">
                          <Icon name={chatSearchTerm ? "search" : "star"} size={14} />
                          <span>
                            {visibleMessages.length} message{visibleMessages.length === 1 ? "" : "s"}
                            {chatSearchTerm ? ` matching “${chatSearchTerm}”` : ""}
                            {showStarredOnly ? " · starred only" : ""}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setChatSearchTerm("");
                              setShowStarredOnly(false);
                            }}
                          >
                            Clear
                          </button>
                        </div>
                      ) : null}
                      {blocks.length ? (
                        blocks.map((b, bi) => {
                          if (b.type === "day") {
                            return (
                              <div key={b.key} className="ms-day">
                                <span>{dayLabel(b.time, now)}</span>
                              </div>
                            );
                          }
                          const mine = b.from === meId;
                          const sender = peopleById.get(b.from);
                          const senderName = sender?.name || b.name || "Teammate";
                          const lastItem: Message = b.items[b.items.length - 1];
                          return (
                            <div key={b.key} className={cx("ms-group", mine && "mine")} style={{ "--i": Math.min(bi, 8) }}>
                              {mine ? null : <Avatar name={senderName} hue={hueOf(senderName)} size={32} />}
                              <div className="ms-bubbles">
                                {isGroup && !mine ? <small className="ch-sender">{senderName}</small> : null}
                                {b.items.map((m: Message) => {
                                  const rx = Object.keys(reactions[m.id] ?? {});
                                  const pending = m.id.startsWith("temp-");
                                  const moreItems = [
                                    {
                                      label: "Copy text",
                                      icon: "copy",
                                      run: async () => {
                                        const ok = await copyText(m.content);
                                        toast[ok ? "success" : "error"](ok ? "Message copied." : "Copy blocked by the browser.");
                                      },
                                    },
                                    ...(canCreateChat ? [{ label: "Forward", icon: "share", run: () => setForwarding(m) }] : []),
                                    { label: m.isStarred ? "Remove star" : "Star", icon: "star", run: () => handleStarMessage(m) },
                                    ...(mine && canCreateChat ? [{ label: "Edit", icon: "edit", run: () => setEditing({ id: m.id, text: m.content }) }] : []),
                                    ...(mine && canDeleteChat ? ["divider", { label: "Delete", icon: "trash", tone: "danger", run: () => handleDeleteMessage(m.id) }] : []),
                                  ];
                                  return (
                                    <div key={m.id} className="ms-bwrap">
                                      <div className={cx("ms-b", pending && "ch-pending")}>
                                        {m.content ? m.content : null}
                                        {(m.attachments || []).length ? (
                                          <span className="ch-atts">
                                            {(m.attachments || []).map((a) =>
                                              a.type === "image" ? (
                                                <button key={a.id} type="button" className="ch-att-img" onClick={() => handleDownloadAttachment(a.id)} aria-label={`Download ${a.name}`}>
                                                  <img src={a.preview || a.url} alt={a.name} />
                                                </button>
                                              ) : (
                                                <button key={a.id} type="button" className="ch-att-file" onClick={() => handleDownloadAttachment(a.id)}>
                                                  <Icon name="file" size={16} />
                                                  <span>
                                                    <strong>{a.name}</strong>
                                                    {a.size ? <small>{a.size}</small> : null}
                                                  </span>
                                                  <Icon name="download" size={15} />
                                                </button>
                                              ),
                                            )}
                                          </span>
                                        ) : null}
                                        {m.isEdited || m.isStarred ? (
                                          <span className="ch-meta">
                                            {m.isStarred ? <Icon name="star" size={11} className="ch-star" /> : null}
                                            {m.isEdited ? "edited" : null}
                                          </span>
                                        ) : null}
                                        {pending ? null : (
                                          <span className="ms-rbar" role="group" aria-label="Message actions">
                                            {canCreateChat
                                              ? REACTS.map((e) => (
                                                  <button key={e} type="button" className={cx(reactions[m.id]?.[e] && "on")} onClick={() => react(m.id, e)} aria-label={`React ${e}`}>
                                                    {e}
                                                  </button>
                                                ))
                                              : null}
                                            {canCreateChat ? (
                                              <button type="button" onClick={() => setReplyingTo(m)} aria-label="Reply">
                                                <Icon name="reply" size={15} />
                                              </button>
                                            ) : null}
                                            <Menu items={moreItems} size={15} label="More message actions" className="ch-rmenu" />
                                          </span>
                                        )}
                                      </div>
                                      {rx.length ? (
                                        <div className="ms-rx">
                                          {rx.map((e) => (
                                            <button key={e} type="button" onClick={() => react(m.id, e)} aria-label={`Remove ${e}`}>
                                              {e} <b>1</b>
                                            </button>
                                          ))}
                                        </div>
                                      ) : null}
                                    </div>
                                  );
                                })}
                                <time>
                                  {ampm(hhmm(lastItem.timestamp))}
                                  {mine ? (lastItem.id.startsWith("temp-") ? " · Sending…" : " · Delivered") : ""}
                                </time>
                              </div>
                            </div>
                          );
                        })
                      ) : chatSearchTerm || showStarredOnly ? (
                        <Empty icon={chatSearchTerm ? "search" : "star"} title={chatSearchTerm ? "No messages match" : "No starred messages"} body={chatSearchTerm ? "Try other words." : "Star a message to find it here."} />
                      ) : (
                        <div className="ms-hello">
                          <Avatar name={chatTitle} hue={hueOf(chatTitle)} size={64} online={isGroup ? undefined : person?.status === "online"} />
                          <strong>{isGroup ? `Start the conversation in ${chatTitle}` : `Start a conversation with ${firstName(chatTitle)}`}</strong>
                          <p>{isGroup ? "Messages are shared with everyone in this group." : "Messages are private to the two of you."}</p>
                          {canCreateChat ? (
                            <div className="ms-hello-btns">
                              {STARTERS.map((s) => (
                                <button key={s} type="button" onClick={() => setDraft(s)}>
                                  {s}
                                </button>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      )}
                    </div>

                    {replyingTo ? (
                      <div className="ch-reply">
                        <Icon name="reply" size={15} />
                        <span>
                          <strong>Replying to {replyingTo.senderId === meId ? "yourself" : replyingTo.senderName || "message"}</strong>
                          <small>{replyingTo.content || "Attachment"}</small>
                        </span>
                        <button type="button" className="icon-btn sm" onClick={() => setReplyingTo(null)} aria-label="Cancel reply">
                          <Icon name="close" size={15} />
                        </button>
                      </div>
                    ) : null}
                    <form
                      className="ms-composer"
                      onSubmit={(e) => {
                        e.preventDefault();
                        send();
                      }}
                    >
                      <EmojiPicker onPick={(e: string) => setDraft(`${draft}${e}`)} disabled={!canCreateChat} />
                      {canCreateChat ? (
                        <Menu
                          icon="paperclip"
                          size={18}
                          align="start"
                          label="Attach"
                          className="ch-attach"
                          items={[
                            { label: "Photo or video", icon: "image", run: () => fileInput.current?.click() },
                            { label: "Document", icon: "file", run: () => fileInput.current?.click() },
                            { label: "Location", icon: "pin", run: () => setInsert({ kind: "location", a: "", b: "" }) },
                            { label: "Contact", icon: "user", run: () => setInsert({ kind: "contact", a: "", b: "" }) },
                          ]}
                        />
                      ) : null}
                      <input ref={fileInput} type="file" multiple hidden accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.zip" onChange={handleFileUpload} />
                      <textarea
                        ref={input}
                        rows={Math.min(4, Math.max(1, draft.split("\n").length))}
                        value={draft}
                        disabled={!canCreateChat}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            send();
                          }
                        }}
                        placeholder={canCreateChat ? `Message ${isGroup ? chatTitle : firstName(chatTitle)}…` : "You can read this chat but not send messages."}
                        aria-label={`Message ${chatTitle}`}
                      />
                      {canCreateChat && !draft.trim() ? (
                        <button
                          type="button"
                          className={cx("icon-btn sm", isRecording && "on")}
                          onClick={handleVoiceInput}
                          aria-label={isRecording ? "Stop voice input" : "Voice input"}
                          aria-pressed={isRecording}
                        >
                          <Icon name="mic" size={18} />
                        </button>
                      ) : null}
                      <button type="submit" className="ms-send" disabled={!draft.trim() || !canCreateChat} aria-label="Send message">
                        <Icon name="send" size={18} />
                      </button>
                    </form>
                  </>
                ) : (
                  <div className="ms-none"><Empty icon="chat" title="No conversation selected" body="Pick a teammate on the left to start chatting." /></div>
                )}
              </Card>
            ) : null}

            {withInfo && chat ? (
              <Card className="ms-info" d={160}>
                <div className="ms-info-top rv" style={{ "--i": 0 }}>
                  <Avatar name={chatTitle} hue={hueOf(chatTitle)} size={76} online={isGroup ? undefined : person?.status === "online"} />
                  <strong>{chatTitle}</strong>
                  <small>{isGroup ? `Group · ${chat.participants.length} members` : person?.role || "Employee"}</small>
                </div>
                {!isGroup && person ? (
                  <div className="ms-info-acts rv" style={{ "--i": 1 }}>
                    <button
                      type="button"
                      className="btn soft sm"
                      onClick={async () => {
                        const ok = await copyText(person.email);
                        toast[ok ? "success" : "error"](ok ? "Email copied." : "Copy blocked by the browser.", { description: person.email });
                      }}
                    >
                      <Icon name="copy" size={15} /> Email
                    </button>
                    <button type="button" className="btn soft sm" onClick={() => handleVoiceCall(person)}>
                      <Icon name="phone" size={15} /> Call
                    </button>
                  </div>
                ) : null}
                {isGroup ? (
                  <ul className="ms-files ch-members rv" style={{ "--i": 2 }}>
                    {chat.participants.map((p) => (
                      <li key={p.id}>
                        <Avatar name={p.name} hue={hueOf(p.name)} size={34} online={p.status === "online"} />
                        <span>
                          <strong>{p.id === meId ? `${p.name} (you)` : p.name}</strong>
                          <small>{p.role || "Employee"}</small>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : person ? (
                  <dl className="ms-info-list rv" style={{ "--i": 2 }}>
                    <div>
                      <dt>Email</dt>
                      <dd>{person.email}</dd>
                    </div>
                    {person.phone ? (
                      <div>
                        <dt>Phone</dt>
                        <dd>{person.phone}</dd>
                      </div>
                    ) : null}
                    {person.company ? (
                      <div>
                        <dt>Department</dt>
                        <dd>{person.company}</dd>
                      </div>
                    ) : null}
                    {person.location ? (
                      <div>
                        <dt>Location</dt>
                        <dd>{person.location}</dd>
                      </div>
                    ) : null}
                    <div>
                      <dt>Status</dt>
                      <dd>{statusLabel(person)}</dd>
                    </div>
                  </dl>
                ) : null}
                <p className="ms-info-sec rv" style={{ "--i": 3 }}>
                  Shared files{allAttachments.length ? ` · ${allAttachments.length}` : ""}
                </p>
                {allAttachments.length ? (
                  <ul className="ms-files rv" style={{ "--i": 4 }}>
                    {shownFiles.map((a) => (
                      <li key={a.id}>
                        <span>
                          <Icon name={a.type === "image" ? "image" : "file"} size={16} />
                        </span>
                        <span>
                          <strong>{a.name}</strong>
                          <small>{[a.size, ago(a.at.getTime(), now)].filter(Boolean).join(" · ")}</small>
                        </span>
                        <button type="button" className="icon-btn sm" onClick={() => handleDownloadAttachment(a.id)} aria-label={`Download ${a.name}`}>
                          <Icon name="download" size={16} />
                        </button>
                      </li>
                    ))}
                    {allAttachments.length > 4 ? (
                      <li className="ch-more">
                        <button type="button" onClick={() => setShowAllFiles((v) => !v)}>
                          {showAllFiles ? "Show fewer" : `Show all ${allAttachments.length}`}
                        </button>
                      </li>
                    ) : null}
                  </ul>
                ) : (
                  <p className="ch-none rv" style={{ "--i": 4 }}>Files and photos shared here show up in this list.</p>
                )}
                <p className="ms-info-sec rv" style={{ "--i": 5 }}>
                  Chat settings
                </p>
                <div className="ch-settings rv" style={{ "--i": 6 }}>
                  <MenuItem icon="star" active={showStarredOnly} onClick={() => setShowStarredOnly((v) => !v)}>
                    Starred messages{starredCount ? ` · ${starredCount}` : ""}
                  </MenuItem>
                  {canCreateChat ? (
                    <>
                      <MenuItem icon="pin" active={!!chat.isPinned} onClick={() => handlePinConversation(chat.id)}>
                        Pin chat
                      </MenuItem>
                      <MenuItem icon="bell" active={!!chat.isMuted} onClick={() => handleMuteConversation(chat.id)}>
                        Mute notifications
                      </MenuItem>
                      <MenuItem icon="archive" onClick={() => handleArchiveConversation(chat.id, !chat.isArchived)}>
                        {chat.isArchived ? "Move to inbox" : "Archive chat"}
                      </MenuItem>
                    </>
                  ) : null}
                  {canDeleteChat ? (
                    <MenuItem icon="trash" tone="danger" onClick={() => setConfirmDelete(chat)}>
                      Delete chat
                    </MenuItem>
                  ) : null}
                </div>
              </Card>
            ) : null}
          </div>
          <span className="sr-only" aria-live="polite">
            {unreadTotal ? `${unreadTotal} unread messages` : ""}
          </span>
        </div>
      </div>

      {editing ? (
        <Modal
          open
          onClose={() => setEditing(null)}
          icon="edit"
          title="Edit message"
          sub="Everyone in the chat sees it marked as edited."
          footer={(
            <>
              <button type="button" className="btn ghost" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button type="button" className="btn accent" onClick={saveEdit} disabled={!editing.text.trim()}>
                Save
              </button>
            </>
          )}
        >
          <Field label="Message">
            <textarea
              className="input"
              rows={4}
              autoFocus
              value={editing.text}
              onChange={(e) => setEditing({ ...editing, text: e.target.value })}
            />
          </Field>
        </Modal>
      ) : null}

      {forwarding ? (
        <Modal
          open
          onClose={() => {
            setForwarding(null);
            setForwardQ("");
          }}
          icon="share"
          title="Forward message"
          sub={forwarding.content ? `“${forwarding.content.slice(0, 80)}${forwarding.content.length > 80 ? "…" : ""}”` : "Attachment"}
        >
          <SearchInput value={forwardQ} onChange={setForwardQ} placeholder="Search teammates…" autoFocus />
          <div className="ch-forward">
            {forwardList.map((u) => (
              <button key={u.id} type="button" className="ms-pick" onClick={() => forwardTo(u)}>
                <Avatar name={u.name} hue={hueOf(u.name)} size={34} online={u.status === "online"} />
                <span>
                  <strong>{u.name}</strong>
                  <small>{u.email}</small>
                </span>
              </button>
            ))}
            {!forwardList.length ? <p className="ch-none">No matching employee was found in your company directory.</p> : null}
          </div>
        </Modal>
      ) : null}

      {insert ? (
        <Modal
          open
          onClose={() => setInsert(null)}
          icon={insert.kind === "location" ? "pin" : "user"}
          title={insert.kind === "location" ? "Share a location" : "Share a contact"}
          sub={insert.kind === "location" ? "Adds the address and a map link to your message." : "Adds the contact's details to your message."}
          footer={(
            <>
              <button type="button" className="btn ghost" onClick={() => setInsert(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn accent"
                onClick={applyInsert}
                disabled={!insert.a.trim() || (insert.kind === "contact" && !insert.b.trim())}
              >
                Add to message
              </button>
            </>
          )}
        >
          <Field label={insert.kind === "location" ? "Address or site location" : "Contact name"}>
            <input className="input" autoFocus value={insert.a} onChange={(e) => setInsert({ ...insert, a: e.target.value })} />
          </Field>
          {insert.kind === "contact" ? (
            <Field label="Phone number or email" className="ch-gap">
              <input className="input" value={insert.b} onChange={(e) => setInsert({ ...insert, b: e.target.value })} />
            </Field>
          ) : null}
        </Modal>
      ) : null}

      {confirmDelete ? (
        <Modal
          open
          onClose={() => setConfirmDelete(null)}
          icon="trash"
          title="Delete chat"
          sub={`Remove your chat with ${titleOf(confirmDelete, meId)} from your list?`}
          footer={(
            <>
              <button type="button" className="btn ghost" onClick={() => setConfirmDelete(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn danger"
                onClick={() => {
                  const id = confirmDelete.id;
                  setConfirmDelete(null);
                  handleDeleteConversation(id);
                }}
              >
                Delete
              </button>
            </>
          )}
        />
      ) : null}

      {canCreateChat && (
        <NewChatDialog
          open={showNewChatDialog}
          onOpenChange={setShowNewChatDialog}
          users={directoryUsers}
          initialTab={newChatTab}
          onCreateDirectChat={handleCreateDirectChat}
          onCreateGroupChat={handleCreateGroupChat}
        />
      )}
    </div>
  );
}
