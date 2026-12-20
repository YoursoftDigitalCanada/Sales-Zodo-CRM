// src/pages/ServicesPage.tsx

import React, { useState, useEffect, useRef, useCallback } from "react";
// import { Sidebar } from "@/components/Sidebar"; // Removed: global sidebar in App.tsx
import { AnimatePresence } from "framer-motion";
import { Card, Segmented } from "@/components/planora/tpl/ui";
import { Button, FinCard, FinChip, FinEmpty, FinHead, FinKpis, FinLoading, FinPage, FinSearch, FinToolbar, Icon } from "./finance-tpl/kit";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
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
} from "@/components/ui/dropdown-menu";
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useToast } from "@/components/ui/use-toast";
import { cn } from "@/lib/utils";
import { useHasPermission } from "@/hooks/usePermissionAccess";
import {
  getServicesPage,
  getServiceSummary,
  createService,
  updateService,
  deactivateService,
  deleteService,
} from "@/features/services";
import type { CreateServicePayload, UpdateServicePayload, ServiceSummary } from "@/features/services";
import {
  MoreVertical,
  MoreHorizontal,
  Eye,
  Pencil,
  Trash2,
  Clock,
  DollarSign,
  TrendingUp,
  RefreshCw,
  Layers,
  Zap,
  Sparkles,
  Tag,
  Package,
  Activity,
  Power,
  PowerOff,
  Loader2,
  type LucideIcon,
} from "lucide-react";

// ============================================
// TYPES
// ============================================

