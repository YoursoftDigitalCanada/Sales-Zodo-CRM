// src/components/chat/MessageBubble.tsx

import { motion } from "framer-motion";
import { useState } from "react";
import { cn } from "@/lib/utils";
import {
  Check,
  CheckCheck,
  Reply,
  Smile,
  MoreHorizontal,
  Copy,
  Forward,
  Star,
  Edit3,
  Trash2,
  FileText,
  Download,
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
import { Message } from "./types";
import { getInitials, formatFullTime } from "./utils";

interface MessageBubbleProps {
  message: Message;
  isOwn: boolean;
  showAvatar: boolean;
  senderName: string;
  senderAvatar?: string;
  onReply?: (message: Message) => void;
  onReact?: (message: Message) => void;
  onForward?: (message: Message) => void;
  onStar?: (message: Message) => void;
  onEdit?: (messageId: string) => void;
  onDelete?: (messageId: string) => void;
  onCopy?: (content: string) => void;
  onDownloadAttachment?: (attachmentId: string) => void;
  enableSwipeReply?: boolean;
}

// Message Status Icon Component
function MessageStatus({ status }: { status: Message["status"] }) {
  if (status === "sent") return <Check size={14} className="text-muted-foreground" />;
  if (status === "delivered") return <CheckCheck size={14} className="text-muted-foreground" />;
  return <CheckCheck size={14} className="text-primary" />;
}

export function MessageBubble({
  message,
  isOwn,
  showAvatar,
  senderName,
  senderAvatar,
  onReply,
  onReact,
  onForward,
  onStar,
  onEdit,
  onDelete,
  onCopy,
  onDownloadAttachment,
  enableSwipeReply = false,
}: MessageBubbleProps) {
  const [touchStartX, setTouchStartX] = useState<number | null>(null);
  const [touchStartY, setTouchStartY] = useState<number | null>(null);
  const [swipeOffset, setSwipeOffset] = useState(0);

  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    if (!enableSwipeReply) return;
    const touch = event.touches[0];
    setTouchStartX(touch.clientX);
    setTouchStartY(touch.clientY);
  };

  const handleTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
    if (!enableSwipeReply || touchStartX === null || touchStartY === null) return;
    const touch = event.touches[0];
    const deltaX = touch.clientX - touchStartX;
    const deltaY = touch.clientY - touchStartY;

    if (Math.abs(deltaY) > Math.abs(deltaX)) {
      setSwipeOffset(0);
      return;
    }

    setSwipeOffset(Math.max(0, Math.min(deltaX, 84)));
  };

  const handleTouchEnd = () => {
    if (enableSwipeReply && swipeOffset >= 72) {
      onReply?.(message);
    }
    setTouchStartX(null);
    setTouchStartY(null);
    setSwipeOffset(0);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      style={enableSwipeReply ? { x: swipeOffset } : undefined}
      transition={enableSwipeReply ? { type: "spring", stiffness: 320, damping: 28 } : undefined}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      className={cn("chat-reference-message relative flex gap-3", isOwn ? "justify-end" : "justify-start")}
    >
      {enableSwipeReply && swipeOffset > 0 ? (
        <div className="absolute left-0 top-1/2 -translate-y-1/2 pl-1">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Reply size={14} />
          </div>
        </div>
      ) : null}
      {/* Avatar (for others) */}
      {!isOwn && (
        <div className="w-8 flex-shrink-0">
          {showAvatar && (
            <Avatar className="w-8 h-8 rounded-md">
              <AvatarImage src={senderAvatar} />
              <AvatarFallback className="bg-subtle text-foreground text-xs rounded-md">
                {getInitials(senderName)}
              </AvatarFallback>
            </Avatar>
          )}
        </div>
      )}

      {/* Message Bubble */}
      <div className={cn("max-w-[78%] sm:max-w-[70%] group relative", isOwn ? "order-1" : "order-2")}>
        {/* Message Actions (on hover) */}
        <div
          className={cn(
            "absolute top-0 opacity-0 group-hover:opacity-100 transition-all flex items-center gap-1 z-10",
            isOwn ? "left-0 -translate-x-full pr-2" : "right-0 translate-x-full pl-2"
          )}
        >
          {onReply && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={() => onReply(message)}
                  className="p-1.5 hover:bg-border rounded-md bg-card shadow-sm"
                >
                  <Reply size={14} className="text-muted-foreground" />
                </button>
              </TooltipTrigger>
              <TooltipContent>Reply</TooltipContent>
            </Tooltip>
          )}

          {onReact && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={() => onReact(message)}
                  className="p-1.5 hover:bg-border rounded-md bg-card shadow-sm"
                >
                  <Smile size={14} className="text-muted-foreground" />
                </button>
              </TooltipTrigger>
              <TooltipContent>React</TooltipContent>
            </Tooltip>
          )}

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="p-1.5 hover:bg-border rounded-md bg-card shadow-sm">
                <MoreHorizontal size={14} className="text-muted-foreground" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align={isOwn ? "start" : "end"}>
              <DropdownMenuItem onClick={() => onCopy?.(message.content)}>
                <Copy size={14} className="mr-2" />
                Copy
              </DropdownMenuItem>
              {onForward && (
                <DropdownMenuItem onClick={() => onForward(message)}>
                  <Forward size={14} className="mr-2" />
                  Forward
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => onStar?.(message)}>
                <Star size={14} className="mr-2" />
                {message.isStarred ? "Remove Star" : "Star"}
              </DropdownMenuItem>
              {isOwn && (onEdit || onDelete) && (
                <>
                  <DropdownMenuSeparator />
                  {onEdit && (
                    <DropdownMenuItem onClick={() => onEdit(message.id)}>
                      <Edit3 size={14} className="mr-2" />
                      Edit
                    </DropdownMenuItem>
                  )}
                  {onDelete && (
                    <DropdownMenuItem onClick={() => onDelete(message.id)} className="text-destructive">
                      <Trash2 size={14} className="mr-2" />
                      Delete
                    </DropdownMenuItem>
                  )}
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Bubble Content */}
        <div
          className={cn(
            "rounded-md px-4 py-2.5 shadow-sm",
            isOwn
              ? "bg-primary text-primary-foreground rounded-br-md"
              : "bg-card text-foreground rounded-bl-md border border-border"
          )}
        >
          {/* Attachments */}
          {message.attachments && message.attachments.length > 0 && (
            <div className="mb-2 space-y-2">
              {message.attachments.map((attachment) => (
                <div key={attachment.id}>
                  {attachment.type === "image" ? (
                    <div className="rounded-md overflow-hidden">
                      <img
                        onClick={() => onDownloadAttachment?.(attachment.id)}
                        src={attachment.preview || attachment.url}
                        alt={attachment.name}
                        className="max-w-full h-auto rounded-md cursor-pointer hover:opacity-90 transition-opacity"
                      />
                    </div>
                  ) : (
                    <div
                      className={cn(
                        "flex items-center gap-3 p-3 rounded-md",
                        isOwn ? "bg-white/10" : "bg-subtle"
                      )}
                    >
                      <div className={cn("p-2 rounded-md", isOwn ? "bg-white/20" : "bg-primary/10")}>
                        <FileText size={20} className={isOwn ? "text-foreground" : "text-primary"} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p
                          className={cn(
                            "text-sm font-medium truncate",
                            isOwn ? "text-foreground" : "text-foreground"
                          )}
                        >
                          {attachment.name}
                        </p>
                        <p className={cn("text-xs", isOwn ? "text-foreground/70" : "text-muted-foreground")}>
                          {attachment.size}
                        </p>
                      </div>
                      <button
                        onClick={() => onDownloadAttachment?.(attachment.id)}
                        className={cn(
                          "p-2 rounded-md transition-colors",
                          isOwn ? "hover:bg-white/20" : "hover:bg-border"
                        )}
                      >
                        <Download size={16} className={isOwn ? "text-foreground" : "text-muted-foreground"} />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Message Text */}
          {message.content && <p className="text-sm leading-relaxed">{message.content}</p>}

          {/* Timestamp & Status */}
          <div className={cn("flex items-center gap-1 mt-1", isOwn ? "justify-end" : "justify-start")}>
            <span className={cn("text-[10px]", isOwn ? "text-foreground/70" : "text-muted-foreground")}>
              {formatFullTime(message.timestamp)}
            </span>
            {message.isEdited && (
              <span className={cn("text-[10px]", isOwn ? "text-foreground/70" : "text-muted-foreground")}>
                Edited
              </span>
            )}
            {isOwn && <MessageStatus status={message.status} />}
          </div>
        </div>
      </div>
    </motion.div>
  );
}
