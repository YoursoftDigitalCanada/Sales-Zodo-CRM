// src/components/chat/UserInfoPanel.tsx

import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  X,
  Phone,
  Video,
  Mail,
  Building2,
  MapPin,
  BellOff,
  Star,
  Archive,
  Trash2,
  FileText,
  Download,
  Phone as PhoneIcon,
  Users,
} from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Conversation, Message, User } from "./types";
import { StatusBadge } from "./StatusBadge";
import { getInitials, getOtherParticipant, formatLastSeen } from "./utils";

interface UserInfoPanelProps {
  conversation: Conversation;
  messages: Message[];
  currentUser: User;
  onClose: () => void;
  onCall: () => void;
  onVideoCall: () => void;
  onEmail: () => void;
  onShowStarred: () => void;
  onMute?: () => void;
  onArchive?: () => void;
  onDelete?: () => void;
  onDownloadAttachment: (attachmentId: string) => void;
  isMobile?: boolean;
}

export function UserInfoPanel({
  conversation,
  messages,
  currentUser,
  onClose,
  onCall,
  onVideoCall,
  onEmail,
  onShowStarred,
  onMute,
  onArchive,
  onDelete,
  onDownloadAttachment,
  isMobile = false,
}: UserInfoPanelProps) {
  const otherParticipant = getOtherParticipant(conversation, currentUser.id);
  const [showAllMedia, setShowAllMedia] = useState(false);
  const [showAllFiles, setShowAllFiles] = useState(false);

  const allAttachments = useMemo(
    () =>
      messages.flatMap((message) =>
        (message.attachments || []).map((attachment) => ({
          ...attachment,
          timestamp: message.timestamp,
        })),
      ),
    [messages],
  );

  const sharedMedia = allAttachments.filter((attachment) => attachment.type === "image");
  const sharedFiles = allAttachments.filter((attachment) => attachment.type !== "image");
  const visibleMedia = showAllMedia ? sharedMedia : sharedMedia.slice(0, 6);
  const visibleFiles = showAllFiles ? sharedFiles : sharedFiles.slice(0, 4);

  const panelContent = (
      <div className={isMobile ? "chat-reference-info h-full flex flex-col bg-card" : "chat-reference-info w-80 h-full flex flex-col"}>
        {/* Header */}
        <div className="p-4 border-b border-border flex items-center justify-between">
          <h3 className="font-semibold text-foreground">Contact Info</h3>
          <button onClick={onClose} className="p-1.5 hover:bg-brand-hover rounded-md transition-all">
            <X size={18} className="text-muted-foreground" />
          </button>
        </div>

        <ScrollArea className="flex-1">
          {conversation.type === "direct" ? (
            <>
              {/* Profile Section */}
              <div className="p-6 text-center border-b border-border">
                <div className="relative inline-block mb-4">
                  <Avatar className="w-24 h-24 rounded-md">
                    <AvatarImage src={otherParticipant.avatar} />
                    <AvatarFallback className="bg-subtle text-foreground text-2xl rounded-md">
                      {getInitials(otherParticipant.name)}
                    </AvatarFallback>
                  </Avatar>
                  <StatusBadge status={otherParticipant.status} size="lg" />
                </div>
                <h4 className="text-lg font-semibold text-foreground">{otherParticipant.name}</h4>
                <p className="text-sm text-muted-foreground">{otherParticipant.role}</p>
                <p className="text-xs text-muted-foreground mt-1">
                  {otherParticipant.status === "online"
                    ? "Active now"
                    : formatLastSeen(otherParticipant.lastSeen)}
                </p>

                {/* Action Buttons */}
                <div className="flex items-center justify-center gap-3 mt-4">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <motion.button
                        whileHover={{ scale: 1.05 }}
                        whileTap={{ scale: 0.95 }}
                        onClick={onCall}
                        className="p-3 bg-primary/10 text-primary rounded-md hover:bg-primary/20 transition-all"
                      >
                        <Phone size={18} />
                      </motion.button>
                    </TooltipTrigger>
                    <TooltipContent>Call</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <motion.button
                        whileHover={{ scale: 1.05 }}
                        whileTap={{ scale: 0.95 }}
                        onClick={onVideoCall}
                        className="p-3 bg-primary/10 text-primary rounded-md hover:bg-primary/20 transition-all"
                      >
                        <Video size={18} />
                      </motion.button>
                    </TooltipTrigger>
                    <TooltipContent>Video Call</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <motion.button
                        whileHover={{ scale: 1.05 }}
                        whileTap={{ scale: 0.95 }}
                        onClick={onEmail}
                        className="p-3 bg-primary/10 text-primary rounded-md hover:bg-primary/20 transition-all"
                      >
                        <Mail size={18} />
                      </motion.button>
                    </TooltipTrigger>
                    <TooltipContent>Email</TooltipContent>
                  </Tooltip>
                </div>
              </div>

              {/* Contact Details */}
              <div className="p-4 border-b border-border">
                <h5 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3">
                  Contact Details
                </h5>
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="p-2 bg-subtle rounded-md">
                      <Mail size={16} className="text-muted-foreground" />
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Email</p>
                      <p className="text-sm text-foreground">{otherParticipant.email}</p>
                    </div>
                  </div>
                  {otherParticipant.phone && (
                    <div className="flex items-center gap-3">
                      <div className="p-2 bg-subtle rounded-md">
                        <PhoneIcon size={16} className="text-muted-foreground" />
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Phone</p>
                        <p className="text-sm text-foreground">{otherParticipant.phone}</p>
                      </div>
                    </div>
                  )}
                  {otherParticipant.company && (
                    <div className="flex items-center gap-3">
                      <div className="p-2 bg-subtle rounded-md">
                        <Building2 size={16} className="text-muted-foreground" />
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Company</p>
                        <p className="text-sm text-foreground">{otherParticipant.company}</p>
                      </div>
                    </div>
                  )}
                  {otherParticipant.location && (
                    <div className="flex items-center gap-3">
                      <div className="p-2 bg-subtle rounded-md">
                        <MapPin size={16} className="text-muted-foreground" />
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Location</p>
                        <p className="text-sm text-foreground">{otherParticipant.location}</p>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : (
            /* Group Info */
            <div className="p-6 text-center border-b border-border">
              <div className="w-24 h-24 bg-subtle/70 rounded-md flex items-center justify-center mx-auto mb-4">
                <Users size={40} className="text-foreground" />
              </div>
              <h4 className="text-lg font-semibold text-foreground">{conversation.name}</h4>
              <p className="text-sm text-muted-foreground">{conversation.participants.length} members</p>

              {/* Group Members */}
              <div className="mt-4 text-left">
                <h5 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3">
                  Members
                </h5>
                <div className="space-y-2">
                  {conversation.participants.map((participant) => (
                    <div key={participant.id} className="flex items-center gap-3 p-2 rounded-md hover:bg-subtle">
                      <div className="relative">
                        <Avatar className="w-10 h-10 rounded-md">
                          <AvatarImage src={participant.avatar} />
                          <AvatarFallback className="bg-subtle text-foreground text-xs rounded-md">
                            {getInitials(participant.name)}
                          </AvatarFallback>
                        </Avatar>
                        <StatusBadge status={participant.status} size="sm" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-foreground truncate">
                          {participant.id === currentUser.id ? "You" : participant.name}
                        </p>
                        <p className="text-xs text-muted-foreground truncate">{participant.role || participant.email}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Shared Media */}
          <div className="p-4 border-b border-border">
            <div className="flex items-center justify-between mb-3">
              <h5 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Shared Media
              </h5>
              {sharedMedia.length > 6 && (
                <button
                  onClick={() => setShowAllMedia((prev) => !prev)}
                  className="text-xs text-primary font-medium hover:underline"
                >
                  {showAllMedia ? "Show Less" : "See All"}
                </button>
              )}
            </div>
            {visibleMedia.length === 0 ? (
              <p className="text-sm text-muted-foreground">No shared media yet.</p>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {visibleMedia.map((attachment) => (
                  <button
                    key={attachment.id}
                    onClick={() => onDownloadAttachment(attachment.id)}
                    className="aspect-square bg-subtle rounded-md overflow-hidden cursor-pointer hover:opacity-80 transition-opacity"
                  >
                    <img
                      src={attachment.preview || attachment.url}
                      alt={attachment.name || "Shared media"}
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Shared Files */}
          <div className="p-4 border-b border-border">
            <div className="flex items-center justify-between mb-3">
              <h5 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Shared Files
              </h5>
              {sharedFiles.length > 4 && (
                <button
                  onClick={() => setShowAllFiles((prev) => !prev)}
                  className="text-xs text-primary font-medium hover:underline"
                >
                  {showAllFiles ? "Show Less" : "See All"}
                </button>
              )}
            </div>
            {visibleFiles.length === 0 ? (
              <p className="text-sm text-muted-foreground">No shared files yet.</p>
            ) : (
              <div className="space-y-2">
                {visibleFiles.map((file) => (
                  <div
                    key={file.id}
                    className="flex items-center gap-3 p-2 rounded-md hover:bg-subtle cursor-pointer transition-colors"
                  >
                    <div className="p-2 bg-primary/10 rounded-md">
                      <FileText size={16} className="text-primary" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-foreground truncate">{file.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {file.size || "File"} • {file.timestamp.toLocaleDateString()}
                      </p>
                    </div>
                    <button
                      onClick={() => onDownloadAttachment(file.id)}
                      className="p-1.5 hover:bg-border rounded-md"
                    >
                      <Download size={14} className="text-muted-foreground" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Chat Settings */}
          <div className="p-4">
            <h5 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3">
              Chat Settings
            </h5>
            <div className="space-y-1">
              {onMute && (
                <button
                  onClick={onMute}
                  className="w-full flex items-center gap-3 p-3 rounded-md hover:bg-subtle transition-colors"
                >
                  <BellOff size={18} className="text-muted-foreground" />
                  <span className="text-sm text-border">
                    {conversation.isMuted ? "Unmute Notifications" : "Mute Notifications"}
                  </span>
                </button>
              )}
              <button
                onClick={onShowStarred}
                className="w-full flex items-center gap-3 p-3 rounded-md hover:bg-subtle transition-colors"
              >
                <Star size={18} className="text-muted-foreground" />
                <span className="text-sm text-border">Starred Messages</span>
              </button>
              {onArchive && (
                <button
                  onClick={onArchive}
                  className="w-full flex items-center gap-3 p-3 rounded-md hover:bg-subtle transition-colors"
                >
                  <Archive size={18} className="text-muted-foreground" />
                  <span className="text-sm text-border">Archive Chat</span>
                </button>
              )}
              {onDelete && (
                <button
                  onClick={onDelete}
                  className="w-full flex items-center gap-3 p-3 rounded-md hover:bg-destructive transition-colors text-destructive"
                >
                  <Trash2 size={18} />
                  <span className="text-sm">Delete Chat</span>
                </button>
              )}
            </div>
          </div>
        </ScrollArea>
      </div>
  );

  if (isMobile) {
    return (
      <Sheet open onOpenChange={(open) => !open && onClose()}>
        <SheetContent side="bottom" className="h-[85vh] rounded-t-3xl border-border p-0">
          {panelContent}
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <motion.div
      initial={{ width: 0, opacity: 0 }}
      animate={{ width: 320, opacity: 1 }}
      exit={{ width: 0, opacity: 0 }}
      transition={{ duration: 0.2 }}
      className="chat-reference-info-shell bg-card border-l border-border overflow-hidden"
    >
      {panelContent}
    </motion.div>
  );
}