interface ServiceItem {
  id: string;
  name: string;
  description?: string;
  category: string;
  basePrice?: number;
  durationMinutes?: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface ServiceCategory {
  id: string;
  name: string;
  icon: LucideIcon;
  color: string;
}

// ============================================
// CONSTANTS
// ============================================

const serviceCategories: ServiceCategory[] = [
  { id: "consulting", name: "Consulting", icon: Sparkles, color: "hsl(var(--primary))" },
  { id: "development", name: "Development", icon: Zap, color: "hsl(var(--info))" },
  { id: "design", name: "Design", icon: Layers, color: "#EC4899" },
  { id: "marketing", name: "Marketing", icon: TrendingUp, color: "hsl(var(--warning))" },
  { id: "maintenance", name: "Maintenance", icon: RefreshCw, color: "hsl(var(--primary))" },
  { id: "training", name: "Training", icon: Activity, color: "hsl(var(--success))" },
  { id: "support", name: "Support", icon: Tag, color: "hsl(var(--primary))" },
  { id: "other", name: "Other", icon: Package, color: "hsl(var(--muted-foreground))" },
];

const statusFilters = [
  { value: "all", label: "All Services" },
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
];

// ============================================
// UTILITY FUNCTIONS
// ============================================

const formatCurrency = (amount?: number): string => {
  if (amount === undefined || amount === null) return "—";
  return new Intl.NumberFormat("en-CA", {
    style: "currency",
    currency: "CAD",
  }).format(amount);
};

const apiErrorMessage = (error: unknown, fallback: string): string => {
  const responseMessage = (error as { response?: { data?: { message?: unknown; error?: { message?: unknown } } } })?.response?.data;
  const message = responseMessage?.message ?? responseMessage?.error?.message;
  if (typeof message === "string" && message.trim()) return message;
  return error instanceof Error && error.message ? error.message : fallback;
};

const formatDuration = (minutes?: number): string => {
  if (!minutes) return "—";
  if (minutes < 60) return `${minutes}min`;
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
};

const formatDate = (dateString: string): string => {
  return new Date(dateString).toLocaleDateString("en-CA", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
};

const getCategoryInfo = (categoryId?: string): ServiceCategory => {
  return serviceCategories.find((c) => c.id === categoryId) || serviceCategories[7];
};

// ============================================
// SERVICE ROW COMPONENT
// ============================================

const ServiceRow = ({
  service,
  isSelected,
  onSelect,
  onView,
  onEdit,
  onToggleStatus,
  onDelete,
  canUpdate,
  canDelete,
  canToggleStatus,
}: {
  service: ServiceItem;
  isSelected: boolean;
  onSelect: () => void;
  onView: () => void;
  onEdit: () => void;
  onToggleStatus: () => void;
  onDelete: () => void;
  canUpdate: boolean;
  canDelete: boolean;
  canToggleStatus: boolean;
}) => {
  const categoryInfo = getCategoryInfo(service.category);
  const CategoryIcon = categoryInfo.icon;

  return (
    <TableRow className="group">
      <TableCell>
        <Checkbox
          checked={isSelected}
          onCheckedChange={onSelect}
          aria-label={`Select ${service.name}`}
          className="data-[state=checked]:bg-primary data-[state=checked]:border-primary"
        />
      </TableCell>
      <TableCell>
        <div
          className="person fin-click"
          role="button"
          tabIndex={0}
          aria-label={`View ${service.name}`}
          onClick={onView}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              onView();
            }
          }}
        >
          <span className="ct-kpi-ic fin-row-ic" style={{ "--kc": categoryInfo.color } as React.CSSProperties}>
            <CategoryIcon size={18} />
          </span>
          <div className="person-text">
            <strong>{service.name}</strong>
            {service.description && <small className="fin-clip">{service.description}</small>}
          </div>
        </div>
      </TableCell>
      <TableCell>
        <span className="chip fin-cat-chip" style={{ "--cc": categoryInfo.color } as React.CSSProperties}>
          <span className="chip-dot" />
          {categoryInfo.name}
        </span>
      </TableCell>
      <TableCell>
        <strong className="fin-num">{formatCurrency(service.basePrice)}</strong>
      </TableCell>
      <TableCell>
        <span className="text-sm text-muted-foreground">{formatDuration(service.durationMinutes)}</span>
      </TableCell>
      <TableCell>
        <FinChip tone={service.isActive ? "green" : "red"}>{service.isActive ? "Active" : "Inactive"}</FinChip>
      </TableCell>
      <TableCell>
        <span className="text-sm text-muted-foreground">{formatDate(service.createdAt)}</span>
      </TableCell>
      <TableCell>
        <div className="fin-row-actions">
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8 rounded-md" aria-label={`View ${service.name}`} onClick={onView}>
                  <Eye size={16} className="text-muted-foreground" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>View Details</TooltipContent>
            </Tooltip>
            {canUpdate && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-8 w-8 rounded-md" aria-label={`Edit ${service.name}`} onClick={onEdit}>
                    <Pencil size={16} className="text-muted-foreground" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Edit</TooltipContent>
              </Tooltip>
            )}
          </TooltipProvider>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8 rounded-md" aria-label={`More actions for ${service.name}`}>
                <MoreVertical size={16} className="text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48 rounded-md">
              <DropdownMenuItem onClick={onView} className="rounded-md">
                <Eye size={14} className="mr-2" /> View Details
              </DropdownMenuItem>
              {canUpdate && (
                <>
                  <DropdownMenuItem onClick={onEdit} className="rounded-md">
                    <Pencil size={14} className="mr-2" /> Edit
                  </DropdownMenuItem>
                </>
              )}
              {canToggleStatus && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={onToggleStatus} className="rounded-md">
                    {service.isActive ? (
                      <><PowerOff size={14} className="mr-2" /> Deactivate</>
                    ) : (
                      <><Power size={14} className="mr-2 text-green-600" /> Activate</>
                    )}
                  </DropdownMenuItem>
                </>
              )}
              {canDelete && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={onDelete} className="rounded-md text-red-600 focus:text-red-600">
                    <Trash2 size={14} className="mr-2" /> Delete
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </TableCell>
    </TableRow>
  );
};

// ============================================
// SERVICE CARD COMPONENT (GRID VIEW)
// ============================================

