// Per-route copy for the workspace top bar: search placeholder, the primary
// action and the events it fires. Moved unchanged from the old WorkspaceCommandBar.
export const routeCopy = (pathname: string) => {
  const path = pathname || "/dashboard";

  if (path === "/dashboard") return { placeholder: "Search leads, deals, invoices...", action: "Create Deal", intent: "create" as const, primaryEvent: "zodo:dashboard-create", priorityEvent: "zodo:dashboard-priority" };
  if (path === "/leads/sources/forms/new") return { placeholder: "Search forms, leads, sources...", action: "", intent: "create" as const, hideAction: true };
  if (path.startsWith("/leads/sources/forms")) return { placeholder: "Search forms, leads, sources...", action: "Create Form", intent: "create" as const, primaryEvent: "zodo:forms-create" };
  if (path.startsWith("/leads/sources")) return { placeholder: "Search lead sources, channels...", action: "Add Lead Source", intent: "create" as const, primaryEvent: "zodo:lead-sources-create" };
  if (path.startsWith("/leads")) return { placeholder: "Search leads, contacts, companies...", action: "Add Lead", intent: "create" as const, primaryEvent: "zodo:leads-create", priorityEvent: "zodo:leads-priority" };
  if (path.startsWith("/pipeline")) return { placeholder: "Search tasks, deals, leads...", action: "Add Task", intent: "create" as const, primaryEvent: "zodo:pipeline-create", priorityEvent: "zodo:pipeline-priority" };
  if (path.startsWith("/contacts")) return { placeholder: "Search contacts, companies...", action: "Add Contact", intent: "create" as const, primaryEvent: "zodo:contacts-create" };
  if (path.startsWith("/organizations")) return { placeholder: "Search organizations, contacts...", action: "Add Organization", intent: "create" as const, primaryEvent: "zodo:organizations-create" };
  if (path.startsWith("/deals")) return { placeholder: "Search deals, leads, invoices...", action: "Create Deal", intent: "create" as const, primaryEvent: "zodo:deals-create" };
  if (path.startsWith("/notes")) return { placeholder: "Search notes, leads, deals...", action: "New Note", intent: "create" as const, primaryEvent: "zodo:notes-create" };
  if (path.startsWith("/tasks")) return { placeholder: "Search tasks, deals, leads...", action: "Add Task", intent: "create" as const, primaryEvent: "zodo:tasks-create" };
  if (path.startsWith("/calendar")) return { placeholder: "Search events, meetings, calls...", action: "Add Event", intent: "create" as const, primaryEvent: "zodo:calendar-create", primaryDetail: "work", priorityEvent: "zodo:calendar-priority" };
  if (path.startsWith("/meetings")) return { placeholder: "Search meetings, leads, contacts...", action: "New Meeting", intent: "create" as const, primaryEvent: "zodo:calendar-create", primaryDetail: "meeting", priorityEvent: "zodo:calendar-priority" };
  if (path.startsWith("/calls") || path.startsWith("/call-logs")) return { placeholder: "Search calls, leads, contacts...", action: "New Call", intent: "create" as const, primaryEvent: "zodo:calls-create", showPriority: false };
  if (path === "/inspections/new") return { placeholder: "Search inspections, leads...", action: "", intent: "create" as const, hideAction: true, showPriority: false };
  if (path.startsWith("/inspections")) return { placeholder: "Search inspections, leads...", action: "New Inspection", intent: "create" as const, primaryEvent: "zodo:inspections-create" };
  if (path.startsWith("/time-tracking")) return { placeholder: "Search time entries, tasks...", action: "Add Time Entry", intent: "create" as const, primaryEvent: "zodo:time-tracking-create", showPriority: false };
  if (path.startsWith("/sequences")) return { placeholder: "Search sequences, emails...", action: "New Sequence", intent: "create" as const, primaryEvent: "zodo:sequences-create", showPriority: false };
  if (path.startsWith("/email-templates")) return { placeholder: "Search templates, emails...", action: "New Template", intent: "create" as const, primaryEvent: "zodo:email-templates-create", showPriority: false };
  if (path.startsWith("/proposals") || path.startsWith("/quotes")) return { placeholder: "Search proposals, leads, deals...", action: "New Proposal", intent: "create" as const, primaryEvent: "zodo:proposals-create" };
  // The contract creator (new and edit) has its own save and send controls.
  if (path === "/contracts/new" || /^\/contracts\/[^/]+\/edit\/?$/.test(path)) return { placeholder: "Search contracts, leads, deals...", action: "", intent: "create" as const, hideAction: true, showPriority: false };
  if (path.startsWith("/contracts")) return { placeholder: "Search contracts, leads, deals...", action: "New Contract", intent: "create" as const, primaryEvent: "zodo:contracts-create" };
  if (path === "/invoice/create" || /^\/invoice\/[^/]+\/edit\/?$/.test(path)) return {
    placeholder: "",
    action: "",
    intent: "create" as const,
    hideSearch: true,
    hideAction: true,
    showPriority: false,
  };
  if (path === "/invoice" || path === "/invoice/list") return {
    placeholder: "Search invoices, clients, or payments...",
    action: "Create Invoice",
    intent: "create" as const,
    primaryEvent: "zodo:invoice-create",
    showPriority: false,
  };
  if (path.startsWith("/invoice")) return { placeholder: "Search invoices, clients, amounts...", action: "Create Invoice", intent: "create" as const, primaryEvent: "zodo:invoice-create" };
  if (path.startsWith("/payments")) return { placeholder: "Search payments, invoices...", action: "Record Payment", intent: "create" as const, primaryEvent: "zodo:payments-create", showPriority: false };
  if (path.startsWith("/bookkeeping")) return { placeholder: "Search transactions, accounts...", action: "Add Transaction", intent: "create" as const, primaryEvent: "zodo:bookkeeping-create", showPriority: false };
  if (path.startsWith("/services")) return { placeholder: "Search services, items...", action: "Add Service", intent: "create" as const, primaryEvent: "zodo:services-create", showPriority: false };
  if (path.startsWith("/subscriptions")) return { placeholder: "Search subscriptions, clients...", action: "New Subscription", intent: "create" as const, primaryEvent: "zodo:subscriptions-create", showPriority: false };
  if (path.startsWith("/pricing-plans")) return { placeholder: "Search pricing plans...", action: "New Plan", intent: "create" as const, primaryEvent: "zodo:pricing-plans-create", showPriority: false };
  if (path.startsWith("/mail")) return { placeholder: "Search emails, contacts, files...", action: "Compose", intent: "create" as const, primaryEvent: "zodo:mail-compose", showPriority: false };
  if (path.startsWith("/chats")) return { placeholder: "Search conversations, messages, contacts...", action: "New Chat", intent: "create" as const, primaryEvent: "zodo:chats-new", showPriority: false };
  // The page header has its own Refresh (with a spinner); a second one in the top bar was a duplicate.
  if (path.startsWith("/notifications")) return {
    placeholder: "",
    action: "",
    intent: "refresh" as const,
    hideAction: true,
    hideSearch: true,
    showPriority: false,
  };
  if (path.startsWith("/documents")) return { placeholder: "Search files and folders...", action: "Upload Document", intent: "create" as const, primaryEvent: "zodo:documents-upload", showPriority: false };
  if (path.startsWith("/ai/sales-assistant")) return { placeholder: "Search leads, deals, insights...", action: "New Conversation", intent: "create" as const, primaryEvent: "zodo:sales-assistant-new", showPriority: false };
  if (path.startsWith("/ai/email-generator")) return { placeholder: "Search emails, templates...", action: "Generate Email", intent: "create" as const, primaryEvent: "zodo:email-generator-run", showPriority: false };
  if (path.startsWith("/ai/lead-scoring")) return { placeholder: "Search leads, scores...", action: "Run Scoring", intent: "create" as const, primaryEvent: "zodo:lead-scoring-run", showPriority: false };
  if (path.startsWith("/ai/deal-insights")) return { placeholder: "Search deals, insights...", action: "Run Insights", intent: "create" as const, primaryEvent: "zodo:deal-insights-run", showPriority: false };
  if (path.startsWith("/employees")) return { placeholder: "Search employees, teams, departments...", action: "Add Employee", intent: "create" as const, primaryEvent: "zodo:employees-create", showPriority: false };
  if (path.startsWith("/users")) return {
    placeholder: "Search by name, email or role...",
    action: "Add User",
    intent: "create" as const,
    primaryEvent: "zodo:users-create",
    secondaryAction: "Invite Users",
    secondaryEvent: "zodo:users-invite",
    showPriority: false,
  };
  if (path.startsWith("/roles")) return {
    placeholder: "Search by role name or permission...",
    action: "New Role",
    intent: "create" as const,
    primaryEvent: "zodo:roles-create",
    secondaryAction: "Export",
    secondaryEvent: "zodo:roles-export",
    showPriority: false,
  };
  if (path.startsWith("/profile")) return { placeholder: "Search or type a command...", action: "", intent: "save" as const, hideAction: true, showPriority: false };
  if (path.startsWith("/settings")) {
    // Appearance applies at once, and Billing, Email, Team and Channels save through their
    // own buttons, so those tabs have no single form for "Save Changes" to save.
    const noSave = /^\/settings\/(?:appearance|billing|email|team|channels)(?:\/|$)/.test(path);
    return noSave
      ? { placeholder: "Search anything...", action: "", intent: "save" as const, hideAction: true, showPriority: false }
      : { placeholder: "Search anything...", action: "Save Changes", intent: "save" as const, primaryEvent: "zodo:settings-save", showPriority: false };
  }
  if (path.includes("integrations")) return { placeholder: "Search integrations, apps...", action: "Connect App", intent: "create" as const, primaryEvent: "zodo:integrations-connect", showPriority: false };
  if (path.startsWith("/automation")) return { placeholder: "Search workflows, triggers...", action: "Workflow Templates", intent: "create" as const, primaryEvent: "zodo:automation-create", showPriority: false };
  if (path.startsWith("/data-import")) return { placeholder: "Search imports, records...", action: "Import Data", intent: "create" as const, primaryEvent: "zodo:data-import-start", showPriority: false };
  if (path.startsWith("/reports")) return {
    placeholder: "Search by rep, deal, or company...",
    action: "Export CSV",
    intent: "export" as const,
    // Hidden for people who can view reports but not export them.
    actionPermission: { module: "reports", action: "export" },
    secondaryAction: "Refresh",
    secondaryEvent: "zodo:reports-refresh",
    showPriority: false,
  };
  if (path.startsWith("/analytics")) return { placeholder: "Search reps, deals, sources...", action: "Export Report", intent: "export" as const, primaryEvent: "zodo:forecast-export", actionPermission: { module: "analytics", action: "export" }, showPriority: false };
  if (path.startsWith("/forecast")) return { placeholder: "Search forecasts, deals, reps...", action: "Export Report", intent: "export" as const, primaryEvent: "zodo:forecast-export", showPriority: false };
  if (path.startsWith("/website-analytics")) return { placeholder: "Search pages, campaigns, sources...", action: "Export Report", intent: "export" as const, primaryEvent: "zodo:website-analytics-export", showPriority: false };
  // "Contact Support" lives in the Help page header; the top bar no longer repeats it.
  if (path.startsWith("/help")) return {
    placeholder: "Search help articles...",
    action: "",
    intent: "create" as const,
    hideAction: true,
    showPriority: false,
  };
  if (path.startsWith("/support")) return {
    placeholder: "",
    action: "New Ticket",
    intent: "create" as const,
    primaryEvent: "zodo:support-new-ticket",
    secondaryAction: "Refresh",
    secondaryEvent: "zodo:support-refresh",
    hideSearch: true,
    showPriority: false,
  };
  return { placeholder: "Search leads, deals, invoices...", action: "Create", intent: "create" as const };
};

