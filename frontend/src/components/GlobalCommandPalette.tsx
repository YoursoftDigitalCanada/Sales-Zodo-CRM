import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Calendar,
  Calculator,
  CheckSquare,
  FileStack,
  FolderKanban,
  HelpCircle,
  LayoutDashboard,
  Mail,
  MessageSquare,
  PanelLeft,
  Plus,
  Receipt,
  Settings,
  Sparkles,
  Upload,
  Download,
  UserPlus,
  Users,
  Zap,
  Building2,
  Loader2,
  type LucideIcon,
} from "lucide-react";
import { canAccessFeature, canOpenRoute } from "@/lib/access-control";
import { formatShortcut, isMacPlatform } from "@/lib/shortcuts";
import { getLeads } from "@/features/leads/services/leads-service";
import { getClients } from "@/features/clients/services/clients-service";
import { getProjects } from "@/features/projects/services/projects-service";
import { getInvoices } from "@/features/invoices/services/invoice-service";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";

type PaletteAction = {
  id: string;
  label: string;
  /** Route this item opens; items whose route the user can't open are hidden. */
  route?: string;
  icon: LucideIcon;
  section: string;
  keywords?: string[];
  shortcut?: string;
  action: () => void;
};

interface GlobalCommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: () => void;
  onExport: () => void;
  onImport: () => void;
  onOpenHelp: () => void;
  onOpenAi: () => void;
  onOpenCalculator: () => void;
  /** Omit when the shell has no collapsible sidebar; the command is then hidden. */
  onToggleSidebar?: () => void;
}

