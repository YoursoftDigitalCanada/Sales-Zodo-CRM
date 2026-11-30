// src/pages/Calendar.tsx

import React, { useState, useEffect, useMemo } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
// import { Sidebar } from "@/components/Sidebar"; // Removed: global sidebar in App.tsx
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { CrmPageHeaderMeta } from "@/components/crm/CrmPageHeader";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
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
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useToast } from "@/components/ui/use-toast";
import { cn } from "@/lib/utils";
import AddressAutocompleteInput from "@/components/address/AddressAutocompleteInput";
import {
  createCalendarEvent,
  deleteCalendarEvent,
  getCalendarEventById,
  getCalendarEvents,
  type CalendarApiSurface,
  updateCalendarEvent,
} from "@/features/calendar";
import { getEmployees } from "@/features/users";
import { getLeads } from "@/features/leads/services/leads-service";
import { getClients } from "@/features/clients/services/clients-service";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Plus,
  Filter,
  Search,
  MoreHorizontal,
  MoreVertical,
  Clock,
  MapPin,
  Users,
  Video,
  Phone,
  Link as LinkIcon,
  Bell,
  BellOff,
  Repeat,
  Tag,
  Eye,
  Pencil,
  Trash2,
  Copy,
  Check,
  X,
  RefreshCw,
  Settings,
  Download,
  Upload,
  ExternalLink,
  Briefcase,
  User,
  Building2,
  Target,
  CheckCircle2,
  Circle,
  AlertCircle,
  Sparkles,
  Zap,
  Coffee,
  Utensils,
  Plane,
  Car,
  Home,
  GraduationCap,
  Heart,
  PartyPopper,
  Calendar,
  CalendarDays,
  CalendarRange,
  CalendarClock,
  LayoutGrid,
  List,
  Columns,
  PanelRight,
  type LucideIcon,
} from "lucide-react";

// ============================================
// TYPES
// ============================================

interface CalendarEvent {
  id: string;
  title: string;
  description?: string;
  start: Date;
  end: Date;
  allDay: boolean;
  type: "meeting" | "task" | "reminder" | "event" | "holiday" | "personal";
  category: string;
  color: string;
  location?: string;
  meetingLink?: string;
  attendees?: Attendee[];
  reminders?: Reminder[];
  attending?: "Yes" | "No" | "Maybe";
  referenceDoctype?: "CRM Lead" | "CRM Deal" | "CRM Organization" | "Contact" | "";
  referenceDocname?: string;
  recurrence?: RecurrenceRule;
  status: "scheduled" | "completed" | "cancelled";
  priority: "low" | "medium" | "high";
  createdBy: string;
  isPrivate: boolean;
  attachments?: string[];
  notes?: string;
  leadId?: string;
  clientId?: string;
}

interface Attendee {
  id: string;
  name: string;
  email: string;
  avatar?: string;
  status: "pending" | "accepted" | "declined" | "tentative";
}

interface Reminder {
  id: string;
  type: "notification" | "email";
  time: number; // minutes before event
}

interface RecurrenceRule {
  frequency: "daily" | "weekly" | "monthly" | "yearly";
  interval: number;
  endDate?: Date;
  daysOfWeek?: number[];
}

interface EventCategory {
  id: string;
  name: string;
  color: string;
  icon: LucideIcon;
}

// ============================================
// CONSTANTS & DATA
// ============================================

const eventCategories: EventCategory[] = [
  { id: "work", name: "Work", color: "hsl(var(--info))", icon: Briefcase },
  { id: "meeting", name: "Meeting", color: "hsl(var(--primary))", icon: Users },
  { id: "personal", name: "Personal", color: "hsl(var(--success))", icon: User },
  { id: "client", name: "Client", color: "hsl(var(--warning))", icon: Building2 },
  { id: "deadline", name: "Deadline", color: "hsl(var(--destructive))", icon: Target },
  { id: "holiday", name: "Holiday", color: "#EC4899", icon: PartyPopper },
  { id: "travel", name: "Travel", color: "hsl(var(--info))", icon: Plane },
  { id: "training", name: "Training", color: "hsl(var(--success))", icon: GraduationCap },
];

const eventColors = [
  { id: "blue", color: "hsl(var(--info))", name: "Blue" },
  { id: "purple", color: "hsl(var(--primary))", name: "Purple" },
  { id: "green", color: "hsl(var(--success))", name: "Green" },
  { id: "yellow", color: "hsl(var(--warning))", name: "Yellow" },
  { id: "red", color: "hsl(var(--destructive))", name: "Red" },
  { id: "pink", color: "#EC4899", name: "Pink" },
  { id: "teal", color: "hsl(var(--primary))", name: "Teal" },
  { id: "orange", color: "hsl(var(--warning))", name: "Orange" },
];

const toBackendEventType = (event: Partial<CalendarEvent>) => {
  if (event.type === "meeting") return "MEETING";
  if (event.type === "task") return "TASK";
  if (event.type === "reminder") return "REMINDER";
  if (event.type === "holiday") return "OUT_OF_OFFICE";
  if (event.type === "personal" && event.category === "travel") return "OUT_OF_OFFICE";
  if (event.category === "holiday" || event.category === "travel") return "OUT_OF_OFFICE";
  return "OTHER";
};

const fromBackendEventType = (eventType?: string | null, category?: string | null): CalendarEvent["type"] => {
  const normalizedType = String(eventType || "").toUpperCase();
  const normalizedCategory = String(category || "").toLowerCase();
  if (normalizedType === "MEETING" || normalizedType === "CALL") return "meeting";
  if (normalizedType === "TASK") return "task";
  if (normalizedType === "REMINDER") return "reminder";
  if (normalizedType === "OUT_OF_OFFICE") {
    return normalizedCategory === "holiday" ? "holiday" : "personal";
  }
  if (normalizedCategory === "holiday") return "holiday";
  if (normalizedCategory === "personal" || normalizedCategory === "travel") return "personal";
  return "event";
};



// ============================================
// UTILITY FUNCTIONS
// ============================================

const getDaysInMonth = (year: number, month: number): number => {
  return new Date(year, month + 1, 0).getDate();
};

const getFirstDayOfMonth = (year: number, month: number): number => {
  return new Date(year, month, 1).getDay();
};

const formatTime = (date: Date): string => {
  return date.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
};

const formatDate = (date: Date): string => {
  return date.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
};

const formatShortDate = (date: Date): string => {
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
};

const isSameDay = (date1: Date, date2: Date): boolean => {
  return (
    date1.getFullYear() === date2.getFullYear() &&
    date1.getMonth() === date2.getMonth() &&
    date1.getDate() === date2.getDate()
  );
};

const isToday = (date: Date): boolean => {
  return isSameDay(date, new Date());
};

const isPastDate = (date: Date): boolean => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return date < today;
};

const getEventDuration = (start: Date, end: Date): string => {
  const diffMs = end.getTime() - start.getTime();
  const diffMins = Math.round(diffMs / 60000);
  if (diffMins < 60) return `${diffMins}m`;
  const hours = Math.floor(diffMins / 60);
  const mins = diffMins % 60;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
};

const getCategoryInfo = (categoryId: string): EventCategory => {
  return eventCategories.find((c) => c.id === categoryId) || eventCategories[0];
};

const getInitials = (name: string): string => {
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase();
};

// ============================================
// MINI CALENDAR COMPONENT
// ============================================

const MiniCalendar = ({
  selectedDate,
  onDateSelect,
  events,
}: {
  selectedDate: Date;
  onDateSelect: (date: Date) => void;
  events: CalendarEvent[];
}) => {
  const [viewDate, setViewDate] = useState(selectedDate);
  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const daysInMonth = getDaysInMonth(year, month);
  const firstDay = getFirstDayOfMonth(year, month);

  const days = [];
  const dayNames = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

  // Previous month days
  const prevMonthDays = getDaysInMonth(year, month - 1);
  for (let i = firstDay - 1; i >= 0; i--) {
    days.push({
      day: prevMonthDays - i,
      isCurrentMonth: false,
      date: new Date(year, month - 1, prevMonthDays - i),
    });
  }

  // Current month days
  for (let i = 1; i <= daysInMonth; i++) {
    days.push({
      day: i,
      isCurrentMonth: true,
      date: new Date(year, month, i),
    });
  }

  // Next month days
  const remainingDays = 42 - days.length;
  for (let i = 1; i <= remainingDays; i++) {
    days.push({
      day: i,
      isCurrentMonth: false,
      date: new Date(year, month + 1, i),
    });
  }

  const hasEvents = (date: Date) => {
    return events.some((event) => isSameDay(event.start, date));
  };

  return (
    <div className="bg-card rounded-card border border-border p-4 shadow-card">
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-semibold text-foreground">
          {viewDate.toLocaleDateString("en-US", { month: "long", year: "numeric" })}
        </h3>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 rounded-full hover:bg-sunken transition-colors duration-150"
            onClick={() => setViewDate(new Date(year, month - 1, 1))}
          >
            <ChevronLeft size={16} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 rounded-full hover:bg-sunken transition-colors duration-150"
            onClick={() => setViewDate(new Date(year, month + 1, 1))}
          >
            <ChevronRight size={16} />
          </Button>
        </div>
      </div>

      {/* Day Names */}
      <div className="grid grid-cols-7 gap-1 mb-2">
        {dayNames.map((day) => (
          <div
            key={day}
            className="text-center text-xs font-semibold text-muted-foreground py-1"
          >
            {day}
          </div>
        ))}
      </div>

      {/* Days Grid */}
      <div className="grid grid-cols-7 gap-1">
        {days.map(({ day, isCurrentMonth, date }, index) => {
          const isSelected = isSameDay(date, selectedDate);
          const isTodayDate = isToday(date);
          const hasEvent = hasEvents(date);

          return (
            <button
              key={index}
              onClick={() => onDateSelect(date)}
              className={cn(
                "relative h-8 w-8 rounded-full text-sm font-medium transition-all duration-150",
                !isCurrentMonth && "text-muted-foreground",
                isCurrentMonth && !isSelected && !isTodayDate && "text-muted-foreground hover:bg-sunken",
                isTodayDate && !isSelected && "bg-primary text-primary-foreground font-bold",
                isSelected && !isTodayDate && "bg-primary/15 text-primary font-bold",
                isSelected && isTodayDate && "bg-primary text-primary-foreground font-bold ring-2 ring-primary/30 ring-offset-1"
              )}
            >
              {day}
              {hasEvent && !isSelected && !isTodayDate && (
                <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-primary" />
              )}
              {hasEvent && isTodayDate && !isSelected && (
                <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-card" />
              )}
            </button>
          );
        })}
      </div>

      {/* Quick Actions */}
      <div className="mt-4 pt-4 border-t border-border">
        <Button
          variant="ghost"
          className="w-full justify-start text-sm text-muted-foreground hover:text-primary rounded-md transition-colors duration-150"
          onClick={() => onDateSelect(new Date())}
        >
          <CalendarIcon size={14} className="mr-2" />
          Go to Today
        </Button>
      </div>
    </div>
  );
};

// ============================================
// UPCOMING EVENTS COMPONENT
// ============================================

