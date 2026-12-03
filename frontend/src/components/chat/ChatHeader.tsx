// src/components/chat/ChatHeader.tsx

import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import {
  Phone,
  Video,
  Info,
  MoreVertical,
  ArrowLeft,
  Pin,
  BellOff,
  Search,
  Archive,
  Trash2,
  Users,
  Circle,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Conversation, User } from "./types";
import { StatusBadge } from "./StatusBadge";
import { getInitials, getOtherParticipant, getConversationName, formatLastSeen } from "./utils";

interface ChatHeaderProps {
  conversation: Conversation;
  currentUser: User;
  showInfoPanel: boolean;
  canCreate: boolean;
  canDelete: boolean;
  onToggleInfoPanel: () => void;
  onVoiceCall?: () => void;
  onVideoCall?: () => void;
  onSearchInChat?: () => void;
  onArchiveConversation?: () => void;
  onPinConversation: () => void;
  onMuteConversation: () => void;
  onDeleteConversation: () => void;
  onBack?: () => void;
}

export function ChatHeader({
  conversation,
  currentUser,
  showInfoPanel,
  canCreate,
  canDelete,
  onToggleInfoPanel,
  onVoiceCall,
  onVideoCall,
  onSearchInChat,
  onArchiveConversation,
  onPinConversation,
  onMuteConversation,
  onDeleteConversation,
  onBack,
}: ChatHeaderProps) {
  const otherParticipant = getOtherParticipant(conversation, currentUser.id);
  const displayName = getConversationName(conversation, currentUser.id);

  return (
    <div className="chat-reference-header bg-card border-b border-border px-3 py-3 sm:px-6 sm:py-4 flex items-center justify-between">
      <div className="flex items-center gap-3 sm:gap-4 min-w-0">
        {/* Mobile back button */}
        {onBack && (
          <button onClick={onBack} className="lg:hidden p-2 hover:bg-brand-hover rounded-md">
            <ArrowLeft size={20} />
          </button>
        )}

        {/* Avatar */}
        <div className="relative">
          {conversation.type === "group" ? (
            <div className="w-11 h-11 bg-subtle/70 rounded-md flex items-center justify-center">
              <Users size={20} className="text-foreground" />
            </div>
          ) : (
            <div className="relative">
              <Avatar className="w-11 h-11 rounded-md">
                <AvatarImage src={otherParticipant.avatar} />
                <AvatarFallback className="bg-subtle text-foreground rounded-md">
                  {getInitials(otherParticipant.name)}
                </AvatarFallback>
              </Avatar>
              <StatusBadge status={otherParticipant.status} />
            </div>
          )}
        </div>

        {/* Info */}
        <div className="min-w-0">
          <h2 className="font-semibold text-foreground truncate">{displayName}</h2>
          <p className="text-sm text-muted-foreground">
            {conversation.type === "group" ? (
              `${conversation.participants.length} members`
            ) : otherParticipant.status === "online" ? (
              <span className="text-success flex items-center gap-1">
                <Circle size={8} className="fill-current" />
                Online
              </span>
            ) : (
              formatLastSeen(otherParticipant.lastSeen)
            )}
          </p>
        </div>
      </div>

      {/* Actions */}
      <div className="flex items-center gap-1 sm:gap-2">
        <Tooltip>
          <TooltipTrigger asChild>
            <motion.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              onClick={onVoiceCall}
              className="hidden sm:flex p-2.5 hover:bg-brand-hover rounded-md transition-all"
            >
              <Phone size={18} className="text-muted-foreground" />
            </motion.button>
          </TooltipTrigger>
          <TooltipContent>Voice Call</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <motion.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              onClick={onVideoCall}
              className="hidden sm:flex p-2.5 hover:bg-brand-hover rounded-md transition-all"
            >
              <Video size={18} className="text-muted-foreground" />
            </motion.button>
          </TooltipTrigger>
          <TooltipContent>Video Call</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <motion.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              onClick={onToggleInfoPanel}
              className={cn(
                "p-2 rounded-md transition-all sm:p-2.5",
                showInfoPanel ? "bg-primary text-primary-foreground" : "hover:bg-white/10 text-muted-foreground"
              )}
            >
              <Info size={18} />
            </motion.button>
          </TooltipTrigger>
          <TooltipContent>Contact Info</TooltipContent>
        </Tooltip>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <motion.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              className="p-2 rounded-md hover:bg-brand-hover transition-all sm:p-2.5"
            >
              <MoreVertical size={18} className="text-muted-foreground" />
            </motion.button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            {canCreate && (
              <DropdownMenuItem onClick={onPinConversation}>
                <Pin size={16} className="mr-2" />
                {conversation.isPinned ? "Unpin Chat" : "Pin Chat"}
              </DropdownMenuItem>
            )}
            {canCreate && (
              <DropdownMenuItem onClick={onMuteConversation}>
                <BellOff size={16} className="mr-2" />
                {conversation.isMuted ? "Unmute" : "Mute Notifications"}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={onSearchInChat}>
              <Search size={16} className="mr-2" />
              Search in Chat
            </DropdownMenuItem>
            {(canCreate || canDelete) && <DropdownMenuSeparator />}
            {canCreate && (
              <DropdownMenuItem onClick={onArchiveConversation}>
                <Archive size={16} className="mr-2" />
                Archive Chat
              </DropdownMenuItem>
            )}
            {canDelete && (
              <DropdownMenuItem onClick={onDeleteConversation} className="text-destructive">
                <Trash2 size={16} className="mr-2" />
                Delete Chat
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
