// src/components/chat/ChatSidebar.tsx

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";
import {
  Search,
  Plus,
  MoreVertical,
  Users,
  Archive,
  Star,
  Settings,
  Pin,
  BellOff,
  Trash2,
  Paperclip,
  MessageSquare,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Conversation, User, FilterType } from "./types";
import { StatusBadge } from "./StatusBadge";
import { formatMessageTime, getInitials, getOtherParticipant, getConversationName } from "./utils";

interface ChatSidebarProps {
  conversations: Conversation[];
  selectedConversation: Conversation | null;
  currentUser: User;
  canCreate: boolean;
  canDelete: boolean;
  showArchived: boolean;
  showStarredOnly: boolean;
  onSelectConversation: (conversation: Conversation) => void;
  onNewChat: () => void;
  onNewGroup: () => void;
  onToggleArchived: () => void;
  onToggleStarred: () => void;
  onOpenSettings: () => void;
  onPinConversation: (conversationId: string) => void;
  onMuteConversation: (conversationId: string) => void;
  onDeleteConversation: (conversationId: string) => void;
  className?: string;
}

export function ChatSidebar({
  conversations,
  selectedConversation,
  currentUser,
  canCreate,
  canDelete,
  showArchived,
  showStarredOnly,
  onSelectConversation,
  onNewChat,
  onNewGroup,
  onToggleArchived,
  onToggleStarred,
  onOpenSettings,
  onPinConversation,
  onMuteConversation,
  onDeleteConversation,
  className,
}: ChatSidebarProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [filterType, setFilterType] = useState<FilterType>("all");

  // Filter conversations
  const filteredConversations = conversations
    .filter((conv) => {
      if (filterType === "unread") return conv.unreadCount > 0;
      if (filterType === "groups") return conv.type === "group";
      return true;
    })
    .filter((conv) => {
      if (!searchQuery) return true;
      const name = getConversationName(conv, currentUser.id);
      return name.toLowerCase().includes(searchQuery.toLowerCase());
    })
    .sort((a, b) => {
      if (a.isPinned && !b.isPinned) return -1;
      if (!a.isPinned && b.isPinned) return 1;
      return b.updatedAt.getTime() - a.updatedAt.getTime();
    });

  return (
    <div className={cn("chat-reference-sidebar w-80 bg-card border-r border-border flex flex-col", className)}>
      {/* Header */}
      <div className="p-4 border-b border-border">
        <div className="flex items-center justify-between mb-4">
          <div className="chat-reference-sidebar-title"><MessageSquare size={18} /><div><h1 className="text-xl font-bold text-foreground">Chats</h1><p>Stay connected with your team &amp; clients</p></div></div>
          <div className="flex items-center gap-2">
            {canCreate && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <motion.button
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.95 }}
                    onClick={onNewChat}
                    className="p-2 bg-primary text-primary-foreground rounded-md hover:bg-brand-active transition-all "
                  >
                    <Plus size={18} />
                  </motion.button>
                </TooltipTrigger>
                <TooltipContent>New Chat</TooltipContent>
              </Tooltip>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <motion.button
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                  className="p-2 hover:bg-brand-hover rounded-md transition-all"
                >
                  <MoreVertical size={18} className="text-muted-foreground" />
                </motion.button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                {canCreate && (
                  <DropdownMenuItem onClick={onNewGroup}>
                    <Users size={16} className="mr-2" />
                    New Group
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={onToggleArchived}>
                  <Archive size={16} className="mr-2" />
                  {showArchived ? "Show Active Chats" : "Archived Chats"}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onToggleStarred}>
                  <Star size={16} className="mr-2" />
                  {showStarredOnly ? "Show All Messages" : "Starred Messages"}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={onOpenSettings}>
                  <Settings size={16} className="mr-2" />
                  Settings
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Search */}
        <div className="relative">
          <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="text"
            placeholder="Search conversations..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-10 bg-subtle border-border focus:border-primary focus:ring-primary/20"
          />
        </div>

        {/* Filter Tabs */}
        <div className="flex items-center gap-1 mt-3">
          {(["all", "unread", "groups"] as FilterType[]).map((filter) => (
            <motion.button
              key={filter}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => setFilterType(filter)}
              className={cn(
                "px-3 py-1.5 text-xs font-medium rounded-md transition-all capitalize",
                filterType === filter
                  ? "bg-primary text-primary-foreground "
                  : "bg-subtle text-muted-foreground hover:bg-border"
              )}
            >
              {filter}
            </motion.button>
          ))}
        </div>
      </div>

      {/* Conversations List */}
      <ScrollArea className="flex-1">
        <div className="p-2">
          {filteredConversations.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <div className="w-16 h-16 bg-subtle rounded-full flex items-center justify-center mb-4">
                <MessageSquare size={24} className="text-muted-foreground" />
              </div>
              <p className="text-muted-foreground font-medium">No conversations found</p>
              <p className="text-muted-foreground text-sm mt-1">Start a new chat to get going</p>
            </div>
          ) : (
            <AnimatePresence>
              {filteredConversations.map((conversation, index) => {
                const otherParticipant = getOtherParticipant(conversation, currentUser.id);
                const isSelected = selectedConversation?.id === conversation.id;
                const displayName = getConversationName(conversation, currentUser.id);

                return (
                  <motion.div
                    key={conversation.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ delay: index * 0.03 }}
                  >
                    <DropdownMenu>
                      <motion.div whileHover={{ x: 4 }} className="relative">
                        <button
                          onClick={() => onSelectConversation(conversation)}
                          className={cn(
                            "w-full flex items-start gap-3 p-3 rounded-md transition-all text-left group relative",
                            isSelected
                              ? "bg-primary/10 border border-primary/20"
                              : "hover:bg-subtle"
                          )}
                        >
                          {/* Pin indicator */}
                          {conversation.isPinned && (
                            <div className="absolute top-2 right-2">
                              <Pin size={12} className="text-primary" />
                            </div>
                          )}

                          {/* Avatar */}
                          <div className="relative flex-shrink-0">
                            {conversation.type === "group" ? (
                              <div className="w-12 h-12 bg-subtle/70 rounded-md flex items-center justify-center">
                                <Users size={20} className="text-foreground" />
                              </div>
                            ) : (
                              <div className="relative">
                                <Avatar className="w-12 h-12 rounded-md">
                                  <AvatarImage src={otherParticipant.avatar} />
                                  <AvatarFallback className="bg-subtle text-foreground rounded-md">
                                    {getInitials(otherParticipant.name)}
                                  </AvatarFallback>
                                </Avatar>
                                <StatusBadge status={otherParticipant.status} />
                              </div>
                            )}
                          </div>

                          {/* Content */}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between mb-1">
                              <span
                                className={cn(
                                  "font-semibold truncate",
                                  isSelected ? "text-primary" : "text-foreground"
                                )}
                              >
                                {displayName}
                              </span>
                              <span className="text-xs text-muted-foreground flex-shrink-0 ml-2">
                                {conversation.lastMessage &&
                                  formatMessageTime(conversation.lastMessage.timestamp)}
                              </span>
                            </div>

                            <div className="flex items-center justify-between">
                              <p className="text-sm text-muted-foreground truncate pr-2">
                                {conversation.lastMessage?.senderId === currentUser.id && (
                                  <span className="text-muted-foreground">You: </span>
                                )}
                                {conversation.lastMessage?.attachments?.length ? (
                                  <span className="flex items-center gap-1">
                                    <Paperclip size={12} />
                                    {conversation.lastMessage.attachments[0].name}
                                  </span>
                                ) : (
                                  conversation.lastMessage?.content
                                )}
                              </p>

                              <div className="flex items-center gap-2 flex-shrink-0">
                                {conversation.isMuted && <BellOff size={14} className="text-muted-foreground" />}
                                {conversation.unreadCount > 0 && (
                                  <span className="min-w-[20px] h-5 bg-primary text-primary-foreground text-xs font-bold rounded-full flex items-center justify-center px-1.5">
                                    {conversation.unreadCount}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </button>

                        {/* Context Menu Trigger */}
                        {(canCreate || canDelete) && (
                          <DropdownMenuTrigger asChild>
                            <button className="absolute top-3 right-3 p-1 opacity-0 group-hover:opacity-100 hover:bg-border rounded transition-all">
                              <MoreVertical size={14} className="text-muted-foreground" />
                            </button>
                          </DropdownMenuTrigger>
                        )}
                      </motion.div>

                      {(canCreate || canDelete) && (
                        <DropdownMenuContent align="end" className="w-48">
                          {canCreate && (
                            <>
                              <DropdownMenuItem onClick={() => onPinConversation(conversation.id)}>
                                <Pin size={16} className="mr-2" />
                                {conversation.isPinned ? "Unpin" : "Pin Chat"}
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => onMuteConversation(conversation.id)}>
                                <BellOff size={16} className="mr-2" />
                                {conversation.isMuted ? "Unmute" : "Mute"}
                              </DropdownMenuItem>
                            </>
                          )}
                          {canCreate && canDelete && <DropdownMenuSeparator />}
                          {canDelete && (
                            <DropdownMenuItem
                              onClick={() => onDeleteConversation(conversation.id)}
                              className="text-destructive"
                            >
                              <Trash2 size={16} className="mr-2" />
                              Delete
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      )}
                    </DropdownMenu>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}
