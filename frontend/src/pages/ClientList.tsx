// src/pages/ClientList.tsx
import { useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import TplIcon from "@/components/planora/tpl/Icon";
import { Avatar as TAvatar, Card, CardHead, Checkbox as TCheckbox, Chip, Empty, Menu, PageHead, SearchInput, Segmented, Select as TSelect } from "@/components/planora/tpl/ui";
import { Donut } from "@/components/planora/tpl/Charts";
import { hueOf } from "@/components/planora/tpl/format";
import { KpiRow, TONE_COLOR, TplError, TplLoading, TplNotice, TplPage, TplPager } from "./Leads/tpl-kit";
import { downloadCsv, toCsv, saveFile } from "@/components/planora/tpl/files";
// import { Sidebar } from "@/components/Sidebar"; // Removed: global sidebar in App.tsx
import { AiInsightBadge, getClientInsights } from "@/components/ai/AiInsightBadge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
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
  DropdownMenuCheckboxItem,
  DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { NotificationBell } from "@/components/NotificationBell";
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
import { useToast } from "@/components/ui/use-toast";
import {
  Bell,
  Plus,
  FileDown,
  Loader2,
  Eye,
  Pencil,
  Trash2,
  Search,
  User,
  Calendar,
  Tag,
  MoreHorizontal,
  Filter,
  SlidersHorizontal,
  LayoutGrid,
  List,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Download,
  Upload,
  Mail,
  Phone,
  Building2,
  MapPin,
  DollarSign,
  Users,
  UserCheck,
  UserX,
  Clock,
  ArrowUpRight,
  ArrowDownRight,
  Sparkles,
  RefreshCw,
  X,
  CheckCircle2,
  AlertCircle,
  TrendingUp,
  FileSpreadsheet,
  FileText,
  Columns,
  ArrowUpDown,
  ExternalLink,
  Copy,
  Star,
  StarOff,
  MoreVertical,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { deleteClient } from "@/services/clientService";
import { loadAllClients, resolveClientLogoUrl } from "@/features/clients/services/clients-service";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import {
  ListCardSkeleton,
  PullToRefreshIndicator,
  SwipeActionCard,
  usePullToRefresh,
} from "@/features/clients/components/responsive-helpers";

// ============================================
// TYPES
// ============================================

interface Client {
  id: string | number;
  clientName: string;
  companyName?: string;
  clientType: string;
  primaryContactName: string;
  primaryEmail: string;
  phone: string;
  city: string;
  state?: string;
  status: string;
  assignedOwner?: string;
  outstandingBalance?: number;
  totalRevenue?: number;
  lastInteractionDate?: string;
  createdAt?: string;
  tags?: string;
  leadSource?: string;
  clientCategory?: string;
  profileImage?: string;
  isFavorite?: boolean;
}

interface ColumnConfig {
  key: string;
  label: string;
  visible: boolean;
  sortable: boolean;
}

interface FilterState {
  status: string;
  owner: string;
  category: string;
  dateRange: string;
}

// ============================================
// CONSTANTS
// ============================================

const defaultColumns: ColumnConfig[] = [
  { key: "clientName", label: "Account", visible: true, sortable: true },
  { key: "assignedOwner", label: "Owner", visible: true, sortable: true },
  { key: "outstandingBalance", label: "Balance", visible: true, sortable: true },
  { key: "totalRevenue", label: "Revenue", visible: true, sortable: true },
  { key: "lastInteractionDate", label: "Last Contact", visible: true, sortable: true },
  { key: "tags", label: "Tags", visible: true, sortable: false },
  { key: "primaryContactName", label: "Contact", visible: true, sortable: true },
  { key: "phone", label: "Phone", visible: true, sortable: false },
  { key: "status", label: "Status", visible: true, sortable: true },
];

const statusOptions = [
  { value: "all", label: "All Status" },
  { value: "Active", label: "Active" },
  { value: "Inactive", label: "Inactive" },
  { value: "Pending", label: "Pending" },
];

const categoryOptions = [
  { value: "all", label: "All Categories" },
  { value: "VIP", label: "VIP" },
  { value: "Regular", label: "Regular" },
  { value: "New", label: "New" },
];

const dateRangeOptions = [
  { value: "all", label: "All Time" },
  { value: "today", label: "Today" },
  { value: "week", label: "This Week" },
  { value: "month", label: "This Month" },
  { value: "quarter", label: "This Quarter" },
  { value: "year", label: "This Year" },
];

// ============================================
// UTILITY FUNCTIONS
// ============================================

const formatCurrency = (amount?: number) => {
  return new Intl.NumberFormat("en-CA", {
    style: "currency",
    currency: "CAD",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount || 0);
};

const formatDate = (dateString?: string) => {
  if (!dateString) return "-";
  const date = new Date(dateString);
  return date.toLocaleDateString("en-CA", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

const getRelativeTime = (dateString?: string) => {
  if (!dateString) return "Never";
  const date = new Date(dateString);
  const now = new Date();
  const diffInDays = Math.floor(
    (now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24)
  );

  if (diffInDays === 0) return "Today";
  if (diffInDays === 1) return "Yesterday";
  if (diffInDays < 7) return `${diffInDays} days ago`;
  if (diffInDays < 30) return `${Math.floor(diffInDays / 7)} weeks ago`;
  if (diffInDays < 365) return `${Math.floor(diffInDays / 30)} months ago`;
  return `${Math.floor(diffInDays / 365)} years ago`;
};

const getInitials = (name: string) => {
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
};

const toClientTypeLabel = (clientType?: string) => {
  if (!clientType) return "Business";

  const normalized = clientType.toUpperCase();
  if (normalized === "BUSINESS") return "Business";
  if (normalized === "INDIVIDUAL") return "Individual";

  return clientType;
};

const toClientStatusLabel = (status?: string) => {
  if (!status) return "Active";

  const normalized = status.toUpperCase();
  if (normalized === "ACTIVE") return "Active";
  if (normalized === "INACTIVE") return "Inactive";
  if (normalized === "PENDING") return "Pending";

  return status;
};

const normalizeClientTags = (tags: unknown) => {
  if (Array.isArray(tags)) {
    return tags.join(", ");
  }

  return typeof tags === "string" ? tags : "";
};

const formatAssignedOwner = (assignedOwner: unknown): string => {
  if (!assignedOwner) return "";
  if (typeof assignedOwner === "string") return assignedOwner;

  const owner = assignedOwner as {
    firstName?: string;
    lastName?: string;
    user?: { firstName?: string; lastName?: string };
  };

  const firstName = owner.firstName || owner.user?.firstName || "";
  const lastName = owner.lastName || owner.user?.lastName || "";
  return `${firstName} ${lastName}`.trim();
};

const mapClientFromApi = (client: any): Client => ({
  id: client.id,
  clientName: client.clientName || "Unnamed Client",
  companyName: client.companyName || "",
  clientType: toClientTypeLabel(client.clientType),
  primaryContactName: client.contactName || client.primaryContactName || "-",
  primaryEmail: client.primaryEmail || "",
  phone: client.primaryPhone || client.phone || "",
  city: client.city || "",
  state: client.province || client.state || "",
  status: toClientStatusLabel(client.status),
  assignedOwner: formatAssignedOwner(client.assignedOwner),
  outstandingBalance: Number(client.outstandingBalance || 0),
  totalRevenue: Number(client.totalRevenue || 0),
  lastInteractionDate: client.lastInteractionDate || client.updatedAt || client.createdAt,
  createdAt: client.createdAt,
  tags: normalizeClientTags(client.tags),
  leadSource: client.leadSource || "",
  clientCategory: client.clientCategory || "",
  profileImage: resolveClientLogoUrl(client.clientLogo || client.profileImage),
});

// ============================================
// TEMPLATE HELPERS (Planora Contacts.jsx table row / company card)
// ============================================

const CLIENT_STATUS_TONE: Record<string, string> = { Active: "green", Pending: "amber", Inactive: "muted" };
// Favourites have no server field yet, so they are kept per user in this browser.
const FAVORITES_KEY_PREFIX = "clientFavorites:";
const favoritesStorageKey = () => {
  try {
    const raw = localStorage.getItem("user");
    const parsed = raw ? JSON.parse(raw) : null;
    return `${FAVORITES_KEY_PREFIX}${parsed?.id ?? parsed?.email ?? "anon"}`;
  } catch {
    return `${FAVORITES_KEY_PREFIX}anon`;
  }
};
const readFavoriteIds = (): Set<string> => {
  try {
    const raw = localStorage.getItem(favoritesStorageKey());
    const ids = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(ids) ? ids.map(String) : []);
  } catch {
    return new Set();
  }
};
const writeFavoriteIds = (ids: Set<string>) => {
  try {
    localStorage.setItem(favoritesStorageKey(), JSON.stringify([...ids]));
  } catch {
    /* storage full or blocked: favourites stay for this session only */
  }
};

const CLIENT_LOAD_CAP = 5000; // clients-service pages through 100 per request (backend max)

const EXPORT_COLUMNS: { label: string; get: (c: Client) => unknown }[] = [
  { label: "ID", get: (c) => c.id },
  { label: "Account", get: (c) => c.clientName },
  { label: "Company", get: (c) => c.companyName || "" },
  { label: "Type", get: (c) => c.clientType },
  { label: "Primary contact", get: (c) => c.primaryContactName },
  { label: "Email", get: (c) => c.primaryEmail },
  { label: "Phone", get: (c) => c.phone },
  { label: "City", get: (c) => c.city },
  { label: "State", get: (c) => c.state || "" },
  { label: "Status", get: (c) => c.status },
  { label: "Owner", get: (c) => c.assignedOwner || "" },
  { label: "Category", get: (c) => c.clientCategory || "" },
  { label: "Lead source", get: (c) => c.leadSource || "" },
  { label: "Total revenue", get: (c) => c.totalRevenue ?? 0 },
  { label: "Outstanding balance", get: (c) => c.outstandingBalance ?? 0 },
  { label: "Last interaction", get: (c) => (c.lastInteractionDate || "").slice(0, 10) },
  { label: "Created", get: (c) => (c.createdAt || "").slice(0, 10) },
  { label: "Tags", get: (c) => c.tags || "" },
];

const CATEGORY_TONE: Record<string, string> = { VIP: "amber", New: "accent", Regular: "muted" };

const ClientAvatar = ({ client, size }: { client: Client; size: number }) =>
  client.profileImage ? (
    <span className="avatar" style={{ width: size, height: size, overflow: "hidden" }}>
      <img src={client.profileImage} alt={client.clientName} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
    </span>
  ) : (
    <TAvatar name={client.clientName} hue={hueOf(client.clientName)} size={size} />
  );

type ClientActionProps = {
  client: Client;
  isSelected: boolean;
  onSelect: (checked: boolean) => void;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onToggleFavorite: () => void;
  canUpdate: boolean;
  canDelete: boolean;
};

const clientMenu = (p: ClientActionProps) =>
  [
    { label: "View details", icon: "eye", run: p.onView },
    p.canUpdate ? { label: "Edit", icon: "edit", run: p.onEdit } : null,
    { label: p.client.isFavorite ? "Remove favourite" : "Add to favourites", icon: "star", run: p.onToggleFavorite },
    "divider",
    p.client.primaryEmail ? { label: "Send Email", icon: "mail", run: () => { window.location.href = `mailto:${p.client.primaryEmail}`; } } : null,
    p.client.phone ? { label: "Call Account", icon: "phone", run: () => { window.location.href = `tel:${p.client.phone}`; } } : null,
    ...(p.canDelete ? ["divider", { label: "Delete", icon: "trash", tone: "danger", run: p.onDelete }] : []),
  ].filter(Boolean);

// ============================================
// CLIENT ROW COMPONENT (template `.table.ct-table` row)
// ============================================

const ClientRow = ({ columns, index = 0, ...p }: ClientActionProps & { columns: ColumnConfig[]; index?: number }) => {
  const { client } = p;
  const isOverdue = client.lastInteractionDate
    ? new Date().getTime() - new Date(client.lastInteractionDate).getTime() > 30 * 24 * 60 * 60 * 1000
    : false;
  const tags = client.tags ? client.tags.split(",").map((tag) => tag.trim()).filter(Boolean) : [];

  const cell = (key: string) => {
    switch (key) {
      case "clientName":
        return (
          <td key={key} className="td-person">
            <div className="person">
              <ClientAvatar client={client} size={38} />
              <div>
                <strong>{client.clientName}</strong>
                <small>
                  {[client.companyName && client.clientType === "Business" ? client.companyName : null, client.clientType].filter(Boolean).join(" · ")}
                  {client.clientCategory ? ` · ${client.clientCategory}` : ""}
                </small>
              </div>
            </div>
          </td>
        );
      case "assignedOwner":
        return (
          <td key={key}>
            {client.assignedOwner ? (
              <span className="ct-owner" data-tip={client.assignedOwner}>
                <TAvatar name={client.assignedOwner} hue={hueOf(client.assignedOwner)} size={28} />
              </span>
            ) : (
              <span className="muted">Unassigned</span>
            )}
          </td>
        );
      case "outstandingBalance":
        return (
          <td key={key} className="num" style={{ color: (client.outstandingBalance || 0) > 0 ? "var(--red)" : "var(--green)" }}>
            {formatCurrency(client.outstandingBalance)}
          </td>
        );
      case "totalRevenue":
        return (
          <td key={key} className="num">
            {formatCurrency(client.totalRevenue)}
          </td>
        );
      case "lastInteractionDate":
        return (
          <td key={key} className="nowrap" style={{ color: isOverdue ? "var(--amber)" : undefined }}>
            <span className="muted">{getRelativeTime(client.lastInteractionDate)}</span>
          </td>
        );
      case "tags":
        return (
          <td key={key}>
            {tags.length ? (
              <span className="lp-chips" style={{ margin: 0, flexWrap: "nowrap" }}>
                {tags.slice(0, 2).map((tag) => (
                  <Chip key={tag} tone="muted">
                    {tag}
                  </Chip>
                ))}
                {tags.length > 2 ? <Chip tone="muted">+{tags.length - 2}</Chip> : null}
              </span>
            ) : (
              <span className="muted">-</span>
            )}
          </td>
        );
      case "primaryContactName":
        return (
          <td key={key}>
            <span className="ct-co">
              <span>
                <strong>{client.primaryContactName || "-"}</strong>
                <small>{client.primaryEmail}</small>
              </span>
            </span>
          </td>
        );
      case "phone":
        return (
          <td key={key} className="muted nowrap">
            {client.phone || "-"}
          </td>
        );
      case "status":
        return (
          <td key={key}>
            <Chip tone={CLIENT_STATUS_TONE[client.status] || "muted"} dot>
              {client.status}
            </Chip>
          </td>
        );
      default:
        return <td key={key} />;
    }
  };

  return (
    <tr className={cn("click", p.isSelected && "sel")} style={{ "--i": index } as React.CSSProperties} onClick={p.onView}>
      <td className="th-check" onClick={(e) => e.stopPropagation()}>
        <TCheckbox checked={p.isSelected} onChange={() => p.onSelect(!p.isSelected)} label={`Select ${client.clientName}`} />
      </td>
      <td className="th-check" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className="icon-btn sm"
          onClick={p.onToggleFavorite}
          aria-label={client.isFavorite ? `Unfavourite ${client.clientName}` : `Favourite ${client.clientName}`}
          style={client.isFavorite ? { color: "var(--amber)" } : undefined}
        >
          <TplIcon name="star" size={15} />
        </button>
      </td>
      {columns.filter((c) => c.visible).map((col) => cell(col.key))}
      <td className="td-menu" onClick={(e) => e.stopPropagation()}>
        <span className="lp-acts">
          <button type="button" className="icon-btn sm" onClick={p.onView} aria-label={`View ${client.clientName}`} data-tip="View">
            <TplIcon name="eye" size={16} />
          </button>
          {p.canUpdate ? (
            <button type="button" className="icon-btn sm" onClick={p.onEdit} aria-label={`Edit ${client.clientName}`} data-tip="Edit">
              <TplIcon name="edit" size={16} />
            </button>
          ) : null}
          <Menu label={`Actions for ${client.clientName}`} items={clientMenu(p)} />
        </span>
      </td>
    </tr>
  );
};

// ============================================
// CLIENT CARD COMPONENT (Grid View — template `.co-card`)
// ============================================

const ClientCard = ({ index = 0, ...p }: ClientActionProps & { index?: number }) => {
  const { client } = p;
  const tags = client.tags ? client.tags.split(",").map((tag) => tag.trim()).filter(Boolean) : [];
  return (
    <Card
      as="article"
      className={cn("co-card", p.isSelected && "hl")}
      style={{ "--i": index, "--lc": TONE_COLOR[CLIENT_STATUS_TONE[client.status] || "muted"] }}
      role="button"
      tabIndex={0}
      onClick={p.onView}
      onKeyDown={(event: React.KeyboardEvent) => {
        if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
        event.preventDefault();
        p.onView();
      }}
    >
      <span className="co-band" />
      <div className="co-top">
        <ClientAvatar client={client} size={46} />
        <div className="co-name">
          <h4>{client.clientName}</h4>
          <small>{[client.companyName && client.clientType === "Business" ? client.companyName : null, client.clientType].filter(Boolean).join(" · ")}</small>
        </div>
        <span onClick={(e) => e.stopPropagation()}>
          <TCheckbox checked={p.isSelected} onChange={() => p.onSelect(!p.isSelected)} label={`Select ${client.clientName}`} />
        </span>
        <span onClick={(e) => e.stopPropagation()}>
          <Menu icon="dotsV" size={18} label={`Actions for ${client.clientName}`} items={clientMenu(p)} />
        </span>
      </div>
      <div className="lp-chips" style={{ margin: "14px 0 0" }}>
        <Chip tone={CLIENT_STATUS_TONE[client.status] || "muted"} dot>
          {client.status}
        </Chip>
        {client.clientCategory ? <Chip tone={CATEGORY_TONE[client.clientCategory] || "muted"}>{client.clientCategory}</Chip> : null}
        {client.isFavorite ? <Chip tone="amber">★ Favourite</Chip> : null}
        {tags.slice(0, 3).map((tag) => (
          <Chip key={tag} tone="muted">
            {tag}
          </Chip>
        ))}
      </div>
      <dl className="co-stats">
        <div>
          <dt>Revenue</dt>
          <dd>{formatCurrency(client.totalRevenue)}</dd>
        </div>
        <div>
          <dt>Balance</dt>
          <dd style={{ color: (client.outstandingBalance || 0) > 0 ? "var(--red)" : "var(--green)" }}>{formatCurrency(client.outstandingBalance)}</dd>
        </div>
        <div>
          <dt>Phone</dt>
          <dd>{client.phone || "-"}</dd>
        </div>
        <div>
          <dt>City</dt>
          <dd>{client.city ? `${client.city}${client.state ? `, ${client.state}` : ""}` : "-"}</dd>
        </div>
      </dl>
      <div className="co-foot">
        <span className="co-owner">
          {client.assignedOwner ? <TAvatar name={client.assignedOwner} hue={hueOf(client.assignedOwner)} size={26} /> : null}
          {client.assignedOwner || "Unassigned"}
        </span>
        <span className="muted">{getRelativeTime(client.lastInteractionDate)}</span>
      </div>
    </Card>
  );
};

// ============================================
// MOBILE CLIENT CARD
// ============================================

const MobileClientCard = ({
  client,
  isSelected,
  onSelect,
  onView,
  onDelete,
  onToggleFavorite,
  canDelete,
}: {
  client: Client;
  isSelected: boolean;
  onSelect: (checked: boolean) => void;
  onView: () => void;
  onDelete: () => void;
  onToggleFavorite: () => void;
  canDelete: boolean;
}) => {
  const content = (
    <ClientCard
      client={client}
      isSelected={isSelected}
      onSelect={onSelect}
      onView={onView}
      onEdit={onView}
      onDelete={onDelete}
      onToggleFavorite={onToggleFavorite}
      canUpdate={false}
      canDelete={canDelete}
    />
  );

  return canDelete ? (
    <SwipeActionCard onView={onView} onDelete={onDelete} onLongPress={() => onSelect(!isSelected)}>
      {content}
    </SwipeActionCard>
  ) : (
    content
  );
};
// ============================================
// MAIN COMPONENT
// ============================================

const ClientListPage = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { isMobile, isTablet } = useIsMobile();
  const canCreateClients = useCanPerformAction("clients", "create");
  const canUpdateClients = useCanPerformAction("clients", "update");
  const canDeleteClients = useCanPerformAction("clients", "delete");

  const showPermissionDenied = (description: string) => {
    toast({
      title: "Permission denied",
      description,
      variant: "destructive",
    });
  };

  // State
  const [clients, setClients] = useState<Client[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [viewMode, setViewMode] = useState<"table" | "grid">("table");
  const [selectedClients, setSelectedClients] = useState<Array<Client["id"]>>(
    []
  );
  const [columns, setColumns] = useState<ColumnConfig[]>(defaultColumns);
  const [sortConfig, setSortConfig] = useState<{ key: string; direction: "asc" | "desc" } | null>(null);

  // Filters
  const [filters, setFilters] = useState<FilterState>({
    status: "all",
    owner: "all",
    category: "all",
    dateRange: "all",
  });
  const [showFilters, setShowFilters] = useState(false);
  const [isFilterDrawerOpen, setIsFilterDrawerOpen] = useState(false);
  const [isHeroCollapsed, setIsHeroCollapsed] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  // True when the account list hit CLIENT_LOAD_CAP and more records exist on the server.
  const [loadCapped, setLoadCapped] = useState(false);
  const [isOffline, setIsOffline] = useState(
    typeof window !== "undefined" ? !window.navigator.onLine : false
  );

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Dialogs
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [clientToDelete, setClientToDelete] = useState<Client | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [bulkDeleteDialogOpen, setBulkDeleteDialogOpen] = useState(false);

  // Quick View
  const [quickViewClient, setQuickViewClient] = useState<Client | null>(null);

  // User
  const [user, setUser] = useState<{ firstName: string; lastName: string } | null>(null);

  // ============================================
  // EFFECTS
  // ============================================

  useEffect(() => {
    const storedUser = localStorage.getItem("user");
    if (storedUser) {
      try {
        setUser(JSON.parse(storedUser));
      } catch (e) {
        console.error("Failed to parse user data");
      }
    }
  }, []);

  useEffect(() => {
    fetchClients();
  }, []);

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  useEffect(() => {
    if (isMobile && showFilters) {
      setShowFilters(false);
    }
  }, [isMobile, showFilters]);

  // ============================================
  // API CALLS
  // ============================================

  const fetchClients = async () => {
    setIsLoading(true);
    try {
      // Search, filters and paging run client-side, so load every page (API max is 100/page).
      const { items: clientsData, capped } = await loadAllClients({ cap: CLIENT_LOAD_CAP });
      setLoadCapped(capped);

      const favoriteIds = readFavoriteIds();
      const enrichedData = clientsData.map((client: any) => {
        const mappedClient = mapClientFromApi(client);
        return {
          ...mappedClient,
          totalRevenue: mappedClient.totalRevenue || 0,
          isFavorite: favoriteIds.has(String(mappedClient.id)),
        };
      });
      setClients(enrichedData);
      setLoadError(null);
    } catch (error: any) {
      console.error("Network error:", error);
      setLoadError(error.response?.data?.message || "Could not connect to server");
      toast({
        title: "Error",
        description: error.response?.data?.message || "Could not connect to server",
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleDeleteClient = async () => {
    if (!canDeleteClients) {
      showPermissionDenied("You no longer have permission to delete clients.");
      return;
    }

    if (!clientToDelete) return;

    setIsDeleting(true);
    try {
      await deleteClient(clientToDelete.id);
      setClients((prev) => prev.filter((c) => c.id !== clientToDelete.id));
      toast({
        title: "Deleted",
        description: `${clientToDelete.clientName} has been deleted.`,
      });
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.response?.data?.message || "Failed to delete client",
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
      setDeleteDialogOpen(false);
      setClientToDelete(null);
    }
  };

  const handleBulkDelete = async () => {
    if (!canDeleteClients) {
      showPermissionDenied("You no longer have permission to delete clients.");
      return;
    }

    setIsDeleting(true);
    try {
      const ids = [...selectedClients];
      const results = await Promise.allSettled(ids.map((id) => deleteClient(id)));
      const deletedIds = ids.filter((_, i) => results[i].status === "fulfilled");
      const failed = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");

      // Remove what the server actually deleted; keep only the failed ones selected for a retry.
      setClients((prev) => prev.filter((c) => !deletedIds.includes(c.id)));
      setSelectedClients(ids.filter((id) => !deletedIds.includes(id)));

      if (failed.length === 0) {
        toast({
          title: "Deleted",
          description: `${deletedIds.length} accounts have been deleted.`,
        });
      } else {
        const reason = (failed[0].reason as any)?.response?.data?.message;
        toast({
          title: deletedIds.length ? "Some accounts were not deleted" : "Error",
          description: `${deletedIds.length} deleted, ${failed.length} failed${reason ? `: ${reason}` : "."} The failed accounts are still selected.`,
          variant: "destructive",
        });
      }
    } finally {
      setIsDeleting(false);
      setBulkDeleteDialogOpen(false);
    }
  };

  // ============================================
  // FILTERING & SORTING
  // ============================================

  const filteredClients = useMemo(() => {
    let result = [...clients];

    // Search
    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      result = result.filter(
        (c) =>
          c.clientName.toLowerCase().includes(term) ||
          c.primaryEmail.toLowerCase().includes(term) ||
          c.assignedOwner?.toLowerCase().includes(term) ||
          c.tags?.toLowerCase().includes(term)
      );
    }

    // Status Filter
    if (filters.status !== "all") {
      result = result.filter((c) => c.status === filters.status);
    }

    // Category Filter
    if (filters.category !== "all") {
      result = result.filter((c) => c.clientCategory === filters.category);
    }

    if (filters.owner !== "all") {
      result = result.filter((c) => c.assignedOwner === filters.owner);
    }

    // Sorting
    if (sortConfig) {
      result.sort((a, b) => {
        const aVal = a[sortConfig.key as keyof Client] || "";
        const bVal = b[sortConfig.key as keyof Client] || "";

        if (typeof aVal === "number" && typeof bVal === "number") {
          return sortConfig.direction === "asc" ? aVal - bVal : bVal - aVal;
        }

        return sortConfig.direction === "asc"
          ? String(aVal).localeCompare(String(bVal))
          : String(bVal).localeCompare(String(aVal));
      });
    }

    return result;
  }, [clients, searchTerm, filters, sortConfig]);

  // Pagination
  const totalPages = Math.ceil(filteredClients.length / pageSize);
  const paginatedClients = filteredClients.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  const responsiveColumns = useMemo(() => {
    if (!isTablet) return columns;
    const allowed = new Set([
      "clientName",
      "assignedOwner",
      "totalRevenue",
      "outstandingBalance",
      "status",
    ]);
    return columns.map((column) => ({
      ...column,
      visible: column.visible && allowed.has(column.key),
    }));
  }, [columns, isTablet]);

  // Stats
  const stats = useMemo(() => {
    const active = clients.filter((c) => c.status === "Active").length;
    const totalRevenue = clients.reduce((sum, c) => sum + (c.totalRevenue || 0), 0);
    const totalOutstanding = clients.reduce((sum, c) => sum + (c.outstandingBalance || 0), 0);
    const newThisMonth = clients.filter((c) => {
      if (!c.createdAt) return false;
      const created = new Date(c.createdAt);
      const now = new Date();
      return created.getMonth() === now.getMonth() && created.getFullYear() === now.getFullYear();
    }).length;

    return { total: clients.length, active, totalRevenue, totalOutstanding, newThisMonth };
  }, [clients]);

  // Unique owners for filter
  const uniqueOwners = useMemo(() => {
    const owners = new Set(clients.map((c) => c.assignedOwner).filter(Boolean));
    return Array.from(owners);
  }, [clients]);

  const { handlers, pullDistance, isRefreshing } = usePullToRefresh({
    enabled: isMobile,
    onRefresh: fetchClients,
  });

  // ============================================
  // HANDLERS
  // ============================================

  const handleSort = (key: string) => {
    setSortConfig((prev) => {
      if (prev?.key === key) {
        return prev.direction === "asc"
          ? { key, direction: "desc" }
          : null;
      }
      return { key, direction: "asc" };
    });
  };

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedClients(paginatedClients.map((c) => c.id));
    } else {
      setSelectedClients([]);
    }
  };

  const handleSelectClient = (id: Client["id"], checked: boolean) => {
    if (checked) {
      setSelectedClients((prev) => [...prev, id]);
    } else {
      setSelectedClients((prev) => prev.filter((i) => i !== id));
    }
  };

  const handleToggleFavorite = (id: Client["id"]) => {
    const ids = readFavoriteIds();
    const key = String(id);
    if (ids.has(key)) ids.delete(key);
    else ids.add(key);
    writeFavoriteIds(ids);
    setClients((prev) =>
      prev.map((c) =>
        c.id === id ? { ...c, isFavorite: ids.has(key) } : c
      )
    );
  };

  const handleExport = async (format: "csv" | "excel" | "pdf") => {
    const rows = filteredClients;
    if (rows.length === 0) {
      toast({ title: "Nothing to export", description: "No accounts match the current filters." });
      return;
    }
    const name = `accounts-${new Date().toISOString().slice(0, 10)}`;
    try {
      if (format === "pdf") {
        const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
        const doc = new jsPDF({ orientation: "landscape" });
        doc.setFontSize(14);
        doc.text(`Accounts (${rows.length})`, 14, 14);
        autoTable(doc, {
          startY: 20,
          head: [EXPORT_COLUMNS.map((c) => c.label)],
          body: rows.map((r) => EXPORT_COLUMNS.map((c) => String(c.get(r) ?? ""))),
          styles: { fontSize: 7 },
          headStyles: { fillColor: [40, 40, 40] },
        });
        doc.save(`${name}.pdf`);
      } else if (format === "excel") {
        // No spreadsheet library in the app: Excel opens this UTF-8 (BOM) CSV directly.
        saveFile(`${name}-excel.csv`, toCsv(rows, EXPORT_COLUMNS), "text/csv");
      } else {
        downloadCsv(name, rows, EXPORT_COLUMNS);
      }
      toast({
        title: "Accounts exported",
        description: `${rows.length} account${rows.length === 1 ? "" : "s"} saved as ${format === "pdf" ? "PDF" : "CSV"}`,
      });
    } catch (error) {
      console.error("Account export failed", error);
      toast({ title: "Export failed", description: "Could not create the export file.", variant: "destructive" });
    }
  };

  const clearFilters = () => {
    setFilters({
      status: "all",
      owner: "all",
      category: "all",
      dateRange: "all",
    });
    setSearchTerm("");
  };

  const activeFiltersCount = Object.values(filters).filter((v) => v !== "all").length;

  // ============================================
  // RENDER
  // ============================================

  const openDeleteClient = (client: Client) => {
    setClientToDelete(client);
    setDeleteDialogOpen(true);
  };
  const visibleColumns = responsiveColumns.filter((c) => c.visible);
  const allOnPageSelected = paginatedClients.length > 0 && paginatedClients.every((c) => selectedClients.includes(c.id));
  const someOnPageSelected = paginatedClients.some((c) => selectedClients.includes(c.id));
  const statusCounts = ["Active", "Pending", "Inactive"].map((status) => ({ name: status, v: clients.filter((c) => c.status === status).length }));

  return (
    <TplPage
      root="lp-page clients-page"
      testId="client-directory-page"
      onTouchStart={handlers.onTouchStart}
      onTouchMove={handlers.onTouchMove}
      onTouchEnd={handlers.onTouchEnd}
    >
        <PullToRefreshIndicator pullDistance={pullDistance} isRefreshing={isRefreshing} />
        <PageHead
          eyebrow="Account management"
          title="Account directory"
          sub={`Manage your sales accounts. You have ${stats.total} accounts in your database.`}
        >
          <NotificationBell iconSize={18} />
          <Menu
            icon="download"
            size={18}
            label="Export accounts"
            items={[
              { label: "Export as CSV", icon: "file", run: () => void handleExport("csv") },
              { label: "Export for Excel (CSV)", icon: "layers", run: () => void handleExport("excel") },
              { label: "Export as PDF", icon: "download", run: () => void handleExport("pdf") },
            ]}
          />
          <button type="button" className="btn outline" onClick={() => navigate("/data-import")}>
            <TplIcon name="upload" size={16} /> Import
          </button>
          {canCreateClients && !isMobile ? (
            <button type="button" className="btn accent" onClick={() => navigate("/client-list/add")}>
              <TplIcon name="plus" size={17} stroke={2.4} /> Add Account
            </button>
          ) : null}
        </PageHead>

        {isOffline && clients.length > 0 ? <TplNotice>You&apos;re offline. Showing the latest loaded client data.</TplNotice> : null}
        {loadCapped ? (
          <TplNotice>
            Showing the first {clients.length.toLocaleString()} accounts. Search, filters, totals and exports only cover these.
          </TplNotice>
        ) : null}

        <KpiRow
          cards={[
            { id: "total", label: "Total Accounts", icon: "users", value: stats.total, note: `${stats.newThisMonth} new this month`, color: "var(--accent)" },
            {
              id: "active",
              label: "Active Accounts",
              icon: "checkCircle",
              value: stats.active,
              note: `${stats.total ? Math.round((stats.active / stats.total) * 100) : 0}% of total`,
              color: "var(--green)",
              ring: stats.total ? stats.active / stats.total : 0,
              onClick: () => { setFilters({ ...filters, status: "Active" }); setCurrentPage(1); },
            },
            { id: "revenue", label: "Total Revenue", icon: "dollar", value: stats.totalRevenue, fmt: (n) => formatCurrency(n), note: "Lifetime earnings", color: "var(--amber)" },
            { id: "outstanding", label: "Outstanding", icon: "info", value: stats.totalOutstanding, fmt: (n) => formatCurrency(n), note: "Pending payments", color: "var(--red)" },
          ]}
        />

        <div className="lp-split">
          <aside className="lp-rail">
            <Card d={180}>
              <CardHead title="Quick filters" sub="Narrow the directory" />
              <div className="lp-quick">
                {statusOptions.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className={cn(filters.status === opt.value && "on")}
                    onClick={() => { setFilters({ ...filters, status: opt.value }); setCurrentPage(1); }}
                  >
                    <TplIcon name={opt.value === "all" ? "users" : opt.value === "Active" ? "checkCircle" : opt.value === "Pending" ? "clock" : "minus"} size={16} />
                    <span>{opt.label}</span>
                    <b>{opt.value === "all" ? clients.length : clients.filter((c) => c.status === opt.value).length}</b>
                  </button>
                ))}
              </div>
            </Card>
            <Card className="src-card" d={240}>
              <CardHead title="Accounts by status" sub="Across the whole directory" />
              {clients.length ? (
                <>
                  <div style={{ display: "grid", placeItems: "center", margin: "6px 0 14px" }}>
                    <Donut data={statusCounts} colors={["var(--green)", "var(--amber)", "var(--faint)"]} size={150} stroke={20}>
                      <span className="donut-txt">
                        <small>Total</small>
                        <strong>{clients.length}</strong>
                        <em>accounts</em>
                      </span>
                    </Donut>
                  </div>
                  <ul className="src-legend">
                    {statusCounts.map((item, index) => (
                      <li key={item.name} style={{ "--i": index } as React.CSSProperties}>
                        <i className="sw" style={{ background: ["var(--green)", "var(--amber)", "var(--faint)"][index] }} />
                        <span>{item.name}</span>
                        <b>{item.v}</b>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="lp-muted">Statuses appear as accounts are added.</p>
              )}
            </Card>
          </aside>

          <Card className="ct-table-card" d={200}>
            <div className="toolbar">
              <SearchInput value={searchTerm} onChange={(value: string) => { setSearchTerm(value); setCurrentPage(1); }} placeholder="Search clients..." />
              <span className="grow" />
              {isMobile ? (
                <button type="button" className="btn outline" onClick={() => setIsFilterDrawerOpen(true)}>
                  <TplIcon name="filter" size={16} /> Filters
                  {activeFiltersCount > 0 ? <Chip tone="accent">{activeFiltersCount}</Chip> : null}
                </button>
              ) : (
                <>
                  <TSelect
                    value={filters.status}
                    onChange={(val: string) => { setFilters({ ...filters, status: val }); setCurrentPage(1); }}
                    label="Status"
                    options={statusOptions}
                  />
                  <TSelect
                    value={filters.category}
                    onChange={(val: string) => { setFilters({ ...filters, category: val }); setCurrentPage(1); }}
                    label="Category"
                    icon="tag"
                    options={categoryOptions}
                  />
                  <TSelect
                    value={filters.owner}
                    onChange={(val: string) => { setFilters({ ...filters, owner: val }); setCurrentPage(1); }}
                    label="Owner"
                    icon="user"
                    options={[{ value: "all", label: "All Owners" }, ...uniqueOwners.map((owner) => ({ value: String(owner), label: String(owner) }))]}
                  />
                  <Menu
                    icon="sliders"
                    size={18}
                    label="Toggle columns"
                    align="end"
                    items={columns.map((col) => ({
                      label: `${col.visible ? "Hide" : "Show"} ${col.label}`,
                      icon: col.visible ? "check" : "plus",
                      run: () => setColumns((prev) => prev.map((c) => (c.key === col.key ? { ...c, visible: !c.visible } : c))),
                    }))}
                  />
                </>
              )}
              <Segmented
                size="sm"
                iconOnly
                label="View"
                value={viewMode}
                onChange={(value: "table" | "grid") => setViewMode(value)}
                items={[
                  { value: "table", label: "List", icon: "list" },
                  { value: "grid", label: "Cards", icon: "grid" },
                ]}
              />
              <button type="button" className="icon-btn" onClick={fetchClients} disabled={isLoading} aria-label="Refresh accounts" data-tip="Refresh">
                <TplIcon name="refresh" size={17} className={isLoading ? "spin" : undefined} />
              </button>
            </div>

            {/* Active Filter Chips */}
            {(activeFiltersCount > 0 || searchTerm) && (
              <div className="lp-chips">
                {searchTerm && (
                  <button type="button" className="filter-chip" onClick={() => setSearchTerm("")}>
                    Search: "{searchTerm}" <TplIcon name="close" size={12} />
                  </button>
                )}
                {filters.status !== "all" && (
                  <button type="button" className="filter-chip" onClick={() => setFilters({ ...filters, status: "all" })}>
                    Status: {filters.status} <TplIcon name="close" size={12} />
                  </button>
                )}
                {filters.category !== "all" && (
                  <button type="button" className="filter-chip" onClick={() => setFilters({ ...filters, category: "all" })}>
                    Category: {filters.category} <TplIcon name="close" size={12} />
                  </button>
                )}
                {filters.owner !== "all" && (
                  <button type="button" className="filter-chip" onClick={() => setFilters({ ...filters, owner: "all" })}>
                    Owner: {filters.owner} <TplIcon name="close" size={12} />
                  </button>
                )}
                <button type="button" className="link-btn" onClick={clearFilters}>
                  Clear
                </button>
              </div>
            )}

            {selectedClients.length > 0 ? (
              <div className="bulkbar">
                <span>
                  <b>{selectedClients.length}</b> selected
                </span>
                <span className="grow" />
                {canDeleteClients ? (
                  <button type="button" className="btn sm soft" style={{ color: "var(--red)" }} onClick={() => setBulkDeleteDialogOpen(true)}>
                    <TplIcon name="trash" size={15} /> Delete
                  </button>
                ) : null}
                <button type="button" className="icon-btn sm" onClick={() => setSelectedClients([])} aria-label="Clear selection">
                  <TplIcon name="close" size={15} />
                </button>
              </div>
            ) : null}

            {isLoading ? (
              <TplLoading rows={isMobile ? 4 : 5} />
            ) : loadError ? (
              <TplError title="Couldn't load clients" body={loadError} onRetry={fetchClients} />
            ) : isOffline && clients.length === 0 ? (
              <Empty icon="refresh" title="You're offline" body="Reconnect to the internet to load your latest client records." />
            ) : filteredClients.length === 0 ? (
              <Empty
                icon="users"
                title="No accounts found"
                body={searchTerm || activeFiltersCount > 0 ? "Try adjusting your filters" : "Get started by adding your first client"}
                action={
                  <button
                    type="button"
                    className="btn accent sm"
                    onClick={() =>
                      searchTerm || activeFiltersCount > 0
                        ? clearFilters()
                        : canCreateClients
                          ? navigate("/client-list/add")
                          : showPermissionDenied("You no longer have permission to create clients.")
                    }
                  >
                    {searchTerm || activeFiltersCount > 0 ? (
                      <>
                        <TplIcon name="close" size={15} /> Clear Filters
                      </>
                    ) : (
                      <>
                        <TplIcon name="plus" size={15} /> Add Account
                      </>
                    )}
                  </button>
                }
              />
            ) : isMobile ? (
              <div className="lp-stack" style={{ gap: 12 }}>
                {paginatedClients.map((client) => (
                  <MobileClientCard
                    key={client.id}
                    client={client}
                    isSelected={selectedClients.includes(client.id)}
                    onSelect={(checked) => handleSelectClient(client.id, checked)}
                    onView={() => navigate(`/client-list/${client.id}`)}
                    onDelete={() => openDeleteClient(client)}
                    onToggleFavorite={() => handleToggleFavorite(client.id)}
                    canDelete={canDeleteClients}
                  />
                ))}
              </div>
            ) : viewMode === "table" ? (
              <div className="table-wrap">
                <table className="table ct-table">
                  <thead>
                    <tr>
                      <th className="th-check">
                        <TCheckbox
                          checked={allOnPageSelected}
                          mixed={someOnPageSelected && !allOnPageSelected}
                          onChange={() => handleSelectAll(!allOnPageSelected)}
                          label="Select all accounts on this page"
                        />
                      </th>
                      <th className="th-check" aria-label="Favourite">
                        <TplIcon name="star" size={14} />
                      </th>
                      {visibleColumns.map((col) => (
                        <th key={col.key} className={["outstandingBalance", "totalRevenue"].includes(col.key) ? "num" : undefined}>
                          {col.sortable ? (
                            <button type="button" className="th-sort" onClick={() => handleSort(col.key)} style={{ display: "inline-flex", alignItems: "center", gap: 6, font: "inherit", color: sortConfig?.key === col.key ? "var(--accent)" : "inherit" }}>
                              {col.label}
                              <TplIcon name={sortConfig?.key === col.key ? (sortConfig.direction === "asc" ? "arrowUp" : "arrowDown") : "sort"} size={12} />
                            </button>
                          ) : (
                            col.label
                          )}
                        </th>
                      ))}
                      <th className="td-menu" aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedClients.map((client, index) => (
                      <ClientRow
                        key={client.id}
                        index={index}
                        client={client}
                        isSelected={selectedClients.includes(client.id)}
                        onSelect={(checked) => handleSelectClient(client.id, checked)}
                        onView={() => navigate(`/client-list/${client.id}`)}
                        onEdit={() => navigate(`/client-list/${client.id}/edit`)}
                        onDelete={() => openDeleteClient(client)}
                        onToggleFavorite={() => handleToggleFavorite(client.id)}
                        columns={responsiveColumns}
                        canUpdate={canUpdateClients}
                        canDelete={canDeleteClients}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="co-grid lp-grid">
                {paginatedClients.map((client, index) => (
                  <ClientCard
                    key={client.id}
                    index={index}
                    client={client}
                    isSelected={selectedClients.includes(client.id)}
                    onSelect={(checked) => handleSelectClient(client.id, checked)}
                    onView={() => navigate(`/client-list/${client.id}`)}
                    onEdit={() => navigate(`/client-list/${client.id}/edit`)}
                    onDelete={() => openDeleteClient(client)}
                    onToggleFavorite={() => handleToggleFavorite(client.id)}
                    canUpdate={canUpdateClients}
                    canDelete={canDeleteClients}
                  />
                ))}
              </div>
            )}

            {/* Pagination */}
            {filteredClients.length > 0 && (
              <TplPager
                page={currentPage}
                pages={Math.max(1, totalPages)}
                onPage={setCurrentPage}
                summary={
                  <>
                    Showing <b>{(currentPage - 1) * pageSize + 1}</b> to <b>{Math.min(currentPage * pageSize, filteredClients.length)}</b> of <b>{filteredClients.length}</b> results
                    {!isMobile ? (
                      <span style={{ display: "inline-block", marginLeft: 12, verticalAlign: "middle" }}>
                        <TSelect
                          value={String(pageSize)}
                          label="Rows per page"
                          onChange={(val: string) => {
                            setPageSize(Number(val));
                            setCurrentPage(1);
                          }}
                          options={[10, 25, 50, 100].map((size) => ({ value: String(size), label: `${size} / page` }))}
                        />
                      </span>
                    ) : null}
                  </>
                }
              />
            )}
          </Card>
        </div>

        {isMobile ? (
          <>
            {canCreateClients ? (
              <button
                type="button"
                onClick={() => navigate("/client-list/add")}
                className="mobile-create-fab fixed bottom-24 right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-pop transition-transform active:scale-95"
                aria-label="Add Account"
              >
                <Plus size={22} />
              </button>
            ) : null}

            <Drawer open={isFilterDrawerOpen} onOpenChange={setIsFilterDrawerOpen}>
              <DrawerContent className="max-h-[85vh] rounded-t-[24px] border-none bg-card px-0">
                <DrawerHeader className="px-5 pb-2 text-left">
                  <DrawerTitle className="text-foreground">Filter Accounts</DrawerTitle>
                  <DrawerDescription>
                    Refine the client list without leaving the page.
                  </DrawerDescription>
                </DrawerHeader>
                <div className="space-y-4 overflow-y-auto px-5 pb-6">
                  <div className="space-y-2">
                    <Label className="text-sm font-medium text-muted-foreground">Status</Label>
                    <Select
                      value={filters.status}
                      onValueChange={(val) => setFilters({ ...filters, status: val })}
                    >
                      <SelectTrigger className="h-11 rounded-xl border-border">
                        <SelectValue placeholder="Status" />
                      </SelectTrigger>
                      <SelectContent className="rounded-md">
                        {statusOptions.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value} className="rounded-md">
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label className="text-sm font-medium text-muted-foreground">Category</Label>
                    <Select
                      value={filters.category}
                      onValueChange={(val) => setFilters({ ...filters, category: val })}
                    >
                      <SelectTrigger className="h-11 rounded-xl border-border">
                        <SelectValue placeholder="Category" />
                      </SelectTrigger>
                      <SelectContent className="rounded-md">
                        {categoryOptions.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value} className="rounded-md">
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label className="text-sm font-medium text-muted-foreground">Owner</Label>
                    <Select
                      value={filters.owner}
                      onValueChange={(val) => setFilters({ ...filters, owner: val })}
                    >
                      <SelectTrigger className="h-11 rounded-xl border-border">
                        <SelectValue placeholder="Owner" />
                      </SelectTrigger>
                      <SelectContent className="rounded-md">
                        <SelectItem value="all">All Owners</SelectItem>
                        {uniqueOwners.map((owner) => (
                          <SelectItem key={owner} value={owner || "all"}>
                            {owner}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <DrawerFooter className="border-t border-border px-5 pb-6 pt-4">
                  <Button
                    onClick={() => setIsFilterDrawerOpen(false)}
                    className="h-11 rounded-xl bg-primary text-primary-foreground hover:bg-brand-active"
                  >
                    Apply Filters
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => {
                      clearFilters();
                      setIsFilterDrawerOpen(false);
                    }}
                    className="h-11 rounded-xl"
                  >
                    Clear Filters
                  </Button>
                </DrawerFooter>
              </DrawerContent>
            </Drawer>
          </>
        ) : null}

      {/* ============================================ */}
      {/* DELETE CONFIRMATION DIALOG */}
      {/* ============================================ */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent className="rounded-md">
          <AlertDialogHeader>
            <div className="w-12 h-12 rounded-md bg-destructive/10 flex items-center justify-center mb-4">
              <Trash2 className="w-6 h-6 text-destructive" />
            </div>
            <AlertDialogTitle className="text-xl font-bold text-foreground">
              Delete Client
            </AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              Are you sure you want to delete{" "}
              <span className="font-semibold text-foreground">
                {clientToDelete?.clientName}
              </span>
              ? This action cannot be undone and will permanently remove all
              associated data including invoices, projects, and contacts.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-3">
            <AlertDialogCancel
              disabled={isDeleting}
              className="rounded-md border-border"
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteClient}
              disabled={isDeleting}
              className="bg-destructive hover:bg-destructive text-foreground rounded-md"
            >
              {isDeleting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Deleting...
                </>
              ) : (
                <>
                  <Trash2 className="mr-2 h-4 w-4" />
                  Delete Client
                </>
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ============================================ */}
      {/* BULK DELETE DIALOG */}
      {/* ============================================ */}
      <AlertDialog open={bulkDeleteDialogOpen} onOpenChange={setBulkDeleteDialogOpen}>
        <AlertDialogContent className="rounded-md">
          <AlertDialogHeader>
            <div className="w-12 h-12 rounded-md bg-destructive/10 flex items-center justify-center mb-4">
              <Trash2 className="w-6 h-6 text-destructive" />
            </div>
            <AlertDialogTitle className="text-xl font-bold text-foreground">
              Delete {selectedClients.length} Accounts
            </AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              Are you sure you want to delete{" "}
              <span className="font-semibold text-foreground">
                {selectedClients.length} clients
              </span>
              ? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-3">
            <AlertDialogCancel
              disabled={isDeleting}
              className="rounded-md border-border"
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleBulkDelete}
              disabled={isDeleting}
              className="bg-destructive hover:bg-destructive text-foreground rounded-md"
            >
              {isDeleting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Deleting...
                </>
              ) : (
                <>
                  <Trash2 className="mr-2 h-4 w-4" />
                  Delete All
                </>
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ============================================ */}
      {/* QUICK VIEW DIALOG */}
      {/* ============================================ */}
      <Dialog
        open={!!quickViewClient}
        onOpenChange={() => setQuickViewClient(null)}
      >
        <DialogContent className="sm:max-w-[600px] rounded-md p-0 overflow-hidden">
          {quickViewClient && (
            <>
              {/* Header */}
              <div className="relative p-6 bg-subtle/30">
                <div className="absolute top-0 right-0 w-32 h-32 bg-primary/10 rounded-full blur-2xl" />
                <div className="relative flex items-center gap-4">
                  {quickViewClient.profileImage ? (
                    <img
                      src={quickViewClient.profileImage}
                      alt={quickViewClient.clientName}
                      className="w-16 h-16 rounded-md object-cover border-2 border-card/20"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-md bg-white/20 backdrop-blur flex items-center justify-center text-foreground font-bold text-xl">
                      {getInitials(quickViewClient.clientName)}
                    </div>
                  )}
                  <div>
                    <h2 className="text-xl font-bold text-foreground">
                      {quickViewClient.clientName}
                    </h2>
                    <p className="text-foreground/70">{quickViewClient.clientType}</p>
                    <div className="flex items-center gap-2 mt-2">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold",
                          quickViewClient.status === "Active"
                            ? "bg-success/20 text-success"
                            : "bg-background0/20 text-muted-foreground"
                        )}
                      >
                        <span
                          className={cn(
                            "w-1.5 h-1.5 rounded-full",
                            quickViewClient.status === "Active"
                              ? "bg-success"
                              : "bg-muted-foreground"
                          )}
                        />
                        {quickViewClient.status}
                      </span>
                      {quickViewClient.clientCategory && (
                        <span className="px-2 py-0.5 rounded-full bg-warning/20 text-warning text-xs font-semibold">
                          {quickViewClient.clientCategory}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Content */}
          <div className="space-y-4 p-5">
                {/* Contact Info */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground uppercase tracking-wider">
                      Primary Contact
                    </p>
                    <p className="font-medium text-foreground">
                      {quickViewClient.primaryContactName || "-"}
                    </p>
                  </div>
                  <div className="space-y-1 min-w-0">
                    <p className="text-xs text-muted-foreground uppercase tracking-wider">
                      Email
                    </p>
                    <p className="font-medium text-foreground min-w-0 break-all">
                      {quickViewClient.primaryEmail}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground uppercase tracking-wider">
                      Phone
                    </p>
                    <p className="font-medium text-foreground">
                      {quickViewClient.phone || "-"}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground uppercase tracking-wider">
                      Location
                    </p>
                    <p className="font-medium text-foreground">
                      {quickViewClient.city}
                      {quickViewClient.state && `, ${quickViewClient.state}`}
                    </p>
                  </div>
                </div>

                {/* Financial Stats */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="p-4 bg-success/10 rounded-md">
                    <p className="text-xs text-success uppercase tracking-wider mb-1">
                      Total Revenue
                    </p>
                    <p className="text-xl sm:text-2xl font-bold text-success">
                      {formatCurrency(quickViewClient.totalRevenue)}
                    </p>
                  </div>
                  <div
                    className={cn(
                      "p-4 rounded-md",
                      (quickViewClient.outstandingBalance || 0) > 0
                        ? "bg-destructive/10"
                        : "bg-success/10"
                    )}
                  >
                    <p
                      className={cn(
                        "text-xs uppercase tracking-wider mb-1",
                        (quickViewClient.outstandingBalance || 0) > 0
                          ? "text-destructive"
                          : "text-success"
                      )}
                    >
                      Outstanding Balance
                    </p>
                    <p
                      className={cn(
                        "text-xl sm:text-2xl font-bold",
                        (quickViewClient.outstandingBalance || 0) > 0
                          ? "text-destructive"
                          : "text-success"
                      )}
                    >
                      {formatCurrency(quickViewClient.outstandingBalance)}
                    </p>
                  </div>
                </div>

                {/* Tags */}
                {quickViewClient.tags && (
                  <div>
                    <p className="text-xs text-muted-foreground uppercase tracking-wider mb-2">
                      Tags
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {quickViewClient.tags.split(",").map((tag, i) => (
                        <span
                          key={i}
                          className="px-3 py-1 rounded-full bg-primary/10 text-primary text-sm font-medium"
                        >
                          {tag.trim()}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Actions */}
                <div className="flex gap-3 pt-4 border-t border-border">
                  <Button
                    onClick={() => {
                      setQuickViewClient(null);
                      navigate(`/client-list/${quickViewClient.id}`);
                    }}
                    className="flex-1 bg-primary hover:bg-brand-active text-primary-foreground rounded-md"
                  >
                    <Eye size={16} className="mr-2" />
                    View Full Profile
                  </Button>
                  {canUpdateClients && (
                    <Button
                      variant="outline"
                      onClick={() => {
                        setQuickViewClient(null);
                        navigate(`/client-list/${quickViewClient.id}/edit`);
                      }}
                      className="flex-1 rounded-md border-border"
                    >
                      <Pencil size={16} className="mr-2" />
                      Edit Client
                    </Button>
                  )}
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Custom Scrollbar Styles */}
      <style>{`
        .custom-scrollbar::-webkit-scrollbar {
          width: 6px;
          height: 6px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: hsl(var(--primary) / 0.3);
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: hsl(var(--primary) / 0.5);
        }
      `}</style>
    </TplPage>
  );
};

export default ClientListPage;