export function GlobalCommandPalette({
  open,
  onOpenChange,
  onCreate,
  onExport,
  onImport,
  onOpenHelp,
  onOpenAi,
  onOpenCalculator,
  onToggleSidebar,
}: GlobalCommandPaletteProps) {
  const navigate = useNavigate();

  const items = useMemo<PaletteAction[]>(
    () => [
      {
        id: "nav-dashboard",
        label: "Go to Dashboard",
        icon: LayoutDashboard,
        section: "Navigate",
        keywords: ["home overview dashboard"],
        route: "/dashboard",
        action: () => navigate("/dashboard"),
      },
      {
        id: "nav-leads",
        label: "Go to Leads",
        icon: UserPlus,
        section: "Navigate",
        keywords: ["crm leads all leads pipeline"],
        route: "/leads",
        action: () => navigate("/leads"),
      },
      {
        id: "nav-clients",
        label: "Go to Accounts",
        icon: Users,
        section: "Navigate",
        keywords: ["accounts clients companies customers directory"],
        route: "/organizations",
        action: () => navigate("/accounts"),
      },
      {
        id: "nav-jobs",
        label: "Go to Deals",
        icon: FolderKanban,
        section: "Navigate",
        keywords: ["deals opportunities pipeline kanban revenue"],
        route: "/deals",
        action: () => navigate("/deals"),
      },
      {
        id: "nav-calendar",
        label: "Go to Calendar",
        icon: Calendar,
        section: "Navigate",
        keywords: ["events meetings calendar"],
        route: "/calendar",
        action: () => navigate("/calendar"),
      },
      {
        id: "nav-tasks",
        label: "Go to Tasks",
        icon: CheckSquare,
        section: "Navigate",
        keywords: ["tasks todos follow up"],
        route: "/tasks",
        action: () => navigate("/tasks"),
      },
      {
        id: "nav-invoices",
        label: "Go to Invoices",
        icon: Receipt,
        section: "Navigate",
        keywords: ["finance invoices billing"],
        route: "/invoice",
        action: () => navigate("/invoice"),
      },
      {
        id: "nav-quotes",
        label: "Go to Proposals",
        icon: FileStack,
        section: "Navigate",
        keywords: ["quotes estimates proposals"],
        route: "/proposals",
        action: () => navigate("/proposals"),
      },
      {
        id: "nav-letterbox",
        label: "Go to Mail",
        icon: Mail,
        section: "Navigate",
        keywords: ["email mailbox sales inbox mail letter box"],
        route: "/mail",
        action: () => navigate("/mail"),
      },
      {
        id: "nav-chats",
        label: "Go to Chats",
        icon: MessageSquare,
        section: "Navigate",
        keywords: ["chat employee messaging"],
        route: "/chats",
        action: () => navigate("/chats"),
      },
      {
        id: "nav-settings",
        label: "Go to Settings",
        icon: Settings,
        section: "Navigate",
        keywords: ["settings preferences email security"],
        route: "/settings",
        action: () => navigate("/settings"),
      },
      {
        id: "nav-estimator",
        label: "Go to AI Sales Assistant",
        icon: Zap,
        section: "Navigate",
        keywords: ["sales assistant ai lead scoring email writer forecast"],
        route: "/ai/sales-assistant",
        action: () => navigate("/ai/sales-assistant"),
      },
      {
        id: "action-create",
        label: "Create New Item",
        icon: Plus,
        section: "Actions",
        shortcut: "⌘N",
        keywords: ["new create add"],
        action: onCreate,
      },
      {
        id: "action-export",
        label: "Export Current Data",
        icon: Download,
        section: "Actions",
        shortcut: "⌘⇧E",
        keywords: ["export download csv report"],
        action: onExport,
      },
      {
        id: "action-import",
        label: "Import Data",
        icon: Upload,
        section: "Actions",
        shortcut: isMacPlatform() ? "⌘⇧I" : undefined,
        keywords: ["import upload csv"],
        action: onImport,
      },
      {
        id: "action-help",
        label: "Open Help Center",
        icon: HelpCircle,
        section: "Actions",
        shortcut: "⌘/",
        keywords: ["help support shortcuts docs"],
        action: onOpenHelp,
      },
      {
        id: "action-ai",
        label: "Open AI Assistant",
        icon: Sparkles,
        section: "Actions",
        shortcut: "⌘⇧A",
        keywords: ["ai assistant ask zodo copilot"],
        action: onOpenAi,
      },
      {
        id: "action-calculator",
        label: "Open Calculator",
        icon: Calculator,
        section: "Actions",
        shortcut: "Alt+C",
        keywords: ["calculator commission discount tax quote emi margin"],
        action: onOpenCalculator,
      },
      ...(onToggleSidebar
        ? [
            {
              id: "action-sidebar",
              label: "Toggle Sidebar",
              icon: PanelLeft,
              section: "Actions",
              shortcut: "⌘B",
              keywords: ["sidebar collapse expand navigation"],
              action: onToggleSidebar,
            },
          ]
        : []),
    ],
    [navigate, onCreate, onExport, onImport, onOpenAi, onOpenCalculator, onOpenHelp, onToggleSidebar]
  );

  const visibleItems = useMemo(
    () =>
      items.filter((item) => {
        if (item.id === "action-help") return canOpenRoute("/help");
        if (item.id === "action-ai") return canAccessFeature("aiAssistant");
        return !item.route || canOpenRoute(item.route);
      }),
    // Re-check access each time the palette opens; permissions can change while signed in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, open],
  );

  const records = useRecordSearch(open);

  const grouped = useMemo(() => {
    return visibleItems.reduce<Record<string, PaletteAction[]>>((acc, item) => {
      acc[item.section] = acc[item.section] || [];
      acc[item.section].push(item);
      return acc;
    }, {});
  }, [visibleItems]);

  const handleSelect = (action: () => void) => {
    onOpenChange(false);
    window.setTimeout(() => action(), 0);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="overflow-hidden border border-border bg-card p-0 shadow-card sm:max-w-2xl">
        <DialogTitle className="sr-only">Global search and command palette</DialogTitle>
        <DialogDescription className="sr-only">
          Search pages, create items, and run global CRM actions with the keyboard.
        </DialogDescription>
        <Command className="bg-card">
          <CommandInput
            placeholder={records.enabled ? "Search leads, accounts, deals, invoices, pages and actions…" : "Search pages and actions…"}
            value={records.query}
            onValueChange={records.setQuery}
          />
          <CommandList className="max-h-[460px]">
            <CommandEmpty>
              {records.loading
                ? "Searching records…"
                : records.enabled && records.query.trim().length >= 2
                  ? "No matching records, pages or actions found."
                  : "No matching pages or actions found."}
            </CommandEmpty>

            {records.results.length > 0 ? (
              <CommandGroup heading="Records">
                {records.results.map((record) => (
                  <CommandItem
                    key={record.id}
                    value={`${record.label} ${record.hint} ${records.query}`}
                    onSelect={() => handleSelect(() => navigate(record.to))}
                    className="rounded-md px-3 py-3"
                  >
                    <record.icon className="mr-3 h-4 w-4 text-primary" />
                    <span className="text-sm text-foreground">{record.label}</span>
                    <span className="ml-2 truncate text-xs text-muted-foreground">{record.hint}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : records.loading ? (
              <div className="flex items-center gap-2 px-4 py-2 text-xs text-muted-foreground" role="status">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Searching records…
              </div>
            ) : null}

            {Object.entries(grouped).map(([section, sectionItems], sectionIndex) => (
              <div key={section}>
                {sectionIndex > 0 ? <CommandSeparator /> : null}
                <CommandGroup heading={section}>
                  {sectionItems.map((item) => (
                    <CommandItem
                      key={item.id}
                      value={`${item.label} ${item.keywords?.join(" ") || ""}`}
                      onSelect={() => handleSelect(item.action)}
                      className="rounded-md px-3 py-3"
                    >
                      <item.icon className="mr-3 h-4 w-4 text-primary" />
                      <span className="text-sm text-foreground">{item.label}</span>
                      {item.shortcut ? <CommandShortcut>{formatShortcut(item.shortcut)}</CommandShortcut> : null}
                    </CommandItem>
                  ))}
                </CommandGroup>
              </div>
            ))}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

type RecordHit = { id: string; label: string; hint: string; to: string; icon: LucideIcon };

const text = (value: unknown) => (typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "");

/**
 * Searches real records (leads, accounts, deals, invoices) the user may open, so the
 * top-bar search does what its placeholder says. Debounced, cancels stale answers,
 * and skips any module the user can't open.
 */
function useRecordSearch(open: boolean) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<RecordHit[]>([]);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);

  const sources = useMemo(() => {
    if (!open) return [];
    const list: Array<() => Promise<RecordHit[]>> = [];
    const q = () => query.trim();
    if (canOpenRoute("/leads")) {
      list.push(async () =>
        (await getLeads({ search: q(), limit: 5, page: 1 })).slice(0, 5).map((lead) => {
          const name = [text(lead.firstName), text(lead.lastName)].filter(Boolean).join(" ") || text(lead.email) || "Lead";
          return { id: `lead-${lead.id}`, label: name, hint: ["Lead", text(lead.company) || text(lead.email)].filter(Boolean).join(" · "), to: `/leads/${lead.id}`, icon: UserPlus };
        }),
      );
    }
    if (canOpenRoute("/organizations")) {
      list.push(async () =>
        (await getClients({ search: q(), limit: 5 })).slice(0, 5).map((client) => {
          const id = client.id ?? client.Id;
          const name = text(client.clientName) || text(client.name) || text(client.ClientName) || "Account";
          return { id: `client-${id}`, label: name, hint: ["Account", text(client.primaryContactName)].filter(Boolean).join(" · "), to: `/client-list/${id}`, icon: Building2 };
        }),
      );
    }
    if (canOpenRoute("/deals")) {
      list.push(async () =>
        (await getProjects({ search: q(), limit: 5, page: 1 })).slice(0, 5).map((deal) => {
          const org = text((deal as Record<string, unknown>).organizationName) || text((deal as Record<string, unknown>).organization);
          return { id: `deal-${deal.id}`, label: text(deal.name) || "Deal", hint: ["Deal", org].filter(Boolean).join(" · "), to: `/deals?dealId=${encodeURIComponent(String(deal.id))}`, icon: FolderKanban };
        }),
      );
    }
    if (canOpenRoute("/invoice")) {
      list.push(async () =>
        (await getInvoices({ search: q(), limit: 5, page: 1 } as never)).slice(0, 5).map((invoice) => {
          const number = text(invoice.invoiceNumber) || "Invoice";
          const client = text(invoice.clientName) || text((invoice.client as Record<string, unknown> | undefined)?.clientName);
          return { id: `invoice-${invoice.id}`, label: number, hint: ["Invoice", client].filter(Boolean).join(" · "), to: `/invoice/${invoice.id}`, icon: Receipt };
        }),
      );
    }
    return list;
  }, [open, query]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setResults([]);
      setLoading(false);
    }
  }, [open]);

  useEffect(() => {
    const term = query.trim();
    const id = ++seq.current;
    if (!open || term.length < 2 || sources.length === 0) {
      setResults([]);
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    const timer = window.setTimeout(async () => {
      const settled = await Promise.allSettled(sources.map((load) => load()));
      if (id !== seq.current) return;
      setResults(settled.flatMap((result) => (result.status === "fulfilled" ? result.value : [])));
      setLoading(false);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [open, query, sources]);

  return { query, setQuery, results, loading, enabled: open && sources.length > 0 };
}

export default GlobalCommandPalette;