const ServiceCard = ({
  service,
  isSelected,
  onSelect,
  onView,
  onEdit,
  onToggleStatus,
  onDelete,
  canUpdate,
  canDelete,
  canToggleStatus,
  delay = 0,
}: {
  service: ServiceItem;
  isSelected: boolean;
  onSelect: () => void;
  onView: () => void;
  onEdit: () => void;
  onToggleStatus: () => void;
  onDelete: () => void;
  canUpdate: boolean;
  canDelete: boolean;
  canToggleStatus: boolean;
  delay?: number;
}) => {
  const categoryInfo = getCategoryInfo(service.category);
  const CategoryIcon = categoryInfo.icon;

  return (
    <Card
      as="article"
      className={cn("co-card fin-svc-card", isSelected && "hl")}
      d={Math.round(delay * 1000) + 240}
      style={{ "--lc": categoryInfo.color } as React.CSSProperties}
      onClick={onView}
      role="button"
      tabIndex={0}
      aria-label={`View ${service.name}`}
      onKeyDown={(event: React.KeyboardEvent<HTMLElement>) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onView();
        }
      }}
    >
      <span className="co-band" aria-hidden="true" />
      <div className="co-top rv" style={{ "--i": 0 } as React.CSSProperties}>
        <span className="ct-kpi-ic fin-svc-ic" style={{ "--kc": categoryInfo.color } as React.CSSProperties}>
          <CategoryIcon size={22} />
        </span>
        <div className="co-name">
          <h4>{service.name}</h4>
          <small>{service.description || categoryInfo.name}</small>
        </div>
        <div className="fin-svc-menu" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label={`Actions for ${service.name}`}>
              <MoreHorizontal size={16} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48 rounded-md">
            <DropdownMenuItem onClick={onView} className="rounded-md">
              <Eye size={14} className="mr-2" /> View Details
            </DropdownMenuItem>
            {canUpdate && (
              <>
                <DropdownMenuItem onClick={onEdit} className="rounded-md">
                  <Pencil size={14} className="mr-2" /> Edit
                </DropdownMenuItem>
              </>
            )}
            {canToggleStatus && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={onToggleStatus} className="rounded-md">
                  {service.isActive ? (
                    <><PowerOff size={14} className="mr-2" /> Deactivate</>
                  ) : (
                    <><Power size={14} className="mr-2 text-green-600" /> Activate</>
                  )}
                </DropdownMenuItem>
              </>
            )}
            {canDelete && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={onDelete} className="rounded-md text-red-600 focus:text-red-600">
                  <Trash2 size={14} className="mr-2" /> Delete
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        </div>
      </div>
      <p className="fin-svc-price rv" style={{ "--i": 1 } as React.CSSProperties}>
        <strong>{formatCurrency(service.basePrice)}</strong>
        {(service.durationMinutes ?? 0) > 0 && <span> / {formatDuration(service.durationMinutes)}</span>}
      </p>
      <dl className="co-stats rv" style={{ "--i": 2 } as React.CSSProperties}>
        <div>
          <dt>Status</dt>
          <dd><FinChip tone={service.isActive ? "green" : "red"}>{service.isActive ? "Active" : "Inactive"}</FinChip></dd>
        </div>
        <div>
          <dt>Duration</dt>
          <dd>{formatDuration(service.durationMinutes)}</dd>
        </div>
        <div>
          <dt>Category</dt>
          <dd>{categoryInfo.name}</dd>
        </div>
        <div>
          <dt>Created</dt>
          <dd>{formatDate(service.createdAt)}</dd>
        </div>
      </dl>
      <div className="co-foot rv" style={{ "--i": 3 } as React.CSSProperties}>
        <span className="co-owner" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          <Checkbox checked={isSelected} onCheckedChange={onSelect} aria-label={`Select ${service.name}`} />
          {isSelected ? "Selected" : "Select"}
        </span>
        <span className="co-go">
          View details <Icon name="arrowRight" size={14} stroke={2.2} />
        </span>
      </div>
    </Card>
  );
};

// ============================================
// SERVICE FORM DIALOG
// ============================================

