
// src/pages/ClientGroups.tsx

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import Papa from "papaparse";
import {
  getGroups,
  createGroup as createGroupApi,
  updateGroup as updateGroupApi,
  deleteGroup as deleteGroupApi,
  addGroupMembers,
  removeGroupMember,
} from "@/features/groups";
import { getAllClients } from "@/features/clients";
import TplIcon from "@/components/planora/tpl/Icon";
import { AvatarStack, Card, CardHead, Chip, Empty, Menu, PageHead, SearchInput, Segmented, Select as TSelect } from "@/components/planora/tpl/ui";
import { Donut } from "@/components/planora/tpl/Charts";
import { hueOf } from "@/components/planora/tpl/format";
import { KpiRow, TONE_COLOR, TplError, TplLoading, TplNotice, TplPage } from "./Leads/tpl-kit";
// import { Sidebar } from "@/components/Sidebar"; // Removed: global sidebar in App.tsx
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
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
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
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
import { useToast } from "@/components/ui/use-toast";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/useIsMobile";
import {
  PullToRefreshIndicator,
  SwipeActionCard,
  usePullToRefresh,
} from "@/features/clients/components/responsive-helpers";
import {
  Users,
  UserPlus,
  User,
  Search,
  Plus,
  Filter,
  Download,
  List,
  Pencil,
  Check,
  Star,
  Mail,
  Phone,
  Globe,
  Building2,
  Briefcase,
  Tag,
  Folder,
  Layers,
  Target,
  Zap,
  Crown,
  Shield,
  Heart,
  Award,
  Gem,
  type LucideIcon,
} from "lucide-react";

// ============================================
// TYPES
// ============================================

interface Client {
  id: string;
  name: string;
  email: string;
  phone: string;
  company: string;
  avatar?: string;
  status: "active" | "inactive" | "pending";
  totalRevenue: number;
  projectsCount: number;
  lastActivity: Date;
  joinedDate: Date;
  tags?: string[];
}

interface ClientGroup {
  id: string;
  name: string;
  description?: string;
  color: string;
  icon: string;
  type: "segment" | "tier" | "industry" | "region" | "custom";
  members: Client[];
  memberCount: number;
  totalRevenue: number;
  avgRevenue: number;
  isDefault: boolean;
  isAutomatic: boolean;
  rules?: GroupRule[];
  createdBy: string;
  createdAt: Date;
  updatedAt?: Date;
}

interface GroupRule {
  id: string;
  field: string;
  operator: string;
  value: string;
}

interface GroupStats {
  totalGroups: number;
  totalClients: number;
  avgGroupSize: number;
  totalRevenue: number;
  topGroup: string;
}

// ============================================
// CONSTANTS & DATA
// ============================================

const groupIcons: { [key: string]: LucideIcon } = {
  users: Users,
  crown: Crown,
  gem: Gem,
  star: Star,
  shield: Shield,
  heart: Heart,
  award: Award,
  target: Target,
  zap: Zap,
  building: Building2,
  briefcase: Briefcase,
  globe: Globe,
  folder: Folder,
  layers: Layers,
  tag: Tag,
};

const groupColors = [
  { id: "blue", color: "hsl(var(--info))", name: "Blue" },
  { id: "purple", color: "hsl(var(--primary))", name: "Purple" },
  { id: "green", color: "hsl(var(--success))", name: "Green" },
  { id: "yellow", color: "hsl(var(--warning))", name: "Yellow" },
  { id: "red", color: "hsl(var(--destructive))", name: "Red" },
  { id: "pink", color: "#EC4899", name: "Pink" },
  { id: "teal", color: "#14B8A6", name: "Teal" },
  { id: "orange", color: "#F97316", name: "Orange" },
  { id: "indigo", color: "#6366F1", name: "Indigo" },
  { id: "gray", color: "hsl(var(--muted-foreground))", name: "Gray" },
];

/** Light tint of a group colour. Works for hex and hsl(var(--x)) values alike. */
const tint = (color: string, percent: number) => `color-mix(in srgb, ${color} ${percent}%, transparent)`;

const groupTypes = [
  { id: "segment", name: "Segment", description: "Group by behavior or characteristics" },
  { id: "tier", name: "Tier", description: "Group by value or subscription level" },
  { id: "industry", name: "Industry", description: "Group by business sector" },
  { id: "region", name: "Region", description: "Group by geographic location" },
  { id: "custom", name: "Custom", description: "Custom grouping criteria" },
];

// ============================================
// UTILITY FUNCTIONS
// ============================================

const formatCurrency = (amount: number): string => {
  return new Intl.NumberFormat("en-CA", {
    style: "currency",
    currency: "CAD",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
};

const formatDate = (date: Date): string => {
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
};

const formatNumber = (num: number): string => {
  return new Intl.NumberFormat("en-CA").format(num);
};

const getInitials = (name: string): string => {
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase();
};

const getTypeInfo = (type: string) => {
  return groupTypes.find((t) => t.id === type) || groupTypes[4];
};

const getRelativeTime = (date: Date): string => {
  const now = new Date();
  const diffInDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));

  if (diffInDays === 0) return "Today";
  if (diffInDays === 1) return "Yesterday";
  if (diffInDays < 7) return `${diffInDays} days ago`;
  if (diffInDays < 30) return `${Math.floor(diffInDays / 7)} weeks ago`;
  return formatDate(date);
};

// ============================================
// TEMPLATE HELPERS (Planora Contacts.jsx row / company card)
// ============================================

/** Group icon id → template icon name. */
const GROUP_TPL_ICON: Record<string, string> = {
  users: "users",
  crown: "crown",
  gem: "sparkle",
  star: "star",
  shield: "shield",
  heart: "heart",
  award: "trophy",
  target: "target",
  zap: "zap",
  building: "building",
  briefcase: "briefcase",
  globe: "globe",
  folder: "archive",
  layers: "layers",
  tag: "tag",
};

const GROUP_TYPE_TONE: Record<string, string> = {
  segment: "accent",
  tier: "amber",
  industry: "blue",
  region: "teal",
  custom: "muted",
};

const GROUP_TYPE_ICON: Record<string, string> = {
  segment: "pie",
  tier: "crown",
  industry: "building",
  region: "globe",
  custom: "tag",
};

const csvCell = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;