const UpcomingEvents = ({
  events,
  onEventClick,
  onCreateEvent,
  entityLabel = "Event",
}: {
  events: CalendarEvent[];
  onEventClick: (event: CalendarEvent) => void;
  onCreateEvent?: () => void;
  entityLabel?: "Event" | "Meeting";
}) => {
  const upcomingEvents = events
    .filter((e) => e.start >= new Date() && e.status !== "cancelled")
    .sort((a, b) => a.start.getTime() - b.start.getTime())
    .slice(0, 5);

  return (
    <div className="bg-card rounded-card border border-border p-4 shadow-card">
      <h3 className="font-semibold text-foreground mb-4">Upcoming {entityLabel}s</h3>

      {upcomingEvents.length === 0 ? (
        <div className="text-center py-8 px-4 bg-gradient-to-b from-brand-surface to-card rounded-xl">
          <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-primary/10 flex items-center justify-center">
            <CalendarIcon size={32} className="text-primary" />
          </div>
          <p className="text-sm font-semibold text-foreground mb-1">No upcoming {entityLabel.toLowerCase()}s</p>
          <p className="text-xs text-muted-foreground mb-4">Your schedule is clear!</p>
          {onCreateEvent && (
            <button
              onClick={onCreateEvent}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-primary hover:bg-brand-active text-primary-foreground text-sm font-medium rounded-lg transition-colors duration-150"
            >
              <Plus size={14} />
              Schedule {entityLabel}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {upcomingEvents.map((event) => {
            const categoryInfo = getCategoryInfo(event.category);
            const CategoryIcon = categoryInfo.icon;

            return (
              <motion.div
                key={event.id}
                whileHover={{ x: 4 }}
                onClick={() => onEventClick(event)}
                className="flex items-start gap-3 p-3 rounded-md hover:bg-background cursor-pointer transition-colors"
              >
                <div
                  className="w-10 h-10 rounded-md flex items-center justify-center flex-shrink-0"
                  style={{ backgroundColor: `${event.color}15` }}
                >
                  <CategoryIcon size={18} style={{ color: event.color }} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-foreground truncate">{event.title}</p>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground mt-1">
                    <Clock size={12} />
                    <span>
                      {isToday(event.start) ? "Today" : formatShortDate(event.start)}
                      {!event.allDay && `, ${formatTime(event.start)}`}
                    </span>
                  </div>
                  {event.location && (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground mt-1">
                      <MapPin size={12} />
                      <span className="truncate">{event.location}</span>
                    </div>
                  )}
                </div>
                {event.priority === "high" && (
                  <span className="px-2 py-0.5 bg-destructive text-destructive text-xs font-medium rounded">
                    High
                  </span>
                )}
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ============================================
// CATEGORY FILTER COMPONENT
// ============================================

const CategoryFilter = ({
  selectedCategories,
  onToggleCategory,
}: {
  selectedCategories: Set<string>;
  onToggleCategory: (categoryId: string) => void;
}) => {
  return (
    <div className="bg-card rounded-card border border-border p-4 shadow-card">
      <h3 className="font-semibold text-foreground mb-4">Categories</h3>
      <div className="space-y-2">
        {eventCategories.map((category) => {
          const CategoryIcon = category.icon;
          const isSelected = selectedCategories.has(category.id);

          return (
            <button
              key={category.id}
              onClick={() => onToggleCategory(category.id)}
              className={cn(
                "w-full flex items-center gap-3 px-3 py-2 rounded-md transition-all duration-150",
                isSelected
                  ? "bg-subtle"
                  : "hover:bg-background opacity-60 hover:opacity-100"
              )}
            >
              <div
                className="w-3 h-3 rounded-full"
                style={{ backgroundColor: category.color }}
              />
              <CategoryIcon size={16} style={{ color: category.color }} />
              <span className="text-sm font-medium text-foreground flex-1 text-left">
                {category.name}
              </span>
              {isSelected && <Check size={14} className="text-primary" />}
            </button>
          );
        })}
      </div>
    </div>
  );
};

// ============================================
// EVENT CARD COMPONENT
// ============================================

const EventCard = ({
  event,
  onClick,
  compact = false,
}: {
  event: CalendarEvent;
  onClick: () => void;
  compact?: boolean;
}) => {
  const categoryInfo = getCategoryInfo(event.category);
  const CategoryIcon = categoryInfo.icon;

  if (compact) {
    return (
      <div
        onClick={onClick}
        className="px-2 py-1 rounded text-xs font-medium truncate cursor-pointer hover:opacity-80 transition-opacity"
        style={{ backgroundColor: `${event.color}20`, color: event.color }}
      >
        {!event.allDay && (
          <span className="mr-1">{formatTime(event.start)}</span>
        )}
        {event.title}
      </div>
    );
  }

  return (
    <motion.div
      whileHover={{ scale: 1.02 }}
      onClick={onClick}
      className="p-3 rounded-md cursor-pointer transition-all hover:shadow-md"
      style={{ backgroundColor: `${event.color}10`, borderLeft: `3px solid ${event.color}` }}
    >
      <div className="flex items-start gap-2">
        <CategoryIcon size={14} style={{ color: event.color }} className="mt-0.5 flex-shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="font-medium text-foreground text-sm truncate">{event.title}</p>
          {!event.allDay && (
            <p className="text-xs text-muted-foreground mt-0.5">
              {formatTime(event.start)} - {formatTime(event.end)}
            </p>
          )}
          {event.location && (
            <div className="flex items-center gap-1 text-xs text-muted-foreground mt-1">
              <MapPin size={10} />
              <span className="truncate">{event.location}</span>
            </div>
          )}
        </div>
      </div>
      {event.attendees && event.attendees.length > 0 && (
        <div className="flex items-center gap-1 mt-2">
          <div className="flex -space-x-2">
            {event.attendees.slice(0, 3).map((attendee) => (
              <Avatar key={attendee.id} className="h-5 w-5 border border-card">
                <AvatarImage src={attendee.avatar} />
                <AvatarFallback className="text-[8px] bg-border">
                  {getInitials(attendee.name)}
                </AvatarFallback>
              </Avatar>
            ))}
          </div>
          {event.attendees.length > 3 && (
            <span className="text-xs text-muted-foreground">+{event.attendees.length - 3}</span>
          )}
        </div>
      )}
    </motion.div>
  );
};

// ============================================
// MONTH VIEW COMPONENT
// ============================================

const MonthView = ({
  currentDate,
  events,
  onDateClick,
  onEventClick,
  onAddEvent,
  selectedCategories,
}: {
  currentDate: Date;
  events: CalendarEvent[];
  onDateClick: (date: Date) => void;
  onEventClick: (event: CalendarEvent) => void;
  onAddEvent?: (date: Date) => void;
  selectedCategories: Set<string>;
}) => {
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const daysInMonth = getDaysInMonth(year, month);
  const firstDay = getFirstDayOfMonth(year, month);

  const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  const days = [];

  // Previous month days
  const prevMonthDays = getDaysInMonth(year, month - 1);
  for (let i = firstDay - 1; i >= 0; i--) {
    days.push({
      day: prevMonthDays - i,
      isCurrentMonth: false,
      date: new Date(year, month - 1, prevMonthDays - i),
    });
  }

  // Current month days
  for (let i = 1; i <= daysInMonth; i++) {
    days.push({
      day: i,
      isCurrentMonth: true,
      date: new Date(year, month, i),
    });
  }

  // Next month days to fill grid
  const remainingDays = 42 - days.length;
  for (let i = 1; i <= remainingDays; i++) {
    days.push({
      day: i,
      isCurrentMonth: false,
      date: new Date(year, month + 1, i),
    });
  }

  const getEventsForDate = (date: Date) => {
    return events.filter(
      (event) =>
        isSameDay(event.start, date) &&
        selectedCategories.has(event.category) &&
        event.status !== "cancelled"
    );
  };

  return (
    <div className="bg-card rounded-card border border-border overflow-hidden shadow-card">
      {/* Day Headers */}
      <div className="grid grid-cols-7 border-b border-border">
        {dayNames.map((day, idx) => (
          <div
            key={day}
            className={cn(
              "px-4 py-3 text-sm font-semibold text-muted-foreground text-center bg-background",
              (idx === 0 || idx === 6) && "bg-sunken/80"
            )}
          >
            {day}
          </div>
        ))}
      </div>

      {/* Calendar Grid */}
      <div className="grid grid-cols-7">
        {days.map(({ day, isCurrentMonth, date }, index) => {
          const dayEvents = getEventsForDate(date);
          const isTodayDate = isToday(date);
          const isPast = isPastDate(date) && !isTodayDate;
          const isWeekend = date.getDay() === 0 || date.getDay() === 6;

          return (
            <div
              key={index}
              onClick={() => onDateClick(date)}
              className={cn(
                "group min-h-[120px] p-2 border-b border-r border-border cursor-pointer transition-all duration-150",
                !isCurrentMonth && "bg-background/50",
                isCurrentMonth && "hover:bg-subtle",
                isWeekend && isCurrentMonth && "bg-subtle/50",
                isTodayDate && "border-l-2 border-l-primary/40 bg-primary/[0.03]",
                isPast && "opacity-60"
              )}
            >
              {/* Day Number */}
              <div className="flex items-center justify-between mb-1">
                <span
                  className={cn(
                    "w-7 h-7 flex items-center justify-center rounded-full text-sm font-medium transition-colors duration-150",
                    !isCurrentMonth && "text-muted-foreground",
                    isCurrentMonth && "text-foreground",
                    isTodayDate && "bg-primary text-primary-foreground"
                  )}
                >
                  {day}
                </span>
                <div className="flex items-center gap-1">
                  {dayEvents.length > 2 && (
                    <span className="text-xs text-muted-foreground">
                      +{dayEvents.length - 2} more
                    </span>
                  )}
                  {isCurrentMonth && onAddEvent && (
                    <button
                      onClick={(e) => { e.stopPropagation(); onAddEvent(date); }}
                      className="opacity-0 group-hover:opacity-100 transition-opacity duration-150 w-6 h-6 rounded-md bg-primary/10 hover:bg-primary/20 flex items-center justify-center text-primary"
                      aria-label={`Add event on ${date.toDateString()}`}
                    >
                      <Plus size={12} />
                    </button>
                  )}
                </div>
              </div>

              {/* Events */}
              <div className="space-y-1">
                {dayEvents.slice(0, 2).map((event) => (
                  <EventCard
                    key={event.id}
                    event={event}
                    onClick={() => onEventClick(event)}
                    compact
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ============================================
// WEEK VIEW COMPONENT
// ============================================

const WeekView = ({
  currentDate,
  events,
  onEventClick,
  selectedCategories,
}: {
  currentDate: Date;
  events: CalendarEvent[];
  onEventClick: (event: CalendarEvent) => void;
  selectedCategories: Set<string>;
}) => {
  const startOfWeek = new Date(currentDate);
  startOfWeek.setDate(currentDate.getDate() - currentDate.getDay());

  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(startOfWeek);
    date.setDate(startOfWeek.getDate() + i);
    return date;
  });

  const hours = Array.from({ length: 24 }, (_, i) => i);

  const getEventsForDateAndHour = (date: Date, hour: number) => {
    return events.filter((event) => {
      if (!isSameDay(event.start, date)) return false;
      if (!selectedCategories.has(event.category)) return false;
      if (event.status === "cancelled") return false;
      if (event.allDay) return false;
      return event.start.getHours() === hour;
    });
  };

  const getAllDayEvents = (date: Date) => {
    return events.filter(
      (event) =>
        isSameDay(event.start, date) &&
        event.allDay &&
        selectedCategories.has(event.category) &&
        event.status !== "cancelled"
    );
  };

  return (
    <div className="bg-card rounded-card border border-border overflow-hidden shadow-card">
      {/* Header */}
      <div className="grid grid-cols-8 border-b border-border">
        <div className="p-3 bg-background" />
        {weekDays.map((date, index) => (
          <div
            key={index}
            className={cn(
              "p-3 text-center border-l border-border",
              isToday(date) && "bg-primary/5"
            )}
          >
            <p className="text-xs text-muted-foreground">
              {date.toLocaleDateString("en-US", { weekday: "short" })}
            </p>
            <p
              className={cn(
                "text-lg font-semibold",
                isToday(date) ? "text-primary" : "text-foreground"
              )}
            >
              {date.getDate()}
            </p>
          </div>
        ))}
      </div>

      {/* All Day Events Row */}
      <div className="grid grid-cols-8 border-b border-border">
        <div className="p-2 bg-background text-xs text-muted-foreground text-center">
          All Day
        </div>
        {weekDays.map((date, index) => {
          const allDayEvents = getAllDayEvents(date);
          return (
            <div
              key={index}
              className="p-1 border-l border-border min-h-[40px]"
            >
              {allDayEvents.map((event) => (
                <div
                  key={event.id}
                  onClick={() => onEventClick(event)}
                  className="px-2 py-1 rounded text-xs font-medium truncate cursor-pointer hover:opacity-80"
                  style={{ backgroundColor: `${event.color}20`, color: event.color }}
                >
                  {event.title}
                </div>
              ))}
            </div>
          );
        })}
      </div>

      {/* Time Grid */}
      <div className="max-h-[600px] overflow-y-auto">
        {hours.map((hour) => (
          <div key={hour} className="grid grid-cols-8 border-b border-border">
            <div className="p-2 bg-background text-xs text-muted-foreground text-right pr-3">
              {hour === 0
                ? "12 AM"
                : hour < 12
                  ? `${hour} AM`
                  : hour === 12
                    ? "12 PM"
                    : `${hour - 12} PM`}
            </div>
            {weekDays.map((date, index) => {
              const hourEvents = getEventsForDateAndHour(date, hour);
              return (
                <div
                  key={index}
                  className={cn(
                    "p-1 border-l border-border min-h-[50px]",
                    isToday(date) && "bg-primary/5"
                  )}
                >
                  {hourEvents.map((event) => (
                    <EventCard
                      key={event.id}
                      event={event}
                      onClick={() => onEventClick(event)}
                      compact
                    />
                  ))}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
};

// ============================================
// DAY VIEW COMPONENT
// ============================================

const DayView = ({
  currentDate,
  events,
  onEventClick,
  selectedCategories,
}: {
  currentDate: Date;
  events: CalendarEvent[];
  onEventClick: (event: CalendarEvent) => void;
  selectedCategories: Set<string>;
}) => {
  const hours = Array.from({ length: 24 }, (_, i) => i);

  const dayEvents = events.filter(
    (event) =>
      isSameDay(event.start, currentDate) &&
      selectedCategories.has(event.category) &&
      event.status !== "cancelled"
  );

  const allDayEvents = dayEvents.filter((e) => e.allDay);
  const timedEvents = dayEvents.filter((e) => !e.allDay);

  const getEventsForHour = (hour: number) => {
    return timedEvents.filter((event) => event.start.getHours() === hour);
  };

  return (
    <div className="bg-card rounded-card border border-border overflow-hidden shadow-card">
      {/* Header */}
      <div className="p-4 border-b border-border bg-background">
        <div className="flex items-center justify-center gap-3">
          <span
            className={cn(
              "w-12 h-12 flex items-center justify-center rounded-md text-xl sm:text-2xl font-bold",
              isToday(currentDate)
                ? "bg-primary text-primary-foreground"
                : "bg-border text-foreground"
            )}
          >
            {currentDate.getDate()}
          </span>
          <div>
            <p className="font-semibold text-foreground">
              {currentDate.toLocaleDateString("en-US", { weekday: "long" })}
            </p>
            <p className="text-sm text-muted-foreground">
              {currentDate.toLocaleDateString("en-US", { month: "long", year: "numeric" })}
            </p>
          </div>
        </div>
      </div>

      {/* All Day Events */}
      {allDayEvents.length > 0 && (
        <div className="p-3 border-b border-border bg-background/50">
          <p className="text-xs text-muted-foreground mb-2">All Day</p>
          <div className="space-y-2">
            {allDayEvents.map((event) => (
              <EventCard
                key={event.id}
                event={event}
                onClick={() => onEventClick(event)}
              />
            ))}
          </div>
        </div>
      )}

      {/* Time Slots */}
      <div className="max-h-[600px] overflow-y-auto">
        {hours.map((hour) => {
          const hourEvents = getEventsForHour(hour);

          return (
            <div
              key={hour}
              className="flex border-b border-border min-h-[60px]"
            >
              <div className="w-20 p-3 bg-background text-sm text-muted-foreground text-right flex-shrink-0">
                {hour === 0
                  ? "12 AM"
                  : hour < 12
                    ? `${hour} AM`
                    : hour === 12
                      ? "12 PM"
                      : `${hour - 12} PM`}
              </div>
              <div className="flex-1 p-2 space-y-1">
                {hourEvents.map((event) => (
                  <EventCard
                    key={event.id}
                    event={event}
                    onClick={() => onEventClick(event)}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ============================================
// AGENDA VIEW COMPONENT
// ============================================

const AgendaView = ({
  events,
  onEventClick,
  selectedCategories,
}: {
  events: CalendarEvent[];
  onEventClick: (event: CalendarEvent) => void;
  selectedCategories: Set<string>;
}) => {
  const filteredEvents = events
    .filter(
      (event) =>
        selectedCategories.has(event.category) && event.status !== "cancelled"
    )
    .sort((a, b) => a.start.getTime() - b.start.getTime());

  // Group events by date
  const groupedEvents = filteredEvents.reduce((groups, event) => {
    const dateKey = event.start.toDateString();
    if (!groups[dateKey]) {
      groups[dateKey] = [];
    }
    groups[dateKey].push(event);
    return groups;
  }, {} as { [key: string]: CalendarEvent[] });

  const dateKeys = Object.keys(groupedEvents).sort(
    (a, b) => new Date(a).getTime() - new Date(b).getTime()
  );

  return (
    <div className="bg-card rounded-card border border-border overflow-hidden shadow-card">
      <div className="max-h-[700px] overflow-y-auto">
        {dateKeys.length === 0 ? (
          <div className="p-12 text-center">
            <CalendarIcon size={48} className="text-muted-foreground mx-auto mb-3" />
            <p className="text-muted-foreground font-medium">No events to display</p>
            <p className="text-muted-foreground text-sm">Try adjusting your filters</p>
          </div>
        ) : (
          dateKeys.map((dateKey) => {
            const date = new Date(dateKey);
            const dayEvents = groupedEvents[dateKey];

            return (
              <div key={dateKey} className="border-b border-border last:border-0">
                {/* Date Header */}
                <div
                  className={cn(
                    "sticky top-0 px-4 py-3 bg-background border-b border-border",
                    isToday(date) && "bg-primary/10"
                  )}
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={cn(
                        "w-10 h-10 flex items-center justify-center rounded-md font-bold",
                        isToday(date)
                          ? "bg-primary text-primary-foreground"
                          : "bg-card text-foreground border border-border"
                      )}
                    >
                      {date.getDate()}
                    </span>
                    <div>
                      <p
                        className={cn(
                          "font-semibold",
                          isToday(date) ? "text-primary" : "text-foreground"
                        )}
                      >
                        {isToday(date)
                          ? "Today"
                          : date.toLocaleDateString("en-US", { weekday: "long" })}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {date.toLocaleDateString("en-US", {
                          month: "long",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </p>
                    </div>
                    <span className="ml-auto text-sm text-muted-foreground">
                      {dayEvents.length} event{dayEvents.length !== 1 && "s"}
                    </span>
                  </div>
                </div>

                {/* Events List */}
                <div className="p-4 space-y-3">
                  {dayEvents.map((event) => {
                    const categoryInfo = getCategoryInfo(event.category);
                    const CategoryIcon = categoryInfo.icon;

                    return (
                      <motion.div
                        key={event.id}
                        whileHover={{ x: 4 }}
                        onClick={() => onEventClick(event)}
                        className="flex items-start gap-4 p-4 rounded-md hover:bg-background cursor-pointer transition-colors group"
                      >
                        {/* Time */}
                        <div className="w-20 flex-shrink-0 text-right">
                          {event.allDay ? (
                            <span className="text-sm text-muted-foreground">All Day</span>
                          ) : (
                            <>
                              <p className="text-sm font-medium text-foreground">
                                {formatTime(event.start)}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                {formatTime(event.end)}
                              </p>
                            </>
                          )}
                        </div>

                        {/* Color Bar */}
                        <div
                          className="w-1 h-full min-h-[60px] rounded-full flex-shrink-0"
                          style={{ backgroundColor: event.color }}
                        />

                        {/* Content */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between">
                            <div>
                              <h4 className="font-semibold text-foreground group-hover:text-primary transition-colors">
                                {event.title}
                              </h4>
                              {event.description && (
                                <p className="text-sm text-muted-foreground mt-1 line-clamp-2">
                                  {event.description}
                                </p>
                              )}
                            </div>
                            {event.priority === "high" && (
                              <span className="px-2 py-1 bg-destructive text-destructive text-xs font-medium rounded-md">
                                High Priority
                              </span>
                            )}
                          </div>

                          {/* Meta */}
                          <div className="flex items-center flex-wrap gap-3 mt-3">
                            {event.location && (
                              <div className="flex items-center gap-1 text-sm text-muted-foreground">
                                <MapPin size={14} />
                                <span>{event.location}</span>
                              </div>
                            )}
                            {event.meetingLink && (
                              <div className="flex items-center gap-1 text-sm text-info">
                                <Video size={14} />
                                <span>Video Call</span>
                              </div>
                            )}
                            {!event.allDay && (
                              <div className="flex items-center gap-1 text-sm text-muted-foreground">
                                <Clock size={14} />
                                <span>{getEventDuration(event.start, event.end)}</span>
                              </div>
                            )}
                          </div>

                          {/* Attendees */}
                          {event.attendees && event.attendees.length > 0 && (
                            <div className="flex items-center gap-2 mt-3">
                              <div className="flex -space-x-2">
                                {event.attendees.slice(0, 5).map((attendee) => (
                                  <Avatar
                                    key={attendee.id}
                                    className="h-6 w-6 border-2 border-card"
                                  >
                                    <AvatarImage src={attendee.avatar} />
                                    <AvatarFallback className="text-xs bg-border">
                                      {getInitials(attendee.name)}
                                    </AvatarFallback>
                                  </Avatar>
                                ))}
                              </div>
                              {event.attendees.length > 5 && (
                                <span className="text-xs text-muted-foreground">
                                  +{event.attendees.length - 5} more
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Category Icon */}
                        <div
                          className="w-10 h-10 rounded-md flex items-center justify-center flex-shrink-0"
                          style={{ backgroundColor: `${event.color}15` }}
                        >
                          <CategoryIcon size={18} style={{ color: event.color }} />
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

// ============================================
// EVENT FORM DIALOG
// ============================================

const EventFormDialog = ({
  isOpen,
  onClose,
  event,
  selectedDate,
  onSubmit,
  meetingOnly = false,
}: {
  isOpen: boolean;
  onClose: () => void;
  event: CalendarEvent | null;
  selectedDate: Date;
  onSubmit: (data: Partial<CalendarEvent>) => void;
  meetingOnly?: boolean;
}) => {
  const [formData, setFormData] = useState({
    title: "",
    description: "",
    startDate: "",
    startTime: "09:00",
    endDate: "",
    endTime: "10:00",
    allDay: false,
    category: meetingOnly ? "meeting" : "work",
    color: meetingOnly ? "hsl(var(--primary))" : "hsl(var(--info))",
    location: "",
    meetingLink: "",
    attending: "Yes" as CalendarEvent["attending"],
    referenceDoctype: "" as CalendarEvent["referenceDoctype"],
    referenceDocname: "",
    priority: "medium" as CalendarEvent["priority"],
    isPrivate: false,
    notes: "",
    leadId: "",
    clientId: "",
  });
  const [selectedAttendees, setSelectedAttendees] = useState<Attendee[]>([]);
  const [teamMembers, setTeamMembers] = useState<Attendee[]>([]);
  const [linkedLeads, setLinkedLeads] = useState<{ id: string; name: string; email: string }[]>([]);
  const [linkedClients, setLinkedClients] = useState<{ id: string; name: string; email: string }[]>([]);
  const [searchAttendee, setSearchAttendee] = useState("");

  // Fetch employees when dialog opens
  useEffect(() => {
    if (isOpen) {
      getEmployees({ limit: 200 })
        .then((employees: any[]) => {
          setTeamMembers(
            employees.map((emp: any) => ({
              id: emp.id,
              name: `${emp.user?.firstName || ""} ${emp.user?.lastName || ""}`.trim() || emp.email || "Employee",
              email: emp.user?.email || emp.email || "",
              avatar: emp.user?.profileImage || undefined,
              status: "pending" as const,
            }))
          );
        })
        .catch(() => setTeamMembers([]));
      getLeads({ limit: 100 })
        .then((leads) => setLinkedLeads(leads.map((lead) => ({
          id: String(lead.id),
          name: `${String(lead.firstName || "")} ${String(lead.lastName || "")}`.trim() || String(lead.email || "Lead"),
          email: String(lead.email || ""),
        }))))
        .catch(() => setLinkedLeads([]));
      getClients({ limit: 100 })
        .then((clients) => setLinkedClients(clients.filter((client) => client.id || client.Id).map((client) => ({
          id: String(client.id || client.Id),
          name: String(client.clientName || client.name || "Client"),
          email: String(client.primaryEmail || ""),
        }))))
        .catch(() => setLinkedClients([]));
    }
  }, [isOpen]);

  useEffect(() => {
    if (event) {
      setFormData({
        title: event.title,
        description: event.description || "",
        startDate: event.start.toISOString().split("T")[0],
        startTime: event.start.toTimeString().slice(0, 5),
        endDate: event.end.toISOString().split("T")[0],
        endTime: event.end.toTimeString().slice(0, 5),
        allDay: event.allDay,
        category: event.category,
        color: event.color,
        location: event.location || "",
        meetingLink: event.meetingLink || "",
        attending: event.attending || "Yes",
        referenceDoctype: event.referenceDoctype || "",
        referenceDocname: event.referenceDocname || "",
        priority: event.priority,
        isPrivate: event.isPrivate,
        notes: event.notes || "",
        leadId: event.leadId || "",
        clientId: event.clientId || "",
      });
      setSelectedAttendees(event.attendees || []);
    } else {
      const dateStr = selectedDate.toISOString().split("T")[0];
      setFormData({
        title: "",
        description: "",
        startDate: dateStr,
        startTime: "09:00",
        endDate: dateStr,
        endTime: "10:00",
        allDay: false,
        category: meetingOnly ? "meeting" : "work",
        color: meetingOnly ? "hsl(var(--primary))" : "hsl(var(--info))",
        location: "",
        meetingLink: "",
        attending: "Yes",
        referenceDoctype: "",
        referenceDocname: "",
        priority: "medium",
        isPrivate: false,
        notes: "",
        leadId: "",
        clientId: "",
      });
      setSelectedAttendees([]);
    }
  }, [event, isOpen, meetingOnly, selectedDate]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const start = new Date(`${formData.startDate}T${formData.startTime}`);
    const end = new Date(`${formData.endDate}T${formData.endTime}`);

    onSubmit({
      title: formData.title,
      description: formData.description,
      start,
      end,
      allDay: formData.allDay,
      category: formData.category,
      color: formData.color,
      location: formData.location,
      meetingLink: formData.meetingLink,
      attending: formData.attending,
      referenceDoctype: formData.referenceDoctype,
      referenceDocname: formData.referenceDocname.trim(),
      priority: formData.priority,
      isPrivate: formData.isPrivate,
      notes: formData.notes,
      attendees: selectedAttendees,
      leadId: formData.leadId,
      clientId: formData.clientId,
      type: meetingOnly || formData.category === "meeting" ? "meeting" : "event",
      status: "scheduled",
    });

    onClose();
  };

  const toggleAttendee = (attendee: Attendee) => {
    setSelectedAttendees((prev) =>
      prev.find((a) => a.id === attendee.id)
        ? prev.filter((a) => a.id !== attendee.id)
        : [...prev, { ...attendee, status: "pending" }]
    );
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[600px] p-0 rounded-md overflow-hidden max-h-[90vh] overflow-y-auto">
        <div className="p-6 border-b border-border bg-brand-surface sticky top-0 bg-card z-10">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-foreground">
              {event ? `Edit ${meetingOnly ? "Meeting" : "Event"}` : `Create ${meetingOnly ? "Meeting" : "Event"}`}
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              {event
                ? `Update ${meetingOnly ? "meeting" : "event"} details`
                : `Add a new ${meetingOnly ? "meeting" : "event"} to your schedule`}
            </DialogDescription>
          </DialogHeader>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* Title */}
          <div className="space-y-2">
            <Label className="text-sm font-medium text-muted-foreground">
              {meetingOnly ? "Meeting" : "Event"} Title <span className="text-destructive">*</span>
            </Label>
            <Input
              value={formData.title}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
              placeholder={`Enter ${meetingOnly ? "meeting" : "event"} title`}
              required
              className="h-11 rounded-md"
            />
          </div>

          {/* Description */}
          <div className="space-y-2">
            <Label className="text-sm font-medium text-muted-foreground">Description</Label>
            <Textarea
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              placeholder="Add event description..."
              rows={2}
              className="rounded-md resize-none"
            />
          </div>

          {/* All Day Toggle */}
          <div className="flex items-center justify-between p-3 bg-background rounded-md">
            <div className="flex items-center gap-3">
              <CalendarDays size={18} className="text-muted-foreground" />
              <span className="font-medium text-foreground">All Day Event</span>
            </div>
            <Switch
              checked={formData.allDay}
              onCheckedChange={(checked) => setFormData({ ...formData, allDay: checked })}
              className="data-[state=checked]:bg-primary"
            />
          </div>

          {/* Date & Time */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label className="text-sm font-medium text-muted-foreground">Start Date</Label>
              <Input
                type="date"
                value={formData.startDate}
                onChange={(e) => setFormData({ ...formData, startDate: e.target.value })}
                className="h-11 rounded-md"
              />
            </div>
            {!formData.allDay && (
              <div className="space-y-2">
                <Label className="text-sm font-medium text-muted-foreground">Start Time</Label>
                <Input
                  type="time"
                  value={formData.startTime}
                  onChange={(e) => setFormData({ ...formData, startTime: e.target.value })}
                  className="h-11 rounded-md"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label className="text-sm font-medium text-muted-foreground">End Date</Label>
              <Input
                type="date"
                value={formData.endDate}
                onChange={(e) => setFormData({ ...formData, endDate: e.target.value })}
                className="h-11 rounded-md"
              />
            </div>
            {!formData.allDay && (
              <div className="space-y-2">
                <Label className="text-sm font-medium text-muted-foreground">End Time</Label>
                <Input
                  type="time"
                  value={formData.endTime}
                  onChange={(e) => setFormData({ ...formData, endTime: e.target.value })}
                  className="h-11 rounded-md"
                />
              </div>
            )}
          </div>

          {/* Category & Color */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label className="text-sm font-medium text-muted-foreground">Category</Label>
              <Select
                value={formData.category}
                onValueChange={(val) => {
                  const cat = eventCategories.find((c) => c.id === val);
                  setFormData({
                    ...formData,
                    category: val,
                    color: cat?.color || formData.color,
                  });
                }}
              >
                <SelectTrigger className="h-11 rounded-md">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-md">
                  {eventCategories.map((cat) => (
                    <SelectItem key={cat.id} value={cat.id} className="rounded-md">
                      <div className="flex items-center gap-2">
                        <cat.icon size={14} style={{ color: cat.color }} />
                        {cat.name}
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label className="text-sm font-medium text-muted-foreground">Color</Label>
              <div className="flex items-center gap-2 h-11">
                {eventColors.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setFormData({ ...formData, color: c.color })}
                    className={cn(
                      "w-7 h-7 rounded-md transition-all",
                      formData.color === c.color && "ring-2 ring-offset-2 ring-primary"
                    )}
                    style={{ backgroundColor: c.color }}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Location */}
          <div className="space-y-2">
            <Label className="text-sm font-medium text-muted-foreground">Location</Label>
            <AddressAutocompleteInput
              value={formData.location}
              onValueChange={(value) => setFormData({ ...formData, location: value })}
              onSelectAddress={(details) =>
                setFormData((prev) => ({
                  ...prev,
                  location: details.formattedAddress || details.addressLine1 || prev.location,
                }))
              }
              placeholder="Add location"
              className="h-11 rounded-md"
              iconClassName="text-muted-foreground"
            />
          </div>

          {/* Meeting Link */}
          <div className="space-y-2">
            <Label className="text-sm font-medium text-muted-foreground">Meeting Link</Label>
            <div className="relative">
              <Video size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={formData.meetingLink}
                onChange={(e) => setFormData({ ...formData, meetingLink: e.target.value })}
                placeholder="https://meet.google.com/..."
                className="h-11 pl-10 rounded-md"
              />
            </div>
          </div>

          {/* CRM Event Fields */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label className="text-sm font-medium text-muted-foreground">Attending</Label>
              <Select
                value={formData.attending || "Yes"}
                onValueChange={(val) => setFormData({ ...formData, attending: val as CalendarEvent["attending"] })}
              >
                <SelectTrigger className="h-11 rounded-md">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-md">
                  <SelectItem value="Yes" className="rounded-md">Yes</SelectItem>
                  <SelectItem value="Maybe" className="rounded-md">Maybe</SelectItem>
                  <SelectItem value="No" className="rounded-md">No</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label className="text-sm font-medium text-muted-foreground">Reference Type</Label>
              <Select
                value={formData.referenceDoctype || "none"}
                onValueChange={(val) => setFormData({ ...formData, referenceDoctype: val === "none" ? "" : val as CalendarEvent["referenceDoctype"] })}
              >
                <SelectTrigger className="h-11 rounded-md">
                  <SelectValue placeholder="Select reference" />
                </SelectTrigger>
                <SelectContent className="rounded-md">
                  <SelectItem value="none" className="rounded-md">No Reference</SelectItem>
                  <SelectItem value="CRM Lead" className="rounded-md">Lead</SelectItem>
                  <SelectItem value="CRM Deal" className="rounded-md">Deal</SelectItem>
                  <SelectItem value="CRM Organization" className="rounded-md">Organization</SelectItem>
                  <SelectItem value="Contact" className="rounded-md">Contact</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2 col-span-2">
              <Label className="text-sm font-medium text-muted-foreground">Reference ID / Name</Label>
              <Input
                value={formData.referenceDocname}
                onChange={(e) => setFormData({ ...formData, referenceDocname: e.target.value })}
                placeholder="Linked record id or name"
                className="h-11 rounded-md"
              />
            </div>
          </div>

          {/* Priority */}
          <div className="space-y-2">
            <Label className="text-sm font-medium text-muted-foreground">Priority</Label>
            <Select
              value={formData.priority}
              onValueChange={(val) => setFormData({ ...formData, priority: val as CalendarEvent["priority"] })}
            >
              <SelectTrigger className="h-11 rounded-md">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="rounded-md">
                <SelectItem value="low" className="rounded-md">
                  <div className="flex items-center gap-2">
                    <Circle size={12} className="text-success fill-success" />
                    Low
                  </div>
                </SelectItem>
                <SelectItem value="medium" className="rounded-md">
                  <div className="flex items-center gap-2">
                    <Circle size={12} className="text-warning fill-warning" />
                    Medium
                  </div>
                </SelectItem>
                <SelectItem value="high" className="rounded-md">
                  <div className="flex items-center gap-2">
                    <Circle size={12} className="text-destructive fill-destructive" />
                    High
                  </div>
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Linked lead</Label>
              <Select value={formData.leadId || "none"} onValueChange={(leadId) => setFormData({ ...formData, leadId: leadId === "none" ? "" : leadId })}>
                <SelectTrigger><SelectValue placeholder="No lead" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No lead</SelectItem>
                  {linkedLeads.filter((lead) => lead.email).map((lead) => <SelectItem key={lead.id} value={lead.id}>{lead.name} · {lead.email}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Linked customer</Label>
              <Select value={formData.clientId || "none"} onValueChange={(clientId) => setFormData({ ...formData, clientId: clientId === "none" ? "" : clientId })}>
                <SelectTrigger><SelectValue placeholder="No customer" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No customer</SelectItem>
                  {linkedClients.filter((client) => client.email).map((client) => <SelectItem key={client.id} value={client.id}>{client.name} · {client.email}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Attendees */}
          <div className="space-y-2">
            <Label className="text-sm font-medium text-muted-foreground">Team attendees</Label>
            <p className="text-xs text-muted-foreground">Confirmation emails go to you, selected teammates, and linked leads or customers.</p>
            <div className="border border-border rounded-md p-3">
              {/* Selected Attendees */}
              {selectedAttendees.length > 0 && (
                <div className="flex flex-wrap gap-2 mb-3">
                  {selectedAttendees.map((attendee) => (
                    <div
                      key={attendee.id}
                      className="flex items-center gap-2 px-2 py-1 bg-primary/10 rounded-md"
                    >
                      <Avatar className="h-5 w-5">
                        <AvatarImage src={attendee.avatar} />
                        <AvatarFallback className="text-xs">
                          {getInitials(attendee.name)}
                        </AvatarFallback>
                      </Avatar>
                      <span className="text-sm text-foreground">{attendee.name}</span>
                      <button
                        type="button"
                        onClick={() => toggleAttendee(attendee)}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Available Attendees */}
              <div className="mb-2">
                <Input
                  placeholder="Search team members..."
                  value={searchAttendee}
                  onChange={(e) => setSearchAttendee(e.target.value)}
                  className="h-9 rounded-md text-sm"
                />
              </div>
              <div className="space-y-1 max-h-[150px] overflow-y-auto">
                {teamMembers
                  .filter((m) => !selectedAttendees.find((a) => a.id === m.id))
                  .filter((m) => !searchAttendee || m.name.toLowerCase().includes(searchAttendee.toLowerCase()) || m.email.toLowerCase().includes(searchAttendee.toLowerCase()))
                  .map((member) => (
                    <button
                      key={member.id}
                      type="button"
                      onClick={() => toggleAttendee(member)}
                      className="w-full flex items-center gap-3 p-2 rounded-md hover:bg-background transition-colors"
                    >
                      <Avatar className="h-8 w-8">
                        <AvatarImage src={member.avatar} />
                        <AvatarFallback className="text-xs">
                          {getInitials(member.name)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex-1 text-left">
                        <p className="text-sm font-medium text-foreground">{member.name}</p>
                        <p className="text-xs text-muted-foreground">{member.email}</p>
                      </div>
                      <Plus size={16} className="text-muted-foreground" />
                    </button>
                  ))}
                {teamMembers.filter((m) => !selectedAttendees.find((a) => a.id === m.id)).length === 0 && (
                  <p className="text-xs text-muted-foreground text-center py-3">No more team members to add</p>
                )}
              </div>
            </div>
          </div>

          {/* Private Event */}
          <div className="flex items-center justify-between p-3 bg-background rounded-md">
            <div className="flex items-center gap-3">
              <Bell size={18} className="text-muted-foreground" />
              <div>
                <span className="font-medium text-foreground">Private Event</span>
                <p className="text-xs text-muted-foreground">Only you can see this event</p>
              </div>
            </div>
            <Switch
              checked={formData.isPrivate}
              onCheckedChange={(checked) => setFormData({ ...formData, isPrivate: checked })}
              className="data-[state=checked]:bg-primary"
            />
          </div>

          {/* Notes */}
          <div className="space-y-2">
            <Label className="text-sm font-medium text-muted-foreground">Notes</Label>
            <Textarea
              value={formData.notes}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
              placeholder="Add any additional notes..."
              rows={2}
              className="rounded-md resize-none"
            />
          </div>

          <DialogFooter className="pt-4 gap-3">
            <Button type="button" variant="outline" onClick={onClose} className="rounded-md">
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!formData.title}
              className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md"
            >
              {event ? (
                <>
                  <Check size={16} className="mr-2" /> Update {meetingOnly ? "Meeting" : "Event"}
                </>
              ) : (
                <>
                  <Plus size={16} className="mr-2" /> Create {meetingOnly ? "Meeting" : "Event"}
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

// ============================================
// EVENT DETAILS DIALOG
// ============================================

const EventDetailsDialog = ({
  isOpen,
  onClose,
  event,
  onEdit,
  onDelete,
  canEdit,
  canDelete,
  entityLabel = "Event",
}: {
  isOpen: boolean;
  onClose: () => void;
  event: CalendarEvent | null;
  onEdit: () => void;
  onDelete: () => void;
  canEdit: boolean;
  canDelete: boolean;
  entityLabel?: "Event" | "Meeting";
}) => {
  if (!event) return null;

  const categoryInfo = getCategoryInfo(event.category);
  const CategoryIcon = categoryInfo.icon;

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[500px] p-0 rounded-md overflow-hidden">
        {/* Header with Color */}
        <div
          className="p-6 text-foreground"
          style={{ backgroundColor: event.color }}
        >
          <div className="flex items-start justify-between">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-md bg-white/20 flex items-center justify-center">
                <CategoryIcon size={24} className="text-foreground" />
              </div>
              <div>
                <h2 className="text-xl font-bold">{event.title}</h2>
                <p className="text-foreground/80 capitalize">{event.category}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {event.priority === "high" && (
                <span className="px-2 py-1 bg-white/20 rounded-md text-xs font-medium">
                  High Priority
                </span>
              )}
              {event.isPrivate && (
                <span className="px-2 py-1 bg-white/20 rounded-md text-xs font-medium">
                  Private
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="p-6 space-y-5">
          {/* Date & Time */}
          <div className="flex items-start gap-4">
            <div className="w-10 h-10 rounded-md bg-subtle flex items-center justify-center">
              <Clock size={18} className="text-muted-foreground" />
            </div>
            <div>
              <p className="font-medium text-foreground">
                {formatDate(event.start)}
              </p>
              {event.allDay ? (
                <p className="text-sm text-muted-foreground">All Day</p>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {formatTime(event.start)} - {formatTime(event.end)} ({getEventDuration(event.start, event.end)})
                </p>
              )}
              {event.recurrence && (
                <div className="flex items-center gap-1 text-sm text-primary mt-1">
                  <Repeat size={14} />
                  <span className="capitalize">
                    Repeats {event.recurrence.frequency}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Location */}
          {event.location && (
            <div className="flex items-start gap-4">
              <div className="w-10 h-10 rounded-md bg-subtle flex items-center justify-center">
                <MapPin size={18} className="text-muted-foreground" />
              </div>
              <div>
                <p className="font-medium text-foreground">Location</p>
                <p className="text-sm text-muted-foreground">{event.location}</p>
              </div>
            </div>
          )}

          {/* Meeting Link */}
          {event.meetingLink && (
            <div className="flex items-start gap-4">
              <div className="w-10 h-10 rounded-md bg-info flex items-center justify-center">
                <Video size={18} className="text-info" />
              </div>
              <div className="flex-1">
                <p className="font-medium text-foreground">Meeting Link</p>
                <a
                  href={event.meetingLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm text-info hover:underline flex items-center gap-1"
                >
                  Join Meeting <ExternalLink size={12} />
                </a>
              </div>
              <Button
                size="sm"
                className="bg-primary hover:bg-primary text-primary-foreground rounded-md"
              >
                <Video size={14} className="mr-1" />
                Join
              </Button>
            </div>
          )}

          {/* Description */}
          {event.description && (
            <div className="flex items-start gap-4">
              <div className="w-10 h-10 rounded-md bg-subtle flex items-center justify-center">
                <AlertCircle size={18} className="text-muted-foreground" />
              </div>
              <div>
                <p className="font-medium text-foreground">Description</p>
                <p className="text-sm text-muted-foreground">{event.description}</p>
              </div>
            </div>
          )}

          {/* Attendees */}
          {event.attendees && event.attendees.length > 0 && (
            <div className="flex items-start gap-4">
              <div className="w-10 h-10 rounded-md bg-subtle flex items-center justify-center">
                <Users size={18} className="text-muted-foreground" />
              </div>
              <div className="flex-1">
                <p className="font-medium text-foreground mb-2">
                  Attendees ({event.attendees.length})
                </p>
                <div className="space-y-2">
                  {event.attendees.map((attendee) => (
                    <div key={attendee.id} className="flex items-center gap-3">
                      <Avatar className="h-8 w-8">
                        <AvatarImage src={attendee.avatar} />
                        <AvatarFallback className="text-xs bg-border">
                          {getInitials(attendee.name)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex-1">
                        <p className="text-sm font-medium text-foreground">
                          {attendee.name}
                        </p>
                        <p className="text-xs text-muted-foreground">{attendee.email}</p>
                      </div>
                      <span
                        className={cn(
                          "px-2 py-0.5 rounded-full text-xs font-medium capitalize",
                          attendee.status === "accepted" && "bg-success text-success",
                          attendee.status === "pending" && "bg-warning text-warning",
                          attendee.status === "declined" && "bg-destructive text-destructive",
                          attendee.status === "tentative" && "bg-info text-primary"
                        )}
                      >
                        {attendee.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Notes */}
          {event.notes && (
            <div className="p-4 bg-background rounded-md">
              <p className="text-xs text-muted-foreground mb-1">Notes</p>
              <p className="text-sm text-muted-foreground">{event.notes}</p>
            </div>
          )}

          {/* Created By */}
          <div className="pt-4 border-t border-border">
            <p className="text-xs text-muted-foreground">
              Created by {event.createdBy}
            </p>
          </div>
        </div>

        {(canEdit || canDelete) && (
          <DialogFooter className="p-6 pt-0 gap-3 border-t border-border">
            {canDelete && (
              <Button
                variant="outline"
                onClick={onDelete}
                className="rounded-md text-destructive border-destructive hover:bg-destructive"
              >
                <Trash2 size={16} className="mr-2" />
                Delete
              </Button>
            )}
            {canEdit && (
              <Button
                onClick={onEdit}
                className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md"
              >
                <Pencil size={16} className="mr-2" />
                Edit {entityLabel}
              </Button>
            )}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
};

// ============================================
// CALENDAR SKELETON LOADER
// ============================================

const CalendarSkeleton = () => (
  <div className="animate-pulse space-y-5">
    {/* AI Bar Skeleton */}
    <div className="bg-card rounded-card border border-border p-5">
      <div className="h-4 w-40 bg-border rounded mb-4" />
      <div className="grid grid-cols-6 gap-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="space-y-2">
            <div className="h-3 w-16 bg-sunken rounded" />
            <div className="h-6 w-10 bg-border rounded" />
          </div>
        ))}
      </div>
    </div>
    {/* Grid Skeleton */}
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
      <div className="lg:col-span-3 bg-card rounded-card border border-border overflow-hidden shadow-card">
        {/* Day headers */}
        <div className="grid grid-cols-7 border-b border-border bg-background">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="px-4 py-3 flex justify-center"><div className="h-4 w-16 bg-border rounded" /></div>
          ))}
        </div>
        {/* Calendar cells */}
        <div className="grid grid-cols-7">
          {Array.from({ length: 35 }).map((_, i) => (
            <div key={i} className="min-h-[100px] p-3 border-b border-r border-border">
              <div className="h-5 w-5 bg-border rounded-full mb-2" />
              {i % 4 === 0 && <div className="h-3 w-full bg-sunken rounded mb-1" />}
              {i % 7 === 2 && <div className="h-3 w-3/4 bg-sunken rounded" />}
            </div>
          ))}
        </div>
      </div>
      {/* Sidebar skeleton */}
      <div className="space-y-5">
        <div className="bg-card rounded-card border border-border p-4 shadow-card">
          <div className="h-4 w-20 bg-border rounded mb-3" />
          <div className="grid grid-cols-2 gap-2.5">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="p-3 bg-subtle rounded-lg">
                <div className="h-6 w-8 bg-border rounded mx-auto mb-1" />
                <div className="h-3 w-12 bg-sunken rounded mx-auto" />
              </div>
            ))}
          </div>
        </div>
        <div className="bg-card rounded-card border border-border p-4 shadow-card">
          <div className="h-4 w-32 bg-border rounded mb-3" />
          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: 35 }).map((_, i) => (
              <div key={i} className="h-8 w-8 bg-subtle rounded-full" />
            ))}
          </div>
        </div>
      </div>
    </div>
  </div>
);

// ============================================
// MAIN CALENDAR PAGE COMPONENT
// ============================================
const CalendarPage = () => {
  const { toast } = useToast();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const isMeetingsPage = location.pathname === "/meetings";
  const apiSurface: CalendarApiSurface = isMeetingsPage ? "meetings" : "calendar";
  const permissionModule = isMeetingsPage ? "meetings" : "calendar";
  const entityLabel: "Meeting" | "Event" = isMeetingsPage ? "Meeting" : "Event";
  const canCreate = useCanPerformAction(permissionModule, "create");
  const canUpdate = useCanPerformAction(permissionModule, "update");
  const canDelete = useCanPerformAction(permissionModule, "delete");

  // State
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [viewMode, setViewMode] = useState<"month" | "week" | "day" | "agenda">("month");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [selectedCategories, setSelectedCategories] = useState<Set<string>>(
    new Set(eventCategories.map((c) => c.id))
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [dismissedAlerts, setDismissedAlerts] = useState<string[]>([]);

  // Dialog states
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [isDeleteAlertOpen, setIsDeleteAlertOpen] = useState(false);
  const [currentEvent, setCurrentEvent] = useState<CalendarEvent | null>(null);
  const fetchRequestIdRef = React.useRef(0);

  // Helper: map API response to frontend CalendarEvent type
  const mapApiEvent = React.useCallback((e: any): CalendarEvent => ({
    id: e.id,
    title: e.title,
    description: e.description || '',
    start: new Date(e.startTime),
    end: new Date(e.endTime),
    allDay: e.isAllDay || false,
    type: fromBackendEventType(e.eventType, e.category),
    category: e.category || 'work',
    color: e.color || 'hsl(var(--info))',
    location: e.location || undefined,
    meetingLink: e.meetingLink || undefined,
    attending: e.attending || "Yes",
    referenceDoctype: e.referenceDoctype || "",
    referenceDocname: e.referenceDocname || "",
    attendees: e.attendees?.map((a: any) => ({
      id: a.employeeId || a.id,
      name: a.employee
        ? `${a.employee.user?.firstName || ''} ${a.employee.user?.lastName || ''}`.trim() || 'Unknown'
        : a.name || 'Unknown',
      email: a.employee?.user?.email || a.email || '',
      avatar: a.employee?.user?.avatar || a.avatar || undefined,
      status: a.status || 'pending',
    })) || [],
    status: 'scheduled',
    priority: (e.priority?.toLowerCase() || 'medium') as CalendarEvent['priority'],
    createdBy: e.createdBy ? `${e.createdBy.firstName} ${e.createdBy.lastName}` : 'System',
    isPrivate: e.isPrivate || false,
    notes: e.notes || undefined,
    leadId: e.leadId || undefined,
    clientId: e.clientId || undefined,
  }), []);

  // Fetch events from calendar API
  const fetchCalendarEvents = React.useCallback(async () => {
    const requestId = ++fetchRequestIdRef.current;
    try {
      setIsLoading(true);
      const data = await getCalendarEvents({ limit: 200 }, apiSurface) as any[];
      if (requestId !== fetchRequestIdRef.current) return;
      const calendarEvents: CalendarEvent[] = data.map(mapApiEvent);
      setEvents(calendarEvents);
    } catch (error) {
      if (requestId !== fetchRequestIdRef.current) return;
      console.error('Failed to fetch calendar events:', error);
      setEvents([]);
    } finally {
      if (requestId === fetchRequestIdRef.current) {
        setIsLoading(false);
      }
    }
  }, [apiSurface, mapApiEvent]);

  useEffect(() => {
    setEvents([]);
    setCurrentEvent(null);
    setIsFormOpen(false);
    setIsDetailsOpen(false);
    setIsDeleteAlertOpen(false);
    fetchCalendarEvents();
    return () => {
      fetchRequestIdRef.current += 1;
    };
  }, [apiSurface, fetchCalendarEvents]);

  const linkedEventId = searchParams.get("event") || searchParams.get("bookingId");
  useEffect(() => {
    if (!linkedEventId || isLoading || (isDetailsOpen && currentEvent?.id === linkedEventId)) return;

    const loadedEvent = events.find((event) => event.id === linkedEventId || event.referenceDocname === linkedEventId);
    if (loadedEvent) {
      setCurrentEvent(loadedEvent);
      setCurrentDate(loadedEvent.start);
      setIsDetailsOpen(true);
      return;
    }

    let cancelled = false;
    getCalendarEventById(linkedEventId, apiSurface)
      .then((event) => {
        if (cancelled) return;
        const mapped = mapApiEvent(event);
        setEvents((current) => [mapped, ...current.filter((item) => item.id !== mapped.id)]);
        setCurrentEvent(mapped);
        setCurrentDate(mapped.start);
        setIsDetailsOpen(true);
      })
      .catch((error: any) => {
        if (cancelled) return;
        toast({
          title: "Calendar event not found",
          description: error?.response?.data?.message || "The linked event is unavailable or you do not have access.",
          variant: "destructive",
        });
        const next = new URLSearchParams(searchParams);
        next.delete("event");
        next.delete("bookingId");
        setSearchParams(next, { replace: true });
      });

    return () => { cancelled = true; };
  }, [apiSurface, currentEvent?.id, events, isDetailsOpen, isLoading, linkedEventId, mapApiEvent, searchParams, setSearchParams, toast]);

  useEffect(() => {
    const formActionAllowed = currentEvent ? canUpdate : canCreate;
    if (isFormOpen && !formActionAllowed) {
      setIsFormOpen(false);
    }
    if (isDeleteAlertOpen && !canDelete) {
      setIsDeleteAlertOpen(false);
    }
  }, [canCreate, canDelete, canUpdate, currentEvent, isDeleteAlertOpen, isFormOpen]);

  // Navigation
  const navigatePrevious = () => {
    const newDate = new Date(currentDate);
    if (viewMode === "month") newDate.setMonth(newDate.getMonth() - 1);
    else if (viewMode === "week") newDate.setDate(newDate.getDate() - 7);
    else if (viewMode === "day") newDate.setDate(newDate.getDate() - 1);
    setCurrentDate(newDate);
  };

  const navigateNext = () => {
    const newDate = new Date(currentDate);
    if (viewMode === "month") newDate.setMonth(newDate.getMonth() + 1);
    else if (viewMode === "week") newDate.setDate(newDate.getDate() + 7);
    else if (viewMode === "day") newDate.setDate(newDate.getDate() + 1);
    setCurrentDate(newDate);
  };

  const goToToday = () => {
    setCurrentDate(new Date());
    setSelectedDate(new Date());
  };

  // Get current period title
  const getPeriodTitle = () => {
    if (viewMode === "month") {
      return currentDate.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    } else if (viewMode === "week") {
      const startOfWeek = new Date(currentDate);
      startOfWeek.setDate(currentDate.getDate() - currentDate.getDay());
      const endOfWeek = new Date(startOfWeek);
      endOfWeek.setDate(startOfWeek.getDate() + 6);
      return `${formatShortDate(startOfWeek)} - ${formatShortDate(endOfWeek)}, ${currentDate.getFullYear()}`;
    } else if (viewMode === "day") {
      return formatDate(currentDate);
    }
    return "Agenda";
  };

  // Category toggle
  const toggleCategory = (categoryId: string) => {
    setSelectedCategories((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(categoryId)) newSet.delete(categoryId);
      else newSet.add(categoryId);
      return newSet;
    });
  };

  // Event handlers
  const handleDateClick = (date: Date) => {
    setSelectedDate(date);
    if (viewMode === "month") { setCurrentDate(date); setViewMode("day"); }
  };

  const handleEventClick = (event: CalendarEvent) => {
    setCurrentEvent(event);
    setIsDetailsOpen(true);
  };

  const openCreateEvent = (date: Date = selectedDate) => {
    if (!canCreate) return;
    setSelectedDate(date);
    setCurrentEvent(null);
    setIsFormOpen(true);
  };

  const openEditEvent = () => {
    if (!canUpdate || !currentEvent) return;
    setIsDetailsOpen(false);
    setIsFormOpen(true);
  };

  const openDeleteEvent = () => {
    if (!canDelete || !currentEvent) return;
    setIsDeleteAlertOpen(true);
  };

  const handleAddEvent = async (data: Partial<CalendarEvent>) => {
    if (!canCreate) return;
    try {
      const payload = {
        title: data.title!,
        description: data.description || null,
        startTime: data.start!.toISOString(),
        endTime: data.end!.toISOString(),
        isAllDay: data.allDay || false,
        eventType: isMeetingsPage ? "MEETING" : toBackendEventType(data),
        category: data.category || 'work',
        color: data.color || 'hsl(var(--info))',
        location: data.location || null,
        meetingLink: data.meetingLink || null,
        priority: (data.priority || 'medium').toUpperCase(),
        isPrivate: data.isPrivate || false,
        notes: data.notes || null,
        attending: data.attending || "Yes",
        referenceDoctype: data.referenceDoctype || null,
        referenceDocname: data.referenceDocname || null,
        attendeeIds: data.attendees?.map((a) => a.id) || [],
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        leadId: data.leadId || null,
        clientId: data.clientId || null,
      };
      const created = await createCalendarEvent(payload, apiSurface) as any;
      if (created) setEvents((prev) => [...prev, mapApiEvent(created)]);
      const delivery = created?.mailDelivery;
      toast({
        title: delivery?.failed ? "Event Created — Email Issue" : "Event Created",
        description: delivery?.failed
          ? `${data.title} was saved, but ${delivery.failed} email${delivery.failed === 1 ? "" : "s"} could not be sent.`
          : delivery?.attempted === 0
            ? `${data.title} was saved. No email recipients were available.`
            : `${data.title} was saved and ${delivery?.sent || 0} invitation${delivery?.sent === 1 ? "" : "s"} sent.`,
        variant: delivery?.failed ? "destructive" : "default",
      });
    } catch (error: any) {
      console.error('Failed to create event:', error);
      toast({ title: "Error", description: error?.response?.data?.message || "Failed to create event.", variant: "destructive" });
    }
  };

  const handleEditEvent = async (data: Partial<CalendarEvent>) => {
    if (!currentEvent || !canUpdate) return;
    try {
      const payload: any = {};
      if (data.title !== undefined) payload.title = data.title;
      if (data.description !== undefined) payload.description = data.description || null;
      if (data.start) payload.startTime = data.start.toISOString();
      if (data.end) payload.endTime = data.end.toISOString();
      payload.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      if (data.allDay !== undefined) payload.isAllDay = data.allDay;
      if (data.category !== undefined) payload.category = data.category;
      if (data.color !== undefined) payload.color = data.color;
      if (data.location !== undefined) payload.location = data.location || null;
      if (data.meetingLink !== undefined) payload.meetingLink = data.meetingLink || null;
      if (data.priority !== undefined) payload.priority = data.priority.toUpperCase();
      if (data.isPrivate !== undefined) payload.isPrivate = data.isPrivate;
      if (data.notes !== undefined) payload.notes = data.notes || null;
      if (data.attending !== undefined) payload.attending = data.attending || "Yes";
      if (data.referenceDoctype !== undefined) payload.referenceDoctype = data.referenceDoctype || null;
      if (data.referenceDocname !== undefined) payload.referenceDocname = data.referenceDocname || null;
      if (isMeetingsPage) payload.eventType = "MEETING";
      else if (data.type || data.category) payload.eventType = toBackendEventType({ ...currentEvent, ...data });
      if (data.attendees) payload.attendeeIds = data.attendees.map((a) => a.id);
      if (data.leadId !== undefined) payload.leadId = data.leadId || null;
      if (data.clientId !== undefined) payload.clientId = data.clientId || null;

      const updated = await updateCalendarEvent(currentEvent.id, payload, apiSurface) as any;
      if (updated) setEvents((prev) => prev.map((e) => (e.id === currentEvent.id ? mapApiEvent(updated) : e)));
      const delivery = updated?.mailDelivery;
      toast({
        title: delivery?.failed ? "Event Updated — Email Issue" : "Event Updated",
        description: delivery?.failed
          ? `The event was saved, but ${delivery.failed} email${delivery.failed === 1 ? "" : "s"} could not be sent.`
          : delivery?.sent ? `The event was saved and ${delivery.sent} update email${delivery.sent === 1 ? "" : "s"} sent.` : "The event has been updated.",
        variant: delivery?.failed ? "destructive" : "default",
      });
    } catch (error: any) {
      console.error('Failed to update event:', error);
      toast({ title: "Error", description: error?.response?.data?.message || "Failed to update event.", variant: "destructive" });
    }
  };

  const handleDeleteEvent = async () => {
    if (!currentEvent || !canDelete) return;
    try {
      await deleteCalendarEvent(currentEvent.id, apiSurface);
      setEvents((prev) => prev.filter((e) => e.id !== currentEvent.id));
      setIsDeleteAlertOpen(false);
      setIsDetailsOpen(false);
      setCurrentEvent(null);
      toast({ title: "Event Deleted", description: "The event has been removed from your calendar.", variant: "destructive" });
    } catch (error: any) {
      console.error('Failed to delete event:', error);
      toast({ title: "Error", description: error?.response?.data?.message || "Failed to delete event.", variant: "destructive" });
    }
  };

  // Filter events by search
  const filteredEvents = events.filter((event) => {
    if (!searchQuery) return true;
    const query = searchQuery.toLowerCase();
    return event.title.toLowerCase().includes(query) || event.description?.toLowerCase().includes(query) || event.location?.toLowerCase().includes(query);
  });

  // Computed stats
  const now = new Date();
  const todayEvents = events.filter((e) => isSameDay(e.start, now) && e.status !== "cancelled");
  const todayCount = todayEvents.length;
  const upcomingEvents = events.filter((e) => e.start > now && e.status !== "cancelled");
  const upcomingCount = upcomingEvents.length;

  const weekStart = new Date(now); weekStart.setDate(now.getDate() - now.getDay());
  const weekEnd = new Date(weekStart); weekEnd.setDate(weekStart.getDate() + 7);
  const thisWeekEvents = events.filter((e) => e.start >= weekStart && e.start < weekEnd && e.status !== "cancelled");
  const thisWeekCount = thisWeekEvents.length;

  const highPriorityCount = events.filter((e) => e.priority === "high" && e.start >= now && e.status !== "cancelled").length;

  const meetingCount = todayEvents.filter((e) => e.type === "meeting" || e.category === "meeting").length;
  const totalMeetingHours = todayEvents.filter((e) => e.type === "meeting" || e.category === "meeting").reduce((sum, e) => sum + (e.end.getTime() - e.start.getTime()) / 3600000, 0);
  const focusHours = Math.max(0, 8 - totalMeetingHours);

  // Detect back-to-back meetings (within 15 min gap)
  const sortedTodayMeetings = todayEvents.filter((e) => e.type === "meeting" || e.category === "meeting").sort((a, b) => a.start.getTime() - b.start.getTime());
  const backToBackCount = sortedTodayMeetings.reduce((count, meeting, i) => {
    if (i === 0) return 0;
    const gap = meeting.start.getTime() - sortedTodayMeetings[i - 1].end.getTime();
    return gap <= 15 * 60 * 1000 ? count + 1 : count;
  }, 0);

  // Pending RSVPs
  const pendingRsvpCount = events.filter((e) => e.start > now && e.attendees?.some((a) => a.status === "pending")).length;

  // Smart scheduling alerts
  type ScheduleAlert = { id: string; type: "warning" | "danger" | "info"; title: string; message: string; };
  const scheduleAlerts: ScheduleAlert[] = [];
  if (backToBackCount > 0) scheduleAlerts.push({ id: "b2b", type: "warning", title: "Back-to-Back Meetings", message: `${backToBackCount} consecutive meetings today with no break` });
  if (totalMeetingHours > 5) scheduleAlerts.push({ id: "overload", type: "danger", title: "Meeting Overload", message: `${totalMeetingHours.toFixed(1)}h of meetings — consider declining non-essential ones` });
  if (pendingRsvpCount > 0) scheduleAlerts.push({ id: "rsvp", type: "info", title: "Pending RSVPs", message: `${pendingRsvpCount} event${pendingRsvpCount > 1 ? 's' : ''} awaiting attendee responses` });
  if (highPriorityCount > 0) scheduleAlerts.push({ id: "highpri", type: "warning", title: "High Priority", message: `${highPriorityCount} high-priority event${highPriorityCount > 1 ? 's' : ''} coming up` });
  const visibleAlerts = scheduleAlerts.filter((a) => !dismissedAlerts.includes(a.id));

  // Next free slot (simplified: first 1h gap in today's schedule after now)
  const getNextFreeSlot = (): string => {
    const currentHour = now.getHours();
    const sortedToday = todayEvents.sort((a, b) => a.start.getTime() - b.start.getTime());
    for (let h = Math.max(currentHour, 9); h < 17; h++) {
      const slotStart = new Date(now); slotStart.setHours(h, 0, 0, 0);
      const slotEnd = new Date(now); slotEnd.setHours(h + 1, 0, 0, 0);
      const hasConflict = sortedToday.some((e) => e.start < slotEnd && e.end > slotStart);
      if (!hasConflict) return `${h > 12 ? h - 12 : h}:00 ${h >= 12 ? 'PM' : 'AM'}`;
    }
    return "Tomorrow 9:00 AM";
  };

  // AI scheduling suggestions
  const aiSuggestions: { icon: LucideIcon; text: string; action: string }[] = [];
  if (focusHours < 2) aiSuggestions.push({ icon: Target, text: "Low focus time today. Block a deep work slot.", action: "Block Time" });
  if (meetingCount > 4) aiSuggestions.push({ icon: Coffee, text: "Heavy meeting day. Schedule a coffee break.", action: "Add Break" });
  if (pendingRsvpCount > 2) aiSuggestions.push({ icon: Users, text: `${pendingRsvpCount} events need RSVPs. Send reminders.`, action: "Remind" });
  if (thisWeekCount === 0) aiSuggestions.push({ icon: CalendarDays, text: "Empty week ahead. Schedule planning sessions.", action: "Plan" });
  if (aiSuggestions.length === 0) aiSuggestions.push({ icon: CheckCircle2, text: "Schedule looks balanced. No action needed.", action: "" });

  return (
    <div className="min-h-full">

      <main className="flex-1">
        {/* Header */}
        <header className="crm-page-header sticky top-0 z-30 mx-4 mt-4 md:mx-5">
          <div>
            <div className="crm-toolbar-row">
              <CrmPageHeaderMeta
                page={isMeetingsPage ? "/meetings" : "/calendar"}
                description={`${getPeriodTitle()} · ${isMeetingsPage ? "Plan, run, and review customer meetings with full activity context." : "Schedule meetings, calls, and follow-ups across your team in one calendar."}`}
              />
              <div className="crm-toolbar-actions">
                <div className="crm-toolbar-actions gap-2">
                  <Button variant="outline" size="icon" className="crm-toolbar-button crm-toolbar-button-secondary crm-toolbar-icon-button" onClick={navigatePrevious}><ChevronLeft size={18} /></Button>
                  <Button variant="outline" size="icon" className="crm-toolbar-button crm-toolbar-button-secondary crm-toolbar-icon-button" onClick={navigateNext}><ChevronRight size={18} /></Button>
                  <Button variant="outline" className="crm-toolbar-button crm-toolbar-button-secondary" onClick={goToToday}>Today</Button>
                </div>
                <div className="crm-toolbar-segment">
                  {(["month", "week", "day", "agenda"] as const).map((mode) => {
                    const icons = { month: LayoutGrid, week: Columns, day: CalendarIcon, agenda: List };
                    const Icon = icons[mode];
                    return (
                      <button
                        key={mode}
                        onClick={() => setViewMode(mode)}
                        data-active={viewMode === mode}
                        className="crm-toolbar-segment-button"
                      >
                        <Icon size={14} />
                        <span className="capitalize">{mode}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="crm-toolbar-search w-full sm:w-56 lg:w-64">
                  <Search size={16} className="crm-toolbar-search-icon z-10" />
                  <Input value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder={`Search ${entityLabel.toLowerCase()}s...`} className="crm-toolbar-search-input" />
                </div>
                {canCreate && (
                  <Button className="crm-toolbar-button crm-toolbar-button-primary" onClick={() => openCreateEvent()}>
                    <Plus size={18} />Add {entityLabel}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </header>

        <div className="p-6 space-y-5 page-enter">

          {/* ===== AI SCHEDULING INTELLIGENCE BAR ===== */}
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="bg-card rounded-lg border-l-[3px] border-l-primary overflow-hidden shadow-card">
            <div className="flex items-center justify-between px-5 pt-3.5 pb-2">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-md bg-primary/8 flex items-center justify-center"><Sparkles size={14} className="text-primary" /></div>
                <span className="text-xs font-semibold text-foreground">AI Schedule Intelligence</span>
                <span className="ai-tag">AI</span>
              </div>
              <span className="text-[10px] text-muted-foreground">Updated just now</span>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 divide-x divide-border">
              <div className="px-4 py-3 border-l-[3px] border-l-info cursor-pointer hover:bg-background transition-all duration-150 rounded-r-md">
                <div className="flex items-center gap-1 mb-1"><CalendarDays size={11} className="text-muted-foreground" /><span className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium">Today</span></div>
                <span className="text-lg font-bold text-foreground" style={{ fontVariantNumeric: 'tabular-nums' }}>{todayCount}</span>
                <span className="text-[10px] text-muted-foreground ml-1">events</span>
              </div>
              <div className="px-4 py-3 border-l-[3px] border-l-primary cursor-pointer hover:bg-background transition-all duration-150 rounded-r-md">
                <div className="flex items-center gap-1 mb-1"><Users size={11} className="text-muted-foreground" /><span className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium">Meetings</span></div>
                <span className="text-lg font-bold text-primary" style={{ fontVariantNumeric: 'tabular-nums' }}>{meetingCount}</span>
                <span className="text-[10px] text-muted-foreground ml-1">({totalMeetingHours.toFixed(1)}h)</span>
              </div>
              <div className="px-4 py-3 border-l-[3px] border-l-success cursor-pointer hover:bg-background transition-all duration-150 rounded-r-md">
                <div className="flex items-center gap-1 mb-1"><Target size={11} className="text-muted-foreground" /><span className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium">Focus Time</span></div>
                <span className={cn("text-lg font-bold", focusHours >= 3 ? "text-success" : focusHours >= 1 ? "text-warning" : "text-destructive")} style={{ fontVariantNumeric: 'tabular-nums' }}>{focusHours.toFixed(1)}h</span>
                <span className="text-[10px] text-muted-foreground ml-1">available</span>
                <div className="mt-1.5 w-full h-1.5 bg-sunken rounded-full overflow-hidden"><div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.min(100, (focusHours / 8) * 100)}%`, backgroundColor: focusHours >= 3 ? 'hsl(var(--success))' : focusHours >= 1 ? 'hsl(var(--warning))' : 'hsl(var(--destructive))' }} /></div>
              </div>
              <div className="px-4 py-3 border-l-[3px] border-l-warning cursor-pointer hover:bg-background transition-all duration-150 rounded-r-md">
                <div className="flex items-center gap-1 mb-1"><CalendarRange size={11} className="text-muted-foreground" /><span className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium">This Week</span></div>
                <span className="text-lg font-bold text-foreground" style={{ fontVariantNumeric: 'tabular-nums' }}>{thisWeekCount}</span>
                <span className="text-[10px] text-muted-foreground ml-1">events</span>
              </div>
              <div className="px-4 py-3 border-l-[3px] border-l-destructive cursor-pointer hover:bg-background transition-all duration-150 rounded-r-md">
                <div className="flex items-center gap-1 mb-1"><AlertCircle size={11} className="text-muted-foreground" /><span className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium">High Priority</span></div>
                <span className={cn("text-lg font-bold", highPriorityCount > 0 ? "text-destructive" : "text-success")} style={{ fontVariantNumeric: 'tabular-nums' }}>{highPriorityCount}</span>
                <span className="text-[10px] text-muted-foreground ml-1">upcoming</span>
              </div>
              <div className="px-4 py-3 border-l-[3px] border-l-primary cursor-pointer hover:bg-background transition-all duration-150 rounded-r-md">
                <div className="flex items-center gap-1 mb-1"><Clock size={11} className="text-muted-foreground" /><span className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium">Next Free</span></div>
                <span className="text-sm font-bold text-primary">{getNextFreeSlot()}</span>
              </div>
            </div>
          </motion.div>

          {/* ===== SMART ALERTS ===== */}
          {visibleAlerts.length > 0 && (
            <div className="space-y-2">
              {visibleAlerts.map((alert) => (
                <motion.div key={alert.id} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} className={cn("flex items-center gap-3 px-4 py-2 rounded-lg border", alert.type === "danger" ? "bg-destructive/5 border-destructive/15" : alert.type === "warning" ? "bg-warning/5 border-warning/15" : "bg-primary/5 border-primary/15")}>
                  <AlertCircle size={14} className={alert.type === "danger" ? "text-destructive" : alert.type === "warning" ? "text-warning" : "text-primary"} />
                  <span className="text-xs font-semibold text-foreground">{alert.title}</span>
                  <span className="text-xs text-muted-foreground flex-1">{alert.message}</span>
                  <button onClick={() => setDismissedAlerts((p) => [...p, alert.id])} className="text-muted-foreground hover:text-muted-foreground"><X size={14} /></button>
                </motion.div>
              ))}
            </div>
          )}

          {/* ===== MAIN GRID ===== */}
          {isLoading ? (
            <CalendarSkeleton />
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-4 gap-4 lg:gap-6">
              {/* Main Calendar View */}
              <div className="col-span-full xl:col-span-3 overflow-x-auto">
                <AnimatePresence mode="wait">
                  {viewMode === "month" && (
                    <motion.div key="month" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }}>
                      <MonthView currentDate={currentDate} events={filteredEvents} onDateClick={handleDateClick} onEventClick={handleEventClick} onAddEvent={canCreate ? openCreateEvent : undefined} selectedCategories={selectedCategories} />
                    </motion.div>
                  )}
                  {viewMode === "week" && (
                    <motion.div key="week" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }}>
                      <WeekView currentDate={currentDate} events={filteredEvents} onEventClick={handleEventClick} selectedCategories={selectedCategories} />
                    </motion.div>
                  )}
                  {viewMode === "day" && (
                    <motion.div key="day" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }}>
                      <DayView currentDate={currentDate} events={filteredEvents} onEventClick={handleEventClick} selectedCategories={selectedCategories} />
                    </motion.div>
                  )}
                  {viewMode === "agenda" && (
                    <motion.div key="agenda" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }}>
                      <AgendaView events={filteredEvents} onEventClick={handleEventClick} selectedCategories={selectedCategories} />
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Sidebar Toggle Button (visible below xl) */}
              <div className="xl:hidden fixed bottom-6 right-6 z-40">
                <button
                  onClick={() => setSidebarOpen(!sidebarOpen)}
                  className="w-12 h-12 rounded-full bg-primary text-primary-foreground shadow-lg hover:bg-brand-active flex items-center justify-center transition-all duration-200 hover:scale-105"
                  aria-label="Toggle sidebar"
                >
                  <PanelRight size={20} />
                </button>
              </div>

              {/* Sidebar Overlay (below xl) */}
              <AnimatePresence>
                {sidebarOpen && (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="xl:hidden fixed inset-0 bg-foreground/30 z-40"
                    onClick={() => setSidebarOpen(false)}
                  />
                )}
              </AnimatePresence>

              {/* Right Sidebar */}
              <div className={cn(
                "col-span-full xl:col-span-1 space-y-5",
                "max-xl:fixed max-xl:right-0 max-xl:top-0 max-xl:bottom-0 max-xl:w-80 max-xl:z-50 max-xl:bg-background max-xl:p-5 max-xl:overflow-y-auto max-xl:shadow-panel",
                "max-xl:transition-transform max-xl:duration-300 max-xl:ease-in-out",
                sidebarOpen ? "max-xl:translate-x-0" : "max-xl:translate-x-full"
              )}>

                {/* Close button (mobile sidebar) */}
                <div className="xl:hidden flex items-center justify-between mb-2">
                  <h3 className="font-semibold text-foreground">Sidebar</h3>
                  <button onClick={() => setSidebarOpen(false)} className="p-1.5 rounded-lg hover:bg-border transition-colors"><X size={18} /></button>
                </div>

                {/* Quick Stats - Enhanced */}
                <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="bg-card rounded-card border border-border p-4 shadow-card">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="font-semibold text-sm text-foreground">Overview</h3>
                    <button onClick={fetchCalendarEvents} className="p-1 rounded hover:bg-subtle text-muted-foreground hover:text-muted-foreground transition-colors"><RefreshCw size={13} /></button>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="p-3 bg-info/8 rounded-lg text-center border-l-4 border-l-info hover:shadow-md hover:scale-[1.02] transition-all duration-150 cursor-pointer">
                      <p className="text-xl font-bold text-info cursor-pointer hover:underline" style={{ fontVariantNumeric: 'tabular-nums' }}>{todayCount}</p>
                      <p className="text-[10px] text-muted-foreground font-medium">Today</p>
                    </div>
                    <div className="p-3 bg-primary/8 rounded-lg text-center border-l-4 border-l-primary hover:shadow-md hover:scale-[1.02] transition-all duration-150 cursor-pointer">
                      <p className="text-xl font-bold text-primary cursor-pointer hover:underline" style={{ fontVariantNumeric: 'tabular-nums' }}>{thisWeekCount}</p>
                      <p className="text-[10px] text-muted-foreground font-medium">This Week</p>
                    </div>
                    <div className="p-3 bg-warning/8 rounded-lg text-center border-l-4 border-l-warning hover:shadow-md hover:scale-[1.02] transition-all duration-150 cursor-pointer">
                      <p className="text-xl font-bold text-warning cursor-pointer hover:underline" style={{ fontVariantNumeric: 'tabular-nums' }}>{upcomingCount}</p>
                      <p className="text-[10px] text-muted-foreground font-medium">Upcoming</p>
                    </div>
                    <div className="p-3 bg-destructive/8 rounded-lg text-center border-l-4 border-l-destructive hover:shadow-md hover:scale-[1.02] transition-all duration-150 cursor-pointer">
                      <p className="text-xl font-bold text-destructive cursor-pointer hover:underline" style={{ fontVariantNumeric: 'tabular-nums' }}>{highPriorityCount}</p>
                      <p className="text-[10px] text-muted-foreground font-medium">High Priority</p>
                    </div>
                  </div>
                </motion.div>

                {/* AI Scheduling Suggestions */}
                <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} className="bg-card rounded-card border border-border overflow-hidden shadow-card">
                  <div className="px-4 py-3 border-b border-border">
                    <div className="flex items-center gap-2"><Sparkles size={13} className="text-primary" /><span className="text-xs font-semibold text-foreground">AI Suggestions</span><span className="ai-tag">AI</span></div>
                  </div>
                  <div className="divide-y divide-border">
                    {aiSuggestions.slice(0, 3).map((suggestion, i) => (
                      <div key={i} className="px-4 py-2.5 flex items-start gap-2.5 hover:bg-background transition-all duration-150 border-l-[3px] border-l-primary">
                        <suggestion.icon size={13} className="text-primary mt-0.5 flex-shrink-0" />
                        <div className="flex-1 min-w-0">
                          <p className="text-[11px] text-muted-foreground leading-relaxed">{suggestion.text}</p>
                          {suggestion.action && canCreate && (
                            <div className="flex items-center gap-2 mt-1.5">
                              <button onClick={() => { openCreateEvent(); toast({ title: "Accepted", description: suggestion.text }); }} className="text-[10px] font-medium text-primary-foreground bg-primary hover:bg-brand-active px-2.5 py-1 rounded-md transition-colors duration-150">Accept</button>
                              <button onClick={() => { toast({ title: "Reschedule", description: "Opening reschedule options..." }); }} className="text-[10px] font-medium text-muted-foreground hover:text-foreground bg-sunken hover:bg-border px-2.5 py-1 rounded-md transition-colors duration-150">Reschedule</button>
                            </div>
                          )}
                        </div>
                        <button className="text-muted-foreground hover:text-muted-foreground transition-colors duration-150 mt-0.5 flex-shrink-0" aria-label="Dismiss suggestion"><X size={12} /></button>
                      </div>
                    ))}
                  </div>
                  {aiSuggestions.length > 3 && (
                    <div className="px-4 py-2.5 border-t border-border">
                      <button className="text-[11px] font-medium text-primary hover:underline">See {aiSuggestions.length - 3} more suggestions →</button>
                    </div>
                  )}
                </motion.div>

                {/* Mini Calendar */}
                <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
                  <MiniCalendar selectedDate={selectedDate} onDateSelect={(date) => { setSelectedDate(date); setCurrentDate(date); }} events={events} />
                </motion.div>

                {/* Upcoming Events */}
                <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}>
                  <UpcomingEvents events={filteredEvents} onEventClick={handleEventClick} onCreateEvent={canCreate ? () => openCreateEvent() : undefined} entityLabel={entityLabel} />
                </motion.div>

                {/* Category Filter */}
                <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}>
                  <CategoryFilter selectedCategories={selectedCategories} onToggleCategory={toggleCategory} />
                </motion.div>
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Dialogs */}
      <EventFormDialog
        isOpen={isFormOpen && (currentEvent ? canUpdate : canCreate)}
        onClose={() => { setIsFormOpen(false); setCurrentEvent(null); }}
        event={currentEvent}
        selectedDate={selectedDate}
        onSubmit={currentEvent ? handleEditEvent : handleAddEvent}
        meetingOnly={isMeetingsPage}
      />
      <EventDetailsDialog isOpen={isDetailsOpen} onClose={() => {
        setIsDetailsOpen(false);
        setCurrentEvent(null);
        if (searchParams.has("event") || searchParams.has("bookingId")) {
          const next = new URLSearchParams(searchParams);
          next.delete("event");
          next.delete("bookingId");
          setSearchParams(next, { replace: true });
        }
      }} event={currentEvent} onEdit={openEditEvent} onDelete={openDeleteEvent} canEdit={canUpdate} canDelete={canDelete} entityLabel={entityLabel} />
      <AlertDialog open={isDeleteAlertOpen && canDelete} onOpenChange={setIsDeleteAlertOpen}>
        <AlertDialogContent className="rounded-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {entityLabel}</AlertDialogTitle>
            <AlertDialogDescription>Are you sure you want to delete "{currentEvent?.title}"? This action cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-md">Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteEvent} className="bg-destructive hover:bg-destructive rounded-md">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div >
  );
};

export default CalendarPage;