const ServiceFormDialog = ({
  isOpen,
  onClose,
  service,
  onSubmit,
}: {
  isOpen: boolean;
  onClose: () => void;
  service: ServiceItem | null;
  onSubmit: (data: CreateServicePayload | UpdateServicePayload) => Promise<void>;
}) => {
  const [formData, setFormData] = useState({
    name: "",
    description: "",
    category: "other",
    basePrice: "",
    durationMinutes: "",
  });
  const [saving, setSaving] = useState(false);
  // The service being edited, kept while the dialog animates closed (the parent clears `service` on close).
  const [editing, setEditing] = useState<ServiceItem | null>(service);
  const { toast } = useToast();

  useEffect(() => {
    // Only load the form when the dialog opens; resetting on close would flip the title to
    // "Create New Service" and blank the fields during the exit animation.
    if (!isOpen) return;
    setEditing(service);
    if (service) {
      setFormData({
        name: service.name,
        description: service.description || "",
        category: service.category || "other",
        basePrice: service.basePrice?.toString() || "",
        durationMinutes: service.durationMinutes?.toString() || "",
      });
    } else {
      setFormData({
        name: "",
        description: "",
        category: "other",
        basePrice: "",
        durationMinutes: "",
      });
    }
  }, [service, isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) return;

    setSaving(true);
    try {
      await onSubmit({
        name: formData.name.trim(),
        description: formData.description.trim() || null,
        category: formData.category,
        basePrice: formData.basePrice === "" ? null : Number(formData.basePrice),
        durationMinutes: formData.durationMinutes === "" ? null : Number(formData.durationMinutes),
      });
      onClose();
    } catch (error) {
      const description = apiErrorMessage(error, "Please check the service details and try again.");
      toast({ title: "Unable to save service", description, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[560px] p-0 rounded-md overflow-hidden max-h-[90vh] overflow-y-auto">
        <div className="p-6 border-b border-border bg-success/10 sticky top-0 bg-card z-10">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-foreground">
              {editing ? "Edit Service" : "Create New Service"}
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              {editing ? "Update service details" : "Add a new service offering to your catalog"}
            </DialogDescription>
          </DialogHeader>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* Service Name */}
          <div className="space-y-2">
            <Label htmlFor="service-name" className="text-sm font-medium text-muted-foreground">
              Service Name <span className="text-red-500">*</span>
            </Label>
            <div className="relative">
              <Package size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="service-name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="e.g., Website Development, SEO Audit"
                required
                className="h-11 pl-10 rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
          </div>

          {/* Description */}
          <div className="space-y-2">
            <Label className="text-sm font-medium text-muted-foreground">Description</Label>
            <Textarea
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              placeholder="Describe the service..."
              rows={3}
              className="rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20 resize-none"
            />
          </div>

          {/* Category */}
          <div className="space-y-2">
            <Label className="text-sm font-medium text-muted-foreground">Category</Label>
            <Select
              value={formData.category}
              onValueChange={(val) => setFormData({ ...formData, category: val })}
            >
              <SelectTrigger className="h-11 rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="rounded-md">
                {serviceCategories.map((cat) => (
                  <SelectItem key={cat.id} value={cat.id} className="rounded-md">
                    <div className="flex items-center gap-2">
                      <div
                        className="w-3 h-3 rounded-full"
                        style={{ backgroundColor: cat.color }}
                      />
                      {cat.name}
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Price & Duration row */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label className="text-sm font-medium text-muted-foreground">Base Price (CAD)</Label>
              <div className="relative">
                <DollarSign size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={formData.basePrice}
                  onChange={(e) => setFormData({ ...formData, basePrice: e.target.value })}
                  placeholder="0.00"
                  className="h-11 pl-10 rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label className="text-sm font-medium text-muted-foreground">Duration (minutes)</Label>
              <div className="relative">
                <Clock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="number"
                  min="0"
                  value={formData.durationMinutes}
                  onChange={(e) => setFormData({ ...formData, durationMinutes: e.target.value })}
                  placeholder="60"
                  className="h-11 pl-10 rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>
            </div>
          </div>

          {/* Actions */}
          <DialogFooter className="pt-4 border-t border-border">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="rounded-md border-border"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={saving || !formData.name.trim()}
              className="bg-primary hover:bg-primary/90 text-white rounded-md"
            >
              {saving ? (
                <><Loader2 size={16} className="mr-2 animate-spin" /> Saving...</>
              ) : editing ? (
                "Update Service"
              ) : (
                "Create Service"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

// ============================================
// VIEW SERVICE DETAIL DIALOG
// ============================================

const ServiceDetailDialog = ({
  isOpen,
  onClose,
  service,
}: {
  isOpen: boolean;
  onClose: () => void;
  service: ServiceItem | null;
}) => {
  if (!service) return null;
  const categoryInfo = getCategoryInfo(service.category);
  const CategoryIcon = categoryInfo.icon;

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[500px] p-0 rounded-md overflow-hidden">
        {/* Header */}
        <div className="p-6 border-b border-border bg-success/10">
          <div className="flex items-start gap-4">
            <div
              className="w-14 h-14 rounded-md flex items-center justify-center flex-shrink-0"
              style={{ backgroundColor: `color-mix(in srgb, ${categoryInfo.color} 9%, transparent)` }}
            >
              <CategoryIcon size={28} style={{ color: categoryInfo.color }} />
            </div>
            <div className="flex-1 min-w-0">
              <DialogHeader>
                <DialogTitle className="text-xl font-bold text-foreground">
                  {service.name}
                </DialogTitle>
              </DialogHeader>
              <div className="flex items-center gap-2 mt-1">
                <span
                  className="text-xs font-medium px-2 py-0.5 rounded-md"
                  style={{ backgroundColor: `color-mix(in srgb, ${categoryInfo.color} 9%, transparent)`, color: categoryInfo.color }}
                >
                  {categoryInfo.name}
                </span>
                <FinChip tone={service.isActive ? "green" : "red"}>{service.isActive ? "Active" : "Inactive"}</FinChip>
              </div>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5">
          {service.description && (
            <div>
              <p className="text-xs text-muted-foreground uppercase tracking-wider mb-1">Description</p>
              <p className="text-sm text-muted-foreground">{service.description}</p>
            </div>
          )}
          <div className="grid grid-cols-2 gap-4">
            <div className="bg-background rounded-md p-4">
              <p className="text-xs text-muted-foreground uppercase tracking-wider mb-1">Base Price</p>
              <p className="text-lg font-bold text-foreground">{formatCurrency(service.basePrice)}</p>
            </div>
            <div className="bg-background rounded-md p-4">
              <p className="text-xs text-muted-foreground uppercase tracking-wider mb-1">Duration</p>
              <p className="text-lg font-bold text-foreground">{formatDuration(service.durationMinutes)}</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-xs text-muted-foreground uppercase tracking-wider mb-1">Created</p>
              <p className="text-sm text-muted-foreground">{formatDate(service.createdAt)}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground uppercase tracking-wider mb-1">Last Updated</p>
              <p className="text-sm text-muted-foreground">{formatDate(service.updatedAt)}</p>
            </div>
          </div>
        </div>

        <DialogFooter className="p-6 pt-0">
          <Button variant="outline" onClick={onClose} className="rounded-md border-border">
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

// ============================================
// MAIN SERVICES PAGE
// ============================================

export default function ServicesPage() {
  const { toast } = useToast();
  const canCreate = useHasPermission("services.create");
  const canUpdate = useHasPermission("services.update");
  const canDelete = useHasPermission("services.delete");
  

  // Data
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [stats, setStats] = useState<ServiceSummary | null>(null);
  const [totalResults, setTotalResults] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const requestVersion = useRef(0);

  // UI State
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const pageSize = 12;

  // Dialogs
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [editService, setEditService] = useState<ServiceItem | null>(null);
  const [viewService, setViewService] = useState<ServiceItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ServiceItem | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  // ── Fetch services ──

  const fetchServices = useCallback(async () => {
    const version = ++requestVersion.current;
    setLoading(true);
    setLoadError(false);
    try {
      const result = await getServicesPage({
        page: String(page),
        limit: String(pageSize),
        ...(searchQuery.trim() && { search: searchQuery.trim() }),
        ...(statusFilter !== "all" && { isActive: String(statusFilter === "active") }),
        ...(categoryFilter !== "all" && { category: categoryFilter }),
      });
      if (version !== requestVersion.current) return;
      setTotalResults(result.total);
      setTotalPages(Math.max(1, result.totalPages));
      if (page > Math.max(1, result.totalPages)) {
        setPage(Math.max(1, result.totalPages));
        return;
      }
      setServices(
        result.services.map((s) => ({
          id: String(s.id),
          name: s.name || "",
          description: (s.description as string) || undefined,
          category: (s.category as string) || "other",
          basePrice: s.basePrice === null || s.basePrice === undefined || (s.basePrice as unknown) === "" ? undefined : Number(s.basePrice),
          durationMinutes: s.durationMinutes === null || s.durationMinutes === undefined ? undefined : Number(s.durationMinutes),
          isActive: Boolean(s.isActive),
          createdAt: String(s.createdAt || new Date().toISOString()),
          updatedAt: String(s.updatedAt || new Date().toISOString()),
        }))
      );
    } catch (err) {
      if (version !== requestVersion.current) return;
      console.error("Failed to fetch services:", err);
      setLoadError(true);
      setServices([]);
      toast({ title: "Error", description: "Failed to load services", variant: "destructive" });
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }, [page, pageSize, searchQuery, statusFilter, categoryFilter, toast]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void fetchServices(); }, searchQuery ? 250 : 0);
    return () => {
      window.clearTimeout(timer);
      requestVersion.current += 1;
    };
  }, [fetchServices]);

  const fetchSummary = async () => {
    try {
      setStats(await getServiceSummary());
    } catch (err) {
      console.error("Failed to fetch service summary:", err);
      setStats(null);
      toast({ title: "Error", description: "Failed to load service totals", variant: "destructive" });
    }
  };

  useEffect(() => {
    void fetchSummary();
  }, []);

  const paginatedServices = services;

  useEffect(() => {
    setPage(1);
  }, [searchQuery, statusFilter, categoryFilter]);

  // Selection only applies to the rows currently on screen.
  useEffect(() => {
    setSelectedIds((prev) => {
      const visible = new Set(services.map((s) => s.id));
      const next = new Set([...prev].filter((id) => visible.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [services]);

  // ── Selection ──

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === paginatedServices.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(paginatedServices.map((s) => s.id)));
    }
  };

  /* Shell top bar "Add Service" */
  useEffect(() => {
    const onCreate = () => {
      if (!canCreate) {
        toast({ title: "Access denied", description: "You do not have permission to create services.", variant: "destructive" });
        return;
      }
      setShowCreateDialog(true);
    };
    window.addEventListener("zodo:services-create", onCreate);
    return () => window.removeEventListener("zodo:services-create", onCreate);
  }, [canCreate, toast]);

  // ── Handlers ──

  const handleCreate = async (data: CreateServicePayload | UpdateServicePayload) => {
    if (!canCreate) return;
    await createService(data as CreateServicePayload);
    toast({ title: "Service Created", description: "The service has been added to your catalog." });
    void fetchServices();
    void fetchSummary();
  };

  const handleEdit = async (data: CreateServicePayload | UpdateServicePayload) => {
    if (!editService || !canUpdate) return;
    await updateService(editService.id, data as UpdateServicePayload);
    toast({ title: "Service Updated", description: "The service has been updated successfully." });
    void fetchServices();
    void fetchSummary();
  };

  const handleToggleStatus = async (service: ServiceItem) => {
    if (service.isActive ? !canDelete : !canUpdate) return;
    try {
      if (service.isActive) {
        await deactivateService(service.id);
        toast({ title: "Service Deactivated", description: `"${service.name}" has been deactivated.` });
      } else {
        await updateService(service.id, { isActive: true });
        toast({ title: "Service Activated", description: `"${service.name}" has been reactivated.` });
      }
      void fetchServices();
      void fetchSummary();
    } catch (err) {
      toast({ title: "Error", description: apiErrorMessage(err, "Failed to update service status"), variant: "destructive" });
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || !canDelete) return;
    try {
      await deleteService(deleteTarget.id);
      toast({ title: "Service Deleted", description: `"${deleteTarget.name}" has been deleted.` });
      setDeleteTarget(null);
      void fetchServices();
      void fetchSummary();
    } catch (err) {
      toast({ title: "Error", description: apiErrorMessage(err, "Failed to delete service"), variant: "destructive" });
    }
  };

  const selectedServices = services.filter((s) => selectedIds.has(s.id));

  const runBulk = async (
    targets: ServiceItem[],
    action: (service: ServiceItem) => Promise<unknown>,
    verb: string,
  ) => {
    if (!canDelete || targets.length === 0) return;
    setBulkBusy(true);
    const results = await Promise.allSettled(targets.map((service) => action(service)));
    setBulkBusy(false);
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    const succeeded = results.length - failed.length;
    if (succeeded > 0) {
      toast({ title: `Services ${verb}`, description: `${succeeded} service${succeeded === 1 ? "" : "s"} ${verb}.` });
    }
    if (failed.length > 0) {
      toast({
        title: `Some services were not ${verb}`,
        description: `${failed.length} failed: ${apiErrorMessage(failed[0].reason, "Please try again.")}`,
        variant: "destructive",
      });
    }
    setSelectedIds(new Set());
    void fetchServices();
    void fetchSummary();
  };

  const handleBulkDeactivate = () =>
    runBulk(selectedServices.filter((s) => s.isActive), (s) => deactivateService(s.id), "deactivated");

  const handleBulkDelete = async () => {
    setBulkDeleteOpen(false);
    await runBulk(selectedServices, (s) => deleteService(s.id), "deleted");
  };

  // ============================================
  // RENDER
  // ============================================

  const pager = (
totalResults > pageSize ? (
            <div className="pager">
              <span>
                Showing <b>{(page - 1) * pageSize + 1}</b>–<b>{Math.min(page * pageSize, totalResults)}</b> of <b>{totalResults}</b>
              </span>
              <div className="pager-btns">
                <Button variant="ghost" size="icon" className="sm" aria-label="First page" disabled={page <= 1} onClick={() => setPage(1)}>
                  <Icon name="chevLeft" size={15} /><Icon name="chevLeft" size={15} className="fin-dbl" />
                </Button>
                <Button variant="ghost" size="icon" className="sm" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  <Icon name="chevLeft" size={17} />
                </Button>
                {Array.from({ length: totalPages }, (_, i) => i + 1)
                  .filter((p) => p === 1 || p === totalPages || Math.abs(p - page) <= 1)
                  .map((p, i, arr) => (
                    <React.Fragment key={p}>
                      {i > 0 && arr[i - 1] !== p - 1 && <span className="pg-gap">…</span>}
                      <button type="button" className={cn("pg", p === page && "on")} onClick={() => setPage(p)} aria-label={`Page ${p}`} aria-current={p === page ? "page" : undefined}>
                        {p}
                      </button>
                    </React.Fragment>
                  ))}
                <Button variant="ghost" size="icon" className="sm" aria-label="Next page" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
                  <Icon name="chevRight" size={17} />
                </Button>
                <Button variant="ghost" size="icon" className="sm" aria-label="Last page" disabled={page >= totalPages} onClick={() => setPage(totalPages)}>
                  <Icon name="chevRight" size={15} /><Icon name="chevRight" size={15} className="fin-dbl" />
                </Button>
              </div>
            </div>
          ) : null
  );
  const viewToggle = (
    <Segmented
      size="sm"
      iconOnly
      label="View"
      value={viewMode}
      onChange={(value: "list" | "grid") => setViewMode(value)}
      items={[
        { value: "list", label: "List view", icon: "list" },
        { value: "grid", label: "Grid view", icon: "grid" },
      ]}
    />
  );
  const toolbar = (
    <FinToolbar>
      <FinSearch value={searchQuery} onChange={setSearchQuery} placeholder="Search services..." />
              {/* Status Filter */}
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="h-10 w-[140px] rounded-md border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-md">
                  {statusFilters.map((f) => (
                    <SelectItem key={f.value} value={f.value} className="rounded-md">
                      {f.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {/* Category Filter */}
              <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                <SelectTrigger className="h-10 w-[160px] rounded-md border-border">
                  <SelectValue placeholder="Category" />
                </SelectTrigger>
                <SelectContent className="rounded-md">
                  <SelectItem value="all" className="rounded-md">All Categories</SelectItem>
                  {serviceCategories.map((c) => (
                    <SelectItem key={c.id} value={c.id} className="rounded-md">
                      <div className="flex items-center gap-2">
                        <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: c.color }} />
                        {c.name}
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
      <span className="grow" />
      {selectedServices.length > 0 ? (
        <>
          <span className="muted fin-count">{selectedServices.length} selected</span>
          {canDelete && selectedServices.some((s) => s.isActive) ? (
            <Button variant="outline" size="sm" disabled={bulkBusy} onClick={() => { void handleBulkDeactivate(); }}>
              <PowerOff size={14} /> Deactivate
            </Button>
          ) : null}
          {canDelete ? (
            <Button variant="outline" size="sm" disabled={bulkBusy} onClick={() => setBulkDeleteOpen(true)}>
              <Trash2 size={14} /> Delete
            </Button>
          ) : null}
          <Button variant="ghost" size="sm" disabled={bulkBusy} onClick={() => setSelectedIds(new Set())}>
            Clear
          </Button>
        </>
      ) : null}
      <span className="muted fin-count">{totalResults} services</span>
      {viewToggle}
    </FinToolbar>
  );

  return (
    <>
    <FinPage>
          <FinHead page="/services">
            <Button variant="outline" onClick={() => { void fetchServices(); void fetchSummary(); }}>
              <Icon name="refresh" size={17} /> Refresh
            </Button>
            {canCreate && (
              <Button onClick={() => setShowCreateDialog(true)}>
                <Icon name="plus" size={17} /> Add Service
              </Button>
            )}
          </FinHead>

          <FinKpis
            tiles={[
              { id: "total", label: "Total Services", value: stats?.total ?? "—", icon: "layers", note: "All services" },
              { id: "active", label: "Active", value: stats?.active ?? "—", icon: "checkCircle", tone: "var(--green)", note: "Currently available" },
              { id: "inactive", label: "Inactive", value: stats?.inactive ?? "—", icon: "pause", tone: "var(--red)", note: "Deactivated" },
              { id: "avg", label: "Avg. Price", value: stats ? formatCurrency(stats.avgPrice) : "—", icon: "dollar", tone: "var(--amber)", note: "Across all services" },
            ]}
          />

          {/* ── CONTENT ── */}
          {/* Every branch is a fragment whose first child is the FinCard holding the toolbar, so React keeps
              the search input mounted (and focused) when loading toggles, including in grid view. */}
          {loading ? (
            <><FinCard className="ct-table-card">{toolbar}<FinLoading label="Loading services..." /></FinCard></>
          ) : loadError ? (
            <><FinCard className="ct-table-card">
              {toolbar}
              <FinEmpty icon="info" title="Services could not be loaded." action={<Button variant="outline" size="sm" onClick={() => { void fetchServices(); }}>Retry</Button>} />
            </FinCard></>
          ) : paginatedServices.length === 0 ? (
            <><FinCard className="ct-table-card">
              {toolbar}
              <FinEmpty
                icon="layers"
                title="No services found"
                body={searchQuery || statusFilter !== "all" || categoryFilter !== "all" ? "Try adjusting your filters" : "Get started by creating your first service"}
                action={canCreate && !searchQuery && statusFilter === "all" && categoryFilter === "all" ? (
                  <Button size="sm" onClick={() => setShowCreateDialog(true)}>
                    <Icon name="plus" size={15} /> Create Service
                  </Button>
                ) : null}
              />
            </FinCard></>
          ) : viewMode === "list" ? (
            /* LIST VIEW */
            <><FinCard className="ct-table-card">
              {toolbar}
              <div className="table-wrap">
              <Table className="table min-w-[760px]">
                <TableHeader>
                  <TableRow className="bg-background">
                    <TableHead className="w-12">
                      <Checkbox
                        checked={selectedIds.size === paginatedServices.length && paginatedServices.length > 0}
                        onCheckedChange={toggleSelectAll}
                        aria-label="Select all services on this page"
                        className="data-[state=checked]:bg-primary data-[state=checked]:border-primary"
                      />
                    </TableHead>
                    <TableHead className="text-muted-foreground font-semibold text-xs uppercase tracking-wider">Service</TableHead>
                    <TableHead className="text-muted-foreground font-semibold text-xs uppercase tracking-wider">Category</TableHead>
                    <TableHead className="text-muted-foreground font-semibold text-xs uppercase tracking-wider">Price</TableHead>
                    <TableHead className="text-muted-foreground font-semibold text-xs uppercase tracking-wider">Duration</TableHead>
                    <TableHead className="text-muted-foreground font-semibold text-xs uppercase tracking-wider">Status</TableHead>
                    <TableHead className="text-muted-foreground font-semibold text-xs uppercase tracking-wider">Created</TableHead>
                    <TableHead className="w-24"></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <AnimatePresence mode="popLayout">
                    {paginatedServices.map((service) => (
                      <ServiceRow
                        key={service.id}
                        service={service}
                        isSelected={selectedIds.has(service.id)}
                        onSelect={() => toggleSelect(service.id)}
                        onView={() => setViewService(service)}
                        onEdit={() => setEditService(service)}
                        onToggleStatus={() => handleToggleStatus(service)}
                        onDelete={() => setDeleteTarget(service)}
                        canUpdate={canUpdate}
                        canDelete={canDelete}
                        canToggleStatus={service.isActive ? canDelete : canUpdate}
                      />
                    ))}
                  </AnimatePresence>
                </TableBody>
              </Table>
              </div>
              {pager}
            </FinCard></>
          ) : (
            /* GRID VIEW */
            <>
            <FinCard className="fin-toolbar-card">{toolbar}</FinCard>
            <div className="co-grid">
              <AnimatePresence mode="popLayout">
                {paginatedServices.map((service, i) => (
                  <ServiceCard
                    key={service.id}
                    service={service}
                    isSelected={selectedIds.has(service.id)}
                    onSelect={() => toggleSelect(service.id)}
                    onView={() => setViewService(service)}
                    onEdit={() => setEditService(service)}
                    onToggleStatus={() => handleToggleStatus(service)}
                    onDelete={() => setDeleteTarget(service)}
                    canUpdate={canUpdate}
                    canDelete={canDelete}
                    canToggleStatus={service.isActive ? canDelete : canUpdate}
                    delay={i * 0.03}
                  />
                ))}
              </AnimatePresence>
            </div>
            {pager}
            </>
          )}

        </FinPage>

      {/* ── DIALOGS ── */}
      <ServiceFormDialog
        isOpen={showCreateDialog}
        onClose={() => setShowCreateDialog(false)}
        service={null}
        onSubmit={handleCreate}
      />

      <ServiceFormDialog
        isOpen={!!editService}
        onClose={() => setEditService(null)}
        service={editService}
        onSubmit={handleEdit}
      />

      <ServiceDetailDialog
        isOpen={!!viewService}
        onClose={() => setViewService(null)}
        service={viewService}
      />

      <AlertDialog open={bulkDeleteOpen} onOpenChange={setBulkDeleteOpen}>
        <AlertDialogContent className="rounded-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-foreground">Delete {selectedServices.length} service{selectedServices.length === 1 ? "" : "s"}</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              Are you sure you want to delete the selected services? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-md border-border">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => { void handleBulkDelete(); }}
              className="bg-red-600 hover:bg-red-700 text-white rounded-md"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={() => setDeleteTarget(null)}>
        <AlertDialogContent className="rounded-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-foreground">Delete Service</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              Are you sure you want to delete <strong>"{deleteTarget?.name}"</strong>? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-md border-border">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-red-600 hover:bg-red-700 text-white rounded-md"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