const downloadCsv = (filename: string, rows: unknown[][]) => {
  const csv = rows.map((row) => row.map(csvCell).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

const slugOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "group";

/** Download the real members of a group as CSV. */
const exportGroupMembers = (group: ClientGroup) =>
  downloadCsv(`${slugOf(group.name)}-members.csv`, [
    ["Name", "Company", "Email", "Phone", "Status", "Revenue"],
    ...group.members.map((m) => [m.name, m.company, m.email, m.phone, m.status, m.totalRevenue]),
  ]);

/** Open the mail client addressed to every member with an email. */
const emailGroup = (group: ClientGroup) => {
  const emails = group.members.map((m) => m.email).filter(Boolean);
  if (emails.length) window.location.href = `mailto:?bcc=${emails.map(encodeURIComponent).join(",")}`;
};

type GroupActionProps = {
  group: ClientGroup;
  onClick: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onManageMembers: () => void;
};

const groupMenu = (p: GroupActionProps) => {
  const hasEmails = p.group.members.some((m) => m.email);
  return [
    { label: "View Details", icon: "eye", run: p.onClick },
    { label: "Manage Members", icon: "users", run: p.onManageMembers },
    { label: "Edit Group", icon: "edit", run: p.onEdit },
    "divider",
    ...(hasEmails ? [{ label: "Email Group", icon: "mail", run: () => emailGroup(p.group) }] : []),
    { label: "Export Members", icon: "download", run: () => exportGroupMembers(p.group) },
    ...(!p.group.isDefault ? ["divider", { label: "Delete", icon: "trash", tone: "danger", run: p.onDelete }] : []),
  ];
};

const GroupIcon = ({ group, size = 40 }: { group: ClientGroup; size?: number }) => (
  <span
    className="lp-ic"
    style={{ "--kc": group.color, width: size, height: size, borderRadius: Math.round(size / 3.4) } as React.CSSProperties}
    aria-hidden="true"
  >
    <TplIcon name={GROUP_TPL_ICON[group.icon] || "users"} size={Math.round(size * 0.48)} />
  </span>
);

const MemberStack = ({ group, max }: { group: ClientGroup; max: number }) =>
  group.members.length ? (
    <AvatarStack
      people={group.members.map((m) => ({ id: m.id, name: m.name || m.email || "Client", hue: hueOf(m.name || m.id) }))}
      max={max}
      size={26}
    />
  ) : (
    <span className="muted">No members yet</span>
  );

// ============================================
// GROUP CARD COMPONENT (template `.co-card`)
// ============================================

const GroupCard = ({ index = 0, ...p }: GroupActionProps & { index?: number }) => {
  const { group } = p;
  const typeInfo = getTypeInfo(group.type);
  return (
    <Card
      as="article"
      className="co-card"
      style={{ "--i": index, "--lc": group.color }}
      role="button"
      tabIndex={0}
      onClick={p.onClick}
      onKeyDown={(event: React.KeyboardEvent) => {
        if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
        event.preventDefault();
        p.onClick();
      }}
    >
      <span className="co-band" />
      <div className="co-top">
        <GroupIcon group={group} size={46} />
        <div className="co-name">
          <h4>{group.name}</h4>
          <small>{group.description || typeInfo.description}</small>
        </div>
        <span onClick={(e) => e.stopPropagation()}>
          <Menu icon="dotsV" size={18} label={`Actions for ${group.name}`} items={groupMenu(p)} />
        </span>
      </div>
      <div className="lp-chips" style={{ margin: "14px 0 0" }}>
        <Chip tone={GROUP_TYPE_TONE[group.type] || "muted"} dot>
          {typeInfo.name}
        </Chip>
        {group.isDefault ? <Chip tone="muted">Default</Chip> : null}
        {group.isAutomatic ? <Chip tone="amber">Auto-updated</Chip> : null}
      </div>
      <dl className="co-stats">
        <div>
          <dt>Members</dt>
          <dd>{formatNumber(group.memberCount)}</dd>
        </div>
        <div>
          <dt>Total Revenue</dt>
          <dd>{formatCurrency(group.totalRevenue)}</dd>
        </div>
        <div>
          <dt>Avg Revenue</dt>
          <dd>{formatCurrency(group.avgRevenue)}</dd>
        </div>
        <div>
          <dt>Created by</dt>
          <dd>{group.createdBy}</dd>
        </div>
      </dl>
      <div className="co-foot">
        <MemberStack group={group} max={5} />
        <span className="muted">Updated {getRelativeTime(group.updatedAt || group.createdAt)}</span>
      </div>
    </Card>
  );
};

const MobileGroupCard = ({
  group,
  onView,
  onEdit,
  onManageMembers,
  onDelete,
}: {
  group: ClientGroup;
  onView: () => void;
  onEdit: () => void;
  onManageMembers: () => void;
  onDelete: () => void;
}) => (
  <SwipeActionCard onView={onView} onDelete={onDelete}>
    <GroupCard group={group} onClick={onView} onEdit={onEdit} onDelete={onDelete} onManageMembers={onManageMembers} />
  </SwipeActionCard>
);

// ============================================
// GROUP TABLE ROW COMPONENT (template `.ct-table` row)
// ============================================

const GroupTableRow = ({ index = 0, ...p }: GroupActionProps & { index?: number }) => {
  const { group } = p;
  const typeInfo = getTypeInfo(group.type);
  const { isTablet } = useIsMobile();
  return (
    <tr className="click" style={{ "--i": index } as React.CSSProperties} onClick={p.onClick}>
      <td className="td-person">
        <div className="person">
          <GroupIcon group={group} size={38} />
          <div>
            <strong>
              {group.name}
              {group.isDefault ? (
                <Chip tone="muted" className="sm" style={{ marginLeft: 8 }}>
                  Default
                </Chip>
              ) : null}
              {group.isAutomatic ? (
                <span data-tip="Auto-updated" style={{ marginLeft: 6, color: "var(--amber)", display: "inline-flex", verticalAlign: "middle" }}>
                  <TplIcon name="zap" size={13} />
                </span>
              ) : null}
            </strong>
            <small>{group.description || "—"}</small>
          </div>
        </div>
      </td>
      <td>
        <Chip tone={GROUP_TYPE_TONE[group.type] || "muted"} dot>
          {typeInfo.name}
        </Chip>
      </td>
      <td>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <MemberStack group={group} max={3} />
          {group.memberCount > 0 ? <b>{group.memberCount}</b> : null}
        </span>
      </td>
      <td className="num">{formatCurrency(group.totalRevenue)}</td>
      {!isTablet && <td className="num muted">{formatCurrency(group.avgRevenue)}</td>}
      {!isTablet && <td className="muted nowrap">{formatDate(group.createdAt)}</td>}
      <td className="td-menu" onClick={(e) => e.stopPropagation()}>
        <span className="lp-acts">
          <button type="button" className="icon-btn sm" onClick={p.onManageMembers} aria-label={`Manage members of ${group.name}`} data-tip="Manage Members">
            <TplIcon name="users" size={16} />
          </button>
          <button type="button" className="icon-btn sm" onClick={p.onEdit} aria-label={`Edit ${group.name}`} data-tip="Edit">
            <TplIcon name="edit" size={16} />
          </button>
          <Menu label={`Actions for ${group.name}`} items={groupMenu(p)} />
        </span>
      </td>
    </tr>
  );
};

// ============================================
// GROUP FORM DIALOG
// ============================================

const GroupFormDialog = ({
  isOpen,
  onClose,
  group,
  onSubmit,
}: {
  isOpen: boolean;
  onClose: () => void;
  group: ClientGroup | null;
  onSubmit: (data: Partial<ClientGroup>) => Promise<boolean>;
}) => {
  const [saving, setSaving] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    description: "",
    color: "hsl(var(--info))",
    icon: "users",
    type: "custom" as ClientGroup["type"],
    isAutomatic: false,
  });

  useEffect(() => {
    if (group) {
      setFormData({
        name: group.name,
        description: group.description || "",
        color: group.color,
        icon: group.icon,
        type: group.type,
        isAutomatic: group.isAutomatic,
      });
    } else {
      setFormData({
        name: "",
        description: "",
        color: "hsl(var(--info))",
        icon: "users",
        type: "custom",
        isAutomatic: false,
      });
    }
  }, [group, isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim() || saving) return;

    // Keep the dialog (and the typed values) open until the save succeeds.
    setSaving(true);
    try {
      const ok = await onSubmit(formData);
      if (ok) onClose();
    } finally {
      setSaving(false);
    }
  };

  const SelectedIcon = groupIcons[formData.icon] || Users;

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[500px] p-0 rounded-md overflow-hidden max-h-[90vh]">
        <div className="p-6 border-b border-border bg-success/10">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-foreground">
              {group ? "Edit Group" : "Create New Group"}
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              {group ? "Update group settings" : "Create a new client group for better organization"}
            </DialogDescription>
          </DialogHeader>
        </div>

        <form onSubmit={handleSubmit} className="max-h-[calc(90vh-88px)] overflow-y-auto p-6 space-y-5">
          {/* Group Name */}
          <div className="space-y-2">
            <Label className="text-sm font-medium text-muted-foreground">
              Group Name <span className="text-destructive">*</span>
            </Label>
            <Input
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder="e.g., Enterprise Clients, VIP Members"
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
              placeholder="Describe this group's purpose..."
              rows={3}
              className="rounded-md resize-none"
            />
          </div>

          {/* Type */}
          <div className="space-y-2">
            <Label className="text-sm font-medium text-muted-foreground">Group Type</Label>
            <Select
              value={formData.type}
              onValueChange={(val) => setFormData({ ...formData, type: val as ClientGroup["type"] })}
            >
              <SelectTrigger className="h-11 rounded-md">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="rounded-md">
                {groupTypes.map((type) => (
                  <SelectItem key={type.id} value={type.id} className="rounded-md">
                    <div>
                      <p className="font-medium">{type.name}</p>
                      <p className="text-xs text-muted-foreground">{type.description}</p>
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Icon Selection */}
          <div className="space-y-2">
            <Label className="text-sm font-medium text-muted-foreground">Icon</Label>
            <div className="flex flex-wrap gap-2">
              {Object.entries(groupIcons).map(([key, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFormData({ ...formData, icon: key })}
                  className={cn(
                    "w-10 h-10 rounded-md flex items-center justify-center transition-all",
                    formData.icon === key
                      ? "ring-2 ring-primary ring-offset-2"
                      : "hover:bg-brand-hover"
                  )}
                  style={{
                    backgroundColor: formData.icon === key ? tint(formData.color, 8) : undefined,
                  }}
                >
                  <Icon
                    size={20}
                    style={{ color: formData.icon === key ? formData.color: "hsl(var(--muted-foreground))" }}
                  />
                </button>
              ))}
            </div>
          </div>

          {/* Color Selection */}
          <div className="space-y-2">
            <Label className="text-sm font-medium text-muted-foreground">Color</Label>
            <div className="flex flex-wrap gap-2">
              {groupColors.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setFormData({ ...formData, color: c.color })}
                  className={cn(
                    "w-8 h-8 rounded-md transition-all",
                    formData.color === c.color && "ring-2 ring-offset-2 ring-primary"
                  )}
                  style={{ backgroundColor: c.color }}
                  title={c.name}
                  aria-label={`${c.name} colour`}
                  aria-pressed={formData.color === c.color}
                />
              ))}
            </div>
          </div>

          {/* Preview */}
          <div className="p-4 bg-background rounded-md">
            <p className="text-xs text-muted-foreground mb-3">Preview</p>
            <div className="flex items-center gap-3">
              <div
                className="w-12 h-12 rounded-md flex items-center justify-center"
                style={{ backgroundColor: tint(formData.color, 8) }}
              >
                <SelectedIcon size={24} style={{ color: formData.color }} />
              </div>
              <div>
                <p className="font-semibold text-foreground">
                  {formData.name || "Group Name"}
                </p>
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium capitalize"
                  style={{ backgroundColor: tint(formData.color, 6), color: formData.color }}
                >
                  {getTypeInfo(formData.type).name}
                </span>
              </div>
            </div>
          </div>

          {/* Auto-update Toggle */}
          <div className="flex items-center justify-between p-4 bg-background rounded-md">
            <div className="flex items-center gap-3">
              <Zap size={18} className="text-warning" />
              <div>
                <p className="font-medium text-foreground" id="group-auto-update-label">Auto-update Members</p>
                <p className="text-xs text-muted-foreground">
                  Rule-based membership is not available yet. Add members with Manage Members.
                </p>
              </div>
            </div>
            <Switch
              checked={formData.isAutomatic}
              disabled
              aria-labelledby="group-auto-update-label"
              onCheckedChange={(checked) => setFormData({ ...formData, isAutomatic: checked })}
              className="data-[state=checked]:bg-primary"
            />
          </div>

          <DialogFooter className="pt-4 gap-3">
            <Button type="button" variant="outline" onClick={onClose} className="rounded-md">
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!formData.name.trim() || saving}
              className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md"
            >
              {group ? (
                <>
                  <Check size={16} className="mr-2" /> Update Group
                </>
              ) : (
                <>
                  <Plus size={16} className="mr-2" /> Create Group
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
// MANAGE MEMBERS DIALOG
// ============================================

export const ManageMembersDialog = ({
  isOpen,
  onClose,
  group,
  allClients,
  onUpdateMembers,
}: {
  isOpen: boolean;
  onClose: () => void;
  group: ClientGroup | null;
  allClients: Client[];
  onUpdateMembers: (members: Client[]) => void | Promise<void>;
}) => {
  const { isMobile } = useIsMobile();
  const [selectedMembers, setSelectedMembers] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    if (group) {
      setSelectedMembers(new Set(group.members.map((m) => m.id)));
    }
  }, [group, isOpen]);

  if (!group) return null;

  const filteredClients = allClients.filter((client) => {
    const query = searchQuery.toLowerCase();
    return (
      client.name.toLowerCase().includes(query) ||
      client.email.toLowerCase().includes(query) ||
      client.company.toLowerCase().includes(query)
    );
  });

  const toggleMember = (clientId: string) => {
    setSelectedMembers((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(clientId)) {
        newSet.delete(clientId);
      } else {
        newSet.add(clientId);
      }
      return newSet;
    });
  };

  const handleSave = () => {
    const members = allClients.filter((c) => selectedMembers.has(c.id));
    void onUpdateMembers(members);
    onClose();
  };

  const IconComponent = groupIcons[group.icon] || Users;

  const content = (
    <>
        <div
          className="p-6 border-b border-border"
          style={{ background: `linear-gradient(to right, ${group.color}10, transparent)` }}
        >
          {isMobile ? (
            <DrawerHeader className="p-0 text-left">
              <div className="flex items-center gap-3">
                <div
                  className="w-12 h-12 rounded-md flex items-center justify-center"
                  style={{ backgroundColor: tint(group.color, 12) }}
                >
                  <IconComponent size={24} style={{ color: group.color }} />
                </div>
                <div>
                  <DrawerTitle className="text-xl font-bold text-foreground">
                    Manage Members
                  </DrawerTitle>
                  <DrawerDescription className="text-muted-foreground">
                    {group.name} • {selectedMembers.size} members selected
                  </DrawerDescription>
                </div>
              </div>
            </DrawerHeader>
          ) : (
            <DialogHeader>
            <div className="flex items-center gap-3">
              <div
                className="w-12 h-12 rounded-md flex items-center justify-center"
                style={{ backgroundColor: tint(group.color, 12) }}
              >
                <IconComponent size={24} style={{ color: group.color }} />
              </div>
              <div>
                <DialogTitle className="text-xl font-bold text-foreground">
                  Manage Members
                </DialogTitle>
                <DialogDescription className="text-muted-foreground">
                  {group.name} • {selectedMembers.size} members selected
                </DialogDescription>
                </div>
              </div>
            </DialogHeader>
          )}
        </div>

        <div className="p-4 border-b border-border">
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search clients..."
              className="pl-9 h-10 rounded-md border-border"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto max-h-[400px] p-4">
          <div className="space-y-2">
            {filteredClients.map((client) => {
              const isSelected = selectedMembers.has(client.id);

              return (
                <div
                  key={client.id}
                  onClick={() => toggleMember(client.id)}
                  className={cn(
                    "flex items-center gap-3 p-3 rounded-md cursor-pointer transition-all",
                    isSelected
                      ? "bg-primary/10 border border-primary/30"
                      : "hover:bg-background border border-transparent"
                  )}
                >
                  <Checkbox
                    checked={isSelected}
                    onCheckedChange={() => toggleMember(client.id)}
                    // The row also toggles on click; stop the checkbox's click reaching it, or the
                    // two toggles cancel out and the box never changes (NEW-006).
                    onClick={(event) => event.stopPropagation()}
                    aria-label={`Select ${client.name}`}
                    className="data-[state=checked]:bg-primary data-[state=checked]:border-primary"
                  />
                  <Avatar className="h-10 w-10">
                    <AvatarImage src={client.avatar} />
                    <AvatarFallback className="bg-border text-sm">
                      {getInitials(client.name)}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-foreground">{client.name}</p>
                    <p className="text-sm text-muted-foreground truncate">{client.company}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-medium text-foreground">
                      {formatCurrency(client.totalRevenue)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {client.projectsCount} projects
                    </p>
                  </div>
                  {isSelected && (
                    <Check size={16} className="text-primary" />
                  )}
                </div>
              );
            })}

            {filteredClients.length === 0 && (
              <div className="text-center py-8">
                <Users size={32} className="text-muted-foreground mx-auto mb-2" />
                <p className="text-muted-foreground">No clients found</p>
              </div>
            )}
          </div>
        </div>

        <div className="p-6 pt-4 border-t border-border">
          <div className="flex-1 text-sm text-muted-foreground">
            {selectedMembers.size} of {allClients.length} clients selected
          </div>
          <div className="mt-3 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={onClose} className="rounded-md">
              Cancel
            </Button>
            <Button
              onClick={handleSave}
              className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md"
            >
              <Check size={16} className="mr-2" />
              Save Changes
            </Button>
          </div>
        </div>
      </>
  );

  if (isMobile) {
    return (
      <Drawer open={isOpen} onOpenChange={onClose}>
        <DrawerContent className="max-h-[90vh] rounded-t-[24px] border-none bg-card">
          <div className="overflow-y-auto">{content}</div>
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[600px] p-0 rounded-md overflow-hidden max-h-[80vh]">
        {content}
      </DialogContent>
    </Dialog>
  );
};

// ============================================
// GROUP DETAILS DIALOG
// ============================================

const GroupDetailsDialog = ({
  isOpen,
  onClose,
  group,
  onEdit,
  onManageMembers,
}: {
  isOpen: boolean;
  onClose: () => void;
  group: ClientGroup | null;
  onEdit: () => void;
  onManageMembers: () => void;
}) => {
  const { isMobile } = useIsMobile();
  if (!group) return null;

  const IconComponent = groupIcons[group.icon] || Users;
  const typeInfo = getTypeInfo(group.type);

  // Calculate stats
  const activeMembers = group.members.filter((m) => m.status === "active").length;
  const avgProjects = group.members.length > 0
    ? Math.round(group.members.reduce((acc, m) => acc + m.projectsCount, 0) / group.members.length)
    : 0;

  const content = (
    <>
        {/* Header */}
        <div
          className="p-6 border-b border-border"
          style={{ background: `linear-gradient(to right, ${group.color}15, transparent)` }}
        >
          <div className="flex items-start justify-between">
            <div className="flex items-start gap-4">
              <div
                className="w-16 h-16 rounded-md flex items-center justify-center"
                style={{ backgroundColor: tint(group.color, 12) }}
              >
                <IconComponent size={32} style={{ color: group.color }} />
              </div>
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <h2 className="text-xl font-bold text-foreground">{group.name}</h2>
                  {group.isDefault && (
                    <span className="px-2 py-0.5 bg-border text-muted-foreground text-xs font-medium rounded">
                      Default
                    </span>
                  )}
                  {group.isAutomatic && (
                    <span className="px-2 py-0.5 bg-warning/10 text-warning text-xs font-medium rounded flex items-center gap-1">
                      <Zap size={10} /> Auto
                    </span>
                  )}
                </div>
                <p className="text-muted-foreground mb-2">{group.description}</p>
                <span
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-sm font-medium capitalize"
                  style={{ backgroundColor: tint(group.color, 8), color: group.color }}
                >
                  <Tag size={14} />
                  {typeInfo.name}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="page-shell">
          {/* Stats Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="p-4 bg-background rounded-md text-center">
              <p className="text-xl sm:text-2xl font-bold text-foreground">{group.memberCount}</p>
              <p className="text-sm text-muted-foreground">Total Members</p>
            </div>
            <div className="p-4 bg-success/10 rounded-md text-center">
              <p className="text-xl sm:text-2xl font-bold text-success">{activeMembers}</p>
              <p className="text-sm text-muted-foreground">Active</p>
            </div>
            <div className="p-4 bg-primary/10 rounded-md text-center">
              <p className="text-xl sm:text-2xl font-bold text-primary">{formatCurrency(group.totalRevenue)}</p>
              <p className="text-sm text-muted-foreground">Total Revenue</p>
            </div>
            <div className="p-4 bg-warning/10 rounded-md text-center">
              <p className="text-xl sm:text-2xl font-bold text-warning">{avgProjects}</p>
              <p className="text-sm text-muted-foreground">Avg Projects</p>
            </div>
          </div>

          {/* Auto Rules */}
          {group.isAutomatic && group.rules && group.rules.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-foreground mb-3 flex items-center gap-2">
                <Zap size={16} className="text-warning" />
                Automatic Membership Rules
              </h3>
              <div className="space-y-2">
                {group.rules.map((rule) => (
                  <div
                    key={rule.id}
                    className="flex items-center gap-3 p-3 bg-warning/10 border border-warning rounded-md text-sm"
                  >
                    <span className="font-medium text-border capitalize">{rule.field}</span>
                    <span className="text-muted-foreground">{rule.operator.replace(/([A-Z])/g, ' $1').toLowerCase()}</span>
                    <span className="font-medium text-foreground">{rule.value}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Members List */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-foreground">
                Members ({group.memberCount})
              </h3>
              <Button
                variant="outline"
                size="sm"
                onClick={onManageMembers}
                className="rounded-md"
              >
                <UserPlus size={14} className="mr-1" />
                Manage
              </Button>
            </div>
            <div className="border border-border rounded-md overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow className="bg-background">
                    <TableHead>Client</TableHead>
                    <TableHead>Company</TableHead>
                    <TableHead>Revenue</TableHead>
                    <TableHead>Projects</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {group.members.slice(0, 5).map((member) => (
                    <TableRow key={member.id} className="hover:bg-background">
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <Avatar className="h-8 w-8">
                            <AvatarImage src={member.avatar} />
                            <AvatarFallback className="text-xs bg-border">
                              {getInitials(member.name)}
                            </AvatarFallback>
                          </Avatar>
                          <div>
                            <p className="font-medium text-foreground">{member.name}</p>
                            <p className="text-xs text-muted-foreground">{member.email}</p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">{member.company}</TableCell>
                      <TableCell className="font-medium text-foreground">
                        {formatCurrency(member.totalRevenue)}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">{member.projectsCount}</TableCell>
                      <TableCell>
                        <span
                          className={cn(
                            "px-2 py-1 rounded-full text-xs font-medium capitalize",
                            member.status === "active" && "bg-success/10 text-success",
                            member.status === "inactive" && "bg-subtle text-muted-foreground",
                            member.status === "pending" && "bg-warning/10 text-warning"
                          )}
                        >
                          {member.status}
                        </span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {group.memberCount > 5 && (
                <div className="p-3 text-center border-t border-border">
                  <Button variant="link" size="sm" onClick={onManageMembers}>
                    View all {group.memberCount} members
                  </Button>
                </div>
              )}
            </div>
          </div>

          {/* Meta Info */}
          <div className="pt-4 border-t border-border grid grid-cols-2 gap-4 text-sm">
            <div>
              <p className="text-muted-foreground">Created by</p>
              <p className="font-medium text-foreground">{group.createdBy}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Created on</p>
              <p className="font-medium text-foreground">{formatDate(group.createdAt)}</p>
            </div>
          </div>
        </div>

        <div className="border-t border-border p-6 pt-0">
          <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
          <Button
            variant="outline"
            className="rounded-md gap-2"
            onClick={() => emailGroup(group)}
            disabled={!group.members.some((m) => m.email)}
            title={group.members.some((m) => m.email) ? undefined : "No members with an email address"}
          >
            <Mail size={16} />
            Email Group
          </Button>
          <Button
            variant="outline"
            className="rounded-md gap-2"
            onClick={() => exportGroupMembers(group)}
            disabled={group.members.length === 0}
          >
            <Download size={16} />
            Export
          </Button>
          <Button
            onClick={onEdit}
            className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md gap-2"
          >
            <Pencil size={16} />
            Edit Group
          </Button>
          </div>
        </div>
      </>
  );

  if (isMobile) {
    return (
      <Drawer open={isOpen} onOpenChange={onClose}>
        <DrawerContent className="max-h-[92vh] rounded-t-[24px] border-none bg-card">
          <div className="overflow-y-auto">{content}</div>
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[700px] p-0 rounded-md overflow-hidden max-h-[90vh] overflow-y-auto">
        {content}
      </DialogContent>
    </Dialog>
  );
};

// ============================================
// MAIN CLIENT GROUPS PAGE
// ============================================

const ClientGroupsPage = () => {
  const { toast } = useToast();
  const { isMobile, isTablet } = useIsMobile();

  // State
  const [groups, setGroups] = useState<ClientGroup[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedType, setSelectedType] = useState<string>("all");
  const [sortBy, setSortBy] = useState<"name" | "members" | "revenue" | "created">("name");

  // Dialog states
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [isMembersOpen, setIsMembersOpen] = useState(false);
  const [isDeleteAlertOpen, setIsDeleteAlertOpen] = useState(false);
  const [currentGroup, setCurrentGroup] = useState<ClientGroup | null>(null);
  const [isFilterDrawerOpen, setIsFilterDrawerOpen] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(
    typeof window !== "undefined" ? !window.navigator.onLine : false
  );

  // ── Fetch data from API ───────────────────────────
  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      const [groupsData, clientsData] = await Promise.all([
        getGroups(),
        getAllClients().catch(() => []),
      ]);

      const normClients: Client[] = (clientsData as any[]).map((c: any) => ({
        id: c.id,
        name: c.clientName || c.name || c.contactName || '',
        email: c.primaryEmail || c.email || c.contactEmail || '',
        phone: c.primaryPhone || c.phone || c.contactPhone || '',
        company: c.companyName || c.company || c.clientName || c.name || '',
        avatar: c.avatar,
        status: String(c.status || 'active').toLowerCase() as Client["status"],
        totalRevenue: Number(c.totalRevenue || c.revenue || 0),
        projectsCount: Number(c.projectsCount || c.projects?.length || 0),
        lastActivity: new Date(c.updatedAt || c.lastActivity || Date.now()),
        joinedDate: new Date(c.createdAt || c.joinedDate || Date.now()),
        tags: c.tags || [],
      }));

      const normGroups: ClientGroup[] = (groupsData as any[]).map((g: any) => {
        const members = (g.members || []).map((m: any) => {
          const client = normClients.find(c => c.id === (m.clientId || m.id));
          return client || {
            id: m.clientId || m.id,
            name: m.clientName || m.name || '',
            email: m.email || '',
            phone: m.phone || '',
            company: m.company || '',
            status: 'active' as const,
            totalRevenue: 0,
            projectsCount: 0,
            lastActivity: new Date(),
            joinedDate: new Date(),
          };
        });
        const totalRevenue = members.reduce((acc: number, m: Client) => acc + m.totalRevenue, 0);
        return {
          id: g.id,
          name: g.name,
          description: g.description || '',
          color: g.color || 'hsl(var(--info))',
          icon: g.icon || 'users',
          type: g.type || 'custom',
          members,
          memberCount: g.memberCount ?? g.membersCount ?? members.length,
          totalRevenue,
          avgRevenue: members.length > 0 ? totalRevenue / members.length : 0,
          isDefault: g.isDefault || false,
          isAutomatic: g.isAutomatic || false,
          rules: g.rules || [],
          createdBy: g.createdBy || 'System',
          createdAt: new Date(g.createdAt || Date.now()),
          updatedAt: g.updatedAt ? new Date(g.updatedAt) : undefined,
        };
      });

      setGroups(normGroups);
      setClients(normClients);
      setLoadError(null);
    } catch (err) {
      console.error('Failed to load groups', err);
      setLoadError("Failed to load client groups");
      toast({ title: 'Error', description: 'Failed to load client groups', variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => { fetchData(); }, [fetchData]);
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

  const { handlers, pullDistance, isRefreshing } = usePullToRefresh({
    enabled: isMobile,
    onRefresh: fetchData,
  });

  // Continue from where the code was cut off...

  const filteredGroups = useMemo(() => {
    let result = [...groups];

    // Search filter
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      result = result.filter(
        (g) =>
          g.name.toLowerCase().includes(query) ||
          g.description?.toLowerCase().includes(query)
      );
    }

    // Type filter
    if (selectedType !== "all") {
      result = result.filter((g) => g.type === selectedType);
    }

    // Sorting
    result.sort((a, b) => {
      switch (sortBy) {
        case "members":
          return b.memberCount - a.memberCount;
        case "revenue":
          return b.totalRevenue - a.totalRevenue;
        case "created":
          return b.createdAt.getTime() - a.createdAt.getTime();
        default:
          return a.name.localeCompare(b.name);
      }
    });

    return result;
  }, [groups, searchQuery, selectedType, sortBy]);

  // Calculate stats
  const stats: GroupStats = useMemo(() => {
    const totalRevenue = groups.reduce((acc, g) => acc + g.totalRevenue, 0);
    const topGroup = groups.reduce((max, g) =>
      g.totalRevenue > max.totalRevenue ? g : max, groups[0]
    );
    const totalMembers = groups.reduce((acc, g) => acc + g.memberCount, 0);

    return {
      totalGroups: groups.length,
      totalClients: clients.length,
      avgGroupSize: groups.length > 0 ? Math.round(totalMembers / groups.length) : 0,
      totalRevenue,
      topGroup: topGroup?.name || "N/A",
    };
  }, [groups, clients]);

  // Handlers
  const handleCreateGroup = () => {
    setCurrentGroup(null);
    setIsFormOpen(true);
  };

  const handleEditGroup = (group: ClientGroup) => {
    setCurrentGroup(group);
    setIsFormOpen(true);
  };

  const handleViewGroup = (group: ClientGroup) => {
    setCurrentGroup(group);
    setIsDetailsOpen(true);
  };

  const handleManageMembers = (group: ClientGroup) => {
    setCurrentGroup(group);
    setIsMembersOpen(true);
  };

  const handleDeleteGroup = (group: ClientGroup) => {
    setCurrentGroup(group);
    setIsDeleteAlertOpen(true);
  };

  const handleFormSubmit = async (data: Partial<ClientGroup>): Promise<boolean> => {
    try {
      if (currentGroup) {
        // Update existing group via API
        await updateGroupApi(currentGroup.id, {
          name: data.name,
          description: data.description,
          color: data.color,
          icon: data.icon,
          type: data.type,
        });
        setGroups((prev) =>
          prev.map((g) =>
            g.id === currentGroup.id
              ? { ...g, ...data, updatedAt: new Date() }
              : g
          )
        );
        toast({
          title: "Group Updated",
          description: `"${data.name}" has been updated successfully.`,
        });
      } else {
        // Create new group via API
        const created = await createGroupApi({
          name: data.name || "",
          description: data.description,
          color: data.color,
          icon: data.icon,
          type: data.type,
        });
        const newGroup: ClientGroup = {
          id: (created as any).id || `group_${Date.now()}`,
          name: data.name || "",
          description: data.description,
          color: data.color || "hsl(var(--info))",
          icon: data.icon || "users",
          type: data.type || "custom",
          members: [],
          memberCount: 0,
          totalRevenue: 0,
          avgRevenue: 0,
          isDefault: false,
          isAutomatic: data.isAutomatic || false,
          createdBy: "Current User",
          createdAt: new Date(),
        };
        setGroups((prev) => [...prev, newGroup]);
        toast({
          title: "Group Created",
          description: `"${data.name}" has been created successfully.`,
        });
      }
      return true;
    } catch (err: any) {
      console.error('Group save failed', err);
      toast({ title: 'Error', description: err?.response?.data?.message || 'Failed to save group', variant: 'destructive' });
      return false;
    }
  };

  const handleUpdateMembers = async (members: Client[]) => {
    if (!currentGroup) return;
    const group = currentGroup;

    // Persist only the diff between the saved membership and the new selection.
    const previousIds = new Set((group.members || []).map((m) => m.id));
    const nextIds = new Set(members.map((m) => m.id));
    const toAdd = [...nextIds].filter((id) => !previousIds.has(id));
    const toRemove = [...previousIds].filter((id) => !nextIds.has(id));

    if (toAdd.length === 0 && toRemove.length === 0) {
      toast({ title: "No Changes", description: `Members of "${group.name}" are unchanged.` });
      return;
    }

    try {
      if (toAdd.length > 0) await addGroupMembers(group.id, toAdd);
      const removals = await Promise.allSettled(toRemove.map((id) => removeGroupMember(group.id, id)));
      const failedRemovals = removals.filter((r) => r.status === "rejected").length;
      if (failedRemovals > 0) {
        throw new Error(`${failedRemovals} of ${toRemove.length} member removals failed`);
      }
    } catch (err) {
      console.error("Group member update failed", err);
      toast({
        title: "Error",
        description: `Failed to update members of "${group.name}". Reloading the saved membership.`,
        variant: "destructive",
      });
      // Some calls may have succeeded; reload so the UI matches the server.
      void fetchData();
      return;
    }

    const totalRevenue = members.reduce((acc, m) => acc + m.totalRevenue, 0);
    const avgRevenue = members.length > 0 ? totalRevenue / members.length : 0;

    const applyMembers = (g: ClientGroup): ClientGroup => ({
      ...g,
      members,
      memberCount: members.length,
      totalRevenue,
      avgRevenue,
      updatedAt: new Date(),
    });
    setGroups((prev) => prev.map((g) => (g.id === group.id ? applyMembers(g) : g)));
    setCurrentGroup((prev) => (prev && prev.id === group.id ? applyMembers(prev) : prev));

    toast({
      title: "Members Updated",
      description: `${members.length} members in "${group.name}".`,
    });
  };

  const confirmDeleteGroup = async () => {
    if (!currentGroup) return;

    try {
      await deleteGroupApi(currentGroup.id);
      setGroups((prev) => prev.filter((g) => g.id !== currentGroup.id));
      setIsDeleteAlertOpen(false);
      setCurrentGroup(null);
      toast({
        title: "Group Deleted",
        description: `"${currentGroup.name}" has been deleted.`,
        variant: "destructive",
      });
    } catch (err) {
      console.error('Delete failed', err);
      toast({ title: 'Error', description: 'Failed to delete group', variant: 'destructive' });
    }
  };

  // ============================================
  // RENDER
  // ============================================

  const hasActiveFilters =
    Boolean(searchQuery) || selectedType !== "all" || sortBy !== "name";

  const clearFilters = () => {
    setSearchQuery("");
    setSelectedType("all");
    setSortBy("name");
  };

  // Import groups from a CSV with a "Name" column (optional "Type" and "Description"), e.g. a file from Export.
  const importInputRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setImporting(true);
    try {
      const text = await file.text();
      const parsed = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true, transformHeader: (h) => h.trim().toLowerCase() });
      const existing = new Set(groups.map((g) => g.name.trim().toLowerCase()));
      const rows = parsed.data
        .map((r) => ({
          name: (r.name || "").trim(),
          description: (r.description || "").trim() || undefined,
          type: groupTypes.find((t) => t.id === (r.type || "").trim().toLowerCase() || t.name.toLowerCase() === (r.type || "").trim().toLowerCase())?.id || "custom",
        }))
        .filter((r) => r.name);
      if (rows.length === 0) {
        toast({ title: "Nothing to import", description: 'The file needs a "Name" column with at least one group name.', variant: "destructive" });
        return;
      }
      let created = 0;
      let skipped = 0;
      let failed = 0;
      for (const row of rows) {
        const key = row.name.toLowerCase();
        if (existing.has(key)) { skipped += 1; continue; }
        try {
          await createGroupApi({ name: row.name, description: row.description, type: row.type, color: "hsl(var(--info))", icon: "users" });
          existing.add(key);
          created += 1;
        } catch {
          failed += 1;
        }
      }
      toast({
        title: failed ? "Import finished with errors" : "Groups imported",
        description: `${created} created${skipped ? `, ${skipped} skipped (name already exists)` : ""}${failed ? `, ${failed} failed` : ""}.`,
        variant: failed ? "destructive" : undefined,
      });
      if (created) await fetchData();
    } catch {
      toast({ title: "Import failed", description: "Could not read that file. Use a CSV with a Name column.", variant: "destructive" });
    } finally {
      setImporting(false);
    }
  };

  const handleExportGroups = () =>
    downloadCsv("client-groups.csv", [
      ["Name", "Type", "Description", "Members", "Total Revenue", "Avg Revenue", "Default", "Automatic", "Created By", "Created"],
      ...filteredGroups.map((g) => [
        g.name,
        getTypeInfo(g.type).name,
        g.description,
        g.memberCount,
        g.totalRevenue,
        Math.round(g.avgRevenue),
        g.isDefault ? "Yes" : "No",
        g.isAutomatic ? "Yes" : "No",
        g.createdBy,
        g.createdAt.toISOString().slice(0, 10),
      ]),
    ]);

  const typeCounts = groupTypes.map((type) => ({ id: type.id, name: type.name, v: groups.filter((g) => g.type === type.id).length }));
  const typeColors = groupTypes.map((type) => TONE_COLOR[GROUP_TYPE_TONE[type.id] || "muted"]);
  const sortOptions = [
    { value: "name", label: "Name" },
    { value: "members", label: "Members" },
    { value: "revenue", label: "Revenue" },
    { value: "created", label: "Date Created" },
  ];
  const typeOptions = [{ value: "all", label: "All Types" }, ...groupTypes.map((type) => ({ value: type.id, label: type.name }))];
  const totalMembers = groups.reduce((acc, g) => acc + g.memberCount, 0);
  const topGroupRevenue = groups.reduce((max, g) => Math.max(max, g.totalRevenue), 0);

  return (
    <TplPage
      root="lp-page client-groups-page"
      testId="client-groups-page"
      onTouchStart={handlers.onTouchStart}
      onTouchMove={handlers.onTouchMove}
      onTouchEnd={handlers.onTouchEnd}
    >
      <PullToRefreshIndicator pullDistance={isMobile ? pullDistance : 0} isRefreshing={isRefreshing} />

      <PageHead eyebrow="Clients" title="Client Groups" sub="Organize and segment your clients for targeted management">
        {isMobile ? (
          <>
            <button type="button" className="icon-btn" onClick={fetchData} aria-label="Refresh groups" data-tip="Refresh">
              <TplIcon name="refresh" size={17} className={loading ? "spin" : undefined} />
            </button>
            <button type="button" className="icon-btn" onClick={() => setIsFilterDrawerOpen(true)} aria-label="Open filters" data-tip="Filters">
              <TplIcon name="filter" size={17} />
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn outline" onClick={() => importInputRef.current?.click()} disabled={importing} title="Import groups from a CSV with a Name column">
              <TplIcon name="upload" size={16} /> {importing ? "Importing…" : "Import"}
            </button>
            <input ref={importInputRef} type="file" accept=".csv,text/csv" hidden onChange={handleImportFile} aria-label="Import groups CSV" />
            <button type="button" className="btn outline" onClick={handleExportGroups} disabled={filteredGroups.length === 0}>
              <TplIcon name="download" size={16} /> Export
            </button>
            <button type="button" className="btn accent" onClick={handleCreateGroup}>
              <TplIcon name="plus" size={17} stroke={2.4} /> Create Group
            </button>
          </>
        )}
      </PageHead>

      {isOffline ? <TplNotice>You&apos;re offline. Showing the most recently loaded client groups.</TplNotice> : null}

      <KpiRow
        cards={[
          { id: "groups", label: "Total Groups", icon: "layers", value: stats.totalGroups, note: `${groups.filter((g) => g.isAutomatic).length} auto-updated`, color: "var(--accent)" },
          { id: "clients", label: "Total Clients", icon: "users", value: stats.totalClients, note: `${formatNumber(totalMembers)} memberships`, color: "var(--blue)" },
          { id: "avg", label: "Avg Group Size", icon: "target", value: stats.avgGroupSize, note: "clients per group", color: "var(--green)" },
          { id: "revenue", label: "Total Revenue", icon: "dollar", value: stats.totalRevenue, fmt: (n) => formatCurrency(n), note: "across all groups", color: "var(--teal)" },
          {
            id: "top",
            label: "Top Group",
            icon: "crown",
            value: 0,
            display: stats.topGroup,
            note: groups.length ? `by revenue · ${formatCurrency(topGroupRevenue)}` : "by revenue",
            color: "var(--amber)",
            ring: stats.totalRevenue > 0 ? topGroupRevenue / stats.totalRevenue : undefined,
          },
        ]}
      />

      <div className="lp-split">
        <aside className="lp-rail">
          <Card d={180}>
            <CardHead title="Group types" sub="Filter by how groups are built" />
            <div className="lp-quick">
              <button type="button" className={cn(selectedType === "all" && "on")} onClick={() => setSelectedType("all")}>
                <TplIcon name="layers" size={16} />
                <span>All Types</span>
                <b>{groups.length}</b>
              </button>
              {typeCounts.map((type) => (
                <button key={type.id} type="button" className={cn(selectedType === type.id && "on")} onClick={() => setSelectedType(type.id)}>
                  <TplIcon name={GROUP_TYPE_ICON[type.id] || "tag"} size={16} />
                  <span>{type.name}</span>
                  <b>{type.v}</b>
                </button>
              ))}
            </div>
          </Card>
          <Card className="src-card" d={240}>
            <CardHead title="Groups by type" sub="Across every client group" />
            {groups.length ? (
              <>
                <div style={{ display: "grid", placeItems: "center", margin: "6px 0 14px" }}>
                  <Donut data={typeCounts} colors={typeColors} size={150} stroke={20}>
                    <span className="donut-txt">
                      <small>Total</small>
                      <strong>{groups.length}</strong>
                      <em>groups</em>
                    </span>
                  </Donut>
                </div>
                <ul className="src-legend">
                  {typeCounts.map((item, index) => (
                    <li key={item.id} style={{ "--i": index } as React.CSSProperties}>
                      <i className="sw" style={{ background: typeColors[index] }} />
                      <span>{item.name}</span>
                      <b>{item.v}</b>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="lp-muted">Types appear as groups are created.</p>
            )}
          </Card>
        </aside>

        <Card className="ct-table-card" d={200}>
          <div className="toolbar">
            <SearchInput value={searchQuery} onChange={(value: string) => setSearchQuery(value)} placeholder="Search groups..." />
            <span className="grow" />
            {!isMobile ? (
              <>
                <TSelect value={selectedType} onChange={(value: string) => setSelectedType(value)} label="Type" icon="filter" options={typeOptions} />
                <TSelect value={sortBy} onChange={(value: string) => setSortBy(value as typeof sortBy)} label="Sort by" icon="sort" options={sortOptions} />
              </>
            ) : null}
            <Segmented
              size="sm"
              iconOnly
              label="View"
              value={viewMode}
              onChange={(value: "grid" | "list") => setViewMode(value)}
              items={[
                { value: "list", label: "List", icon: "list" },
                { value: "grid", label: "Cards", icon: "grid" },
              ]}
            />
            {!isMobile ? (
              <button type="button" className="icon-btn" onClick={fetchData} disabled={loading} aria-label="Refresh groups" data-tip="Refresh">
                <TplIcon name="refresh" size={17} className={loading ? "spin" : undefined} />
              </button>
            ) : null}
          </div>

          {hasActiveFilters && (
            <div className="lp-chips">
              {searchQuery && (
                <button type="button" className="filter-chip" onClick={() => setSearchQuery("")}>
                  Search: "{searchQuery}" <TplIcon name="close" size={12} />
                </button>
              )}
              {selectedType !== "all" && (
                <button type="button" className="filter-chip" onClick={() => setSelectedType("all")}>
                  Type: {getTypeInfo(selectedType).name} <TplIcon name="close" size={12} />
                </button>
              )}
              {sortBy !== "name" && (
                <button type="button" className="filter-chip" onClick={() => setSortBy("name")}>
                  Sort: {sortOptions.find((o) => o.value === sortBy)?.label} <TplIcon name="close" size={12} />
                </button>
              )}
              <button type="button" className="link-btn" onClick={clearFilters}>
                Clear
              </button>
            </div>
          )}

          {loading ? (
            <TplLoading rows={isMobile ? 4 : 6} />
          ) : loadError ? (
            <TplError title="Couldn't load client groups" body={loadError} onRetry={fetchData} />
          ) : filteredGroups.length === 0 ? (
            <Empty
              icon="layers"
              title={hasActiveFilters ? "No matching groups" : "No groups found"}
              body={hasActiveFilters ? "Try adjusting your search or filters to find a group." : "Create your first client group to start organizing your clients."}
              action={
                <span style={{ display: "inline-flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
                  {hasActiveFilters ? (
                    <button type="button" className="btn sm outline" onClick={clearFilters}>
                      <TplIcon name="close" size={15} /> Clear Filters
                    </button>
                  ) : null}
                  <button type="button" className="btn sm accent" onClick={handleCreateGroup}>
                    <TplIcon name="plus" size={15} /> Create Group
                  </button>
                </span>
              }
            />
          ) : isMobile ? (
            <div className="lp-stack" style={{ gap: 12 }}>
              {filteredGroups.map((group) => (
                <MobileGroupCard key={group.id} group={group} onView={() => handleViewGroup(group)} onEdit={() => handleEditGroup(group)} onManageMembers={() => handleManageMembers(group)} onDelete={() => handleDeleteGroup(group)} />
              ))}
            </div>
          ) : viewMode === "grid" ? (
            <div className="co-grid lp-grid">
              {filteredGroups.map((group, index) => (
                <GroupCard
                  key={group.id}
                  index={index}
                  group={group}
                  onClick={() => handleViewGroup(group)}
                  onEdit={() => handleEditGroup(group)}
                  onDelete={() => handleDeleteGroup(group)}
                  onManageMembers={() => handleManageMembers(group)}
                />
              ))}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="table ct-table">
                <thead>
                  <tr>
                    <th>Group</th>
                    <th>Type</th>
                    <th>Members</th>
                    <th className="num">Total Revenue</th>
                    {!isTablet && <th className="num">Avg Revenue</th>}
                    {!isTablet && <th>Created</th>}
                    <th className="td-menu" aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {filteredGroups.map((group, index) => (
                    <GroupTableRow
                      key={group.id}
                      index={index}
                      group={group}
                      onClick={() => handleViewGroup(group)}
                      onEdit={() => handleEditGroup(group)}
                      onDelete={() => handleDeleteGroup(group)}
                      onManageMembers={() => handleManageMembers(group)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {filteredGroups.length > 0 && (
            <div className="pager">
              <span>
                Showing <b>{filteredGroups.length}</b> of <b>{groups.length}</b> groups
              </span>
            </div>
          )}
        </Card>
      </div>

      {isMobile && (
        <Button
          onClick={handleCreateGroup}
          size="icon"
          className="mobile-create-fab fixed bottom-6 right-5 z-40 h-14 w-14 rounded-full bg-primary text-primary-foreground shadow-lg hover:bg-brand-active"
          aria-label="Create group"
        >
          <Plus size={22} />
        </Button>
      )}

      <Drawer open={isFilterDrawerOpen} onOpenChange={setIsFilterDrawerOpen}>
        <DrawerContent className="rounded-t-[24px] border-none bg-card">
          <DrawerHeader>
            <DrawerTitle>Filter Client Groups</DrawerTitle>
            <DrawerDescription>
              Narrow down groups by type and sort order.
            </DrawerDescription>
          </DrawerHeader>
          <div className="space-y-5 px-4 pb-4">
            <div className="space-y-2">
              <Label htmlFor="mobile-group-type">Group Type</Label>
              <Select value={selectedType} onValueChange={setSelectedType}>
                <SelectTrigger id="mobile-group-type" className="h-11 rounded-md">
                  <SelectValue placeholder="All Types" />
                </SelectTrigger>
                <SelectContent className="rounded-md">
                  <SelectItem value="all">All Types</SelectItem>
                  {groupTypes.map((type) => (
                    <SelectItem key={type.id} value={type.id}>
                      {type.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="mobile-group-sort">Sort By</Label>
              <Select value={sortBy} onValueChange={(value) => setSortBy(value as typeof sortBy)}>
                <SelectTrigger id="mobile-group-sort" className="h-11 rounded-md">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-md">
                  <SelectItem value="name">Name</SelectItem>
                  <SelectItem value="members">Members</SelectItem>
                  <SelectItem value="revenue">Revenue</SelectItem>
                  <SelectItem value="created">Date Created</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DrawerFooter className="flex-row gap-3">
            <Button
              variant="outline"
              className="flex-1"
              onClick={() => {
                setSearchQuery("");
                setSelectedType("all");
                setSortBy("name");
              }}
            >
              Clear
            </Button>
            <Button
              className="flex-1 bg-primary text-primary-foreground hover:bg-brand-active"
              onClick={() => setIsFilterDrawerOpen(false)}
            >
              Apply
            </Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>

      {/* Dialogs */}
      <GroupFormDialog
        isOpen={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        group={currentGroup}
        onSubmit={handleFormSubmit}
      />

      <GroupDetailsDialog
        isOpen={isDetailsOpen}
        onClose={() => setIsDetailsOpen(false)}
        group={currentGroup}
        onEdit={() => {
          setIsDetailsOpen(false);
          setIsFormOpen(true);
        }}
        onManageMembers={() => {
          setIsDetailsOpen(false);
          setIsMembersOpen(true);
        }}
      />

      <ManageMembersDialog
        isOpen={isMembersOpen}
        onClose={() => setIsMembersOpen(false)}
        group={currentGroup}
        allClients={clients}
        onUpdateMembers={handleUpdateMembers}
      />

      <AlertDialog open={isDeleteAlertOpen} onOpenChange={setIsDeleteAlertOpen}>
        <AlertDialogContent className="rounded-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Group</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete "{currentGroup?.name}"? This action cannot
              be undone. The clients in this group will not be deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-md">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDeleteGroup}
              className="bg-destructive hover:bg-destructive rounded-md"
            >
              Delete Group
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </TplPage>
  );
};

export default ClientGroupsPage;
